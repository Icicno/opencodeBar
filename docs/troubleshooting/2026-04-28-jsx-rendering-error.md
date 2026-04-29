# opencode-bar 开发问题全记录

> 日期: 2026-04-28 ~ 2026-04-29
> 项目: opencode-bar — OpenCode TUI 实时 token 指标插件
> OpenCode 版本: 1.14.28

---

## 问题总览

开发过程中共遇到 **14 个问题**，按发现顺序记录。

| # | 阶段 | 问题 | 根因类别 |
|---|------|------|----------|
| 1 | 接入 | JSX 渲染崩溃 `H().length` | JSX 编译 + 模块解析 |
| 2 | 接入 | 插件不被识别为 TUI 插件 | 导出格式 |
| 3 | 接入 | `file://` URL 加载失败 | 路径格式 |
| 4 | 接入 | 插件加载到错误的加载器 | 配置文件混淆 |
| 5 | 测试 | slot 只在首页显示 | slot 作用域 |
| 6 | 测试 | 状态栏不随数据更新 | SolidJS 响应式 |
| 7 | 测试 | modelID 显示 unknown | 事件时序 |
| 8 | 测试 | 输入 tokens 始终为 0（3 层叠加根因） | 数据可用性 + 事件时序 |
| 9 | 测试 | 缓存读取 tokens 大数未格式化 | 格式化遗漏 |
| 10 | 测试 | 运行时间在工具调用期间持续计数 | 指标重置逻辑 |
| 11 | 测试 | `holdDurationMs=0` 无效（5 秒后消失） | 配置验证 |
| 12 | 优化 | 运行时间小数位导致 UI 跳动 | 显示精度 |
| 13 | 优化 | 显示格式统一调整 | 需求迭代 |
| 14 | 优化 | 字体颜色不跟随系统主题 | 主题集成 |

---

## 问题 1：JSX 渲染崩溃 `H().length`

**现象**：接入 OpenCode 后启动报 `TypeError: undefined is not an object (evaluating 'H().length')`

**根因**（三个并发问题）：
1. `BarFooter.tsx` 使用 `require("@opentui/solid")` — ESM 上下文中 `require` 失败
2. `index.ts` 直接调用 `BarFooter({...})` 而非 JSX `<BarFooter />`
3. `@opentui/solid` 未安装在项目 `node_modules`

**修复**：改用 JSX pragma + 标准 JSX 语法 + 安装依赖。

---

## 问题 2：插件不被识别为 TUI 插件

**现象**：`Plugin must default export an object with server()`

**根因**：OpenCode 的 `readV1Plugin()` 通过检测 `mod.default.tui` 区分 TUI/Server 插件。

**修复**：`export default { id: "opencode-bar", tui: plugin }`

---

## 问题 3：`file://` URL 格式问题

**现象**：macOS 上 `file://../path` 报 `File URL host must be "localhost" or empty`

**修复**：使用绝对路径 `file:///full/path`

---

## 问题 4：配置文件混淆 — opencode.json vs tui.json

**现象**：插件仍被 Server 加载器加载并失败。

**根因**：OpenCode 有两套独立配置系统：`opencode.json`（Server）和 `tui.json`（TUI）。

**修复**：创建 `.opencode/tui.json`，从 `opencode.json` 移除 plugin 字段。

---

## 问题 5：home_footer slot 只在首页显示

**现象**：进入对话后状态栏消失。

**根因**：`home_footer` 是首页专用 slot。改用 `session_prompt_right`（输入框右侧）。

---

## 问题 6：SolidJS 响应式不生效

**现象**：状态栏不随数据更新。

**根因**：`const text = display()` 在 JSX 外部捕获值。改为 `<text>{display()}</text>` 在 JSX 内调用。

---

## 问题 7：modelID 显示 unknown

**现象**：流式中模型标识始终为 `unknown`。

**根因**：`message.updated(assistant)` 可能先于 `message.updated(user)` 到达。

**修复**：per-session 缓存 `sessionModels Map`，assistant 消息到达时立即缓存。

---

## 问题 8：输入 tokens 始终为 0（3 层叠加根因）

**现象**：`↓` 指标始终显示 0，无论流式中还是完成后。

这是最复杂的问题，需要 3 轮调试才找到全部根因：

### 根因 8a：UserMessage 没有 content/text 字段

```typescript
const userText = (info as any).content ?? (info as any).text ?? ""  // 始终为 ""
```

OpenCode 的 `UserMessage` 结构只有 `id, sessionID, role, time, agent, model`。用户消息文本存储在 Part 对象中，不在 message 本身。

**修复**：监听 `message.part.updated` 事件，从 `part.text` 获取用户文本。

### 根因 8b：message.updated(user) 对同一消息触发两次

日志证据：
```
message.updated(user) id=xxx → estimatedInputTokens=2 ✅
message.part.updated(text)  → estimatedInputTokens=2 ✅
message.updated(user) id=xxx → 创建新 metrics，estimatedInputTokens=0 ❌
```

第二次触发重新创建了 `currentRequest`，重置了估算值。

