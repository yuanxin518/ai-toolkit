import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ChromeCapability } from './browser-capability.mjs';
import { SCENARIOS, runScenario } from './scenarios.mjs';
import { runDeepSeekTask, DEEPSEEK_DEFAULT_ENDPOINT, DEEPSEEK_DEFAULT_MODEL } from './deepseek-agent.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/lab.html': ['lab.html', 'text/html; charset=utf-8'],
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startDemoServer({ port = 4190, host = '127.0.0.1', headless = process.env.HEADLESS === '1' ? true : false, capability = null } = {}) {
  const cap = capability || new ChromeCapability({ headless });
  let busy = false;
  const clients = new Set();
  const broadcast = event => {
    const packet = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of clients) {
      try { client.write(packet); } catch { clients.delete(client); }
    }
  };
  let baseUrl = `http://${host}:${port}`;
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, baseUrl);
      if (req.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        const content = await readFile(path.join(PUBLIC, file));
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(content);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/info') {
        sendJson(res, 200, {
          name: '浏览器操控能力 · 试作 Demo',
          version: '0.1.0',
          mode: '本地真实 Chrome；固定脚本驱动，不调用模型',
          scenarios: SCENARIOS,
          browser: cap.info,
          ai: { endpoint: DEEPSEEK_DEFAULT_ENDPOINT, model: DEEPSEEK_DEFAULT_MODEL },
        });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`data: ${JSON.stringify({ type: 'hello' })}\n\n`);
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/run') {
        if (busy) { sendJson(res, 409, { error: '上一项测试仍在运行，请稍候。' }); return; }
        let payload;
        try { payload = JSON.parse((await readBody(req)) || '{}'); }
        catch { sendJson(res, 400, { error: '请求不是有效的 JSON。' }); return; }
        if (!SCENARIOS.some(item => item.id === payload.scenario)) { sendJson(res, 400, { error: '未知测试场景。' }); return; }
        busy = true;
        try {
          const live = payload.live === true;
          const meta = SCENARIOS.find(item => item.id === payload.scenario);
          if (live) broadcast({ type: 'run-start', scenario: meta.id, title: meta.title, description: meta.description, expectedOutcome: meta.expectedOutcome });
          const report = await runScenario(payload.scenario, {
            capability: cap, baseUrl,
            ...(live ? { onEvent: broadcast, paceMs: 650 } : {}),
          });
          sendJson(res, 200, report);
        } finally { busy = false; }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/ai/chat') {
        if (busy) { sendJson(res, 409, { error: '上一项任务仍在运行，请稍候。' }); return; }
        let payload;
        try { payload = JSON.parse((await readBody(req)) || '{}'); }
        catch { sendJson(res, 400, { error: '请求不是有效的 JSON。' }); return; }
        busy = true;
        try {
          const report = await runDeepSeekTask({
            capability: cap, baseUrl,
            endpoint: payload.endpoint || DEEPSEEK_DEFAULT_ENDPOINT,
            model: payload.model || DEEPSEEK_DEFAULT_MODEL,
            apiKey: payload.apiKey,
            prompt: payload.prompt,
            onEvent: broadcast,
          });
          sendJson(res, 200, report);
        } catch (error) {
          broadcast({ type: 'ai-error', message: error.message });
          const status = /请填写|请输入|Base URL|只允许 HTTPS|格式不正确|不能包含|过长/.test(error.message) ? 400 : 502;
          sendJson(res, status, { error: error.message });
        } finally { busy = false; }
        return;
      }
      sendJson(res, 404, { error: '未找到该资源。' });
    } catch (error) {
      if (!res.headersSent) sendJson(res, 500, { error: `服务端异常：${error.message}` });
      else res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  baseUrl = `http://${host}:${server.address().port}`;
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      try { client.write(': keep-alive\n\n'); } catch { clients.delete(client); }
    }
  }, 15000);
  heartbeat.unref();
  return {
    server, baseUrl, capability: cap,
    async close() {
      clearInterval(heartbeat);
      for (const client of clients) { try { client.end(); } catch {} }
      clients.clear();
      await new Promise(resolve => server.close(resolve));
      await cap.close();
    },
  };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const port = Number(process.argv[2] || process.env.PORT || 4190);
  const demo = await startDemoServer({ port });
  console.log(`浏览器操控能力 Demo：${demo.baseUrl}/`);
  console.log(`真实 Chrome（${demo.capability.headless ? '无界面' : '可见窗口'}）· DeepSeek BYOK 工具闭环 · 自动化回归保留。Ctrl+C 结束。`);
  const shutdown = async () => { await demo.close(); process.exit(0); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
