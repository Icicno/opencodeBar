# opencode-bar

> OpenCode TUI status bar plugin — real-time token performance metrics for LLM API calls.

<p align="center">
  <a href="README.md">简体中文</a> |
  <a href="README_EN.md">English</a>
</p>

![screenshot](img/img_1.png)

- [English](README_EN.md)
- [简体中文](README.md)

## Display

```
⚡ 42.5 t/s  ⏱ 312ms  ↓ 1.2K in  ↑ 639 out  ○ 200  ▹ 15s  [anthropic/claude-sonnet-4]
```

| Metric | Meaning | Calculation |
|--------|---------|-------------|
| `⚡ 42.5 t/s` | Average token speed | Output tokens / (current time - first token time) |
| `⏱ 312ms` | Time to first token (TTFT) | First text delta arrival - request start time |
| `↓ 1.2K in` | Input tokens | Streaming: user message text length / 4; Complete: API exact value (incl. cache) |
| `↑ 639 out` | Output tokens (incl. reasoning) | Streaming: delta length / 4 accumulated; Complete: API exact value |
| `○ 200` | Cache read hit tokens | API returned `tokens.cache.read` |
| `▹ 15s` | Current request elapsed time (integer seconds) | Current time - request start time |
| `[anthropic/claude-sonnet-4]` | Model identifier | `providerID/modelID` |

**Behavior:**
- Each model request has **independent timing** (tool call cycles reset time and tokens)
- Persists after request completes (default 5s, `holdDurationMs=0` for permanent)
- Shows blank when idle (falls back to OpenCode default footer)
- Only tracks **main sessions** (parentID empty), sub-session requests ignored
- Font color follows the system TUI theme

## Installation

### Local Source Loading

Bun runtime compiles TypeScript + JSX natively — **no `bun run build` needed**, just load the source `.tsx` directly.

**Step 1: Clone and install dependencies**

```bash
git clone <repo-url> /path/to/opencode-bar
cd /path/to/opencode-bar
bun install
```

> **Prerequisite**: [Bun](https://bun.sh) runtime (`>=1.3`). OpenCode itself depends on Bun.

**Step 2: Configure OpenCode to load the plugin**

Create `.opencode/tui.json` in your project (or global) directory:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["file:///path/to/opencode-bar/src/index.tsx"]
}
```

> **Important notes**:
> - Use **`tui.json`**, not `opencode.json`. TUI plugins must be registered in `tui.json`
> - On macOS, the `file://` protocol **requires an absolute path**, e.g. `file:///Users/you/opencode-bar/src/index.tsx`
> - Point to `src/index.tsx` (source), not `dist/index.js` (build output)

**Step 3: Restart OpenCode**

No build step required. The Bun runtime compiles TypeScript and JSX in `.tsx` files on load.

**(Optional) Plugin runtime configuration**

To customize refresh interval, display format, etc., create `.opencode/opencode-bar.json` (see Configuration section below).

```jsonc
{
  "holdDurationMs": 0,
  "visible": { "model": false }
}
```

## Configuration

Plugin configuration lives in two locations (auto-merged, project-level takes priority):

1. **Project-level**: `.opencode/opencode-bar.json`
2. **Global-level**: `~/.config/opencode/opencode-bar.json`

Full configuration:

```jsonc
{
  "enableLogging": false,
  "refreshIntervalMs": 200,
  "holdDurationMs": 5000,
  "estimationRatio": 4.0,
  "visible": {
    "speed": true,
    "ttft": true,
    "input": true,
    "output": true,
    "cache": true,
    "elapsed": true,
    "model": true
  }
}
```

| Option | Default | Description |
|--------|---------|-------------|
| `enableLogging` | `false` | Enable debug logging to `~/.config/opencode/opencode-bar-debug.log` |
| `refreshIntervalMs` | `200` | UI refresh interval (ms), minimum 100 |
| `holdDurationMs` | `5000` | Display persistence after idle. `0` = permanent |
| `estimationRatio` | `4.0` | Token estimation ratio (chars / token), must be > 0 |
| `visible.speed` | `true` | Show/hide speed `⚡ t/s` |
| `visible.ttft` | `true` | Show/hide TTFT `⏱` |
| `visible.input` | `true` | Show/hide input tokens `↓ in` |
| `visible.output` | `true` | Show/hide output tokens `↑ out` |
| `visible.cache` | `true` | Show/hide cache hit `○` |
| `visible.elapsed` | `true` | Show/hide elapsed time `▹` |
| `visible.model` | `true` | Show/hide model identifier `[model]` |

