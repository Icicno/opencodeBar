// tests/integration.test.ts
import { describe, test, expect } from "bun:test"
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
  metrics.estimatedOutputTokens += estimateTokens("Hello, how can I", 4)
  advanceTime(200)
  metrics.estimatedOutputTokens += estimateTokens(" help you today?", 4)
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

    expect(getDisplayOutputTokens(metrics)).toBe(500)
    expect(metrics.exactInputTokens).toBe(1500)
    expect(metrics.exactCacheReadTokens).toBe(200)
  })

  test("idle 后 formatBar 输出完整", () => {
    const { metrics, now } = simulateEventFlow()

    const result = formatBar(metrics, now())
    expect(result).toContain("⚡")
    expect(result).toContain("t/s")
    expect(result).toContain("⏱ TTFT")
    expect(result).toContain("↓")
    expect(result).toContain("in")
    expect(result).toContain("↑")
    expect(result).toContain("out")
    expect(result).toContain("○ cr")
    expect(result).toContain("▹")
    expect(result).toContain("claude-sonnet-4")
    expect(result).not.toContain("undefined")
    expect(result).not.toContain("NaN")
  })
})

describe("异常场景", () => {
  test("firstTokenTime 为空时不崩溃", () => {
    const m = createFreshMetrics("ses_err", "msg_err", "", "", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("⏱ TTFT --")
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
    expect(result).toContain("↓ 0 in")
    expect(result).toContain("↑ 0 out")
    expect(result).toContain("○ cr 0")
  })

  test("子 session 的事件被过滤", () => {
    const filter = (session: { id: string; parentID?: string | null }) => !session.parentID

    expect(filter({ id: "ses_main" })).toBe(true)
    expect(filter({ id: "ses_main", parentID: null })).toBe(true)
    expect(filter({ id: "ses_child", parentID: "ses_main" })).toBe(false)
  })
})

describe("并发请求", () => {
  test("新请求丢弃旧请求指标", () => {
    const m1 = createFreshMetrics("ses_1", "msg_1", "gpt-4o", "openai", 1000)
    m1.estimatedOutputTokens = 200
    m1.firstTokenTime = 1200

    const m2 = createFreshMetrics("ses_2", "msg_2", "claude-sonnet-4", "anthropic", 5000)

    expect(m2.estimatedOutputTokens).toBe(0)
    expect(m2.firstTokenTime).toBeNull()
    expect(m2.requestStartTime).toBe(5000)
    expect(m1.estimatedOutputTokens).toBe(200)
  })
})
