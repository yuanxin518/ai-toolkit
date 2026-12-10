// 重建提案界面：正式应用维护外壳，本提案只维护技能面板及其控件样式。
import {readFileSync as read, writeFileSync as write} from 'node:fs';
const local=n=>new URL(n,import.meta.url), base=n=>local('../../../../资产/应用/演示用AI对话通用网页/内容/'+n);
const html=read(base('index.html'),'utf8').replaceAll('\r\n','\n');
const scripts=/  <script defer src="\.\/template\.js"><\/script>\n  <script defer src="\.\/transport\.js"><\/script>\n  <script defer src="\.\/app\.js"><\/script>/;
const slot='      <section class="round" aria-labelledby="round-title">';
if(!scripts.test(html)||!html.includes(slot))throw Error('正式模板接口已变更，请检查后再派生');
write(local('index.html'),html.replaceAll('演示用AI对话通用网页','技能注入实验台').replace(scripts,'  <script type="module" src="./app.js"></script>').replace(slot,read(local('skill-panel.html'),'utf8')+'\n'+slot));
write(local('ui.css'),read(base('ui.css'),'utf8')+'\n/* 技能面板专用 */\n.skill-panel details { margin-block:.7rem; }\n.skill-panel summary { cursor:pointer; }\n#trace {white-space:pre-wrap;overflow-wrap:anywhere;max-height:28vh;overflow:auto;font-size:.78rem;}\n#work-items label {display:block;margin:.35rem 0;}\n');
