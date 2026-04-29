/** @jsxImportSource @opentui/solid */
/** @jsxRuntime automatic */
import type { TuiPlugin, TuiPluginMeta, TuiSlotContext } from "@opencode-ai/plugin/tui"
import type { Event } from "@opencode-ai/sdk/v2"
import type { RequestMetrics, SessionFilter } from "./types"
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
const plugin: TuiPlugin = async (api, _options, _meta) => {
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

  // session.created：记录 session 的 parentID
  api.event.on("session.created", (event: Extract<Event, { type: "session.created" }>) => {
    const info = event.properties.info
    if (info?.id) {
      sessionParents.set(info.id, info.parentID ?? null)
    }
  })

  // session.updated：记录 session 的 parentID
  api.event.on("session.updated", (event: Extract<Event, { type: "session.updated" }>) => {
    const info = event.properties.info
    if (info?.id) {
      sessionParents.set(info.id, info.parentID ?? null)
    }
  })

  // session.status：检测 busy → 重置；idle → 标记完成
  api.event.on("session.status", (event: Extract<Event, { type: "session.status" }>) => {
    const sessionID = event.properties.sessionID
    const status = event.properties.status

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
  api.event.on("message.part.delta", (event: Extract<Event, { type: "message.part.delta" }>) => {
    const sessionID = event.properties.sessionID
    const messageID = event.properties.messageID
    const delta = event.properties.delta ?? ""
    const field = event.properties.field ?? ""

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
  api.event.on("message.updated", (event: Extract<Event, { type: "message.updated" }>) => {
    const sessionID = event.properties.sessionID
    const info = event.properties.info

    if (!shouldTrackSession(sessionID)) return

    const role: string = info?.role ?? ""

    if (role === "assistant") {
      // 更新精确 token 数据
      if (currentRequest && currentRequest.sessionID === sessionID) {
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
        log(`exact tokens: session=${sessionID}, input=${currentRequest.exactInputTokens}, output=${currentRequest.exactOutputTokens}`)
      }
    }

    if (role === "user") {
      // 用户消息到达 → 初始化新请求指标
      if (!shouldTrackSession(sessionID)) return
      const now = performance.now()
      currentRequest = createFreshMetrics(sessionID, (info as any).id ?? "", "", "", now)
      log(`request start: session=${sessionID}`)
    }
  })

  // session.deleted：清理
  api.event.on("session.deleted", (event: Extract<Event, { type: "session.deleted" }>) => {
    const sessionID = event.properties.sessionID
    sessionParents.delete(sessionID)
    if (currentRequest?.sessionID === sessionID) {
      currentRequest = null
    }
  })

  // ================================================================
  // 插槽注册
  // ================================================================
  api.slots.register({
    order: 50,
    slots: {
      session_prompt_right(_ctx: TuiSlotContext, _props: { session_id: string }) {
        return <text>● HELLO FROM BAR</text>
      },
    },
  })

  // 诊断：用 toast 验证插件是否正常初始化
  api.ui.toast({ message: "opencode-bar loaded", variant: "info", duration: 3000 })

  // ================================================================
  // 清理
  // ================================================================
  api.lifecycle.onDispose(() => {
    currentRequest = null
    sessionParents.clear()
  })

  log("opencode-bar plugin initialized")
}

// V1 模块格式：必须 default export 一个带 tui 属性的对象
// OpenCode TUI 插件系统通过检测 mod.default.tui 来识别 TUI 插件
const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}

export default pluginModule
