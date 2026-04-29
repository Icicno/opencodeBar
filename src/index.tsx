/** @jsxImportSource @opentui/solid */
/** @jsxRuntime automatic */
import type { TuiPlugin, TuiSlotContext } from "@opencode-ai/plugin/tui"
import type { Event } from "@opencode-ai/sdk/v2"
import type { RequestMetrics } from "./types"
import { getConfig } from "./config"
import { createFreshMetrics, estimateTokens } from "./metrics"
import { log } from "./logger"
import { BarFooter } from "./components/BarFooter"

/**
 * opencode-bar TUI 插件。
 * 在 session 输入框右侧显示实时 token 指标。
 * 仅追踪主 session 的单次请求。
 */
const plugin: TuiPlugin = async (api, _options, _meta) => {
  const config = getConfig()

  // ================================================================
  // 状态
  // ================================================================
  let currentRequest: RequestMetrics | null = null
  const sessionParents = new Map<string, string | null | undefined>()
  const sessionModels = new Map<string, { modelID: string; providerID: string }>()
  const userMessageIds = new Set<string>()

  // ================================================================
  // 会话过滤
  // ================================================================
  const defaultFilter = (session: { parentID?: string | null }) => !session.parentID

  function shouldTrackSession(sessionID: string): boolean {
    const parentID = sessionParents.get(sessionID)
    if (parentID === undefined) return true
    return defaultFilter({ parentID })
  }

  // ================================================================
  // 事件处理
  // ================================================================
  api.event.on("session.created", (event: Extract<Event, { type: "session.created" }>) => {
    const info = event.properties.info
    if (info?.id) {
      sessionParents.set(info.id, (info as any).parentID ?? null)
    }
  })

  api.event.on("session.updated", (event: Extract<Event, { type: "session.updated" }>) => {
    const info = event.properties.info
    if (info?.id) {
      sessionParents.set(info.id, (info as any).parentID ?? null)
    }
  })

  api.event.on("session.status", (event: Extract<Event, { type: "session.status" }>) => {
    const sessionID = event.properties.sessionID
    const status = event.properties.status
    log(`session.status: ${sessionID} -> ${status?.type}`)

    if (!shouldTrackSession(sessionID)) return

    if (status?.type === "busy") {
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
        if (config.holdDurationMs > 0) {
          setTimeout(() => {
            if (currentRequest?.sessionID === sessionID) {
              currentRequest = null
            }
          }, config.holdDurationMs)
        }
      }
    }
  })

  api.event.on("message.part.delta", (event: Extract<Event, { type: "message.part.delta" }>) => {
    const sessionID = event.properties.sessionID
    const messageID = event.properties.messageID
    const delta = event.properties.delta ?? ""
    const field = event.properties.field ?? ""

    if (!shouldTrackSession(sessionID)) return
    if (field !== "text") return

    if (!currentRequest || currentRequest.sessionID !== sessionID) {
      currentRequest = createFreshMetrics(sessionID, messageID, "", "", performance.now())
      const cached = sessionModels.get(sessionID)
      if (cached) {
        currentRequest.modelID = cached.modelID
        currentRequest.providerID = cached.providerID
      }
    }

    if (currentRequest.messageID !== messageID) {
      currentRequest.messageID = messageID
    }

    if (currentRequest.firstTokenTime === null) {
      currentRequest.firstTokenTime = performance.now()
    }

    currentRequest.estimatedOutputTokens += estimateTokens(delta, config.estimationRatio)
    currentRequest.lastDeltaTime = performance.now()
    currentRequest.isStreaming = true
  })

  // 收集用户消息的文本 part，用于输入 token 估算
  api.event.on("message.part.updated", (event: Extract<Event, { type: "message.part.updated" }>) => {
    const sessionID = event.properties.sessionID
    const part = (event.properties as any).part
    if (!part || part.type !== "text" || !part.messageID || !part.text) return
    if (!shouldTrackSession(sessionID)) return
    if (!userMessageIds.has(part.messageID)) return

    // 用户文本 part → 估算输入 tokens
    if (currentRequest && currentRequest.sessionID === sessionID) {
      currentRequest.estimatedInputTokens = estimateTokens(part.text, config.estimationRatio)
    }
  })

  api.event.on("message.updated", (event: Extract<Event, { type: "message.updated" }>) => {
    const sessionID = event.properties.sessionID
    const info = event.properties.info

    if (!shouldTrackSession(sessionID)) return

    const role: string = (info as any)?.role ?? ""

    // 缓存 modelID/providerID（assistant 消息可能先于 user 消息到达）
    if (role === "assistant") {
      const mid = (info as any).modelID
      const pid = (info as any).providerID
      if (mid || pid) {
        sessionModels.set(sessionID, {
          modelID: mid || sessionModels.get(sessionID)?.modelID || "",
          providerID: pid || sessionModels.get(sessionID)?.providerID || "",
        })
      }
    }

    if (role === "assistant" && currentRequest && currentRequest.sessionID === sessionID) {
      const tokens = (info as any).tokens
      if (tokens) {
        currentRequest.exactInputTokens = Math.max(0, tokens.input ?? 0)
        currentRequest.exactOutputTokens = Math.max(0, tokens.output ?? 0)
        currentRequest.exactReasoningTokens = Math.max(0, tokens.reasoning ?? 0)
        currentRequest.exactCacheReadTokens = Math.max(0, tokens.cache?.read ?? 0)
        currentRequest.exactCacheWriteTokens = Math.max(0, tokens.cache?.write ?? 0)
        currentRequest.hasExactTokens = true
      }
      // 应用缓存的 model 信息
      const cached = sessionModels.get(sessionID)
      if (cached) {
        currentRequest.modelID = cached.modelID
        currentRequest.providerID = cached.providerID
      }
    }

    if (role === "user") {
      if (!shouldTrackSession(sessionID)) return
      const userMsgID = (info as any).id ?? ""
      currentRequest = createFreshMetrics(sessionID, userMsgID, "", "", performance.now())
      // 记录用户消息 ID，用于 message.part.updated 中识别用户文本
      if (userMsgID) userMessageIds.add(userMsgID)
      // 立即应用缓存的 model 信息（如果 assistant 消息先到）
      const cached = sessionModels.get(sessionID)
      if (cached) {
        currentRequest.modelID = cached.modelID
        currentRequest.providerID = cached.providerID
      }
    }
  })

  api.event.on("session.deleted", (event: Extract<Event, { type: "session.deleted" }>) => {
    const sessionID = event.properties.sessionID
    sessionParents.delete(sessionID)
    sessionModels.delete(sessionID)
    if (currentRequest?.sessionID === sessionID) {
      currentRequest = null
    }
  })

  // ================================================================
  // 插槽注册 — session_prompt_right（输入框右侧）
  // ================================================================
  api.slots.register({
    order: 50,
    slots: {
      session_prompt_right(ctx: TuiSlotContext, _props: { session_id: string }) {
        return (
          <BarFooter
            getMetrics={() => currentRequest}
            refreshIntervalMs={config.refreshIntervalMs}
            barConfig={config}
            theme={ctx.theme}
          />
        )
      },
    },
  })

  // ================================================================
  // 清理
  // ================================================================
  api.lifecycle.onDispose(() => {
    currentRequest = null
    sessionParents.clear()
    sessionModels.clear()
  })

  log("opencode-bar plugin initialized")
}

const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}

export default pluginModule
