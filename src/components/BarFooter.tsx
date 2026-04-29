/** @jsxImportSource @opentui/solid */
/** @jsxRuntime automatic */
import type { RequestMetrics } from "../types"
import { formatBar } from "../metrics"
import { createSignal, onCleanup } from "solid-js"

interface BarFooterProps {
  getMetrics: () => RequestMetrics | null
  refreshIntervalMs: number
}

export function BarFooter(props: BarFooterProps) {
  const [display, setDisplay] = createSignal("● bar alive")

  const tick = () => {
    const metrics = props.getMetrics()
    if (metrics && metrics.isStreaming) {
      setDisplay(formatBar(metrics, performance.now()))
    } else if (metrics && metrics.isComplete) {
      setDisplay(formatBar(metrics, metrics.completeTime!))
    } else if (!metrics) {
      setDisplay("● bar idle")
    }
  }

  tick()
  const interval = setInterval(tick, props.refreshIntervalMs)
  onCleanup(() => clearInterval(interval))

  return (
    <box width="100%" flexShrink={0}>
      <text>{display()}</text>
    </box>
  )
}
