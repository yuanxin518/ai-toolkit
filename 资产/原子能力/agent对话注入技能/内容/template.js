export const template = {
  appName:'技能注入实验台', welcomeTitle:'同一道斐波那契题，三种执行方式',
  welcomeDescription:'点下方示例可单独试一项；点一键演示会创建三个对话并依次运行。第三个对话会等待你补充项数。',
  examples:[{label:'① 原提示词',prompt:'从 0、1 开始计算斐波那契数列，列出前 10 项。'}, {label:'② 调用技能',prompt:'帮我调用技能',discoverId:'fibonacci'}, {label:'③ 技能调用工具',prompt:'帮我调用技能，让技能去调用工具。',skillId:'fibonacci',useTool:true}]
};
