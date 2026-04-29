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
  formatElapsed,
  formatBar,
  createFreshMetrics,
} from "../src/metrics"
import type { RequestMetrics } from "../src/types"

describe("estimateTokens", () => {
  test("空字符串返回 0", () => {
    expect(estimateTokens("", 4)).toBe(0)
  })

  test("英文文本按 ratio 估算", () => {
    expect(estimateTokens("Hello World!", 4)).toBe(3)
  })

  test("中文文本按 ratio 估算", () => {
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
    m.estimatedOutputTokens = 200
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
    expect(getTps(m, 11500)).toBe(50)
  })

  test("流式中使用估算值", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1500
    m.estimatedOutputTokens = 300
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

describe("formatElapsed", () => {
  test("300ms 显示 0.3s", () => expect(formatElapsed(300)).toBe("0.3s"))
  test("1500ms 显示 1.5s", () => expect(formatElapsed(1500)).toBe("1.5s"))
  test("15000ms 显示 15.0s", () => expect(formatElapsed(15000)).toBe("15.0s"))
  test("125000ms 显示 2m5s", () => expect(formatElapsed(125000)).toBe("2m5s"))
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
    expect(result).toContain("⏱ TTFT")
    expect(result).toContain("↓ 1.2K in")
    expect(result).toContain("↑")
    expect(result).toContain("out")
    expect(result).toContain("○ cr")
    expect(result).toContain("200")
    expect(result).toContain("▹")
    expect(result).toContain("[anthropic/claude-sonnet-4]")
  })

  test("无首 token 时 TTFT 显示 --", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("⏱ TTFT --")
  })

  test("输入 token 为 0 时仍然显示输入行", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("↓ 0 in")
  })

  test("visible 配置可隐藏指标", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    m.firstTokenTime = 1100
    m.estimatedOutputTokens = 100
    const config = {
      refreshIntervalMs: 200, holdDurationMs: 5000, estimationRatio: 4,
      visible: { speed: true, ttft: false, input: false, output: true, cache: false, elapsed: false, model: false },
    }
    const result = formatBar(m, 2000, config)
    expect(result).toContain("⚡")
    expect(result).toContain("↑")
    expect(result).not.toContain("⏱")
    expect(result).not.toContain("↓")
    expect(result).not.toContain("○")
    expect(result).not.toContain("▹")
    expect(result).not.toContain("[")
  })

  test("无首 token 时 TTFT 显示 --", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("⏱ TTFT --")
  })

  test("输入 token 为 0 时仍然显示输入行", () => {
    const m = createFreshMetrics("ses_1", "msg_1", "claude-sonnet-4", "anthropic", 1000)
    const result = formatBar(m, 2000)
    expect(result).toContain("↓ 0 in")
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
