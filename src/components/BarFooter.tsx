/** @jsxImportSource @opentui/solid */
/** @jsxRuntime automatic */
import type { RequestMetrics } from "../types"
import { formatBar } from "../metrics"
import { createSignal, onCleanup } from "solid-js"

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
 * 当 getMetrics() 返回 null 时返回 null（footer 回退到 OpenCode 默认）。
 */
export function BarFooter(props: BarFooterProps) {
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

  // 当 display 为空时返回 null（不渲染任何内容，footer 回退到默认）
  return (
    <box width="100%" flexShrink={0} display={display() ? "flex" : "none"}>
      <text>{display()}</text>
    </box>
  )
}
