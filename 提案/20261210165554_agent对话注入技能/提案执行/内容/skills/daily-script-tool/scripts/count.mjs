let raw=''; process.stdin.setEncoding('utf8');
try {
  for await (const chunk of process.stdin) raw+=chunk;
  const {rows}=JSON.parse(raw);
  if(!Array.isArray(rows)) throw Error('rows 必须是数组');
  const totals={total:rows.length,done:0,pending:0,unknown:0};
  for(const [i,row] of rows.entries()) {
    if(typeof row?.title!=='string'||!row.title.trim()||typeof row.status!=='string'||!row.status.trim()) throw Error(`rows[${i}] 缺少有效 title 或 status`);
    const s=row.status.trim(); totals[['完成','已完成'].includes(s)?'done':['待办','进行中','待跟进'].includes(s)?'pending':'unknown']++;
  }
  console.log(JSON.stringify(totals));
} catch(e) {console.error(e.message);process.exitCode=1;}
