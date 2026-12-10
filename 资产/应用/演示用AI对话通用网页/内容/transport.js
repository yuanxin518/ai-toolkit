// Only a confirmed full endpoint receives credentials. No proxy, cookies or retries.
function trustedUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const loopback = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
  if (url.username || url.password || raw.includes('?') || raw.includes('#')) return null;
  return url.href;
}

async function streamChat({ url, model, key, messages, signal, onText, onRequest }) {
  const body = JSON.stringify({ model, stream: true, messages });
  onRequest?.({url, body});
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
    referrerPolicy: 'no-referrer', signal,
    headers: { 'Content-Type': 'application/json', ...(key ? {Authorization: `Bearer ${key}`} : {}) },
    body,
  });
  if (!response.ok) throw new Error(`端点返回 HTTP ${response.status}`);
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream') || !response.body) {
    throw new Error('端点未返回 SSE 流');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', data = [], finished = false;
  function event() {
    if (!data.length) return false;
    const payload = data.join('\n'); data = [];
    if (payload.trim() === '[DONE]') return true;
    let frame;
    try { frame = JSON.parse(payload); } catch { throw new Error('无法解析 SSE 数据'); }
    if (!frame || frame.error || !Array.isArray(frame.choices)) throw new Error('端点返回无效的流事件');
    const choice = frame.choices[0];
    if (typeof choice?.delta?.content === 'string') onText(choice.delta.content);
    if (choice?.finish_reason === 'stop' || choice?.finish_reason === 'length') finished = true;
    else if (choice?.finish_reason != null) throw new Error('端点未完成文本回复');
    return false;
  }
  try {
    for (;;) {
      const {value, done} = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let end;
      while ((end = buffer.search(/[\r\n]/)) !== -1) {
        if (!done && buffer[end] === '\r' && end === buffer.length - 1) break;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (buffer.slice(end, end + 2) === '\r\n' ? 2 : 1));
        if (line === '' && event()) return;
        if (line === 'data' || line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (done) {
        if (!buffer && !data.length && finished) return;
        throw new Error('回复流意外中断');
      }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
