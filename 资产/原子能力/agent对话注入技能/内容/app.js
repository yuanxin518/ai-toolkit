import { template } from './template.js';
import { skills } from './skills.mjs';
import { assembleTurn } from './inject.mjs';
import { streamChat, trustedUrl, toolTurn, fibonacci } from './transport.js';

const $ = id => document.getElementById(id);
const node = (tag, text, cls) => { const el = document.createElement(tag); if (cls) el.className = cls; el.textContent = text; return el; };
const sessions = [], states = { pending:'生成中', done:'已完成', stopped:'已停止', error:'失败' };
let current, active = null, sequence = 0, endpointValue = '';
let demoBatch = null;

function panel(id) {
  document.querySelector('.workspace').dataset.panel = id;
  document.querySelectorAll('.mobile-nav button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.panel === id)));
}
function refreshList() {
  $('session-list').replaceChildren(...sessions.map(session => {
    const li = node('li', ''), b = node('button', session.title);
    b.type = 'button'; b.title = session.title; b.setAttribute('aria-current', String(session === current));
    b.onclick = () => select(session); li.append(b); return li;
  }));
  $('chat-title').textContent = current.title;
}
function turnView(t) {
  const pair = node('article', '', 'turn');
  function message(role, label, value) {
    const box = node('section', '', `msg message ${role}`), text = node('p', value, 'message-text');
    box.append(node('h3', label), text); pair.append(box); return {box,text};
  }
  message('user', '你', t.prompt);
  const {box,text} = message('assistant', '模型回复', t.text);
  const note = node('p', '', 'turn-note'); box.append(note);
  t.elements = {text,note}; updateTurn(t); return pair;
}
function updateTurn(t) {
  const {text,note} = t.elements;
  text.textContent = t.text || (t.state === 'pending' ? '等待回复…' : '未收到文本');
  note.textContent = t.state === 'error' ? `${t.error} · 未加入上下文` : t.state === 'stopped' ? '已停止 · 未加入上下文' : '';
  note.dataset.state = t.state; note.hidden = !note.textContent;
}
function summary() {
  const t = current.turns.at(-1);
  $('request-raw').textContent = t?.requests?.length ? t.requests.map((r,i)=>`请求 ${i+1} · POST ${r.url}\n\n${r.body}`).join('\n\n') : '尚未发送请求';
  $('trace').textContent=t?JSON.stringify({discovered:t.discovered,loadedSkill:t.loadedSkill,execution:t.trace},null,2):'尚未发送';
  $('round-status').textContent = t ? states[t.state] : '尚未发送';
  $('round-model').textContent = t?.model || '—'; $('round-count').textContent = t?.count ?? '—';
  $('round-time').textContent = t?.elapsed != null ? `${(t.elapsed / 1000).toFixed(1)} 秒` : '—';
}
function controls() {
  const mine = active?.session === current;
  const url = trustedUrl($('endpoint').value.trim());
  const ready = !!url && !!$('model').value.trim() && !!$('key').value.trim();
  $('one-click-demo').disabled = !!active || !!demoBatch || !ready;
  for (const id of ['endpoint','model','key']) $(id).disabled = !!active;
  const warning = url || !$('endpoint').value ? '' : '地址无效：请使用 HTTPS 或 HTTP 回环地址，不含用户信息、查询参数或片段。';
  $('connection-warning').textContent = warning; $('connection-warning').hidden = !warning;
  $('send').hidden = mine; $('stop').hidden = !mine;
  $('send').disabled = !!active || !$('prompt').value.trim() || !ready;
}
function discover(session) {
  return Object.values(skills).filter(s=>session.enabled.has(s.id)).map(({id,name,version})=>({id,name,version}));
}
function refreshSkills() {
  const found=discover(current);
  if(!found.some(s=>s.id===current.skillId)) current.skillId=null;
  $('skill-switches').replaceChildren(...Object.values(skills).map(s=>{
    const label=node('label',''), cb=node('input',''); cb.type='checkbox'; cb.value=s.id; cb.checked=current.enabled.has(s.id);
    cb.onchange=()=>{if(cb.checked){current.enabled.add(s.id);if(current.route!=='fibonacci')current.skillId=s.id;}else current.enabled.delete(s.id);refreshSkills();};
    label.append(cb,document.createTextNode(' '+s.name));return label;
  }));
  $('discovery').textContent=found.length?`已发现 ${found.length} 项：${found.map(s=>s.name).join('、')}`:'未发现已启用技能';
  $('skill-content').textContent=skills.fibonacci.instructions;
}
function select(session) {
  current = session; panel('chat'); refreshList();
  refreshSkills();
  $('prompt').value = current.draft; $('welcome').hidden = !!current.turns.length;
  $('messages').replaceChildren(...current.turns.map(turnView));
  $('transcript').scrollTop = $('transcript').scrollHeight; summary(); controls();
}
function createSession() {
  const session = {title:`新会话 ${++sequence}`, draft:'', turns:[], enabled:new Set(), skillId:null};
  sessions.unshift(session); select(session);
}
function clearBoundary() {
  $('key').value = '';
  sessions.length = 0; sequence = 0; createSession();
}
function endpointChanged() {
  if ($('endpoint').value !== endpointValue) {
    endpointValue = $('endpoint').value; const priorPanel = document.querySelector('.workspace').dataset.panel;
    clearBoundary(); panel(priorPanel);
  }
  controls();
}
function context(session) {
  return session.turns.filter(t => t.state === 'done').flatMap(t => [
    {role:'user', content:t.prompt}, {role:'assistant', content:t.text},
  ]);
}
async function send() {
  endpointChanged(); controls(); if ($('send').disabled) return;
  const session = current, prompt = $('prompt').value.trim();
  const discovered=discover(session);
  const {messages,loadedSkill}=assembleTurn({catalog:skills,skillId:discovered.some(s=>s.id===session.skillId)?session.skillId:null,baseInstructions:discovered.length?'当前启用的技能目录（目录不代表已加载正文或获得工具权限）：\n'+JSON.stringify(discovered):'',history:context(session),input:prompt});
  const t = {prompt, text:'', state:'pending', count:messages.length, model:$('model').value.trim()};
  const controller = new AbortController(), {signal} = controller;
  Object.assign(t,{messages,discovered,loadedSkill,trace:[],requests:[]});
  active = {session, controller}; session.draft = ''; $('prompt').value = '';
  if (!session.turns.length && !session.demoTitle) session.title = [...prompt.replace(/\s+/g,' ')].slice(0,30).join('');
  session.turns.push(t); refreshList(); $('welcome').hidden = true; $('messages').append(turnView(t));
  summary(); controls(); $('transcript').scrollTop = $('transcript').scrollHeight;
  const started = performance.now();
  function append(text) {
    signal.throwIfAborted(); t.text += text;
    if (session !== current) return;
    const el = $('transcript'), follow = el.scrollHeight - el.clientHeight - el.scrollTop < 64;
    updateTurn(t); if (follow) el.scrollTop = el.scrollHeight;
  }
  try {
    const url = trustedUrl($('endpoint').value.trim()).replace(/\/+$/, '') + '/chat/completions';
    const options={url,key:$('key').value.trim(),model:t.model,messages,signal,onText:append,onRequest:r=>{t.requests.push(r);if(current===session)summary();},onCall:c=>{t.trace.push(c);if(current===session)summary();}};
    if(loadedSkill?.id==='fibonacci'&&session.useTool)await toolTurn({...options,tool:{name:'fibonacci',description:'计算从 0、1 开始的前 count 项。用户没给项数时传空对象，不要猜。',parameters:{type:'object',properties:{count:{type:'integer',description:'用户明确给出的项数，1–100'}},additionalProperties:false}},execute:fibonacci});
    else if(!loadedSkill&&session.route==='fibonacci'&&session.enabled.has('fibonacci'))await toolTurn({...options,tool:{name:'load_skill',description:'调用本会话的斐波那契技能，取得说明后按说明回答。',parameters:{type:'object',properties:{},additionalProperties:false}},execute:()=>{t.loadedSkill={id:'fibonacci',version:skills.fibonacci.version};return skills.fibonacci.instructions;}});
    else await streamChat(options);
    signal.throwIfAborted(); if (!t.text.trim()) throw new Error('端点未返回文本'); t.state = 'done';
  } catch (err) {
    t.state = signal.aborted ? 'stopped' : 'error';
    t.error = err instanceof TypeError ? '连接失败：请检查地址、CORS 或重定向' : err.message;
  } finally {
    t.elapsed = performance.now() - started; active = null;
    if (session === current) { updateTurn(t); summary(); } controls();
  }
}

document.title = template.appName; $('app-name').textContent = template.appName;
$('one-click-demo').onclick = async () => {
  if ($('one-click-demo').disabled) return;
  demoBatch={cancelled:false};
  try {
    const queue=template.examples.map(ex=>{
      createSession();prepare(ex);current.demoTitle=true;
      current.title=`【一键演示】${ex.label}`;current.draft=ex.prompt;return current;
    });
    for(const session of queue){if(demoBatch.cancelled) break;select(session);await send();}
  } finally {demoBatch=null;controls();}
};
$('welcome-title').textContent = template.welcomeTitle; $('welcome-description').textContent = template.welcomeDescription;
function prepare(ex){current.enabled.clear();current.route=ex.discoverId;current.useTool=!!ex.useTool;current.skillId=ex.skillId||null;if(ex.skillId||ex.discoverId)current.enabled.add(ex.skillId||ex.discoverId);refreshSkills();}
for (const ex of template.examples) {
  const b = node('button', ex.label, 'button'); b.type = 'button';
  b.onclick = () => { prepare(ex);current.draft = ex.prompt; $('prompt').value = ex.prompt; controls(); $('prompt').focus(); };
  $('examples').append(b);
}
document.querySelectorAll('.mobile-nav button').forEach(b => b.onclick = () => panel(b.dataset.panel));
$('new-session').onclick = createSession; $('composer').onsubmit = e => { e.preventDefault(); void send(); };
$('prompt').oninput = () => { current.draft = $('prompt').value; controls(); };
$('prompt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!e.repeat) void send(); } };
$('stop').onclick = () => {if(demoBatch)demoBatch.cancelled=true;active?.controller.abort();};
$('endpoint').oninput = endpointChanged; $('endpoint').onchange = endpointChanged;
$('model').oninput = controls; $('key').oninput = controls;
// A restored back/forward-cache page must not revive an earlier credential or conversation.
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
endpointValue = $('endpoint').value; $('key').value = ''; createSession();
