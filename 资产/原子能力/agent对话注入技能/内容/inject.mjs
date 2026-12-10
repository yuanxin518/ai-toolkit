// 返回 Chat Completions 消息和本地诊断信息；不发送请求，不持有会话或工具权限。
export function assembleTurn({ catalog, skillId = null, baseInstructions = '', history = [], input }) {
  if (typeof input !== 'string' || !input.trim()) throw new TypeError('本轮消息不能为空');
  if (typeof baseInstructions !== 'string' || !Array.isArray(history)) throw new TypeError('指令或历史格式无效');
  const past = history.map(m => {
    if (!m || !['user','assistant'].includes(m.role) || typeof m.content !== 'string') throw new TypeError('仅接受用户与助手文本历史');
    return { role: m.role, content: m.content };
  });
  let skill = null;
  if (skillId !== null) {
    if (typeof skillId !== 'string' || !catalog || !Object.hasOwn(catalog, skillId)) throw new Error('未知技能');
    skill = catalog[skillId];
    if (skill?.id !== skillId || !skill.version || typeof skill.instructions !== 'string' || !skill.instructions.trim()) throw new Error('技能定义不完整');
  }
  const system = [baseInstructions, skill && `本轮技能：${skill.id}（版本 ${skill.version}）\n${skill.instructions}`].filter(Boolean).join('\n\n');
  return { messages: [...(system ? [{role:'system', content:system}] : []), ...past, {role:'user',content:input}], loadedSkill: skill ? {id:skill.id, version:skill.version} : null };
}