**修复**：守卫 `currentRequest.messageID === userMsgID` 跳过重复。

### 根因 8c：Assistant 消息刚创建时 tokens 全零

日志证据：
```
estimated input tokens: 2 ✅
assistant tokens: {"input":0,"output":0,"reasoning":0,"cache":{"read":0,"write":0}} ❌
```

`message.updated(assistant)` 在消息刚创建时触发一次，tokens 全部为 0。`hasExactTokens=true` + 全零覆盖了估算值。

**修复**：只有 tokens 中至少一个值 > 0 时才设置 `hasExactTokens`。

### 根因 8d（附带）：tokens.input 已减去 cache tokens

OpenCode 的 `AssistantMessage.tokens.input` = `inputTokens - cacheRead - cacheWrite`。全缓存时为 0。

**修复**：`getDisplayInputTokens` 返回 `input + cache.read + cache.write`（实际发送给模型的总量）。

### 调试方法

通过临时启用强制日志 + 固定日志路径到 `~/.config/opencode/` 解决了日志不可见的问题（`process.cwd()` 不是项目目录）。

---

## 问题 9：缓存读取 tokens 大数未格式化

**现象**：缓存命中 176320 直白显示，而输入/输出 tokens 显示为 176.3K。

**修复**：`formatBar` 中 cache 使用 `formatTokens()` 函数。

---

## 问题 10：运行时间在工具调用期间持续计数

**现象**：模型返回工具调用 → 工具执行 → 模型再次请求，期间运行时间持续累加，被当作第二次请求的运行时间。

**事件流**：
```
busy → [请求1 流式] → idle → [工具执行] → busy → [请求2 流式] → idle
```

**修复**：当 `session.status(busy)` 到达同 session 且 `isComplete=true` 时，创建新 metrics（保留 modelID/providerID）。同时取消上一轮的 hold timer。

---

## 问题 11：holdDurationMs=0 配置被拒绝

**现象**：设置 `holdDurationMs: 0` 后，bar 仍在 5 秒后消失。

**根因**：配置验证 `holdDurationMs >= 1000` 拒绝了 0，回退到默认值 5000。

**修复**：验证改为 `=== 0 || >= 1000`。

---

## 问题 12：运行时间小数位导致 UI 跳动

**现象**：`▹ 0.3s → 0.5s → 0.8s`，每 200ms 刷新时小数位跳动，观感差。

**修复**：`formatElapsed` 使用 `Math.floor(ms / 1000)` 整数秒，如 `▹ 0s → 1s → 2s`。

---

## 问题 13：显示格式统一调整

| 变更项 | 之前 | 最终 |
|--------|------|------|
| TTFT 标签 | `⏱ TTFT 312ms` | `⏱ 312ms` |
| 缓存前缀 | `○ cr 200` | `○ 200` |
| 运行时间 | `▹ 15.0s` | `▹ 15s` |
| 缓存大数 | `○ cr 176320` | `○ 176.3K` |

最终格式：`⚡ 42.5 t/s  ⏱ 312ms  ↓ 1.2K in  ↑ 639 out  ○ 200  ▹ 15s  [anthropic/claude-sonnet-4]`

---

## 问题 14：字体颜色不跟随系统主题

**现象**：bar 文字颜色固定，切换主题后不变化。

**修复**：BarFooter 接收 `TuiTheme`，使用 `<text fg={props.theme.current.text}>` 跟随系统主题。

---

## 关键技术发现

### OpenCode 插件系统

| 发现 | 来源 |
|------|------|
| TUI 插件必须 default export `{ id, tui }` | `shared.ts:272-303` |
| `tui.json` 和 `opencode.json` 是独立的配置系统 | `cli/cmd/tui/config/tui.ts` |
| `@opentui/solid` JSX 需本地安装 + Bun preload | `bunfig.toml` |
| `UserMessage` 没有 content/text 字段，内容在 Part 中 | `message-v2.ts:379-401` |
| `message.updated` 对同一消息可多次触发 | 实际日志验证 |
| `AssistantMessage.tokens.input` 已减去 cache tokens | `session.ts:getUsage()` |

### 调试经验

| 经验 | 说明 |
|------|------|
| `process.cwd()` 不是插件目录 | 日志路径应使用 `homedir()` 绝对路径 |
| 配置验证需允许特殊值 | `0` 是合法值，不应被 `>= N` 拒绝 |
| 事件到达顺序不可假设 | 防御性缓存 + 去重守卫 |
| assistant 消息初始 tokens 全零 | 需过滤全零避免覆盖估算值 |
| delta handler 不应修改 messageID | 会破坏去重守卫 |

---

## 参考

- OpenCode 官方 TUI 插件示例: `opencode/.opencode/plugins/tui-smoke.tsx`
- `@opentui/solid` 文档: https://github.com/anomalyco/opentui
- TuiPluginApi 类型: `@opencode-ai/plugin/tui`
- 项目设计文档: `docs/superpowers/specs/2026-04-28-opencode-bar-design.md`
