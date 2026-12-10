// Only a confirmed full endpoint receives credentials. No proxy, cookies or retries.
export function trustedUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  const loopback = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
  if (url.username || url.password || raw.includes('?') || raw.includes('#')) return null;
  return url.href;
}

export function fibonacci(args) {
  const n=args?.count;
  if(n===undefined) return '请输入要计算的项数（1 到 100 的整数）。';
  if(!Number.isInteger(n)||n<1||n>100) return '项数超出范围或不是整数。本工具只接受 1 到 100 的整数，请重新输入项数。';
  let a=0n,b=1n;const terms=[];
  for(let i=0;i<n;i++){terms.push(String(a));[a,b]=[b,a+b];}
  return `前 ${n} 项：${terms.join('、')}`;
}

// 两步协议：模型要求调用 → 宿主只执行注册函数 → 模型解释真实工具文本。
export async function toolTurn({url,model,key,messages,signal,onRequest,onText,tool,execute,onCall}) {
  async function request(payload){
    const body=JSON.stringify({model,stream:false,...payload});onRequest({url,body});
    const res=await fetch(url,{method:'POST',signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},body});
    if(!res.ok)throw Error(`端点返回 HTTP ${res.status}`);return (await res.json()).choices?.[0]?.message;
  }
  const assistant=await request({messages,tools:[{type:'function',function:tool}]});
  const calls=assistant?.tool_calls;
  if(!calls?.length && tool.name==='fibonacci' && typeof assistant?.content==='string' && assistant.content.trim()) {
    onCall({name:tool.name,status:'未调用工具',reason:'模型直接返回文本'});
    onText(assistant.content);return;
  }
  if(calls?.length!==1||!calls[0].id||calls[0].function?.name!==tool.name)throw Error('模型未按场景调用指定函数；没有执行工具。');
  const c=calls[0],args=JSON.parse(c.function.arguments),text=execute(args);onCall({name:tool.name,arguments:args,result:text});
  const reply=await request({messages:[...messages,{role:'assistant',content:assistant.content??null,...(assistant.reasoning_content!=null?{reasoning_content:assistant.reasoning_content}:{}),tool_calls:calls},{role:'tool',tool_call_id:c.id,content:text}]});
  if(typeof reply?.content!=='string'||!reply.content.trim())throw Error('模型未解释工具返回文本');onText(reply.content);
}

export async function streamChat({ url, model, key, messages, signal, onText, onRequest }) {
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
