# opencode-bar 设计规格

> 日期: 2026-04-28
> 类型: OpenCode TUI 插件
> 目标: 在 OpenCode TUI 底部状态栏实时显示单次 LLM API 请求的 token 性能指标

## 一、产品定位

opencode-bar 是一个 OpenCode TUI 插件，在 `home_footer` 插槽中嵌入持久状态栏，**在单次请求**的流式过程中实时更新 token 吞吐量、首 token 延迟、输入/输出 token 数、缓存命中 token 数及请求运行时间。

**范围**：仅追踪当前活跃请求（单次 API 调用）。请求结束后保留显示 5 秒然后清空。未发起请求或切换 session 时显示空白。

**会话过滤**：仅追踪主 session（`parentID === null | undefined`）的直接请求。子 session（如 background task 调用的 explore 子任务）的请求暂不追踪。通过 `Session.parentID` 字段识别主/子 session。详见 [十、扩展接口](#十扩展接口)。

## 二、显示格式

```
⚡ 42.5 t/s  ⏱ TTFT 312ms  📥 1.2K in  📤 639 out  💾 cr 200  ⏳ 15.0s  [claude-sonnet-4]
```

- `⚡` token 速度（output + reasoning tokens / 流式累计时间）
- `⏱` 首 token 延迟（首 text delta 到达时间 − 请求开始时间）
- `📥` 输入总 tokens（不含缓存在内的净输入）
- `📤` 输出总 tokens（含 reasoning）
- `💾` 缓存读取 tokens（cr = cache read）
- `⏳` 当前请求运行时间
- `[...]` 模型标识（`providerID/modelID`）

无活跃请求时 footer 显示为空白（不渲染自定义内容，回退到 OpenCode 默认 footer）。

## 三、架构

### 3.1 整体结构

```
TuiPlugin 入口
  ├── 事件监听层 (api.event.on)
  ├── 状态管理层 (当前活跃请求的 RequestMetrics)
  ├── 定时渲染层 (setInterval, 默认 1000ms 间隔)
  └── SolidJS 组件 (home_footer 插槽)
```

### 3.2 文件结构

```
opencode-bar/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts          # TuiPlugin 入口，插槽注册，主流程
│   ├── types.ts          # RequestMetrics 等类型定义
│   ├── metrics.ts        # 纯函数：token 估算、时间计算、格式化
│   ├── config.ts         # 配置读取
│   ├── logger.ts         # 调试日志（可选）
│   └── components/
│       └── BarFooter.tsx  # SolidJS 状态栏组件
├── tests/
│   ├── metrics.test.ts
│   └── integration.test.ts
└── .opencode/
    └── opencode-bar.json # 默认配置
```

## 四、数据模型

### 4.1 RequestMetrics（单次请求指标）

```typescript
interface RequestMetrics {
  sessionID: string
  messageID: string                  // 当前 assistant 消息 ID
  modelID: string
  providerID: string

  // 时间
  requestStartTime: number           // 请求开始时标 (performance.now)
  firstTokenTime: number | null      // 首个 text delta 到达时标
  lastDeltaTime: number | null       // 最近一次 delta 到达时标
  completeTime: number | null        // idle 时标

  // Token 计数
  estimatedOutputTokens: number      // 基于 delta 文本长度估算
  exactInputTokens: number           // 从 AssistantMessage.tokens 获取
  exactOutputTokens: number
  exactCacheReadTokens: number
  exactCacheWriteTokens: number
  exactReasoningTokens: number
  hasExactTokens: boolean            // 是否已收到精确值

  // 状态
  isStreaming: boolean               // 是否仍在流式输出中
  isComplete: boolean                // 请求是否已完成（idle）
}
```

### 4.2 全局状态

```typescript
let currentRequest: RequestMetrics | null = null  // 仅追踪当前活跃请求
```

## 五、事件处理

| 事件 | 触发时机 | 处理逻辑 |
|------|---------|---------|
| `session.status` | 会话状态变更 | `status.type === "busy"` → 重置 `currentRequest = null`（新请求开始标记）。`status.type === "idle"` → 若 `currentRequest` 存在，标记 `isComplete = true`，记录 `completeTime`，5 秒后清空 |
| `message.updated` (user) | 用户消息持久化 | 初始化 `RequestMetrics`：创建新对象，设置 `requestStartTime = performance.now()`，提取 sessionID |
| `message.part.delta` | 流式文本 delta 到达 | 若 `currentRequest === null` 则懒初始化 metrics。累加 `estimatedOutputTokens += delta.length / 4`（与 OpenCode 内部估算一致）。若 `firstTokenTime === null` 则记录。更新 `lastDeltaTime` |
| `message.updated` (assistant) | 助手消息完成 | 从 `Message.tokens` 提取 `input`、`output`、`reasoning`、`cache.read`、`cache.write` 覆盖精确值；提取 `modelID`、`providerID`；设置 `hasExactTokens = true` |

**Token 估算方式**：与 OpenCode 内部保持一致，使用 `CHARS_PER_TOKEN = 4` 的启发式估算（`estimatedOutputTokens += delta.length / 4`）。收到精确 `AssistantMessage.tokens` 后立即覆盖。

**多请求并发处理**：若在已有活跃请求期间又收到新的 busy 事件，旧请求被丢弃，开始追踪新请求。

## 六、渲染机制

### 6.1 插槽注册

TUI 插件启动时注册 `home_footer` 插槽，模式 `single_winner`，优先级 `order: 100`。

### 6.2 定时刷新

```typescript
setInterval(() => {
  if (currentRequest) {
    updateSignal(currentRequest)  // 触发 SolidJS 组件重渲染
  }
}, config.refreshIntervalMs)  // 默认 1000ms
```

### 6.3 SolidJS 组件

`BarFooter` 组件订阅 `requestSignal`，当 `currentRequest !== null` 时渲染格式化后的 footer 行。`currentRequest === null` 时返回 `null`（footer 回退到 OpenCode 默认）。

## 七、配置

### 7.1 配置文件

位置：`~/.config/opencode/opencode-bar.json`（全局）或 `.opencode/opencode-bar.json`（项目级）

```jsonc
{
  "refreshIntervalMs": 1000,   // UI 刷新间隔（毫秒），默认 1000ms
  "holdDurationMs": 5000,      // idle 后保留显示时长（毫秒）
  "estimationRatio": 4.0       // 字符/token 估算比率，默认 4.0
}
```

### 7.2 用户安装方式

在 `.opencode/opencode.json` 中添加：

```jsonc
{
  "plugin": ["opencode-bar@latest"]
}
```

## 八、构建与发布

- **运行时**: Bun
- **构建工具**: `tsup`（输出 ESM，bundle `@opencode-ai/plugin` 类型为 external）
- **UI 框架**: SolidJS（与 OpenCode TUI 一致）
- **发布**: npm 包，通过 GitHub Actions CI/CD 自动发布
- **package.json** 中声明 `"oc-plugin": ["tui"]`

## 九、异常处理

| 场景 | 策略 |
|------|------|
| 事件丢失（未收到 busy） | `message.part.delta` 到达时懒初始化 `RequestMetrics` |
| 无精确 token 数据 | 始终使用估算值渲染，`hasExactTokens` 保持 false |
| 负 token 值 | 钳制为 0 |
| 配置读取失败 | 使用默认值，静默回退 |
| 插件加载失败 | 不影响 OpenCode 正常运行，footer 回退到默认 |

## 十、扩展接口

### 10.1 会话过滤钩子

当前实现仅追踪主 session，子 session 请求被忽略。预留 `shouldTrack` 策略接口供后续扩展：

```typescript
/**
 * 判断是否应对该 session 的请求进行指标追踪。
 * 默认实现：仅追踪主 session（无 parentID）。
 * 后续可扩展为：追踪特定子 agent、追踪所有 session 等。
 */
type SessionFilter = (session: { id: string; parentID?: string | null }) => boolean

// 默认实现
const defaultFilter: SessionFilter = (session) => !session.parentID
```

### 10.2 扩展点说明

| 扩展点 | 位置 | 用途 | 优先级 |
|--------|------|------|--------|
| `SessionFilter` | `src/index.ts` 事件处理入口 | 判断是否追踪某 session 的请求 | P0 — 已实现默认策略 |
| `BeforeRequest` | 未来 `RequestMetrics` 初始化前 | 请求开始前的拦截/修改 | P1 — 后续迭代 |
| `AfterRequest` | 未来 idle 事件处理中 | 请求完成后的数据回调（如发送到外部服务） | P1 — 后续迭代 |
| 子 session 追踪 | 后续迭代 | 支持将子 session 请求纳入指标统计 | P2 — 后续迭代 |

### 10.3 子 Session 识别

OpenCode Session 通过 `parentID` 字段标识父子关系。后台任务（如 explore 子 agent）创建的 session 具有非空 `parentID`：

```typescript
// session.created / session.updated 事件中的 Session 结构
interface Session {
  id: string
  parentID?: string | null   // null/undefined = 主 session，非空 = 子 session
  // ...
}
```

当前实现通过检查 `parentID` 为 `null` 或 `undefined` 来判定主 session。
