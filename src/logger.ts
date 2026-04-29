// src/logger.ts
import { appendFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { homedir } from "node:os"
import { getConfig } from "./config"

let logFile: string | null = null

function getLogFile(): string {
  if (logFile) return logFile
  logFile = join(homedir(), ".config", "opencode", "opencode-bar-debug.log")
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
