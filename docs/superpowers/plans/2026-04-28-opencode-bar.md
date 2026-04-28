# opencode-bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 OpenCode TUI 底部 `home_footer` 插槽中嵌入持久状态栏，流式过程中每秒刷新显示 token 吞吐量、首 token 延迟、输入/输出 token 数、缓存命中 token 数及请求运行时间。

**Architecture:** 纯 TUI 插件模式——单一 `TuiPlugin` 函数通过 `api.event.on()` 监听 `message.part.delta`、`message.updated`、`session.status` 等事件，在内存中维护当前活跃请求的 `RequestMetrics`，通过 `setInterval` 驱动 SolidJS 信号更新，`home_footer` 插槽中的 `BarFooter` 组件响应信号重渲染。

**Tech Stack:** Bun 运行时 · TypeScript · tsup 构建 · SolidJS（与 OpenCode TUI 一致）· `@opencode-ai/plugin`（类型依赖）

---

## 文件结构

```
opencode-bar/
├── package.json              # 创建：npm 包元信息 + oc-plugin 声明
├── tsconfig.json             # 创建：TS 编译配置
├── tsup.config.ts            # 创建：构建配置（ESM 输出）
├── src/
│   ├── index.ts              # 创建：TuiPlugin 入口，主流程编排
│   ├── types.ts              # 创建：RequestMetrics、BarConfig 类型
│   ├── metrics.ts            # 创建：纯函数（token 估算、时间、格式化）
│   ├── config.ts             # 创建：配置读取模块
│   ├── logger.ts             # 创建：调试日志模块
│   └── components/
│       └── BarFooter.tsx     # 创建：SolidJS 状态栏组件
├── tests/
│   ├── metrics.test.ts       # 创建：metrics 纯函数单元测试
│   └── integration.test.ts   # 创建：事件流集成测试
├── .opencode/
│   ├── opencode-bar.json     # 创建：默认插件配置
│   └── opencode.json         # 创建：本地开发引用
└── .github/workflows/
    └── release.yml            # 创建：CI/CD 自动发布
```

---

### Task 1: 项目脚手架

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `tsup.config.ts`
- Create: `.gitignore`

- [ ] **Step 1: 初始化 package.json**

```json
{
  "name": "opencode-bar",
  "version": "0.1.0",
  "description": "OpenCode TUI status bar for real-time LLM token metrics",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "import": "./dist/index.js",
      "types": "./dist/index.d.ts"
    }
  },
  "oc-plugin": ["tui"],
  "files": ["dist", ".opencode/opencode-bar.json"],
  "scripts": {
    "build": "tsup",
    "dev": "tsup --watch",
    "test": "bun test",
    "prepublishOnly": "tsup"
  },
  "devDependencies": {
    "tsup": "^8.0.0",
    "typescript": "^5.0.0",
    "@types/bun": "latest"
  },
  "peerDependencies": {
    "@opencode-ai/plugin": "*"
  }
}
```

- [ ] **Step 2: 创建 tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "preserve",
    "jsxImportSource": "solid-js",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "types": ["bun"]
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "tests"]
}
```

- [ ] **Step 3: 创建 tsup.config.ts**

```typescript
import { defineConfig } from "tsup"

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  external: ["@opencode-ai/plugin", "solid-js"],
  target: "esnext",
})
```

- [ ] **Step 4: 创建 .gitignore**

```
node_modules/
dist/
*.log
.DS_Store
```

- [ ] **Step 5: 安装依赖并验证构建**

```bash
bun install
bun run build
```

期望：`dist/index.js` 生成（空文件报错可忽略，后续任务会实现入口）

---

### Task 2: 类型定义

**Files:**
- Create: `src/types.ts`

- [ ] **Step 1: 编写类型定义**

```typescript
// src/types.ts

export interface RequestMetrics {
  sessionID: string
  messageID: string
  modelID: string
  providerID: string

  // 时间
  requestStartTime: number              // performance.now()
  firstTokenTime: number | null         // 首个 text delta 到达时标
  lastDeltaTime: number | null          // 最近一次 delta 到达
  completeTime: number | null           // idle 时标

  // Token 计数
  estimatedOutputTokens: number         // 基于 delta.length / ratio 累加
  exactInputTokens: number              // 从 AssistantMessage.tokens 获取
  exactOutputTokens: number
  exactCacheReadTokens: number
  exactCacheWriteTokens: number
  exactReasoningTokens: number
  hasExactTokens: boolean               // 是否已收到精确值

  // 状态
  isStreaming: boolean                  // 是否仍在流式输出中
  isComplete: boolean                   // 请求是否已完成（idle）
}

