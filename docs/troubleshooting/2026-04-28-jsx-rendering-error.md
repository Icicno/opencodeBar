# opencode-bar 开发问题全记录

> 日期: 2026-04-28 ~ 2026-04-29
> 项目: opencode-bar — OpenCode TUI 实时 token 指标插件
> OpenCode 版本: 1.14.28

---

## 问题总览

开发过程中共遇到 **9 个主要问题**，按发现顺序记录。每个问题包含：现象、根因、修复方案、经验教训。

| # | 阶段 | 问题 | 根因类别 | 
|---|------|------|----------|
| 1 | 接入 | JSX 渲染崩溃 `H().length` | JSX 编译 + 模块解析 |
| 2 | 接入 | 插件不被识别为 TUI 插件 | 导出格式 |
| 3 | 接入 | `file://` URL 加载失败 | 路径格式 |
| 4 | 接入 | 插件加载到错误的加载器 | 配置文件混淆 |
| 5 | 测试 | slot 只在首页显示 | slot 作用域 |
| 6 | 测试 | 状态栏不随数据更新 | SolidJS 响应式 |
| 7 | 测试 | modelID 显示 unknown | 事件时序 |
| 8 | 测试 | 输入 tokens 流式中为 0 | 数据可用性 |
| 9 | 优化 | 格式与配置需求变更 | 需求迭代 |

---

## 问题 1：JSX 渲染崩溃 `H().length`

**现象**：接入 OpenCode 后启动报 `TypeError: undefined is not an object (evaluating 'H().length')`

**根因**（三个并发问题）：
1. `BarFooter.tsx` 使用 `require("@opentui/solid")` — ESM 上下文中 `require` 失败，`box()` 返回 `undefined`
2. `index.ts` 直接调用 `BarFooter({...})` 而非 JSX `<BarFooter />` — 绕过 SolidJS reconciler
3. `@opentui/solid` 未安装在项目 `node_modules` — Bun 编译 JSX 时无法解析 `@opentui/solid/jsx-runtime`

**修复**：
- BarFooter.tsx 改用 `/** @jsxImportSource @opentui/solid */` pragma + 标准 JSX 语法
- index.tsx 使用 `<BarFooter />` JSX 语法
- 安装 `solid-js @opentui/solid @opentui/core` 到 dependencies

**教训**：OpenCode 的 `@opentui/solid` 不像普通 npm 包一样自动可用，TUI 插件必须自行安装 JSX 运行时依赖。

---

## 问题 2：插件不被识别为 TUI 插件

**现象**：OpenCode 启动日志报 `Plugin must default export an object with server()` 插件加载失败

**根因**：使用 `export default plugin`（函数），OpenCode 的 `readV1Plugin()` (shared.ts:272-303) 检测 `mod.default.tui` 属性来区分 TUI/Server 插件。没有 `tui` 属性 → 按 Server 插件加载 → 期望 `server()` 函数 → 失败。

**修复**：
```typescript
const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}
export default pluginModule
```

**教训**：OpenCode TUI 插件**必须**使用 v1 模块格式 `export default { id, tui: fn }`。这在官方文档中未明确说明，需要阅读源码 `packages/opencode/src/plugin/shared.ts` 确认。

---

## 问题 3：`file://` URL 格式问题

**现象**：macOS 上 `file://../src/index.tsx` 报 `File URL host must be "localhost" or empty on darwin`

**根因**：`file://` 协议在 macOS 的 URL 解析中，`//` 后面期望是 host（如 `localhost`），相对路径 `../` 被解析为 host 而非路径。

**修复**：使用绝对路径 `file:///Volumes/raw/ai/opencodeBar/src/index.tsx`

**教训**：`file://` URL 在不同操作系统行为不一致，统一使用绝对路径 `file:///full/path` 可避免歧义。

---

## 问题 4：配置文件混淆 — opencode.json vs tui.json

**现象**：即使修复了导出格式（问题 2），插件仍然被 Server 加载器加载并失败。TUI 加载器从未尝试加载。

**根因**：OpenCode 有**两套独立的配置加载系统**：
- `opencode.json` → Server 插件加载器读取
- `tui.json` → TUI 插件加载器读取

插件配置写在 `opencode.json` 中 → Server 加载器先发现并尝试加载 → 因缺少 `server()` 导出而失败 → TUI 加载器看不到这个配置。

**修复**：创建 `.opencode/tui.json`，将 plugin 字段从 `opencode.json` 移到 `tui.json`。

**教训**：这是最隐蔽的一个问题。错误信息指向 Server 加载器，但实际需求是 TUI 加载。必须理解 OpenCode 的双配置系统。关键源码：
- TUI 加载器：`packages/opencode/src/cli/cmd/tui/plugin/runtime.ts`
- TUI 配置：`packages/opencode/src/cli/cmd/tui/config/tui.ts`

---

## 问题 5：home_footer slot 只在首页显示

**现象**：`home_footer` slot 注册成功，但进入对话后状态栏消失。

**根因**：`home_footer` 是 OpenCode 首页（home route）专用的 slot，仅在首页渲染。进入会话页面后不再显示。

**修复**：改用 `session_prompt_right` slot（输入框右侧），在会话页面中始终可用。

**教训**：OpenCode 的 slot 系统有明确的作用域：
- `home_footer` / `home_bottom` / `home_logo` / `home_prompt` → 仅首页
- `session_prompt_right` / `sidebar_content` / `sidebar_footer` → 会话页面
- 选择 slot 前需确认其渲染作用域。

