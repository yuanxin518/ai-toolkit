import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const routes = new Map([['/', ['index.html','text/html']], ['/index.html',['index.html','text/html']], ['/ui.css',['ui.css','text/css']], ['/dist/demo.js',['dist/demo.js','text/javascript']]]);
export function serve(port = 4173) {
  const server = http.createServer(async (req, res) => {
    const item = routes.get(req.url.split('?')[0]);
    if (!item || req.method !== 'GET') { res.writeHead(404).end(); return; }
    try { const data = await readFile(new URL(item[0], import.meta.url)); res.writeHead(200, {'Content-Type': item[1]+'; charset=utf-8', 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(data); }
    catch { res.writeHead(500).end('Missing demo files; run npm run build.'); }
  });
  return server.listen(port, '127.0.0.1');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = serve(Number(process.argv[2] || 4173));
  s.on('listening', () => console.log(`打开 http://127.0.0.1:${s.address().port}/ （Ctrl+C 停止）`));
  s.on('error', e => {console.error(e.message); process.exitCode=1;});
}
