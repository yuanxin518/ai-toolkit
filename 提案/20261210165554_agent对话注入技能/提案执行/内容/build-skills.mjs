// 从三份技能正文生成供浏览器直接导入的静态目录；不解析用户提供的路径。
import {readFileSync,writeFileSync} from 'node:fs';
const catalog={};
for(const id of ['daily-chat','daily-script','daily-script-tool']) {
  const md=readFileSync(new URL(`skills/${id}/SKILL.md`,import.meta.url),'utf8').replaceAll('\r\n','\n');
  const split=md.indexOf('\n---\n',4); if(split<0||!md.startsWith(`---\nname: ${id}\n`)) throw Error(id);
  const instructions=md.slice(split+5).trim(); catalog[id]={id,version:'1',name:instructions.split('\n')[0].slice(2),instructions};
}
writeFileSync(new URL('skills.mjs',import.meta.url),'// 由 build-skills.mjs 从技能正文生成。\nexport const skills = '+JSON.stringify(catalog,null,2)+';\n');
