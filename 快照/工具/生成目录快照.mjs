// Node.js + Git；记录目录结构和文件的最后修改时间，不读取交付物正文。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function git(args, {input, allow = [0]} = {}) {
  const r = spawnSync('git', args, {encoding:'utf8', input, maxBuffer:32*1024*1024});
  if (r.error || !allow.includes(r.status)) throw r.error || Error(r.stderr || `git ${args[0]}: ${r.status}`);
  return r.stdout;
}
process.chdir(git(['rev-parse','--show-toplevel']).trimEnd());
const out='快照';
const split=s=>s.split('\0').filter(Boolean);
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function time(date){const p=Object.fromEntries(clock.formatToParts(date).map(({type,value})=>[type,value]));return `${p.year}年${p.month}月${p.day}日 ${p.hour}时${p.minute}分${p.second}秒`;}
const display=s=>s.replace(/[\x00-\x1f\x7f]/g,c=>'\\x'+c.charCodeAt(0).toString(16).padStart(2,'0'));
function tree() {
  const lines=[display(path.basename(process.cwd()))+'/'];
  function walk(dir,indent) {
    const entries=fs.readdirSync(dir||'.',{withFileTypes:true}).filter(e=>e.name!=='.git');
    if (!entries.length) return;
    const rel=e=>[dir,e.name].filter(Boolean).join('/');
    const ignored=new Set(split(git(['check-ignore','-z','--stdin'],{input:entries.map(rel).join('\0')+'\0',allow:[0,1]})));
    const visible=entries.filter(e=>!ignored.has(rel(e))).sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory()) || (a.name<b.name?-1:a.name>b.name?1:0));
    visible.forEach((e,i)=>{
      const last=i===visible.length-1;
      const suffix=e.isDirectory()?'/':`  [修改时间: ${time(fs.lstatSync(rel(e)).mtime)}]`;
      lines.push(indent+(last?'└── ':'├── ')+display(e.name)+suffix);
      if(e.isDirectory() && !e.isSymbolicLink() && rel(e)!==out) walk(rel(e),indent+(last?'    ':'│   '));
    });
  }
  walk('',''); return lines.join('\n')+'\n';
}
function save(head) {
  fs.mkdirSync(out,{recursive:true});
  const stamp=time(new Date(git(['show','-s','--format=%cI',head]).trim()));
  const file=path.join(out,`${stamp}_${head.slice(0,12)}.txt`);
  const tags=git(['tag','--points-at',head]).trim().split('\n').filter(Boolean).join('、');
  const body=`基准版本：${head}${tags?'（'+tags+'）':''}\n拍摄时间：${time(new Date())}（北京时间）\n\n`+tree();
  fs.writeFileSync(file,body,'utf8'); console.log(file);
}
function registered(rev) {
  if(!git(['ls-tree','--name-only',rev,'--','清单.json']).trim())return new Map();
  const doc=JSON.parse(git(['show',rev+':清单.json']).replace(/^\uFEFF/,''));
  return new Map(Object.values(doc).filter(Array.isArray).flat().filter(r=>typeof r?.目录==='string' && r.目录.startsWith('资产/')).map(r=>[r.目录.replace(/\/$/,''),r.名称||path.basename(r.目录)]));
}
if(process.argv[2]==='--after-commit') {
  const [head,parent]=git(['rev-list','--parents','-n','1','HEAD']).trim().split(' ');
  const before=parent?registered(parent):new Map();
  const added=[...registered(head)].filter(([dir])=>!before.has(dir));
  if(added.length) save(head);
} else {
  save(git(['rev-parse','HEAD']).trim());
}
