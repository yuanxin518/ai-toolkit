import { CapabilityError } from './browser-capability.mjs';

export const DEEPSEEK_DEFAULT_ENDPOINT = 'https://api.deepseek.com';
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-flash';
const MAX_MODEL_REQUESTS = 8;
const MAX_TOOL_CALLS = 18;

export function chatCompletionsUrl(endpoint) {
  let url;
  try { url = new URL(String(endpoint || '').trim()); }
  catch { throw new Error('DeepSeek Base URL 格式不正确。'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('DeepSeek Base URL 必须使用 HTTPS。');
  if (url.protocol === 'http:' && !['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) throw new Error('只允许 HTTPS；本机回环地址可用于测试。');
  if (url.username || url.password) throw new Error('Base URL 不能包含用户名或密码。');
  if (url.search || url.hash) throw new Error('Base URL 不能包含查询参数或片段。');
  let pathname = url.pathname.replace(/\/+$/, '');
  if (!pathname.endsWith('/chat/completions')) pathname += '/chat/completions';
  url.pathname = pathname;
  return url.href;
}

export function deepSeekTools() {
  return [
    {
      type: 'function',
      function: {
        name: 'browser_open',
        description: '在独立真实 Chrome 中打开本地测试台，返回 pageId。用户说测试台或测试页时使用系统提供的本地地址。',
        parameters: { type: 'object', properties: { url: { type: 'string', description: '本地测试台的完整 HTTP 地址' } }, required: ['url'], additionalProperties: false },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_observe',
        description: '重新观察指定标签页，返回可见元素的角色 role、名称 name、状态和短期引用 ref。操作前先观察。',
        parameters: { type: 'object', properties: { pageId: { type: 'string', description: 'browser_open 返回的 pageId' } }, required: ['pageId'], additionalProperties: false },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_fill',
        description: '向指定标签页中角色为 textbox、名称精确匹配的唯一可见可编辑元素填写文本。成功只表示已派发。',
        parameters: {
          type: 'object',
          properties: {
            pageId: { type: 'string' }, role: { type: 'string', description: '通常是 textbox' },
            name: { type: 'string', description: '观察结果中元素的精确名称，例如 预览文本' }, value: { type: 'string', description: '要填写的文本' },
          },
          required: ['pageId', 'role', 'name', 'value'], additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_click',
        description: '点击指定标签页中角色为 button 或 link、名称精确匹配且唯一的可见可操作元素。成功只表示已派发，随后必须核验结果。',
        parameters: {
          type: 'object',
          properties: { pageId: { type: 'string' }, role: { type: 'string', description: '通常是 button' }, name: { type: 'string', description: '观察结果中元素的精确名称，例如 生成预览' } },
          required: ['pageId', 'role', 'name'], additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_read',
        description: '读取指定标签页中某个可见元素的当前文本或输入值。',
        parameters: {
          type: 'object',
          properties: { pageId: { type: 'string' }, role: { type: 'string' }, name: { type: 'string' } },
          required: ['pageId', 'role', 'name'], additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_verify',
        description: '轮询重新读取页面元素，确认其文本是否与预期完全一致。返回 verified、actual、expected；verified=false 时必须如实报告。',
        parameters: {
          type: 'object',
          properties: {
            pageId: { type: 'string' }, role: { type: 'string' }, name: { type: 'string' },
            expected: { type: 'string', description: '预期文本' }, timeoutMs: { type: 'integer', minimum: 100, maximum: 5000, description: '等待毫秒数，默认 1200' },
          },
          required: ['pageId', 'role', 'name', 'expected'], additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'browser_close',
        description: '关闭本次任务中指定的标签页。',
        parameters: { type: 'object', properties: { pageId: { type: 'string' } }, required: ['pageId'], additionalProperties: false },
      },
    },
  ];
}

export function buildSystemPrompt(baseUrl) {
  const labUrl = new URL('/lab.html?scenario=happy', baseUrl).href;
  return [
    '你是运行在「浏览器操控能力」试作 Demo 中的 AI Agent，通过工具操控一台真实的独立 Chrome。用户不会替你执行操作。',
    `本地测试台地址：${labUrl}。用户说测试台、测试页或打开测试台时，调用 browser_open 打开这个地址。`,
    '工作规则：',
    '1. 必须真实调用工具，不能假装已经打开、填写、点击或看到结果。先 browser_open，再 browser_observe。',
    '2. 只依据 browser_observe 返回的角色 role 和名称 name 选择目标；名称必须精确匹配。输入框角色是 textbox，按钮是 button，结果显示区通常是 status。',
    '3. 用户要求填写的文字必须原样填写。browser_fill 或 browser_click 返回 dispatched 只表示动作已发出，必须用 browser_verify 或 browser_read 重新读取页面确认结果。',
    '4. 若匹配不唯一、元素不可操作或核验失败，不要猜测或重复有副作用的点击；如实向用户说明实际状态。',
    '5. 仅可打开本 Demo 的本地测试台。不要访问其他网站，不要尝试绕过权限或读取凭据。',
    '6. 完成后用简洁中文说明你实际调用了哪些操作，以及页面重新读取到的结果。',
  ].join('\n');
}

function toolLabel(name, result) {
  if (name === 'browser_open') return '页面已打开';
  if (name === 'browser_observe') return '已观察页面元素';
  if (name === 'browser_fill') return '输入框已填写';
  if (name === 'browser_click') return '元素已点击';
  if (name === 'browser_read') return '已读取元素文本';
  if (name === 'browser_verify') return result?.verified ? '核验一致' : '核验未通过';
  if (name === 'browser_close') return '标签页已关闭';
  return '执行完成';
}

async function requestDeepSeek({ url, apiKey, model, messages, tools }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  let response;
  try {
    response = await fetch(url, {
      method: 'POST', signal: controller.signal, redirect: 'error', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, stream: false, messages, tools, tool_choice: 'auto' }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('DeepSeek 请求超时（60 秒）。');
    throw new Error(`无法连接 DeepSeek：${error.message}`);
  } finally { clearTimeout(timer); }
  const raw = await response.text();
  if (!response.ok) {
    let detail = '';
    try { const parsed = JSON.parse(raw); detail = parsed.error?.message || parsed.message || ''; } catch { detail = raw.slice(0, 180); }
    throw new Error(`DeepSeek 返回 HTTP ${response.status}${detail ? `：${detail}` : ''}`);
  }
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('DeepSeek 返回了无法解析的响应。'); }
  const message = data.choices?.[0]?.message;
  if (!message) throw new Error('DeepSeek 响应缺少 choices[0].message。');
  return { message, usage: data.usage || {} };
}

/**
 * 真实 DeepSeek 工具调用闭环：模型决定动作，宿主执行真实 Chrome，工具结果再回传模型。
 * API Key 仅存在于本次函数调用的内存中，不写日志、不写入返回值。
 */
export async function runDeepSeekTask({ capability, baseUrl, endpoint, model, apiKey, prompt, onEvent = () => {}, maxModelRequests = MAX_MODEL_REQUESTS }) {
  const started = performance.now();
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('请填写 DeepSeek API Key。');
  if (typeof model !== 'string' || !model.trim()) throw new Error('请填写 Model ID。');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('请输入要让 DeepSeek 完成的浏览器任务。');
  if (prompt.length > 8000) throw new Error('任务描述过长，请控制在 8000 个字符以内。');
  const url = chatCompletionsUrl(endpoint);
  const selectedModel = model.trim();
  const key = apiKey.trim();
  const labOrigin = new URL(baseUrl).origin;
  const tools = deepSeekTools();
  const messages = [
    { role: 'system', content: buildSystemPrompt(baseUrl) },
    { role: 'user', content: prompt.trim() },
  ];
  const opened = new Set();
  const trace = [];
  let finalFrame = null;
  let totalToolCalls = 0;
  let modelRequests = 0;
  const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const emit = event => { try { onEvent(event); } catch { /* 观看事件失败不影响执行。 */ } };

  async function executeTool(name, args) {
    try {
      if (name === 'browser_open') {
        let target;
        try { target = new URL(args.url); } catch { throw new CapabilityError('URL_NOT_ALLOWED', '请提供完整的本地测试台地址。'); }
        if (target.origin !== labOrigin || target.pathname !== '/lab.html') throw new CapabilityError('URL_NOT_ALLOWED', '本试作只允许打开本地测试台 /lab.html。');
        const tab = await capability.openTab(target.href);
        opened.add(tab.pageId);
        return { ok: true, ...tab };
      }
      if (name === 'browser_observe') return { ok: true, ...(await capability.observe(args.pageId)) };
      if (name === 'browser_fill') return await capability.fill(args.pageId, { role: args.role, name: args.name }, args.value);
      if (name === 'browser_click') return await capability.click(args.pageId, { role: args.role, name: args.name });
      if (name === 'browser_read') return { ok: true, ...(await capability.read(args.pageId, { role: args.role, name: args.name })) };
      if (name === 'browser_verify') {
        const timeoutMs = Number.isInteger(args.timeoutMs) ? Math.min(5000, Math.max(100, args.timeoutMs)) : 1200;
        const result = await capability.verifyText(args.pageId, { role: args.role, name: args.name }, args.expected, { timeoutMs });
        return { ok: result.verified, ...result };
      }
      if (name === 'browser_close') {
        await capability.closeTab(args.pageId);
        opened.delete(args.pageId);
        return { ok: true, closed: args.pageId };
      }
      return { ok: false, error: { code: 'UNKNOWN_TOOL', message: `没有名为 ${name} 的工具。` } };
    } catch (error) {
      if (error instanceof CapabilityError) return { ok: false, error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } };
      return { ok: false, error: { code: 'TOOL_FAILED', message: error.message } };
    }
  }

  emit({ type: 'ai-start', prompt: prompt.trim(), model: selectedModel });
  try {
    let answer = '';
    for (let round = 1; round <= maxModelRequests; round++) {
      modelRequests += 1;
      const { message: assistant, usage: turnUsage } = await requestDeepSeek({ url, apiKey: key, model: selectedModel, messages, tools });
      for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) usage[key] += Number(turnUsage[key]) || 0;
      const toolCalls = Array.isArray(assistant.tool_calls) ? assistant.tool_calls : [];
      if (toolCalls.length) {
        const stored = { role: 'assistant', content: assistant.content ?? null, tool_calls: toolCalls };
        if (assistant.reasoning_content != null) stored.reasoning_content = assistant.reasoning_content;
        messages.push(stored);
        emit({ type: 'ai-assistant', round, content: assistant.content || '', toolCalls: toolCalls.map(call => ({ id: call.id, name: call.function?.name, arguments: call.function?.arguments })) });
        for (const call of toolCalls) {
          totalToolCalls += 1;
          if (totalToolCalls > MAX_TOOL_CALLS) throw new Error(`工具调用超过 ${MAX_TOOL_CALLS} 次上限，任务已停止。`);
          const callId = call.id || `call_${round}_${totalToolCalls}`;
          const name = call.function?.name || '';
          let args = {};
          let parseError = null;
          try { args = JSON.parse(call.function?.arguments || '{}'); if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('not object'); }
          catch { parseError = '工具参数不是合法的 JSON 对象。'; args = {}; }
          emit({ type: 'ai-tool-start', callId, name, arguments: parseError ? call.function?.arguments || '' : args });
          const toolStarted = performance.now();
          const result = parseError ? { ok: false, error: { code: 'INVALID_ARGUMENT', message: parseError } } : await executeTool(name, args);
          const durationMs = Math.round(performance.now() - toolStarted);
          const ok = result.ok !== false && !result.error;
          trace.push({ name, arguments: args, ok, result, durationMs });
          emit({ type: 'ai-tool-result', callId, name, ok, result, durationMs });
          const framePageId = (name === 'browser_open' && result.ok && result.pageId) || (args.pageId && opened.has(args.pageId) ? args.pageId : [...opened].at(-1));
          if (framePageId && name !== 'browser_close') {
            try {
              const buffer = await capability.screenshot(framePageId);
              finalFrame = { label: `DeepSeek · ${name} 后：${toolLabel(name, result)}`, dataUrl: `data:image/png;base64,${buffer.toString('base64')}` };
              emit({ type: 'ai-frame', callId, name, label: finalFrame.label, dataUrl: finalFrame.dataUrl });
            } catch { /* 截图失败不改变工具结果。 */ }
          }
          messages.push({ role: 'tool', tool_call_id: callId, content: JSON.stringify(result) });
        }
        continue;
      }
      answer = typeof assistant.content === 'string' ? assistant.content.trim() : '';
      if (!answer) throw new Error('DeepSeek 未返回最终答复文本。');
      emit({ type: 'ai-assistant', round, content: answer, toolCalls: [] });
      break;
    }
    if (!answer) throw new Error(`DeepSeek 在 ${maxModelRequests} 轮模型请求内未完成最终答复，任务已停止。`);
    return { ok: true, answer, model: selectedModel, usage, modelRequests, tools: trace, finalFrame, browser: capability.info, durationMs: Math.round(performance.now() - started) };
  } finally {
    for (const pageId of [...opened]) { try { await capability.closeTab(pageId); } catch { /* 清理失败不覆盖原始结果。 */ } }
  }
}