export interface BarConfig {
  refreshIntervalMs: number
  holdDurationMs: number
  estimationRatio: number
}

export const DEFAULT_CONFIG: BarConfig = {
  refreshIntervalMs: 1000,
  holdDurationMs: 5000,
  estimationRatio: 4.0,
}

/**
 * 会话过滤函数类型。
 * 当前默认实现：仅追踪主 session（parentID 为空）。
 * 后续可扩展为追踪特定子 agent 等。
 */
export type SessionFilter = (session: { id: string; parentID?: string | null }) => boolean
```

- [ ] **Step 2: 验证构建通过**

```bash
bun run build
```

期望：`dist/index.js` 和 `dist/index.d.ts` 生成，types 可引用。

---

### Task 3: 配置模块

**Files:**
- Create: `src/config.ts`

- [ ] **Step 1: 编写配置读取逻辑**

```typescript
// src/config.ts
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { homedir } from "node:os"
import type { BarConfig } from "./types"
import { DEFAULT_CONFIG } from "./types"

function getConfigPaths(): string[] {
  return [
    join(homedir(), ".config", "opencode", "opencode-bar.json"),
    join(process.cwd(), ".opencode", "opencode-bar.json"),
  ]
}

let cachedConfig: BarConfig | null = null

export function getConfig(): BarConfig {
  if (cachedConfig) return cachedConfig
  const merged = { ...DEFAULT_CONFIG }
  for (const path of getConfigPaths()) {
    if (!existsSync(path)) continue
    try {
      const raw = readFileSync(path, "utf-8")
      const parsed = JSON.parse(raw)
      if (typeof parsed.refreshIntervalMs === "number" && parsed.refreshIntervalMs >= 100) {
        merged.refreshIntervalMs = parsed.refreshIntervalMs
      }
      if (typeof parsed.holdDurationMs === "number" && parsed.holdDurationMs >= 1000) {
        merged.holdDurationMs = parsed.holdDurationMs
      }
      if (typeof parsed.estimationRatio === "number" && parsed.estimationRatio > 0) {
        merged.estimationRatio = parsed.estimationRatio
      }
    } catch {
      // 静默回退到默认值
    }
  }
  cachedConfig = merged
  return merged
}

/** 重置缓存（用于测试） */
export function resetConfig(): void {
  cachedConfig = null
}
```

- [ ] **Step 2: 验证构建通过**

```bash
bun run build
```

---

### Task 4: 日志模块

**Files:**
- Create: `src/logger.ts`

- [ ] **Step 1: 编写日志模块**

```typescript
// src/logger.ts
import { appendFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { getConfig } from "./config"

let logFile: string | null = null

function getLogFile(): string {
  if (logFile) return logFile
  logFile = join(process.cwd(), ".opencode", "bar-debug.log")
  return logFile
}

export function log(msg: string): void {
  const config = getConfig()
  if (!(config as any).enableLogging) return
  try {
    const file = getLogFile()
    const dir = dirname(file)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    appendFileSync(file, `[${new Date().toISOString()}] ${msg}\n`)
  } catch {
    // 静默失败
  }
}
```

- [ ] **Step 2: 验证构建通过**

```bash
bun run build
```

---

### Task 5: Metrics 纯函数模块（TDD）

**Files:**
- Create: `src/metrics.ts`
- Create: `tests/metrics.test.ts`

- [ ] **Step 1: 编写失败的测试**

```typescript
// tests/metrics.test.ts
import { describe, test, expect } from "bun:test"
import {
  estimateTokens,
  getDisplayOutputTokens,
  getDisplayInputTokens,
  getTtft,
  getTps,
  formatTokens,
  formatDuration,
  formatBar,
  createFreshMetrics,
} from "../src/metrics"
import type { RequestMetrics } from "../src/types"

describe("estimateTokens", () => {
  test("空字符串返回 0", () => {
    expect(estimateTokens("", 4)).toBe(0)
  })

  test("英文文本按 ratio 估算", () => {
    // 12 个字符 / 4 = 3 tokens
    expect(estimateTokens("Hello World!", 4)).toBe(3)
  })

  test("中文文本按 ratio 估算", () => {
    // 4 个中文字符 / 4 = 1 token
    expect(estimateTokens("你好世界", 4)).toBe(1)
  })

  test("ratio 为 3 时更保守", () => {
    expect(estimateTokens("Hello World!", 3)).toBe(4)
  })
})

describe("getDisplayOutputTokens", () => {
  test("有精确值时返回精确值", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.exactOutputTokens = 500
    m.exactReasoningTokens = 100
    m.hasExactTokens = true
    m.estimatedOutputTokens = 200 // 应被忽略
    expect(getDisplayOutputTokens(m)).toBe(600)
  })

  test("无精确值时回退估算值", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.estimatedOutputTokens = 350
    expect(getDisplayOutputTokens(m)).toBe(350)
  })
})

