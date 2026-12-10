// 浏览器宿主的固定只读工具及计数脚本，不解释用户代码。
export const pageRows=[{title:'提交初稿',status:'完成'},{title:'安排评审',status:'待办'},{title:'核对发布清单',status:'待办'}];
export function localRun(id,input,checked,allowScript,allowTool) {
  const trace=[];
  if(!id)return {text:'普通对话未加载日报技能。请在右栏选择一种技能，对照同一输入的处理结果。',trace};
  let rows=[];
  if(input.includes('勾选')) {
    if(id!=='daily-script-tool'||!allowTool) return {text:'尚未读取页面。请粘贴记录，或选择第三档并启用只读工具。',trace};
    rows=checked.map(i=>pageRows[i]); trace.push(`readSelection({}) → ${JSON.stringify({rows})}`);
  } else rows=input.split(/\n/).filter(x=>x.trim()).map(line=>{const m=line.match(/^\s*(完成|已完成|待办|待跟进|进行中)[：:]\s*(.+)$/);return m?{status:m[1],title:m[2]}:{status:'待确认',title:line.trim()};});
  if(!rows.length)return {text:'当前没有勾选工作项。',trace};
  const bucket=r=>['完成','已完成'].includes(r.status)?'已完成':['待办','待跟进','进行中'].includes(r.status)?'待跟进':'待确认';
  let text=['已完成','待跟进','待确认'].map(k=>`${k}：${rows.filter(r=>bucket(r)===k).map(r=>r.title).join('、')||'无'}`).join('\n');
  if(id!=='daily-chat') {
    if(allowScript){const counts={total:rows.length,done:0,pending:0,unknown:0};for(const r of rows)counts[{'已完成':'done','待跟进':'pending','待确认':'unknown'}[bucket(r)]]++;trace.push(`浏览器固定统计脚本 → ${JSON.stringify(counts)}`);text+=`\n\n已统计 ${counts.total} 项（完成 ${counts.done}，待跟进 ${counts.pending}，待确认 ${counts.unknown}）。`;}
    else text+='\n\n统计脚本未执行。';
  }
  return {text,trace};
}
