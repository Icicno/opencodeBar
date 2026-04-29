// src/index.ts — 最小化诊断插件（无 JSX）
import type { TuiPlugin, TuiPluginMeta } from "@opencode-ai/plugin/tui"
import type { Event } from "@opencode-ai/sdk/v2"

const plugin: TuiPlugin = async (api, _options, _meta) => {
  // 最优先：立即弹 toast 验证插件函数是否被执行
  api.ui.toast({ message: "bar: init OK", variant: "info", duration: 5000 })

  // 监听 busy 事件验证事件系统
  api.event.on("session.status", (event: Extract<Event, { type: "session.status" }>) => {
    const status = event.properties.status
    if (status?.type === "busy") {
      api.ui.toast({ message: "bar: session busy", variant: "info", duration: 2000 })
    }
    if (status?.type === "idle") {
      api.ui.toast({ message: "bar: session idle", variant: "success", duration: 2000 })
    }
  })
}

const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}

export default pluginModule
