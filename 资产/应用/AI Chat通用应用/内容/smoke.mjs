// Offline UI logic regression: run the static page scripts in Node, with a small DOM
// fixture and a fake Fetch implementation. This does not measure Chromium layout.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import vm from 'node:vm';
import { serve } from './serve.mjs';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const html = await read('index.html');
const scripts = [...html.matchAll(/<script defer src="\.\/([^"/]+)"/g)].map(m => m[1]);
assert.deepEqual(scripts, ['template.js','transport.js','app.js']);
class Element {
  children = []; dataset = {}; value = ''; checked = false; textContent = ''; hidden = false;
  scrollHeight = 100; clientHeight = 100; scrollTop = 0;
  setAttribute(name,value) { this[name] = value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  focus() {}
}
const ids = new Map([...html.matchAll(/ id="([\w-]+)"/g)].map(m => [m[1],new Element()]));
const get = id => { assert(ids.has(id), `缺少 HTML 控件 ${id}`); return ids.get(id); };
const workspace = new Element();
const nav = [...html.matchAll(/ data-panel="([\w-]+)"/g)].map(m => Object.assign(new Element(), {dataset:{panel:m[1]}}));
const document = { getElementById:get, createElement:() => new Element(),
  querySelector:s => {assert.equal(s,'.workspace'); return workspace;},
  querySelectorAll:s => {assert.equal(s,'.mobile-nav button'); return nav;} };
let behavior = 'ok'; const calls = [];
const encode = s => new TextEncoder().encode(s);
const payload = 'data: {"choices":[{"delta":{"content":"你好"}}]}\r\n\r\ndata: [DONE]\r\n\r\n';
function fakeFetch(url, init) {
  assert(url.startsWith('https://mock.invalid/')); calls.push({url,init,body:JSON.parse(init.body)});
  if (behavior === '401') return new Response('',{status:401});
  if (behavior === 'hold') return new Promise((_,reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason),{once:true}));
  const bytes = encode(behavior === 'truncated' ? payload.split('data: [DONE]')[0] : payload);
  return new Response(new ReadableStream({start(c){for (const byte of bytes) c.enqueue(Uint8Array.of(byte)); c.close();}}), {headers:{'Content-Type':'text/event-stream'}});
}
const env = vm.createContext({document, window:{addEventListener(){}}, fetch:fakeFetch, URL, performance, AbortController, TextDecoder, setTimeout});
for (const script of scripts) vm.runInContext(await read(script),env,{filename:script});
const fill = (id, value) => { get(id).value = value; get(id).oninput?.(); };
const submit = prompt => {fill('prompt',prompt); assert.equal(get('send').disabled,false); get('composer').onsubmit({preventDefault(){}});};
async function waitStatus(value) {
  for (let n=0; n<300 && get('round-status').textContent !== value; n++) await new Promise(r=>setTimeout(r,10));
  assert.equal(get('round-status').textContent,value);
}

assert.equal(get('mode').value,'demo'); assert.equal(get('app-name').textContent,document.title);
get('examples').children[0].onclick(); submit(get('prompt').value); await waitStatus('已完成'); assert.equal(calls.length,0);
assert.equal(get('messages').children.length,1); assert.equal(get('round-model').textContent,'本地预设');
nav[0].onclick(); assert.equal(workspace.dataset.panel,'sessions'); get('new-session').onclick(); assert.equal(workspace.dataset.panel,'chat');
fill('prompt','独立草稿'); get('session-list').children[1].children[0].onclick(); assert.equal(get('prompt').value,'');
get('session-list').children[0].children[0].onclick(); assert.equal(get('prompt').value,'独立草稿');
nav[2].onclick(); assert.equal(workspace.dataset.panel,'connection');
console.log('PASS template + local demo (0 fetches), session drafts and narrow-screen navigation state');

get('mode').value='byok'; get('mode').onchange(); assert.equal(get('session-list').children.length,1); assert.equal(get('prompt').value,'');
for (const bad of ['http://example.com/v1','https://user:pw@example.com','https://example.com/x?key=y','https://example.com/#x','ftp://localhost/x']) {
  fill('endpoint',bad); assert.equal(get('trust').disabled,true);
}
for (const good of ['http://localhost:8000/v1','http://[::1]:9000/v1','http://127.42.0.1/v1','https://mock.invalid/v1/chat/completions']) {
  fill('endpoint',good); assert.equal(get('trust').disabled,false);
}
fill('model','mock-text'); fill('prompt','未信任'); assert.equal(get('send').disabled,true);
get('trust').checked=true; get('trust').onchange(); fill('key','mock-only');
submit('第一轮'); await waitStatus('已完成');
assert.equal(calls[0].init.redirect,'error'); assert.equal(calls[0].init.credentials,'omit'); assert.equal(calls[0].init.headers.Authorization,'Bearer mock-only');
assert.equal(calls[0].body.stream,true); assert.equal(calls[0].body.messages.length,1);
get('new-session').onclick(); submit('隔离轮'); await waitStatus('已完成'); assert.deepEqual(calls.at(-1).body.messages,[{role:'user',content:'隔离轮'}]);
get('session-list').children[1].children[0].onclick();
behavior='401'; submit('失败轮'); await waitStatus('失败');
behavior='truncated'; submit('截断轮'); await waitStatus('失败');
behavior='hold'; submit('取消轮'); assert.equal(get('stop').hidden,false); get('stop').onclick(); await waitStatus('已停止');
behavior='ok'; submit('恢复轮'); await waitStatus('已完成');
assert.deepEqual(calls.at(-1).body.messages.map(m=>m.content),['第一轮','你好','恢复轮']);
fill('endpoint','https://mock.invalid/other'); assert.equal(get('key').value,''); assert.equal(get('trust').checked,false);
assert.equal(get('session-list').children.length,1); assert.equal(get('messages').children.length,0);
console.log('PASS mocked BYOK, fragmented SSE, isolation, stop, HTTP/truncation recovery, endpoint reset and redirect refusal');

const server = serve(0); await once(server,'listening');
try {
  assert.equal(server.address().address,'127.0.0.1'); const origin = `http://127.0.0.1:${server.address().port}`;
  for (const path of ['/','/index.html','/ui.css',...scripts.map(s=>'/'+s)]) assert.equal((await fetch(origin+path)).status,200);
  for (const path of ['/serve.mjs','/smoke.mjs','/package.json']) assert.equal((await fetch(origin+path)).status,404);
  assert.equal((await fetch(origin+'/',{method:'POST'})).status,404);
} finally { server.closeAllConnections(); await new Promise(r=>server.close(r)); }
console.log('PASS loopback static routes; no browser installed/launched or live model contacted');
