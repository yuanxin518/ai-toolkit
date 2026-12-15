# 浏览器操控能力 · DeepSeek AI 操控 Demo

**用户给自然语言任务，DeepSeek 自己决定观察、填写、点击和核验；宿主调用真实 Chrome 执行，再把工具回执交给模型继续判断。**

![DeepSeek 正在操控 Chrome：页面已填写，准备点击并核验](preview-ai-live.png)

> 预览图由自动化测试使用的本机测试模型端点生成，因此 Model ID 显示 `deepseek-mock`。接入真实 DeepSeek 时，在页面填入自己的 API Key，走的是同一条工具闭环。

这是[浏览器操控能力](../内容说明.md)的首版交付，来源提案与确认依据见[原提案](../../../../提案/20261210172633_浏览器操控能力/提案.md)和[交付确认](../../../../提案/20261210172633_浏览器操控能力/提案已确认.md)。页面只保留一个模式：**AI 操控浏览器**。填入 DeepSeek API Key 并发送任务，DeepSeek 自主选择工具和参数，真实 Chrome 执行并回传结果。

## 直接体验 AI 操控

在本目录执行：

```powershell
node server.mjs 4190
```

打开 <http://127.0.0.1:4190/>：

1. Base URL 默认 `https://api.deepseek.com`，Model ID 默认 `deepseek-flash`，可按自己的账号调整。
2. 填写个人 DeepSeek API Key。Key 只随本次请求进入本地服务内存并用于调用 DeepSeek，不写入磁盘、不写日志、不进入执行记录。
3. 已预填一条任务，也可以点「填入示例」：
   > 打开本地测试台，在“预览文本”输入框里填写“DeepSeek 操控成功”，点击“生成预览”，确认右侧结果区显示一致后告诉我。
4. 点击 **「让 DeepSeek 操控浏览器」**。默认打开一个可见的真实 Chrome 窗口，控制台实时显示：
   - DeepSeek 每一轮决定调用哪些工具；
   - 工具实参、执行结果和耗时；
   - 打开、填写、点击、核验后的真实 Chrome 画面；
   - 最终由 DeepSeek 给出的中文回复、截图、完整工具轨迹与 Token 用量。

每次发送是一个独立任务，使用独立临时 Chrome 配置；任务结束后关闭本次打开的标签页。未填 Key 时不会发送任何模型请求；发送任务可能产生 API 费用。最多允许 8 轮模型请求。想改成无界面运行，启动前设置 `$env:HEADLESS='1'`；自动化测试始终默认无界面。

当前本机已安装 Chrome 158，驱动复用库内 `playwright-core 1.65.2`。若把本目录独立搬走，先在目录内执行 `npm install`。Chrome 不在默认位置时，用环境变量 `CHROME_PATH` 指向 `chrome.exe`。

## AI 在哪里、做什么

```text
用户自然语言任务
        ↓
DeepSeek Chat Completions（带 tools 定义）
        ↓ 返回 assistant.tool_calls
本地宿主 deepseek-agent.mjs
        ↓ 校验并执行工具
ChromeCapability → Playwright → CDP → 真实 Chrome
        ↓ 观察结果 / 文本 / 截图
role=tool 工具回执交回 DeepSeek
        ↓ 模型决定继续调用或给出最终答复
界面实时展示决策、工具轨迹与最终回复
```

DeepSeek 可以使用七个工具：

| 工具 | 模型用它做什么 |
| --- | --- |
| `browser_open` | 打开本地测试台，返回 `pageId` |
| `browser_observe` | 重新观察可见元素，读取 `role`、`name`、状态与引用 |
| `browser_fill` | 向指定 `textbox` 填写文本 |
| `browser_click` | 点击指定 `button` 或 `link` |
| `browser_read` | 读取元素当前文本或输入值 |
| `browser_verify` | 轮询重新读取元素，核对文本是否与预期一致 |
| `browser_close` | 关闭本次任务的标签页 |

系统提示词要求模型只依据观察结果选择精确的 `role + name`，动作派发后必须重新读取页面核验；匹配不唯一、不可操作或核验失败时如实报告，不猜测、不重复有副作用的点击。宿主只开放本地测试台地址，不把任意 CDP、任意脚本或外部网站交给模型。工具失败会作为错误回执交给模型，让它决定如何解释或调整，而不是伪造成成功。

## 底层回归（不在页面展示）

执行层的固定验收脚本仍保留给自动化回归，不调用模型、不产生模型费用。`node demo.mjs` 会在无界面 Chrome 中验证六个场景：正常填写并核验、重名按钮拒绝猜测、刷新后旧引用失效、两个同名标签页隔离、已发出但结果未出现且不重试、禁用按钮不可点击。

