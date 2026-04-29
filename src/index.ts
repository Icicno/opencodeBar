// src/index.ts — 文件探针诊断
import type { TuiPlugin, TuiPluginMeta } from "@opencode-ai/plugin/tui"
import { writeFileSync, appendFileSync } from "node:fs"

function probe(name: string, msg: string) {
  try { writeFileSync(`/tmp/opencode-bar-${name}.log`, new Date().toISOString() + " " + msg + "\n") } catch (_) {}
}

const plugin: TuiPlugin = async (api, _options, _meta) => {
  probe("exec", "plugin function executed")

  // 检查 api 结构
  let keys = ""
  try { keys = Object.keys(api).join(", ") } catch (_) {}
  probe("apikeys", "api keys: " + (keys || "(error)"))

  // 检查 api.ui
  const hasUi = !!(api as any).ui
  const hasToast = !!(api as any).ui?.toast
  probe("apiui", `hasUi=${hasUi} hasToast=${hasToast}`)

  if ((api as any).ui?.toast) {
    ;(api as any).ui.toast({ message: "bar OK", variant: "info", duration: 3000 })
    probe("toast", "called OK")
  }
}

const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}

export default pluginModule