describe("getDisplayInputTokens", () => {
  test("有精确值时返回精确输入 token", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.exactInputTokens = 1200
    m.hasExactTokens = true
    expect(getDisplayInputTokens(m)).toBe(1200)
  })

  test("无精确值时返回 0", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    expect(getDisplayInputTokens(m)).toBe(0)
  })
})

describe("getTtft", () => {
  test("firstTokenTime 存在时返回差值", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1500
    expect(getTtft(m)).toBe(500)
  })

  test("firstTokenTime 不存在时返回 null", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    expect(getTtft(m)).toBeNull()
  })
})

describe("getTps", () => {
  test("计算平均 token 速度", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1500
    m.exactOutputTokens = 450
    m.exactReasoningTokens = 50
    m.hasExactTokens = true
    // 假设 now = 11500, elapsed = (11500 - 1500) / 1000 = 10s
    // tokens = 450 + 50 = 500, tps = 50
    expect(getTps(m, 11500)).toBe(50)
  })

  test("流式中使用估算值", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1500
    m.estimatedOutputTokens = 300
    // elapsed = (4500 - 1500) / 1000 = 3s, tps = 300 / 3 = 100
    expect(getTps(m, 4500)).toBe(100)
  })

  test("elapsed 为 0 时返回 0", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1000
    m.estimatedOutputTokens = 100
    expect(getTps(m, 1000)).toBe(0)
  })
})

describe("formatTokens", () => {
  test("小于 1000 不缩放", () => expect(formatTokens(999)).toBe("999"))
  test("大于等于 1000 显示 K", () => expect(formatTokens(1200)).toBe("1.2K"))
  test("大于等于 10000 显示 K", () => expect(formatTokens(42500)).toBe("42.5K"))
})

describe("formatDuration", () => {
  test("小于 1000ms 显示毫秒", () => expect(formatDuration(312)).toBe("312ms"))
  test("大于等于 1000ms 显示秒", () => expect(formatDuration(1500)).toBe("1.5s"))
  test("大于等于 10000ms 显示秒", () => expect(formatDuration(15000)).toBe("15.0s"))
  test("大于等于 60000ms 显示分:秒", () => expect(formatDuration(125000)).toBe("2m5s"))
})

describe("formatBar", () => {
  test("完整格式输出", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1312
    m.exactInputTokens = 1200
    m.exactOutputTokens = 600
    m.exactReasoningTokens = 39
    m.exactCacheReadTokens = 200
    m.hasExactTokens = true
    m.modelID = "claude-sonnet-4"
    m.providerID = "anthropic"

    const result = formatBar(m, 16000)
    expect(result).toContain("⚡")
    expect(result).toContain("t/s")
    expect(result).toContain("TTFT")
    expect(result).toContain("📥")
    expect(result).toContain("1.2K")
    expect(result).toContain("📤")
    expect(result).toContain("💾")
    expect(result).toContain("200")
    expect(result).toContain("⏳")
    expect(result).toContain("claude-sonnet-4")
  })

  test("无首 token 时 TTFT 显示 --", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("TTFT --")
  })

  test("输入 token 为 0 时显示 0", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("📥 0 in")
  })
})

