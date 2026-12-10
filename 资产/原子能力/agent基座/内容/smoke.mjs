// Fresh headless browser; replace only the model endpoint, never use real account keys.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';
import { once } from 'node:events';
const exe=[process.env.BROWSER_PATH,`${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,`${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,'/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p=>p&&existsSync(p));
if(!exe) throw Error('Set BROWSER_PATH to an installed Chromium executable');
const server=serve(0); await once(server,'listening');let browser;
function sse(deltas,finish){const send=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'chatcmpl-test',object:'chat.completion.chunk',created:1700000000,model:'smoke',choices:[{index:0,delta,finish_reason}]})+'\n\n';return send({role:'assistant'})+deltas.map(d=>send(d)).join('')+send({},finish)+'data: [DONE]\n\n';}
try{
 browser=await chromium.launch({executablePath:exe,headless:true});const page=await browser.newPage();page.setDefaultTimeout(20000);
 const errors=[],calls=[];page.on('pageerror',e=>{errors.push(String(e));console.error('Page:',e.message)});page.on('requestfailed',r=>console.error('Network:',r.url().split('?')[0],r.failure()?.errorText));
 const secret='not-a-real-smoke-key';let mode='tools',capturePending;
 await page.route(/^https:\/\/(?:model\.invalid\/v1|api\.deepseek\.com)\/chat\/completions$/,async route=>{
   const req=route.request(),body=req.postDataJSON();calls.push({body,auth:req.headers().authorization});
   if(mode==='hold'){capturePending(route);return;}
  if(mode==='fail')return route.fulfill({status:401,contentType:'application/json',body:'{"error":{"message":"unauthorized"}}'});
    const calc=mode==='calculate';const useTool=(mode==='require-choice'?body.tool_choice?.function?.name==='readSelection':mode==='tools'||calc);const output=useTool&&body.messages.at(-1).role==='user'?sse([{tool_calls:[{index:0,id:calc?'test-2':'test-1',type:'function',function:{name:calc?'convertTemperature':'readSelection',arguments:calc?'{"celsius":25}':'{}'}}]}],'tool_calls'):sse([{content:'验证'},{content:'完成'}],'stop');
  await route.fulfill({contentType:'text/event-stream',body:output});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded',timeout:60000});await page.getByRole('heading',{name:'真实上下文'}).waitFor();
 await page.locator('#base').fill('https://model.invalid/v1');await page.locator('#model').fill('smoke');await page.locator('#key').fill(secret);
 assert.equal(await page.locator('.config').getByRole('switch').count(),0);const read=page.getByRole('switch',{name:'启用读取勾选项'}),calc=page.getByRole('switch',{name:'启用温度换算'});await calc.click();
 await page.getByText('复核模型回答',{exact:true}).click();await page.getByRole('button',{name:'填入示例问题'}).click();await page.getByRole('button',{name:'发送消息'}).click();
 await page.getByText('验证完成',{exact:true}).waitFor();await page.getByRole('button',{name:'发送消息'}).waitFor();assert.equal(calls.length,2);assert.equal(calls[0].auth,'Bearer '+secret);assert.equal(calls[0].body.stream,true);assert.equal(calls[0].body.tools[0].function.name,'readSelection');assert(!JSON.stringify(calls[0].body).includes('W03'));
 const result=calls[1].body.messages.find(m=>m.role==='tool');assert.equal(result.tool_call_id,'test-1');assert.deepEqual(JSON.parse(result.content).rows.map(r=>r.id),['W02','W03']);
 assert.deepEqual(calls[0].body.tools.map(t=>t.function.name),['readSelection']);
 await page.getByText(/第 2 步 ·/).click();const visible=await page.locator('body').innerText();assert(visible.includes('W03'));assert(!visible.includes(secret));
 const trail=page.locator('.flow ol');assert((await trail.innerText()).includes('自动发起第 2 步请求'));assert((await trail.innerText()).includes('读取 2 项并返回结果'));assert.equal(await trail.locator('[data-owner=model]').count(),2);
 mode='plain';await read.click();await page.getByRole('textbox',{name:'消息',exact:true}).fill('再问一次');await page.getByRole('button',{name:'发送消息'}).click();await page.waitForFunction(()=>document.querySelectorAll('.msg.assistant').length===2&&document.querySelectorAll('.msg.assistant')[1].textContent.includes('验证完成'));assert(!calls[2].body.tools?.length);assert(calls[2].body.messages.some(m=>m.role==='tool'));
 assert(!(await trail.innerText()).includes('请求读取当前选中项'));
 mode='calculate';assert(!(await read.isChecked()));assert(!(await calc.isChecked()));await calc.click();await page.locator('[data-demo="convertTemperature"]').getByRole('button',{name:'填入演示问题'}).click();assert((await page.getByRole('textbox',{name:'消息',exact:true}).inputValue()).includes('25'));await page.getByRole('button',{name:'发送消息'}).click();
 const callCard=page.locator('.chat [data-call="convertTemperature"]');await callCard.locator('summary').click();await callCard.getByText('页面返回',{exact:true}).waitFor();assert.equal(JSON.parse(await callCard.locator('pre').last().innerText()).fahrenheit,77);assert.equal(JSON.parse(calls.at(-1).body.messages.at(-1).content).fahrenheit,77);assert.equal(await page.locator('.chat [data-call="readSelection"]').count(),1);
 assert.deepEqual(calls.at(-1).body.tools.map(t=>t.function.name),['convertTemperature']);await calc.click();
 mode='fail';await page.getByRole('textbox',{name:'消息',exact:true}).fill('长消息\n'.repeat(250));await page.getByRole('button',{name:'发送消息'}).click();await page.locator('.composer').getByText(/认证失败（401）/).waitFor();
 await page.locator('.context summary').first().click();
 assert(!calls.at(-1).body.tools?.length);
 const checkViewport=()=>page.evaluate(()=>{const e=document.scrollingElement;return e.scrollHeight<=innerHeight+1 && e.scrollWidth<=innerWidth+1});
 assert(await checkViewport());assert(await page.locator('.scroll').evaluate(e=>e.scrollHeight>e.clientHeight));assert(await page.locator('.context').evaluate(e=>e.scrollHeight>e.clientHeight));
 const box=await page.locator('.composer').boundingBox();assert(box.y>=0 && box.y+box.height<=page.viewportSize().height+1);
 await page.setViewportSize({width:375,height:660});for(const name of ['配置','上下文 / SDK 轨迹','对话']){await page.getByRole('button',{name,exact:true}).click();assert(await checkViewport());}
 await page.setViewportSize({width:1280,height:720});
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('#key').waitFor();assert.equal(await page.locator('#key').inputValue(),'');assert.equal(await page.locator('.msg').count(),0);assert.deepEqual(errors,[]);
 assert.equal(await page.locator('#base').inputValue(),'https://api.deepseek.com');assert.equal(await page.locator('#model').inputValue(),'deepseek-flash');
 // New conversation starts without tools. Change the card while the first response is in flight.
 await page.locator('#key').fill(secret);await read.click();await calc.click();
 mode='hold';const pending=new Promise(resolve=>{capturePending=resolve});const msg=page.getByRole('textbox',{name:'消息',exact:true}),send=page.getByRole('button',{name:'发送消息'});
 await msg.fill('请读取当前选中项');await send.click();const held=await pending;assert(!calls.at(-1).body.tools?.length);
 await read.click();await held.fulfill({contentType:'text/event-stream',body:sse([{content:'本轮没有工具，无法读取。'}],'stop')});await send.waitFor();
  mode='require-choice';const start=calls.length;await page.getByText('复核模型回答',{exact:true}).click();await msg.fill('现在再试一次');await send.click();await page.locator('.chat [data-call="readSelection"]').waitFor();await send.waitFor();
 const turnBodies=calls.slice(start).map(c=>c.body);assert.equal(turnBodies.length,2);for(const b of turnBodies){assert.deepEqual(b.tools.map(t=>t.function.name),['readSelection']);const sys=b.messages.filter(m=>m.role==='system');assert.equal(sys.length,1);assert(sys[0].content.includes('readSelection'));assert(!sys[0].content.includes('本轮没有可调用'));assert(b.messages.some(m=>m.role==='assistant'&&m.content==='本轮没有工具，无法读取。'));}
 assert.equal(turnBodies[0].tool_choice.function.name,'readSelection');assert(!turnBodies[1].tool_choice?.function);assert(turnBodies.every(b=>b.thinking?.type==='disabled'));assert.equal(turnBodies[1].messages.at(-1).role,'tool');assert.deepEqual(JSON.parse(turnBodies[1].messages.at(-1).content).rows.map(r=>r.id),['W02','W03']);assert.deepEqual(errors,[]);
 const demo=page.getByRole('button',{name:'一键演示',exact:true});await calc.click();await msg.fill('保留草稿');const before=calls.length;await demo.click();await page.getByText('演示 3/3 · readSelection、convertTemperature',{exact:true}).waitFor();await demo.waitFor();
 const initial=calls.slice(before).map(c=>c.body).filter(b=>b.messages.at(-1).role==='user');assert.equal(initial.length,3);assert.deepEqual(initial.map(b=>b.tools?.map(t=>t.function.name)||[]),[['readSelection','convertTemperature'],[],['readSelection','convertTemperature']]);assert.deepEqual(initial.map(b=>b.tool_choice?.function?.name),['readSelection',undefined,'readSelection']);assert.equal(new Set(initial.map(b=>b.messages.at(-1).content)).size,1);assert.equal(initial[2].messages.filter(m=>m.role==='user').length,initial[0].messages.filter(m=>m.role==='user').length+2);assert(await read.isChecked());assert(await calc.isChecked());assert.equal(await msg.inputValue(),'保留草稿');
 mode='fail';const cut=calls.length;await calc.click();await demo.click();await page.locator('.composer').getByText(/认证失败/).waitFor();await demo.waitFor();assert.equal(calls.length,cut+1);assert(await read.isChecked());assert(!(await calc.isChecked()));
 console.log('PASS: three-turn on/off/on tool demo, failure short-circuit, browser and BYOK regression checks. No live provider request.');
}finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
