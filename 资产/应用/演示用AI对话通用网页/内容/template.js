// 派生演示时，从这里替换应用名称、欢迎文案和示例提示。
const template = {
  appName: '演示用AI对话通用网页',
  oneClickDemo: ({examples}) => ({prompt: examples[0].prompt}),
  welcomeTitle: '今天想聊些什么？',
  welcomeDescription: '选择一个示例开始，或在下方输入你自己的问题。',
  examples: [
    {
      label: '把想法整理成计划',
      prompt: '帮我把举办一次团队分享会的想法整理成三步行动计划。',
    },
    {
      label: '起草一封邮件',
      prompt: '帮我写一封简短的邮件，邀请同事参加下周的经验分享。',
    },
  ],
};