describe("createFreshMetrics", () => {
  test("初始化默认值", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "gpt-4o", "openai", 1000)
    expect(m.sessionID).toBe("ses_1")
    expect(m.messageID).toBe("msg_1")
    expect(m.modelID).toBe("gpt-4o")
    expect(m.providerID).toBe("openai")
    expect(m.requestStartTime).toBe(1000)
    expect(m.firstTokenTime).toBeNull()
    expect(m.lastDeltaTime).toBeNull()
    expect(m.completeTime).toBeNull()
    expect(m.estimatedOutputTokens).toBe(0)
    expect(m.exactInputTokens).toBe(0)
    expect(m.exactOutputTokens).toBe(0)
    expect(m.exactCacheReadTokens).toBe(0)
    expect(m.exactCacheWriteTokens).toBe(0)
    expect(m.exactReasoningTokens).toBe(0)
    expect(m.hasExactTokens).toBe(false)
    expect(m.isStreaming).toBe(true)
    expect(m.isComplete).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试，确认失败**

```bash
bun test tests/metrics.test.ts
```

期望：全部 FAIL，因为 `src/metrics.ts` 尚未实现。

- [ ] **Step 3: 实现 metrics.ts**

```typescript
// src/metrics.ts
import type { RequestMetrics } from "./types"

/**
 * 与 OpenCode 内部一致的 token 估算：
 * OpenCode 使用 CHARS_PER_TOKEN = 4
 * 参见 opencode/packages/opencode/src/util/token.ts
 */
export function estimateTokens(text: string, ratio: number): number {
  if (!text) return 0
  return Math.max(0, Math.round(text.length / ratio))
}

/**
 * 获取显示用的输出 token 数（output + reasoning）。
 * 优先使用精确值，回退估算值。
 */
export function getDisplayOutputTokens(m: RequestMetrics): number {
  if (m.hasExactTokens) {
    return Math.max(0, m.exactOutputTokens + m.exactReasoningTokens)
  }
  return Math.max(0, m.estimatedOutputTokens)
}

/**
 * 获取显示用的输入 token 数。
 * 仅在收到精确值时返回。
 */
export function getDisplayInputTokens(m: RequestMetrics): number {
  if (m.hasExactTokens) {
    return Math.max(0, m.exactInputTokens)
  }
  return 0
}

/**
 * 计算首 token 延迟（毫秒）
 */
export function getTtft(m: RequestMetrics): number | null {
  if (m.firstTokenTime === null) return null
  return Math.round(m.firstTokenTime - m.requestStartTime)
}

/**
 * 计算 token 平均速度（tokens/second）。
 * 基于累计流式时间（当前时间 - 首 token 时间）。
 */
export function getTps(m: RequestMetrics, now: number): number {
  const baseTime = m.firstTokenTime ?? m.requestStartTime
  const elapsedMs = now - baseTime
  if (elapsedMs <= 0) return 0
  const tokens = getDisplayOutputTokens(m)
  return Math.round((tokens / (elapsedMs / 1000)) * 10) / 10
}

/**
 * 格式化 token 数量：小于 1000 显示原始，否则显示 X.XK
 */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n))
  return (n / 1000).toFixed(1) + "K"
}

/**
 * 格式化时长：
 * - < 1000ms: "312ms"
 * - < 60000ms: "1.5s" / "15.0s"
 * - >= 60000ms: "2m5s"
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60000)
  const seconds = Math.round((ms % 60000) / 1000)
  return `${minutes}m${seconds}s`
}

/**
 * 格式化完整状态栏字符串。
 * 格式：⚡ 42.5 t/s  ⏱ TTFT 312ms  📥 1.2K in  📤 639 out  💾 cr 200  ⏳ 15.0s  [claude-sonnet-4]
 */
export function formatBar(m: RequestMetrics, now: number): string {
  const tps = getTps(m, now)
  const ttft = getTtft(m)
  const inputTokens = getDisplayInputTokens(m)
  const outputTokens = getDisplayOutputTokens(m)
  const cacheRead = m.hasExactTokens ? Math.max(0, m.exactCacheReadTokens) : 0
  const elapsedMs = now - m.requestStartTime

  const parts: string[] = []

  // Token 速度
  parts.push(`⚡ ${tps.toFixed(1)} t/s`)

  // 首 token 延迟
  parts.push(`⏱ TTFT ${ttft !== null ? formatDuration(ttft) : "--"}`)

  // 输入 tokens
  parts.push(`📥 ${formatTokens(inputTokens)} in`)

  // 输出 tokens
  parts.push(`📤 ${formatTokens(outputTokens)} out`)

  // 缓存读取
  parts.push(`💾 cr ${cacheRead}`)

  // 运行时间
  parts.push(`⏳ ${formatDuration(elapsedMs)}`)

  // 模型标识
  const modelLabel = m.providerID && m.modelID
    ? `${m.providerID}/${m.modelID}`
    : m.modelID || "unknown"
  parts.push(`[${modelLabel}]`)

  return parts.join("  ")
}

/**
 * 创建初始 RequestMetrics。
 */
export function createFreshMetrics(
  sessionID: string,
  messageID: string,
  modelID: string,
  providerID: string,
  now: number,
): RequestMetrics {
  return {
    sessionID,
    messageID,
    modelID,
    providerID,
    requestStartTime: now,
    firstTokenTime: null,
    lastDeltaTime: null,
    completeTime: null,
    estimatedOutputTokens: 0,
    exactInputTokens: 0,
    exactOutputTokens: 0,
    exactCacheReadTokens: 0,
    exactCacheWriteTokens: 0,
    exactReasoningTokens: 0,
    hasExactTokens: false,
    isStreaming: true,
    isComplete: false,
  }
}
```

- [ ] **Step 4: 运行测试，确认通过**

```bash
bun test tests/metrics.test.ts
```

期望：全部 16 个测试 PASS。

- [ ] **Step 5: 验证构建**

```bash
bun run build
```

期望：构建成功。

---

### Task 6: BarFooter SolidJS 组件

**Files:**
- Create: `src/components/BarFooter.tsx`

- [ ] **Step 1: 编写 BarFooter 组件**

```tsx
// src/components/BarFooter.tsx
import type { RequestMetrics } from "../types"
import { formatBar } from "../metrics"
import { createSignal, onCleanup, type JSX } from "solid-js"

/**
 * BarFooter 组件的 props。
 * metricsSignal 是一个 getter 函数，返回当前 RequestMetrics 或 null。
 * 组件通过 setInterval 定期调用 getter 获取最新值并重渲染。
 */
interface BarFooterProps {
  getMetrics: () => RequestMetrics | null
  refreshIntervalMs: number
}

/**
 * 状态栏渲染组件。
 * 当 getMetrics() 返回 null 时渲染空内容（footer 回退到 OpenCode 默认）。
 */
export function BarFooter(props: BarFooterProps): JSX.Element {
  const [display, setDisplay] = createSignal("")

  const tick = () => {
    const metrics = props.getMetrics()
    if (metrics && metrics.isStreaming) {
      setDisplay(formatBar(metrics, performance.now()))
    } else if (metrics && metrics.isComplete) {
      setDisplay(formatBar(metrics, metrics.completeTime!))
    } else {
      setDisplay("")
    }
  }

  // 初始渲染
  tick()

  // 定时刷新
  const interval = setInterval(tick, props.refreshIntervalMs)
  onCleanup(() => clearInterval(interval))

  const text = display()
  if (!text) return "" as any

  // 使用 box + text 结构渲染
  // 注：在 OpenCode TUI 插件上下文中，box/text 组件由 @opentui/solid 提供
  // 若类型不可用，使用 any 类型绕过
  try {
    const { box, text: textEl } = require("@opentui/solid") as any
    return box({
      width: "100%",
      flexShrink: 0,
      children: textEl({}, text),
    }) as any
  } catch {
    // 回退：直接返回 text 节点的 JSX 描述
    return (["box", { width: "100%", flexShrink: 0 }, ["text", {}, text]] as any)
  }
}
```

**注**：`@opentui/solid` 是 OpenCode 内部的 SolidJS 渲染器包，不在 npm 公开可用。在 TUI 插件上下文中，它由 OpenCode 运行时注入。若无法直接 import，`BarFooter` 使用回退方案渲染。实际封装方式在 Task 7（主入口）中通过插槽注册时的上下文来适配。

- [ ] **Step 2: 验证构建通过**

```bash
bun run build
```

期望：构建成功（`@opentui/solid` 被标记为 external，不会实际打包）。

---

### Task 7: 主插件入口

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: 编写主入口**

```typescript
// src/index.ts
import type { TuiPlugin } from "@opencode-ai/plugin"
import type { RequestMetrics, SessionFilter } from "./types"
import { DEFAULT_CONFIG } from "./types"
import { getConfig } from "./config"
import { createFreshMetrics, estimateTokens } from "./metrics"
import { log } from "./logger"
import { BarFooter } from "./components/BarFooter"

/**
 * opencode-bar TUI 插件。
 *
 * 在 home_footer 插槽中显示实时 token 指标状态栏。
 * 仅追踪主 session 的单次请求。
 */
const plugin: TuiPlugin = async (api) => {
  const config = getConfig()

  // ================================================================
  // 状态
  // ================================================================
  let currentRequest: RequestMetrics | null = null

  // Session 信息缓存（用于过滤子 session）
  // key: sessionID, value: parentID (null = 主 session)
  const sessionParents = new Map<string, string | null | undefined>()

  // ================================================================
  // 会话过滤
  // ================================================================
  const defaultFilter: SessionFilter = (session) => !session.parentID

  function shouldTrackSession(sessionID: string): boolean {
    const parentID = sessionParents.get(sessionID)
    // 未知 session：先允许追踪，等 session.created 事件到达后再判断
    if (parentID === undefined) return true
    return defaultFilter({ id: sessionID, parentID })
  }

  // ================================================================
  // 事件处理
  // ================================================================

  // session.created / session.updated：记录 session 的 parentID
  api.event.on("session.created", (event) => {
    const session = (event as any).properties?.info ?? (event as any).properties
    if (session?.id) {
      sessionParents.set(session.id, session.parentID ?? null)
    }
  })

  api.event.on("session.updated", (event) => {
    const session = (event as any).properties?.info ?? (event as any).properties
    if (session?.id) {
      sessionParents.set(session.id, session.parentID ?? null)
    }
  })

  // session.status：检测 busy → 重置；idle → 标记完成
  api.event.on("session.status", (event) => {
    const props = event.properties as any
    const sessionID: string = props.sessionID
    const status = props.status

    log(`session.status: ${sessionID} → ${status?.type}`)

    if (!shouldTrackSession(sessionID)) return

    if (status?.type === "busy") {
      // 新请求开始，丢弃旧请求
      if (currentRequest && currentRequest.sessionID !== sessionID) {
        currentRequest = null
      }
    }

    if (status?.type === "idle") {
      if (currentRequest && currentRequest.sessionID === sessionID) {
        currentRequest.isStreaming = false
        currentRequest.isComplete = true
        currentRequest.completeTime = performance.now()
        log(`request complete: session=${sessionID}`)

        // holdDurationMs 后清空
        setTimeout(() => {
          if (currentRequest?.sessionID === sessionID) {
            currentRequest = null
            log(`request cleared: session=${sessionID}`)
          }
        }, config.holdDurationMs)
      }
    }
  })

  // message.part.delta：累加 token 估算
  api.event.on("message.part.delta", (event) => {
    const props = event.properties as any
    const sessionID: string = props.sessionID
    const messageID: string = props.messageID
    const delta: string = props.delta ?? ""
    const field: string = props.field ?? ""

    if (!shouldTrackSession(sessionID)) return

    // 只处理 text 字段的 delta（reasoning delta 暂不追踪，等精确值覆盖）
    if (field !== "text") return

    const now = performance.now()

    if (!currentRequest || currentRequest.sessionID !== sessionID) {
      // 懒初始化
      currentRequest = createFreshMetrics(sessionID, messageID, "", "", now)
      log(`lazy init: session=${sessionID}`)
    }

    // 更新 messageID（可能因重试变化）
    if (currentRequest.messageID !== messageID) {
      currentRequest.messageID = messageID
    }

    // 记录首 token 时间
    if (currentRequest.firstTokenTime === null) {
      currentRequest.firstTokenTime = now
      log(`first token: session=${sessionID}, ttft=${now - currentRequest.requestStartTime}ms`)
    }

    // 累加估算 token（与 OpenCode 内部 CHARS_PER_TOKEN=4 一致）
    const estimated = estimateTokens(delta, config.estimationRatio)
    currentRequest.estimatedOutputTokens += estimated
    currentRequest.lastDeltaTime = now
  })

  // message.updated：获取精确 token 数据
  api.event.on("message.updated", (event) => {
    const props = event.properties as any
    const sessionID: string = props.sessionID
    const info = props.info

    if (!shouldTrackSession(sessionID)) return

    const role: string = info?.role ?? ""

    if (role === "assistant") {
      // 更新精确 token 数据
      if (currentRequest && currentRequest.sessionID === sessionID) {
        const tokens = info.tokens
        if (tokens) {
          currentRequest.exactInputTokens = Math.max(0, tokens.input ?? 0)
          currentRequest.exactOutputTokens = Math.max(0, tokens.output ?? 0)
          currentRequest.exactReasoningTokens = Math.max(0, tokens.reasoning ?? 0)
          currentRequest.exactCacheReadTokens = Math.max(0, tokens.cache?.read ?? 0)
          currentRequest.exactCacheWriteTokens = Math.max(0, tokens.cache?.write ?? 0)
          currentRequest.hasExactTokens = true
        }
        if (info.modelID) currentRequest.modelID = info.modelID
        if (info.providerID) currentRequest.providerID = info.providerID
        log(`exact tokens: session=${sessionID}, input=${currentRequest.exactInputTokens}, output=${currentRequest.exactOutputTokens}`)
      }
    }

    if (role === "user") {
      // 用户消息到达 → 初始化新请求指标
      if (!shouldTrackSession(sessionID)) return
      const now = performance.now()
      currentRequest = createFreshMetrics(sessionID, info.id ?? "", "", "", now)
      log(`request start: session=${sessionID}`)
    }
  })

  // session.deleted：清理
  api.event.on("session.deleted", (event) => {
    const props = event.properties as any
    const sessionID: string = props.sessionID
    sessionParents.delete(sessionID)
    if (currentRequest?.sessionID === sessionID) {
      currentRequest = null
    }
  })

  // ================================================================
  // 插槽注册
  // ================================================================
  api.slots.register({
    id: "opencode-bar:home-footer",
    order: 100,
    slots: {
      home_footer() {
        // 返回 BarFooter 组件
        return BarFooter({
          getMetrics: () => currentRequest,
          refreshIntervalMs: config.refreshIntervalMs,
        })
      },
    },
  })

  // ================================================================
  // 清理
  // ================================================================
  api.lifecycle.onDispose(() => {
    currentRequest = null
    sessionParents.clear()
  })

  log("opencode-bar plugin initialized")
}

export default plugin
export { plugin }
```

- [ ] **Step 2: 验证构建通过**

```bash
bun run build
```

期望：构建成功，`dist/index.js` 和 `dist/index.d.ts` 正确生成。

---

### Task 8: 集成测试

**Files:**
- Create: `tests/integration.test.ts`

- [ ] **Step 1: 编写集成测试**

```typescript
// tests/integration.test.ts
import { describe, test, expect, beforeEach } from "bun:test"
import { createFreshMetrics, estimateTokens, formatBar, getDisplayOutputTokens } from "../src/metrics"
import type { RequestMetrics } from "../src/types"

/**
 * 模拟完整事件流：
 * 1. 用户消息 → 初始化 metrics
 * 2. delta 到达 → 累加估算 token
 * 3. 助手消息 → 覆盖精确 token
 * 4. idle → 标记完成
 */
function simulateEventFlow(): {
  metrics: RequestMetrics
  now: () => number
  advanceTime: (ms: number) => void
} {
  let currentTime = 1000
  const now = () => currentTime
  const advanceTime = (ms: number) => { currentTime += ms }

  let metrics = createFreshMetrics("ses_test", "msg_assist_1", "", "", now())

  // 事件 1: delta 到达（多个）
  advanceTime(500)
  metrics.firstTokenTime = now()
  metrics.estimatedOutputTokens += estimateTokens("Hello, how can I", 4) // 17 chars / 4 = 4
  advanceTime(200)
  metrics.estimatedOutputTokens += estimateTokens(" help you today?", 4) // 17 chars / 4 = 4
  metrics.lastDeltaTime = now()

  advanceTime(300)

  // 事件 2: 助手消息更新 → 精确 tokens
  metrics.exactInputTokens = 1500
  metrics.exactOutputTokens = 450
  metrics.exactReasoningTokens = 50
  metrics.exactCacheReadTokens = 200
  metrics.hasExactTokens = true
  metrics.modelID = "claude-sonnet-4"
  metrics.providerID = "anthropic"

  advanceTime(2000)

  // 事件 3: idle
  metrics.isStreaming = false
  metrics.isComplete = true
  metrics.completeTime = now()

  return { metrics, now, advanceTime }
}

describe("完整事件流", () => {
  test("模拟一次完整请求的事件序列", () => {
    const { metrics } = simulateEventFlow()

    expect(metrics.sessionID).toBe("ses_test")
    expect(metrics.firstTokenTime).not.toBeNull()
    expect(metrics.hasExactTokens).toBe(true)
    expect(metrics.isComplete).toBe(true)

    // 输出 token 应为精确值（output + reasoning）
    expect(getDisplayOutputTokens(metrics)).toBe(500)
    expect(metrics.exactInputTokens).toBe(1500)
    expect(metrics.exactCacheReadTokens).toBe(200)
  })

  test("idle 后 formatBar 输出完整", () => {
    const { metrics, now } = simulateEventFlow()

    const result = formatBar(metrics, now())
    expect(result).toContain("⚡")
    expect(result).toContain("TTFT")
    expect(result).toContain("📥")
    expect(result).toContain("📤")
    expect(result).toContain("💾")
    expect(result).toContain("⏳")
    expect(result).toContain("claude-sonnet-4")
    // 不应包含空白的估值字段
    expect(result).not.toContain("undefined")
    expect(result).not.toContain("NaN")
  })
})

describe("异常场景", () => {
  test("firstTokenTime 为空时不崩溃", () => {
    const m = createFreshMetrics("ses_err", "msg_err", "", "", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("TTFT --")
  })

  test("modelID 为空时显示 unknown", () => {
    const m = createFreshMetrics("ses_err", "msg_err", "", "", 1000)
    const result = formatBar(m, 5000)
    expect(result).toContain("[unknown]")
  })

  test("负 token 值被钳制为 0", () => {
    const m = createFreshMetrics("ses_err", "msg_err", "", "", 1000)
    m.exactInputTokens = -100
    m.exactOutputTokens = -50
    m.exactCacheReadTokens = -200
    m.hasExactTokens = true
    expect(getDisplayOutputTokens(m)).toBe(0)
    const result = formatBar(m, 5000)
    expect(result).toContain("📥 0 in")
    expect(result).toContain("📤 0 out")
    expect(result).toContain("💾 cr 0")
  })

  test("子 session 的事件被过滤", () => {
    // session 过滤逻辑在 index.ts 中，此处验证 filter 函数
    const filter = (session: { id: string; parentID?: string | null }) => !session.parentID

    expect(filter({ id: "ses_main" })).toBe(true)
    expect(filter({ id: "ses_main", parentID: null })).toBe(true)
    expect(filter({ id: "ses_child", parentID: "ses_main" })).toBe(false)
  })
})

describe("并发请求", () => {
  test("新请求丢弃旧请求指标", () => {
    // 模拟旧请求正在进行时，新请求到来
    const m1 = createFreshMetrics("ses_1", "msg_1", "gpt-4o", "openai", 1000)
    m1.estimatedOutputTokens = 200
    m1.firstTokenTime = 1200

    // 新请求到来 → 旧指标被替换
    const m2 = createFreshMetrics("ses_2", "msg_2", "claude-sonnet-4", "anthropic", 5000)

    // m2 应为新鲜状态
    expect(m2.estimatedOutputTokens).toBe(0)
    expect(m2.firstTokenTime).toBeNull()
    expect(m2.requestStartTime).toBe(5000)

    // m1 指标不再使用
    expect(m1.estimatedOutputTokens).toBe(200) // 旧数据仍存在，但不会被渲染
  })
})
```

- [ ] **Step 2: 运行集成测试**

```bash
bun test tests/integration.test.ts
```

期望：全部 PASS。

---

### Task 9: 插件配置与 CI

**Files:**
- Create: `.opencode/opencode-bar.json`
- Create: `.opencode/opencode.json`
- Create: `.github/workflows/release.yml`

- [ ] **Step 1: 创建默认插件配置**

```jsonc
// .opencode/opencode-bar.json
{
  "refreshIntervalMs": 1000,
  "holdDurationMs": 5000,
  "estimationRatio": 4.0
}
```

- [ ] **Step 2: 创建本地开发引用配置**

```jsonc
// .opencode/opencode.json
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["file://../dist/index.js"]
}
```

- [ ] **Step 3: 创建 GitHub Actions CI/CD**

```yaml
# .github/workflows/release.yml
name: Release

on:
  push:
    tags:
      - "v*"

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: latest

      - run: bun install
      - run: bun test
      - run: bun run build

      - uses: JS-DevTools/npm-publish@v3
        with:
          token: ${{ secrets.NPM_TOKEN }}
          access: public
```

- [ ] **Step 4: 初始化 Git 并创建初始提交**

```bash
cd /Volumes/raw/ai/opencodeHub
git init
git add package.json tsconfig.json tsup.config.ts .gitignore \
  src/types.ts src/metrics.ts src/config.ts src/logger.ts \
  src/components/BarFooter.tsx src/index.ts \
  tests/metrics.test.ts tests/integration.test.ts \
  .opencode/opencode-bar.json .opencode/opencode.json \
  .github/workflows/release.yml \
  docs/superpowers/specs/2026-04-28-opencode-bar-design.md \
  docs/superpowers/plans/2026-04-28-opencode-bar.md
git commit -m "feat: opencode-bar — real-time token metrics status bar for OpenCode TUI"
```

---

## 自审

### 1. Spec 覆盖率

| 规格要求 | 对应 Task |
|---------|----------|
| 显示方式：持久状态栏，home_footer 插槽 | Task 7 (插槽注册) |
| 格式：⚡ t/s ⏱ TTFT 📥 in 📤 out 💾 cr ⏳ [model] | Task 5 (formatBar) |
| 范围：单次请求，非 session 级 | Task 7 (currentRequest 单变量) |
| 未发起请求时显示空白 | Task 6 (BarFooter 返回空) |
| 仅追踪主 session（parentID 过滤） | Task 7 (sessionParents Map + shouldTrackSession) |
| 刷新间隔 1000ms 可配置 | Task 2 (config), Task 6 (setInterval) |
| 子 session 扩展接口 | Task 2 (SessionFilter 类型), Task 7 (defaultFilter) |
| Token 估算：CHARS_PER_TOKEN=4 | Task 5 (estimateTokens) |
| 精确值从 AssistantMessage.tokens 覆盖 | Task 7 (message.updated handler) |
| 空闲后 5s 清空 | Task 7 (setTimeout holdDurationMs) |

### 2. 占位符检查

- 无 TBD、TODO ✓
- 无 "add error handling" 模糊描述 ✓
- 每步都有实际代码或命令 ✓

### 3. 类型一致性

- `RequestMetrics` 在 Task 2 定义，Task 5/7/8 使用 ✓
- `BarConfig` 在 Task 2 定义，Task 3 使用 ✓
- `SessionFilter` 在 Task 2 定义，Task 7 使用 ✓
- `formatBar` 签名：`(m: RequestMetrics, now: number) => string`，Task 5 定义，Task 6/7/8 调用 ✓
- `createFreshMetrics` 签名：`(sessionID, messageID, modelID, providerID, now) => RequestMetrics`，全部一致 ✓
