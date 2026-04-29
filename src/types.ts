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
  estimatedInputTokens: number          // 基于 user 消息内容长度 / ratio 估算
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
  visible: {
    speed: boolean
    ttft: boolean
    input: boolean
    output: boolean
    cache: boolean
    elapsed: boolean
    model: boolean
  }
}

export const DEFAULT_CONFIG: BarConfig = {
  refreshIntervalMs: 200,
  holdDurationMs: 5000,
  estimationRatio: 4.0,
  visible: {
    speed: true,
    ttft: true,
    input: true,
    output: true,
    cache: true,
    elapsed: true,
    model: true,
  },
}

/**
 * 会话过滤函数类型。
 * 当前默认实现：仅追踪主 session（parentID 为空）。
 * 后续可扩展为追踪特定子 agent 等。
 */
export type SessionFilter = (session: { id: string; parentID?: string | null }) => boolean
