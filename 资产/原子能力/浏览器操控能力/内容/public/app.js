const $ = id => document.getElementById(id);
const state = { aiBusy: false, eventSource: null, ai: { status: 'idle', steps: [], frame: null } };
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
const AI_EXAMPLE = '打开本地测试台，在“预览文本”输入框里填写“DeepSeek 操控成功”，点击“生成预览”，确认右侧结果区显示一致后告诉我。';

function updateAiControls() {
  const ready = !!$('ai-endpoint').value.trim() && !!$('ai-model').value.trim() && !!$('ai-key').value.trim() && !!$('ai-prompt').value.trim();
  $('ai-send').disabled = state.aiBusy || !ready;
  for (const id of ['ai-endpoint', 'ai-model', 'ai-key', 'ai-prompt', 'ai-example']) $(id).disabled = state.aiBusy;
}
function showAiPanel(which) {
  $('ai-idle').hidden = which !== 'idle';
  $('ai-live').hidden = which !== 'live';
  $('ai-result').hidden = which !== 'result';
}
function renderAiIdle(error = null) {
  showAiPanel('idle');
  $('ai-idle').querySelector('.ai-orb').textContent = error ? '!' : 'AI';
  $('ai-idle').querySelector('h3').textContent = error ? 'DeepSeek 调用失败' : 'DeepSeek 还没开始工作';
  $('ai-idle').querySelector('p').textContent = error || '在左侧填写 API Key，然后发送任务。这里会实时显示模型决定调用的工具、真实 Chrome 画面和最终回复。';
  $('ai-idle').querySelector('.idle-tags').hidden = !!error;
}
function argsSummary(args) {
  const text = typeof args === 'string' ? args : JSON.stringify(args);
  return text.length > 88 ? `${text.slice(0, 88)}…` : text;
}
function renderAiLive() {
  const ai = state.ai;
  showAiPanel('live');
  $('ai-live-title').textContent = `DeepSeek${ai.model ? `（${ai.model}）` : ''} 正在操控 Chrome`;
  const hasFrame = !!ai.frame;
  $('ai-live-image').hidden = !hasFrame;
  $('ai-live-placeholder').hidden = hasFrame;
  if (hasFrame) { $('ai-live-image').src = ai.frame.dataUrl; $('ai-live-caption').textContent = ai.frame.label; }
  else { $('ai-live-caption').textContent = ai.steps?.length ? '等待下一次真实 Chrome 画面…' : '等待 DeepSeek 第一次调用…'; }
  $('ai-live-placeholder-text').textContent = ai.steps?.length ? '等待 DeepSeek 的下一步决定或下一次画面…' : 'DeepSeek 正在思考并准备调用工具…';
  $('ai-live-steps').innerHTML = (ai.steps || []).map(step => {
    if (step.kind === 'model') return `<li class="model"><span class="live-dot"></span><b>AI</b><span>${esc(step.text)}</span><span class="live-state-label model-label">DeepSeek 决策</span></li>`;
    const cls = step.status === 'pending' ? 'pending' : step.status === 'done' ? '' : 'bad';
    const label = step.status === 'pending' ? '执行中…' : step.status === 'done' ? '已返回模型' : '失败 / 拒绝';
    return `<li class="${cls}"><span class="live-dot"></span><b>工具</b><span>${esc(step.name)} · ${esc(argsSummary(step.arguments))}</span><span class="live-state-label">${label}</span></li>`;
  }).join('');
}
function renderAiResult(report) {
  showAiPanel('result');
  $('ai-answer').textContent = report.answer;
  $('ai-duration').textContent = `${report.durationMs} ms`;
  $('ai-gallery').innerHTML = report.finalFrame ? `<figure><img src="${report.finalFrame.dataUrl}" alt="${esc(report.finalFrame.label)}"><figcaption>${esc(report.finalFrame.label)} · DeepSeek 调用工具后的真实 Chrome 截图</figcaption></figure>` : '';
  $('ai-tool-count').textContent = `${report.tools.length} 次工具调用 · ${report.modelRequests} 轮模型请求`;
  $('ai-trace').innerHTML = report.tools.map((tool, index) => {
    const ok = tool.result?.ok !== false && !tool.result?.error;
    const verifiedFalse = tool.name === 'browser_verify' && tool.result?.verified === false;
    const cls = ok ? 'verified' : verifiedFalse ? 'unverified' : 'rejected';
    const label = ok ? '已返回模型' : verifiedFalse ? '核验未通过' : '失败 / 拒绝';
    const summary = JSON.stringify(tool.result);
    return `<li class="${cls}"><div class="trace-top"><span class="trace-index">${String(index + 1).padStart(2, '0')}</span><span class="trace-title">${esc(tool.name)}</span><span class="trace-status">${label}</span><span class="trace-time">${tool.durationMs}ms</span></div><p class="trace-detail">实参：${esc(argsSummary(tool.arguments))}<br>结果：${esc(summary.length > 240 ? `${summary.slice(0, 240)}…` : summary)}</p><details><summary>完整实参与工具回执</summary><pre>${esc(JSON.stringify({ arguments: tool.arguments, result: tool.result, durationMs: tool.durationMs }, null, 2))}</pre></details></li>`;
  }).join('');
  $('ai-meta').innerHTML = `<div class="meta-row"><span>模型</span><strong>${esc(report.model)}</strong></div><div class="meta-row"><span>模型请求</span><strong>${report.modelRequests} 轮</strong></div><div class="meta-row"><span>Token</span><strong>${report.usage.total_tokens}（输入 ${report.usage.prompt_tokens} / 输出 ${report.usage.completion_tokens}）</strong></div><div class="meta-row"><span>工具调用</span><strong>${report.tools.length} 次，由 DeepSeek 自主选择</strong></div><div class="meta-row"><span>闭环</span><strong>DeepSeek → 本地宿主 → 真实 Chrome → 工具回执 → DeepSeek</strong></div>`;
  const browser = report.browser || {};
  $('ai-browser-meta').innerHTML = `<dt>Chrome</dt><dd>${esc(browser.browserVersion || '未记录')}</dd><dt>引擎</dt><dd>${esc(browser.engine || 'Playwright')}</dd><dt>协议</dt><dd>${esc(browser.protocol || 'CDP')}</dd><dt>配置</dt><dd>${browser.isolatedProfile ? '独立临时目录，任务后清理' : '未记录'}</dd>`;
  if (browser.browserVersion) $('engine-status').textContent = `Chrome ${browser.browserVersion} · DeepSeek 自主决策`;
}
function renderAi() {
  if (state.ai.status === 'running') renderAiLive();
  else if (state.ai.status === 'done') renderAiResult(state.ai.report);
  else if (state.ai.status === 'error') renderAiIdle(state.ai.error);
  else renderAiIdle();
}
function handleAiEvent(event) {
  if (event.type === 'ai-start') {
    state.ai = { status: 'running', prompt: event.prompt, model: event.model, steps: [], frame: null };
    renderAi();
  } else if (event.type === 'ai-assistant' && state.ai.status === 'running') {
    if (event.toolCalls?.length) {
      state.ai.steps.push({ kind: 'model', text: `第 ${event.round} 轮：DeepSeek 决定调用 ${event.toolCalls.map(call => call.name).join('、')}` });
      renderAiLive();
    }
  } else if (event.type === 'ai-tool-start' && state.ai.status === 'running') {
    state.ai.steps.push({ kind: 'tool', callId: event.callId, name: event.name, arguments: event.arguments, status: 'pending' });
    renderAiLive();
  } else if (event.type === 'ai-tool-result' && state.ai.status === 'running') {
    const step = state.ai.steps.find(item => item.kind === 'tool' && item.callId === event.callId);
    if (step) { step.status = event.ok ? 'done' : 'bad'; step.result = event.result; step.durationMs = event.durationMs; }
    renderAiLive();
  } else if (event.type === 'ai-frame' && state.ai.status === 'running') {
    state.ai.frame = { label: event.label, dataUrl: event.dataUrl };
    renderAiLive();
  }
}
function connectEvents() {
  state.eventSource = new EventSource('/api/events');
  state.eventSource.onmessage = event => { try { handleAiEvent(JSON.parse(event.data)); } catch { /* 忽略心跳或诊断事件。 */ } };
  return new Promise(resolve => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(); } };
    state.eventSource.onopen = finish;
    setTimeout(finish, 600);
  });
}
async function runAI() {
  if (state.aiBusy) return;
  const endpoint = $('ai-endpoint').value.trim(), model = $('ai-model').value.trim(), apiKey = $('ai-key').value.trim(), prompt = $('ai-prompt').value.trim();
  if (!endpoint || !model || !apiKey || !prompt) return;
  state.aiBusy = true; updateAiControls();
  state.ai = { status: 'running', prompt, model, steps: [], frame: null };
  renderAi();
  try {
    const response = await fetch('/api/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint, model, apiKey, prompt }) });
    const report = await response.json();
    if (!response.ok) throw new Error(report.error || `HTTP ${response.status}`);
    state.ai = { status: 'done', report, prompt, model };
    renderAiResult(report);
  } catch (error) {
    state.ai = { status: 'error', error: error.message, prompt, model };
    renderAiIdle(error.message);
  } finally { state.aiBusy = false; updateAiControls(); }
}

async function init() {
  $('ai-send').onclick = runAI;
  $('ai-example').onclick = () => { $('ai-prompt').value = AI_EXAMPLE; updateAiControls(); };
  for (const id of ['ai-endpoint', 'ai-model', 'ai-key', 'ai-prompt']) $(id).addEventListener('input', updateAiControls);
  try {
    await connectEvents();
    const info = await fetch('/api/info').then(response => response.json());
    if (info.ai) { if (!$('ai-endpoint').value) $('ai-endpoint').value = info.ai.endpoint; if (!$('ai-model').value) $('ai-model').value = info.ai.model; }
    renderAiIdle(); updateAiControls();
  } catch (error) {
    renderAiIdle(`无法连接本地试作服务：${error.message}`);
  }
}
init();
