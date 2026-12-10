import { template } from './template.js';
import { skills } from './skills.mjs';
import { assembleTurn } from './inject.mjs';
import { localRun, pageRows } from './work-items.js';
import { streamChat, trustedUrl } from './transport.js';

const $ = id => document.getElementById(id);
const node = (tag, text, cls) => { const el = document.createElement(tag); if (cls) el.className = cls; el.textContent = text; return el; };
const sessions = [], states = { pending:'生成中', done:'已完成', stopped:'已停止', error:'失败' };
let current, active = null, sequence = 0, endpointValue = '', accepted = null;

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
    const box = node('section', '', `message ${role}`), text = node('p', value, 'message-text');
    box.append(node('h3', label), text); pair.append(box); return {box,text};
  }
  message('user', '你', t.prompt);
  const {box,text} = message('assistant', t.demo ? '本地模拟' : '模型回复', t.text);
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
  $('trace').textContent=t?JSON.stringify({loadedSkill:t.loadedSkill,messages:t.messages,execution:t.trace},null,2):'尚未发送';
  $('round-status').textContent = t ? states[t.state] : '尚未发送';
  $('round-model').textContent = t?.model || '—'; $('round-count').textContent = t?.count ?? '—';
  $('round-time').textContent = t?.elapsed != null ? `${(t.elapsed / 1000).toFixed(1)} 秒` : '—';
}
function controls() {
  const mine = active?.session === current, demo = $('mode').value === 'demo';
  $('mode-label').textContent = demo ? '本地模拟' : '自有模型';
  $('endpoint-settings').hidden = demo; $('local-info').hidden = !demo;
  const url = trustedUrl($('endpoint').value.trim());
  $('trust').disabled = !url || !!active; $('key').disabled = !accepted || !!active;
  for (const id of ['endpoint','model','mode']) $(id).disabled = !!active;
  const warning = url || !$('endpoint').value ? '' : '地址无效：请使用 HTTPS 或 HTTP 回环地址，不含用户信息、查询参数或片段。';
  $('connection-warning').textContent = warning; $('connection-warning').hidden = !warning;
  $('send').hidden = mine; $('stop').hidden = !mine;
  $('send').disabled = !!active || !$('prompt').value.trim() || (!demo && (!accepted || accepted !== url || !$('model').value.trim()));
}
function select(session) {
  current = session; panel('chat'); refreshList();
  $('skill').value=current.skillId||'';
  $('prompt').value = current.draft; $('welcome').hidden = !!current.turns.length;
  $('messages').replaceChildren(...current.turns.map(turnView));
  $('transcript').scrollTop = $('transcript').scrollHeight; summary(); controls();
}
function createSession() {
  const session = {title:`新会话 ${++sequence}`, draft:'', turns:[]};
  sessions.unshift(session); select(session);
}
function clearBoundary() {
  $('key').value = ''; $('trust').checked = false; accepted = null;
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
  const session = current, prompt = $('prompt').value.trim(), demo = $('mode').value === 'demo';
  const {messages,loadedSkill}=assembleTurn({catalog:skills,skillId:session.skillId||null,history:context(session),input:prompt});
  const t = {prompt, demo, text:'', state:'pending', count:messages.length, model:demo ? '本地预设' : $('model').value.trim()};
  const controller = new AbortController(), {signal} = controller;
  Object.assign(t,{messages,loadedSkill,trace:[]});
  active = {session, controller}; session.draft = ''; $('prompt').value = '';
  if (!session.turns.length) session.title = [...prompt.replace(/\s+/g,' ')].slice(0,30).join('');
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
    if (demo) {
      const run=localRun(loadedSkill?.id,prompt,[...$('work-items').querySelectorAll('input:checked')].map(x=>Number(x.value)),$('permit-script').checked,$('permit-tool').checked);
      t.trace=run.trace; summary(); const reply=run.text;
      const chars = [...reply];
      for (let i = 0; i < chars.length; i += 5) { await new Promise(resolve => setTimeout(resolve, 32)); append(chars.slice(i, i+5).join('')); }
    } else {
      await streamChat({url:accepted, key:$('key').value.trim(), model:t.model, messages, signal, onText:append});
    }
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
for(const s of Object.values(skills)){const o=node('option',s.name);o.value=s.id;$('skill').append(o);}
$('skill').onchange=()=>{current.skillId=$('skill').value||null};
pageRows.forEach((r,i)=>{const label=node('label',''),cb=node('input','');cb.type='checkbox';cb.value=i;cb.checked=i<2;label.append(cb,document.createTextNode(` ${r.title} · ${r.status}`));$('work-items').append(label);});
$('welcome-title').textContent = template.welcomeTitle; $('welcome-description').textContent = template.welcomeDescription;
for (const ex of template.examples) {
  const b = node('button', ex.label, 'button'); b.type = 'button';
  b.onclick = () => { current.draft = ex.prompt; $('prompt').value = ex.prompt; controls(); $('prompt').focus(); };
  $('examples').append(b);
}
document.querySelectorAll('.mobile-nav button').forEach(b => b.onclick = () => panel(b.dataset.panel));
$('new-session').onclick = createSession; $('composer').onsubmit = e => { e.preventDefault(); void send(); };
$('prompt').oninput = () => { current.draft = $('prompt').value; controls(); };
$('prompt').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!e.repeat) void send(); } };
$('stop').onclick = () => active?.controller.abort();
$('mode').onchange = () => { const pane = document.querySelector('.workspace').dataset.panel; clearBoundary(); panel(pane); };
$('endpoint').oninput = endpointChanged; $('endpoint').onchange = endpointChanged;
$('trust').onchange = () => { accepted = $('trust').checked ? trustedUrl($('endpoint').value.trim()) : null; if (!accepted) $('key').value = ''; controls(); };
$('model').oninput = controls;
// A restored back/forward-cache page must not revive an earlier credential or conversation.
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
$('mode').value = 'demo'; $('key').value = ''; $('trust').checked = false; createSession();
