# ai原子能力描述的库

本条目收录 **Agent2Agent（A2A）v1.0.1** 的能力描述定义。要引用「一个智能体会做什么」，用 `AgentSkill`；要对外介绍「这个智能体是谁、如何连接、提供哪些技能」，用 `AgentCard`。这是本库的中文导读，不是另起一套协议。

## 引用依据

- 离线原文：[A2A v1.0.1 数据模型](./A2A-v1.0.1/a2a.proto)。在文件中搜索 `message AgentSkill` 或 `message AgentCard` 即可定位。
- 官方来源：[固定版本源文件](https://github.com/a2aproject/A2A/blob/v1.0.1/specification/a2a.proto) · [协议规范 §4.4 Agent Discovery Objects](https://a2a-protocol.org/v1.0.1/specification/)。随附原文使用[上游 Apache 2.0 许可证](./A2A-v1.0.1/LICENSE)。

## 一项能力怎么描述

一张卡片的 `skills` 数组里，每项都是一个 `AgentSkill`。不要把业务技能写进 `capabilities`：后者说的是智能体是否支持流式响应、推送通知等**协议特性**。

| JSON 字段 | 要求 | 含义 |
| --- | --- | --- |
| `id` | 必填，字符串 | 该智能体内区分这项技能的标识 |
| `name` | 必填，字符串 | 给人看的技能名称 |
| `description` | 必填，字符串 | 具体能完成什么任务 |
| `tags` | 必填，字符串数组 | 描述技能的关键词 |
| `examples` | 可选，字符串数组 | 能处理的请求或场景举例 |
| `inputModes`、`outputModes` | 可选，各为字符串数组 | 输入、输出的媒体类型；可分别覆盖卡片的默认值 |
| `securityRequirements` | 可选，对象数组 | 这项技能所需的安全要求 |

**本库自拟示例**（仅演示 `skills` 中的一项，不是完整卡片，也不表示已实现）：

```json
{
  "id": "extract-action-items",
  "name": "提取待办事项",
  "description": "从会议记录中提取明确约定的待办事项；未注明的负责人和截止日期留空。",
  "tags": ["会议记录", "待办提取"]
}
```

## 在这个库里怎么用

以后新增能力时，先建立以能力用途命名的中文文件夹，再在其中的能力笔记里注明「描述依据：A2A v1.0.1 / AgentSkill」，并在根清单登记该包及其入口。这里的「原子」是本库对能力粒度的取舍：A2A 描述技能，并不要求技能不可再拆分，也不规定如何打包或执行本地文件。仅为了分享一份能力描述，不需要虚构智能体地址或发布一张完整卡片。
