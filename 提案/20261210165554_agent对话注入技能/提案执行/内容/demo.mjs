import { assembleTurn } from './inject.mjs';
import { skills } from './skills.mjs';
const input = process.argv.slice(2).join(' ') || '初稿已提交，评审时间待定。';
for (const skillId of [null,...Object.keys(skills)]) {
  const { messages, loadedSkill } = assembleTurn({catalog:skills, skillId, input});
  console.log(`\n--- ${loadedSkill ? skills[skillId].name : '普通对话'} · 实际组装结果（未发送） ---`);
  console.log(JSON.stringify({messages},null,2));
}