---

## 问题 6：SolidJS 响应式不生效

**现象**：状态栏显示空白或初始值，不随数据更新。

**根因**：`const text = display()` 在 JSX 外部捕获值为普通字符串，不会随 SolidJS 信号变化而更新。

**修复**：改为 `<text>{display()}</text>` 在 JSX 内直接调用信号函数，SolidJS 的响应式系统才能追踪依赖。

**教训**：SolidJS 的响应式依赖追踪是**编译时**的。信号函数必须在 JSX 模板内调用才能被追踪，在外部赋值后传入会丢失响应性。

---

## 问题 7：modelID 显示 unknown

**现象**：流式过程中模型标识始终显示 `unknown`。

**根因**：`message.updated(assistant)` 事件可能先于 `message.updated(user)` 到达。此时 `currentRequest` 尚未创建（为 null），assistant 消息中的 modelID 无处存储。

**修复**：添加 per-session 缓存 `sessionModels Map<string, { modelID, providerID }>`。assistant 消息到达时立即缓存 modelID，后续创建 RequestMetrics 时从缓存恢复。

**教训**：OpenCode 事件的到达顺序不能假设。assistant 消息的创建可能在 user 消息之前触发 `message.updated`。需要在两个方向都做防御性缓存。

---

## 问题 8：输入 tokens 流式中显示 0

**现象**：流式过程中 `↓ 0 in`，直到请求完成后才显示精确值。

**根因**：`getDisplayInputTokens` 原来仅在 `hasExactTokens` 为 true 时返回值，否则返回 0。输入 token 的精确值只有 API 响应时才返回，流式过程中不可用。

**修复**：与输出 tokens 保持一致的双通道机制：
- 流式中：从 `message.updated(role=user)` 的消息内容估算 `text.length / 4`
- 完成后：API 返回的 `tokens.input` 精确值覆盖

**教训**：输入 tokens 的 API 精确值确实只有完成后才可用，但可以通过用户消息内容做粗略估算。估算值虽然不精确（不含 system prompt、工具描述等），但提供了有意义的进度参考。

---

## 问题 9：格式与配置需求迭代

**需求变更记录**：

| 变更 | 原设计 | 最终方案 |
|------|--------|----------|
| 显示格式 | `▸42.5/s  ⏱312ms  ↓1.2K  ↑639  ○200  ▹15.0s  model` | `⚡ 42.5 t/s  ⏱ TTFT 312ms  ↓ 1.2K in  ↑ 639 out  ○ cr 200  ▹ 15.0s  [model]` |
| 条件显示 | 输入为 0 时隐藏 `↓`，缓存为 0 时隐藏 `○` | 固定显示所有指标 |
| 可见性配置 | 无 | `visible` 对象控制每个指标的显示/隐藏 |
| 保留时长 | idle 后固定 5 秒清空 | `holdDurationMs=0` 时永久显示 |
| 刷新间隔 | 1000ms | 200ms |

---

## 关键技术发现（开发过程中的源码分析）

### OpenCode 插件系统

| 发现 | 来源 |
|------|------|
| TUI 插件必须 default export `{ id, tui }` | `packages/opencode/src/plugin/shared.ts:272-303` |
| `tui.json` 和 `opencode.json` 是独立的配置系统 | `packages/opencode/src/cli/cmd/tui/config/tui.ts` |
| `@opentui/solid` JSX 需要 Bun preload + 本地安装 | `packages/opencode/bunfig.toml` |
| Slot 注册有 `id?: never` 约束，不能自定义 id | `packages/plugin/src/tui.ts:374-385` |

### OpenCode Token 系统

| 发现 | 来源 |
|------|------|
| 内部估算使用 `CHARS_PER_TOKEN = 4` | `packages/opencode/src/util/token.ts` |
| 精确 token 来自 AI SDK `usage` 对象 | `packages/opencode/src/session/session.ts:getUsage()` |
| `AssistantMessage.tokens.input` 已减去 cache tokens | 同上 |
| 流式中不做 token 计数（仅字符串拼接） | `packages/opencode/src/cli/cmd/tui/context/sync.tsx` |

### OpenCode Event 系统

| 发现 | 来源 |
|------|------|
| `message.part.delta` 仅含 `{ sessionID, messageID, partID, field, delta }` | `packages/opencode/src/session/message-v2.ts:625-634` |
| `session.status` 含 `{ sessionID, status: { type: "busy"\|"idle"\|"retry" } }` | `packages/opencode/src/session/status.ts` |
| `message.updated` 含完整 Message 对象（含 tokens） | `packages/opencode/src/session/message-v2.ts:606-612` |
| 事件到达顺序不保证（assistant 可能先于 user） | 实际测试发现 |

---

## 参考

- OpenCode 官方 TUI 插件示例: `opencode/.opencode/plugins/tui-smoke.tsx`
- `@opentui/solid` 文档: https://github.com/anomalyco/opentui
- TuiPluginApi 类型: `@opencode-ai/plugin/tui`
- opencode-hud 参考实现: `github.com/Alaye-Dong/opencode-hud`
- 项目设计文档: `docs/superpowers/specs/2026-04-28-opencode-bar-design.md`
- 实施计划: `docs/superpowers/plans/2026-04-28-opencode-bar.md`
