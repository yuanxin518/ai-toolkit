import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startDemoServer } from './server.mjs';
import { SCENARIOS, runScenario } from './scenarios.mjs';

let demo;
before(async () => { demo = await startDemoServer({ port: 0, headless: true }); });
after(async () => { await demo?.close(); });

for (const scenario of SCENARIOS) {
  test(`${scenario.number} ${scenario.title} → ${scenario.expectedOutcome}`, async () => {
    const report = await runScenario(scenario.id, { capability: demo.capability, baseUrl: demo.baseUrl });
    assert.equal(report.passed, true, `${report.summary}\n${JSON.stringify(report.evidence, null, 2)}`);
    assert.equal(report.outcome, scenario.expectedOutcome);
    assert.ok(report.evidence.length > 0);
    assert.ok(report.images.length > 0, '应保存真实页面截图');
    assert.match(report.browser.browserVersion, /^\d+\./);
  });
}

test('HTTP 服务提供试作控制台、测试页与结构化报告', async () => {
  const page = await fetch(`${demo.baseUrl}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /浏览器操控能力/);
  const lab = await fetch(`${demo.baseUrl}/lab.html?scenario=happy`);
  assert.equal(lab.status, 200);
  assert.match(await lab.text(), /浏览器操控测试台/);
  const info = await fetch(`${demo.baseUrl}/api/info`).then(response => response.json());
  assert.equal(info.scenarios.length, 6);
  const response = await fetch(`${demo.baseUrl}/api/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario: 'happy' }) });
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.passed, true);
  assert.equal(report.outcome, 'verified');
  const bad = await fetch(`${demo.baseUrl}/api/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario: 'not-a-scenario' }) });
  assert.equal(bad.status, 400);
  const hidden = await fetch(`${demo.baseUrl}/package.json`);
  assert.equal(hidden.status, 404);
});

test('实时演示按顺序推送打开、填写、点击画面，完成后返回报告', async () => {
  const controller = new AbortController();
  const events = [];
  const response = await fetch(`${demo.baseUrl}/api/events`, { signal: controller.signal });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const pump = (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          for (const line of block.split('\n')) {
            if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6)));
          }
        }
      }
    } catch (error) { if (error.name !== 'AbortError') throw error; }
  })();
  for (let i = 0; i < 20 && !events.some(event => event.type === 'hello'); i++) await new Promise(resolve => setTimeout(resolve, 20));
  const run = await fetch(`${demo.baseUrl}/api/run`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario: 'happy', live: true }) });
  const report = await run.json();
  assert.equal(report.passed, true);
  controller.abort();
  await pump;
  assert.equal(events.filter(event => event.type === 'run-start').length, 1);
  const frames = events.filter(event => event.type === 'frame');
  assert.ok(frames.length >= 3, `应至少收到打开、填写、点击三个实时画面，实际 ${frames.length}`);
  assert.match(frames[0].label, /测试页已打开/);
  assert.ok(frames.some(frame => frame.label.includes('已填写')));
  assert.ok(frames.some(frame => frame.label.includes('已点击')));
  assert.ok(frames.every(frame => frame.dataUrl.startsWith('data:image/png;base64,')));
  assert.ok(events.filter(event => event.type === 'step').length >= 6);
});

test('Chrome 窗口或上下文被关闭后，下一次打开标签页会自动重建', async () => {
  const capability = demo.capability;
  const first = await capability.openTab(`${demo.baseUrl}/lab.html?scenario=happy`);
  assert.ok(first.pageId);
  await capability.context.close();
  const second = await capability.openTab(`${demo.baseUrl}/lab.html?scenario=happy`);
  assert.ok(second.pageId);
  assert.notEqual(second.pageId, first.pageId);
  const observation = await capability.observe(second.pageId);
  assert.ok(observation.elements.some(element => element.role === 'textbox' && element.name === '预览文本'));
  await capability.closeTab(second.pageId);
});