### 调用接口与边界

核心在 [`browser-capability.mjs`](./browser-capability.mjs)，AI 通过 [`deepseek-agent.mjs`](./deepseek-agent.mjs) 调用它；上层只提交结构化目标，不直接接触 DOM、Cookie 或原始 CDP 命令。

| 方法 | 作用 |
| --- | --- |
| `openTab(url)` / `closeTab(pageId)` | 在独立 Chrome 配置中打开、关闭标签页，返回 `pageId` |
| `observe(pageId)` | 返回可见元素的角色、名称、状态及本次观察的短期引用 |
| `fill(pageId, target, text)` | 向唯一可编辑的 `textbox` 填写文本 |
| `click(pageId, target)` | 点击唯一可操作的 `button` 或 `link` |
| `read(pageId, target)` / `verifyText(...)` | 读取文本；轮询重新观察，与预期文本比对 |
| `reload(pageId)` / `screenshot(pageId)` | 刷新页面；保存真实截图 |

`target` 可以是用 `observe` 得到的 `{ ref }`，也可以是语义目标 `{ role, name }`。`fill`、`click` 成功只返回 `status: 'dispatched'`，表示动作已派发，**不等于业务已经完成**；是否完成必须通过 `verifyText` 重新读取页面确认。错误统一为 `CapabilityError`：`AMBIGUOUS_TARGET`、`STALE_REF`、`REF_EXPIRED`、`NOT_FOUND`、`NOT_ACTIONABLE`、`ACTION_FAILED` 等。

## 文件与运行方式

| 文件 | 作用 |
| --- | --- |
| `browser-capability.mjs` | 可复用浏览器操控核心：启动独立 Chrome、观察、定位、预检、操作、核验 |
| `deepseek-agent.mjs` | DeepSeek Chat Completions 工具调用闭环、系统提示词、工具 schema、错误回传与临时标签页清理 |
| `scenarios.mjs` | 仅供自动化回归的六个固定执行层验收脚本与独立判定 |
| `public/lab.html` | 本地测试网页，提供正常、重名、禁用、不更新结果等页面形态 |
| `server.mjs` | 本地服务：测试台、AI 控制台页面、SSE 实时画面、AI 与回归运行 API |
| `public/index.html`、`app.js`、`styles.css` | 单一 AI 操控可视化控制台 |
| `demo.mjs` | 命令行跑完六个固定场景并打印证据 |
| `test.mjs` | 执行层回归：六个真实 Chrome 场景、HTTP 服务、实时画面事件顺序 |
| `test-ai.mjs` | DeepSeek 闭环测试：本地测试模型端点 + 真实 Chrome + 网页 AI 模式端到端 |
| `preview-ai-idle.png`、`preview-ai-live.png`、`preview-ai.png` | AI 模式空闲、运行中、最终回复预览 |

## 自动化验证

```powershell
node demo.mjs
node --test test.mjs test-ai.mjs
```

当前结果：

- `node demo.mjs`：六项底层固定场景全部符合预期（命令行回归，不在网页展示）。
- 自动化回归 **13 项全部通过**：9 项执行层/服务/实时事件/Chrome 关闭后重建测试 + 4 项 DeepSeek 闭环、鉴权失败、地址校验、网页 AI 模式端到端测试。
- DeepSeek 自动化测试使用**本机模拟的 OpenAI 兼容模型端点**，验证了模型返回 `tool_calls` → 宿主执行真实 Chrome → `role=tool` 回传 → 下一轮模型请求 → 最终回复的协议；**没有使用真实 DeepSeek Key 或付费模型请求**。真实 DeepSeek 是否正常响应取决于你填入的 Key、模型 ID、额度和网络。

## 当前限制

- 真实模型接入采用 BYOK，Key 由用户在页面填写；自动化测试使用模拟模型端点，未进行真实 DeepSeek 计费调用。
- 尚未封装成 MCP 工具或 DSH 插件；后续可把同一套窄接口暴露给 MCP/DSH。
- 仅允许模型打开本地测试台，适合可重复演示；不是通用互联网浏览 Agent。
- 只处理主文档内的标准表单控件；跨域 iframe、Shadow DOM、Canvas、文件上传下载、弹窗、登录和验证码尚未纳入。
- 独立临时配置适合本地测试；需要接管用户已登录浏览器时，应另行设计扩展或连接器及授权边界。
- 当前为第一版交付；后续修改在本正式包内维护，并运行回归测试。
