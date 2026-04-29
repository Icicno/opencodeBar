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
        setTimeout(() => {
          if (currentRequest?.sessionID === sessionID) {
            currentRequest = null
          }
        }, config.holdDurationMs)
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

  api.event.on("message.updated", (event: Extract<Event, { type: "message.updated" }>) => {
    const sessionID = event.properties.sessionID
    const info = event.properties.info

    if (!shouldTrackSession(sessionID)) return

    const role: string = (info as any)?.role ?? ""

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
      if ((info as any).modelID) currentRequest.modelID = (info as any).modelID
      if ((info as any).providerID) currentRequest.providerID = (info as any).providerID
    }

    if (role === "user") {
      if (!shouldTrackSession(sessionID)) return
      currentRequest = createFreshMetrics(sessionID, (info as any).id ?? "", "", "", performance.now())
    }
  })

  api.event.on("session.deleted", (event: Extract<Event, { type: "session.deleted" }>) => {
    const sessionID = event.properties.sessionID
    sessionParents.delete(sessionID)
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
      session_prompt_right(_ctx: TuiSlotContext, _props: { session_id: string }) {
        return (
          <BarFooter
            getMetrics={() => currentRequest}
            refreshIntervalMs={config.refreshIntervalMs}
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
  })

  log("opencode-bar plugin initialized")
}

const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}

export default pluginModule
