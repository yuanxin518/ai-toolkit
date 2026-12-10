const React=window.React;
const {Checkbox,Button,Tag,Switch}=window.antd;

// One entry = one SDK tool + one demo card. Controls are optional.
export const demos=[
 {name:'readSelection',title:'读取勾选项',kind:'页面状态',description:'只读：返回当前页面被勾选的工作项编号、标题和状态。',
  prompt:'请调用 readSelection 读取我当前选中的工作项，并告诉我其中哪些是待办。',
  matchesReadRequest:text=>/(?:读取|识别|查看|看看|列出|获取|检查|告诉我|查询).{0,18}(?:勾选|选中)|(?:我|当前|现在).{0,8}(?:勾选|选中|选了).{0,12}(?:哪些|什么|哪几)|(?:勾选|选中).{0,10}(?:有哪些|是什么|哪些待办)/u.test(text),
  schema:{type:'object',properties:{},additionalProperties:false},
  execute:(_,host)=>({rows:host.selectedRows()}),summary:r=>`读取 ${r.rows.length} 项并返回结果`,
  Controls:({rows,selected,toggle})=>rows.map(r=><div className="toolrow" key={r.id}><Checkbox checked={selected.includes(r.id)} onChange={e=>toggle(r.id,e.target.checked)}>{r.title}</Checkbox><em>{r.status}</em></div>)},
 {name:'convertTemperature',title:'温度换算',kind:'带参数计算',description:'将给定的摄氏温度换算成华氏温度。不读取页面数据。',
  prompt:'请调用 convertTemperature，把 25 摄氏度换算成华氏度。',
  schema:{type:'object',properties:{celsius:{type:'number',description:'待换算的摄氏温度'}},required:['celsius'],additionalProperties:false},
  execute:({celsius})=>{if(!Number.isFinite(celsius))throw Error('celsius 必须是有限数字');return {celsius,fahrenheit:Number((celsius*9/5+32).toFixed(2))};},summary:r=>`${r.celsius} °C → ${r.fahrenheit} °F`}
];

export function CallCard({call}){return <details className="call-card" data-call={call.tool}><summary><strong>工具调用</strong> · {call.title} <span>{call.status}</span></summary><code>{call.tool} · {call.toolCallId}</code><h4>模型传入</h4><pre>{JSON.stringify(call.input,null,2)}</pre>{call.status==='已完成'&&<><h4>页面返回</h4><pre>{JSON.stringify(call.result,null,2)}</pre></>}</details>}
export function DemoCard({demo,index,host,enabled,busy,locked,onToggle,onTry,calls}){const Controls=demo.Controls;return <section className="demo-card" data-demo={demo.name}><div className="row"><span className="kicker">工具调用能力 / {String(index+1).padStart(2,'0')}</span><Tag>{demo.kind}</Tag></div><div className="row"><h3>{demo.title}</h3><Switch aria-label={'启用'+demo.title} checked={enabled} disabled={locked} onChange={onToggle} checkedChildren="开" unCheckedChildren="关"/></div><code>{demo.name}</code><p className="note">{demo.description}</p>{Controls&&<Controls {...host}/>}<div className="actions"><Button size="small" disabled={!enabled||busy} onClick={()=>onTry(demo.prompt)}>填入演示问题</Button><small>{!enabled?'此能力已关闭':calls.length?`本轮调用 ${calls.length} 次`:'本轮未调用'}</small></div>{calls.map(c=><CallCard key={c.toolCallId} call={c}/>)}</section>}
