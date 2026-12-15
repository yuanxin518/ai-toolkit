import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDemoServer } from './server.mjs';
import { runDeepSeekTask, chatCompletionsUrl } from './deepseek-agent.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
let playwright;
try { playwright = require('playwright-core'); }
catch { playwright = require(path.resolve(here, '../../../../资产/原子能力/agent基座/内容/node_modules/playwright-core')); }
const { chromium } = playwright;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const mock = { requests: [], headers: [] };
let mockServer, mockBase;
let demo;
let labUrl;

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
function toolMessage(name, args) {
  return { role: 'assistant', content: null, tool_calls: [{ id: `call_${mock.requests.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] };
}
function startMockDeepSeek() {
  return http.createServer(async (req, res) => {
    if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) { sendJson(res, 404, { error: { message: 'not found' } }); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    mock.headers.push(req.headers.authorization || '');
    if (req.headers.authorization !== 'Bearer test-key') { sendJson(res, 401, { error: { message: 'invalid test key' } }); return; }
    mock.requests.push(body);
    await new Promise(resolve => setTimeout(resolve, 70));
    const toolMessages = body.messages.filter(message => message.role === 'tool');
    const toolCount = toolMessages.length;
    const last = toolCount ? JSON.parse(toolMessages.at(-1).content) : null;
    const pageId = last?.pageId || 'tab-1';
    let message;
    if (toolCount === 0) message = toolMessage('browser_open', { url: labUrl });
    else if (toolCount === 1) message = toolMessage('browser_observe', { pageId });
    else if (toolCount === 2) message = toolMessage('browser_fill', { pageId, role: 'textbox', name: '预览文本', value: 'DeepSeek 真实工具闭环' });
    else if (toolCount === 3) message = toolMessage('browser_click', { pageId, role: 'button', name: '生成预览' });
    else if (toolCount === 4) message = toolMessage('browser_verify', { pageId, role: 'status', name: '预览结果', expected: 'DeepSeek 真实工具闭环' });
    else message = { role: 'assistant', content: '已完成：在真实 Chrome 中填写了“DeepSeek 真实工具闭环”，点击“生成预览”，并确认结果区显示一致。' };
    sendJson(res, 200, {
      id: 'mock-chatcmpl', object: 'chat.completion', model: body.model,
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
    });
  });
}

before(async () => {
  mockServer = startMockDeepSeek();
  await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
  mockBase = `http://127.0.0.1:${mockServer.address().port}`;
  demo = await startDemoServer({ port: 0, headless: true });
  labUrl = `${demo.baseUrl}/lab.html?scenario=happy`;
});
after(async () => {
  await demo?.close();
  await new Promise(resolve => mockServer.close(resolve));
});

test('DeepSeek 工具闭环：模型决定步骤，真实 Chrome 执行，工具回执再交回模型', async () => {
  mock.requests.length = 0; mock.headers.length = 0;
  const events = [];
  const report = await runDeepSeekTask({
    capability: demo.capability, baseUrl: demo.baseUrl, endpoint: `${mockBase}/v1`, model: 'mock-deepseek', apiKey: 'test-key',
    prompt: '打开本地测试台，填写“DeepSeek 真实工具闭环”，点击生成预览并核验结果。',
    onEvent: event => events.push(event),
  });
  assert.equal(report.ok, true);
  assert.deepEqual(report.tools.map(tool => tool.name), ['browser_open', 'browser_observe', 'browser_fill', 'browser_click', 'browser_verify']);
  assert.equal(report.tools.at(-1).result.verified, true);
  assert.equal(report.tools.at(-1).result.actual, 'DeepSeek 真实工具闭环');
  assert.equal(report.modelRequests, 6);
  assert.equal(report.usage.total_tokens, 720);
  assert.match(report.answer, /已完成/);
  assert.equal(demo.capability.tabs.size, 0, '任务结束后应关闭本次打开的标签页');
  assert.equal(mock.requests.length, 6);
  assert.ok(mock.requests.every(body => body.tools.some(tool => tool.function.name === 'browser_fill')));
  assert.match(mock.requests[0].messages[0].content, /本地测试台地址/);
  assert.ok(mock.requests[1].messages.some(message => message.role === 'assistant' && message.tool_calls?.length));
  assert.ok(mock.requests[1].messages.some(message => message.role === 'tool' && message.content.includes('"pageId"')));
  assert.ok(events.some(event => event.type === 'ai-assistant' && event.toolCalls.length));
  assert.ok(events.some(event => event.type === 'ai-tool-result' && event.name === 'browser_click' && event.ok));
  const frames = events.filter(event => event.type === 'ai-frame');
  assert.ok(frames.some(frame => frame.name === 'browser_open'));
  assert.ok(frames.some(frame => frame.name === 'browser_fill'));
  assert.ok(frames.some(frame => frame.name === 'browser_click'));
  assert.ok(frames.every(frame => frame.dataUrl.startsWith('data:image/png;base64,')));
  assert.ok(!JSON.stringify(report).includes('test-key'), '返回值不能泄漏 API Key');
});

test('DeepSeek 鉴权失败返回明确错误且不泄漏 Key', async () => {
  mock.requests.length = 0;
  await assert.rejects(
    () => runDeepSeekTask({ capability: demo.capability, baseUrl: demo.baseUrl, endpoint: `${mockBase}/v1`, model: 'mock-deepseek', apiKey: 'wrong-key', prompt: '测试错误处理' }),
    error => /DeepSeek 返回 HTTP 401/.test(error.message) && !error.message.includes('wrong-key'),
  );
  assert.equal(demo.capability.tabs.size, 0);
});

test('DeepSeek 地址校验：只允许 HTTPS 或本机回环测试地址', () => {
  assert.equal(chatCompletionsUrl('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
  assert.equal(chatCompletionsUrl('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/chat/completions');
  assert.throws(() => chatCompletionsUrl('http://example.com/v1'), /只允许 HTTPS/);
});

test('网页 AI 模式：输入任务后实时显示 DeepSeek 决策与真实画面，最终显示回复和工具轨迹', async () => {
  mock.requests.length = 0; mock.headers.length = 0;
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${demo.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ai-workspace:not([hidden])');
    assert.equal(await page.locator('#mode-lab').count(), 0, '页面不再显示执行层验收模式');
    assert.equal(await page.locator('#lab-workspace').count(), 0);
    assert.ok(!(await page.locator('body').innerText()).includes('执行层验收'));
    assert.equal(await page.locator('#ai-send').isDisabled(), true, '未填 Key 时不能发送');
    await page.fill('#ai-endpoint', `${mockBase}/v1`);
    await page.fill('#ai-model', 'mock-deepseek');
    await page.fill('#ai-key', 'test-key');
    await page.click('#ai-send');
    await page.waitForSelector('#ai-live:not([hidden])', { timeout: 10000 });
    await page.waitForSelector('#ai-live-image:not([hidden])', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('#ai-live-steps li.model').length >= 3 && document.querySelector('#ai-live-steps').innerText.includes('browser_fill'), { timeout: 15000 });
    const liveText = await page.locator('#ai-live-steps').innerText();
    assert.match(liveText, /DeepSeek 决定调用 browser_open/);
    assert.match(liveText, /browser_fill/);
    await page.waitForSelector('#ai-result:not([hidden])', { timeout: 20000 });
    assert.match(await page.locator('#ai-answer').innerText(), /已完成/);
    assert.equal(await page.locator('#ai-trace li').count(), 5);
    assert.equal(await page.locator('#ai-gallery img').count(), 1);
    assert.match(await page.locator('#ai-meta').innerText(), /6 轮/);
    assert.match(await page.locator('#ai-meta').innerText(), /720/);
    assert.deepEqual(errors, []);
    assert.ok(mock.headers.every(header => header === 'Bearer test-key'));
    assert.ok(!mock.requests.some(body => JSON.stringify(body).includes('test-key')));
  } finally { await browser.close(); }
});
