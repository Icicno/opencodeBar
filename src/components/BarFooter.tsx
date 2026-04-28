// src/components/BarFooter.tsx
import type { RequestMetrics } from "../types"
import { formatBar } from "../metrics"
import { createSignal, onCleanup, type JSX } from "solid-js"

/**
 * BarFooter 组件的 props。
 * getMetrics 是一个 getter 函数，返回当前 RequestMetrics 或 null。
 * 组件通过 setInterval 定期调用 getter 获取最新值并重渲染。
 */
interface BarFooterProps {
  getMetrics: () => RequestMetrics | null
  refreshIntervalMs: number
}

/**
 * 状态栏渲染组件。
 * 当 getMetrics() 返回 null 时渲染空内容（footer 回退到 OpenCode 默认）。
 */
export function BarFooter(props: BarFooterProps): JSX.Element {
  const [display, setDisplay] = createSignal("")

  const tick = () => {
    const metrics = props.getMetrics()
    if (metrics && metrics.isStreaming) {
      setDisplay(formatBar(metrics, performance.now()))
    } else if (metrics && metrics.isComplete) {
      setDisplay(formatBar(metrics, metrics.completeTime!))
    } else {
      setDisplay("")
    }
  }

  // 初始渲染
  tick()

  // 定时刷新
  const interval = setInterval(tick, props.refreshIntervalMs)
  onCleanup(() => clearInterval(interval))

  const text = display()
  if (!text) return "" as any

  // 使用 box + text 结构渲染
  // 注：在 OpenCode TUI 插件上下文中，box/text 组件由 @opentui/solid 提供
  try {
    const { box, text: textEl } = require("@opentui/solid") as any
    return box({
      width: "100%",
      flexShrink: 0,
      children: textEl({}, text),
    }) as any
  } catch {
    // 回退：直接返回 text 节点
    return (["box", { width: "100%", flexShrink: 0 }, ["text", {}, text]] as any)
  }
}