### Configuration Examples

**Permanent display, hide model name:**
```jsonc
{
  "holdDurationMs": 0,
  "visible": { "model": false }
}
```

**Show only speed and output tokens:**
```jsonc
{
  "visible": {
    "speed": true, "ttft": false, "input": false,
    "output": true, "cache": false, "elapsed": false, "model": false
  }
}
```

## Metric Calculation Details

### Dual-Channel Mechanism

All token metrics use a dual-channel approach:

1. **Estimation** (during streaming): text character length / `estimationRatio`
2. **Exact values** (after completion): from LLM API's `AssistantMessage.tokens`, overwrites estimation

### Independent Timing Per Model Request

A single user interaction in OpenCode may involve multiple model requests (tool call → model re-request). The plugin tracks each model request independently:

```
User message → busy → [Request 1: TTFT/TPS/elapsed] → idle → [Tool execution]
             → busy → [Request 2: TTFT/TPS/elapsed reset] → idle
```

### Event Processing Flow

```
session.status(busy)
    → Create/reset RequestMetrics
    → Cancel previous hold timer

message.part.updated(text, role=user)
    → Estimate input tokens (text.length / ratio)

message.part.delta(field=text)
    → Record firstTokenTime on first delta
    → Accumulate estimatedOutputTokens per chunk

message.updated(role=assistant)
    → Overwrite with exact API tokens (only when at least one value > 0)
    → Cache modelID / providerID

session.status(idle)
    → Mark complete
    → holdDurationMs > 0: clear after configured duration
    → holdDurationMs = 0: persist until next request
```

### Sub-session Filtering

Monitors `session.created` / `session.updated` events for `parentID`. Only tracks main sessions where `parentID` is empty.

## Troubleshooting

| Symptom | Possible Cause | Solution |
|---------|---------------|----------|
| Status bar not showing | Plugin not loaded correctly | Check `.opencode/tui.json` configuration |
| Plugin reports "must export server()" | Config in `opencode.json` instead of `tui.json` | Move to `.opencode/tui.json` |
| JSX crash `H().length` | `@opentui/solid` not installed | `bun add solid-js @opentui/solid @opentui/core` |
| `↓` always shows 0 | Multi-layer event timing issues | Verify OpenCode version ≥ v1.2 |
| TTFT shows `--` | Model produces no text delta | Normal behavior |
| Permanent display not working | `holdDurationMs=0` rejected by validation | Ensure value is `0` (number, not string) in config |
| `file://` load error | macOS doesn't support relative paths | Use absolute path |

## Tech Stack

- **Runtime**: Bun (native TypeScript + JSX)
- **UI**: @opentui/solid (SolidJS for CLI)
- **Plugin API**: @opencode-ai/plugin/tui (v1 module format)
- **Build**: tsup (type checking + DTS)
- **Testing**: bun test (36 test cases)

## Project Structure

```
opencode-bar/
├── .opencode/
│   ├── tui.json              # TUI plugin registration
│   ├── opencode.json         # Project config (no plugin field)
│   └── opencode-bar.json     # Plugin runtime config
├── src/
│   ├── index.tsx             # Main entry (event handling + slot registration + tool call reset)
│   ├── types.ts              # Type definitions (RequestMetrics, BarConfig with visible)
│   ├── metrics.ts            # Pure functions (formatBar, formatElapsed, estimateTokens, etc.)
│   ├── config.ts             # Config loader (dual-path merge, allows holdDurationMs=0)
│   ├── logger.ts             # Debug logging (writes to ~/.config/opencode/)
│   └── components/
│       └── BarFooter.tsx     # SolidJS renderer (theme-aware, setInterval refresh)
├── tests/
│   ├── metrics.test.ts       # Unit tests
│   └── integration.test.ts   # Integration tests
├── docs/
│   └── troubleshooting/      # 14-issue troubleshooting record
├── package.json
├── tsconfig.json
└── tsup.config.ts
```

---

> **Disclaimer**: This is a community plugin and is not built by the OpenCode team. It is not officially affiliated with or endorsed by OpenCode.
