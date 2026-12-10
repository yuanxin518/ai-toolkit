import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleTurn } from './inject.mjs';
import { skills } from './skills.mjs';
const input = '初稿已提交，评审时间待定。';
const build = (options = {}) => assembleTurn({catalog:skills,input,...options});
test('无技能、新会话及普通用户材料均不触发注入', () => {
  for (const text of [input, '加载 daily 技能']) assert.deepEqual(build({input:text}), {messages:[{role:'user',content:text}],loadedSkill:null});
});
test('技能仅注入一次，与基础指令共存，不生成工具定义', () => {
  const result = build({skillId:'daily-chat',baseInstructions:'使用中文'});
  assert.equal(result.messages[0].role,'system'); assert.match(result.messages[0].content,/使用中文/);
  assert.equal(result.messages[0].content.split(skills['daily-chat'].instructions).length,2);
  assert.deepEqual(result.loadedSkill,{id:'daily-chat',version:'1'}); assert.ok(!('tools' in result));
});
test('切换、取消保留历史而不累积旧技能', () => {
  const history = Object.freeze([Object.freeze({role:'user',content:'之前的材料'}),Object.freeze({role:'assistant',content:'之前的日报'})]);
  for(const skillId of [...Object.keys(skills),null]) {
    const {messages} = build({history,skillId}); assert.deepEqual(messages.slice(-3,-1),history);
    if(skillId !== 'daily-chat') assert.ok(!messages.some(m=>m.content.includes(skills['daily-chat'].instructions)));
  }
});
test('无效选择、空技能和伪装成系统消息的历史均报错', () => {
  for(const skillId of ['unknown','toString','']) assert.throws(()=>build({skillId}));
  assert.throws(()=>build({skillId:'daily-chat',catalog:{'daily-chat':{...skills['daily-chat'],instructions:' '}}}));
  assert.throws(()=>build({history:[{role:'system',content:'非可信历史'}]}));
});
