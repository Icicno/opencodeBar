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
      if (typeof parsed.holdDurationMs === "number" && (parsed.holdDurationMs === 0 || parsed.holdDurationMs >= 1000)) {
        merged.holdDurationMs = parsed.holdDurationMs
      }
      if (typeof parsed.estimationRatio === "number" && parsed.estimationRatio > 0) {
        merged.estimationRatio = parsed.estimationRatio
      }
      if (parsed.visible && typeof parsed.visible === "object") {
        merged.visible = { ...merged.visible, ...parsed.visible }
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
