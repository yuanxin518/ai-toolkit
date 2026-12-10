import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const types = { 'index.html':'text/html', 'ui.css':'text/css', 'app.js':'text/javascript', 'template.js':'text/javascript', 'transport.js':'text/javascript' };
for(const name of ['skills.mjs','inject.mjs','work-items.js']) types[name]='text/javascript';
export function serve(port = 4175) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('端口须为 0–65535 的整数');
  return http.createServer(async (req, res) => {
    const path = req.url?.split('?')[0], name = path === '/' ? 'index.html' : path?.slice(1);
    if (req.method !== 'GET' || !Object.hasOwn(types, name)) return res.writeHead(404).end();
    try {
      const bytes = await readFile(new URL(name, import.meta.url));
      res.writeHead(200, {'Content-Type':`${types[name]}; charset=utf-8`, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src https: http://127.0.0.1:* http://localhost:* http://[::1]:* http://127.0.0.2:*; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"}).end(bytes);
    } catch { res.writeHead(500).end('无法读取页面资源'); }
  }).listen(port, '127.0.0.1');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = serve(Number(process.argv[2] ?? 4175));
  server.on('listening', () => console.log(`本地演示：http://127.0.0.1:${server.address().port}/ （Ctrl+C 停止）`));
  server.on('error', e => {console.error(e.message); process.exitCode = 1;});
}
