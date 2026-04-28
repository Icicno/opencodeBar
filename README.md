# opencode-bar 使用手册

> OpenCode TUI 底部状态栏插件，实时显示 LLM API 调用的 token 性能指标。

## 显示效果

```
⚡ 42.5 t/s  ⏱ TTFT 312ms  📥 1.2K in  📤 639 out  💾 cr 200  ⏳ 15.0s  [anthropic/claude-sonnet-4]
```

| 指标 | 含义 |
|------|------|
| `⚡ 42.5 t/s` | 平均 token 速度（输出 tokens / 流式累计时间） |
| `⏱ TTFT 312ms` | 首 token 延迟（首个文本 token 从发出请求到到达的时间） |
| `📥 1.2K in` | 输入 tokens 总数（精确值） |
| `📤 639 out` | 输出 tokens 总数（含 reasoning tokens） |
| `💾 cr 200` | 缓存读取命中 tokens 数（cache read） |
| `⏳ 15.0s` | 当前请求运行时间 |
| `[anthopic/claude-sonnet-4]` | 模型标识 |

- 仅在**单次请求**的流式过程中显示，请求结束后保留 5 秒自动清空
- 未发起请求时 footer 显示空白（回退到 OpenCode 默认 footer）
- 仅追踪**主 session**，后台子任务（如 explore）的请求不显示

## 安装

### 方式一：npm 安装（推荐，发布后可用）

在 `.opencode/opencode.json` 中添加：

```jsonc
{
  "plugin": ["opencode-bar@latest"]
}
```

重启 OpenCode 即生效。

### 方式二：本地开发安装

```bash
# 1. 构建项目
cd /path/to/opencode-bar
bun install
bun run build

# 2. 在目标项目的 .opencode/opencode.json 中引用本地构建
```

```jsonc
{
  "plugin": ["file:///absolute/path/to/opencode-bar/dist/index.js"]
}
```

> **注意**：使用 `file://` 协议必须提供绝对路径。

### 方式三：本项目自带的本地开发配置

本项目 `.opencode/opencode.json` 已预置本地引用：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["file://../dist/index.js"]
}
```

在项目目录下启动 OpenCode 即可自动加载。

## 配置

插件配置位于两个位置（自动合并，优先级从高到低）：

1. **项目级**：`.opencode/opencode-bar.json`
2. **全局级**：`~/.config/opencode/opencode-bar.json`

默认配置：

```jsonc
{
  "refreshIntervalMs": 1000,
  "holdDurationMs": 5000,
  "estimationRatio": 4.0
}
```

| 配置项 | 默认值 | 说明 |
|--------|--------|------|
| `refreshIntervalMs` | `1000` | UI 刷新间隔（毫秒），最小 100 |
| `holdDurationMs` | `5000` | 请求 idle 后保留显示时长（毫秒），最小 1000 |
| `estimationRatio` | `4.0` | token 估算比率（字符数 / token），必须 > 0 |

## 调试日志

当需要排查问题时，在配置文件中启用日志：

```jsonc
{
  "enableLogging": true
}
```

日志将写入 `.opencode/bar-debug.log`，记录每次事件的触发和数据变化。正常使用时建议关闭。

## 故障排查

| 现象 | 可能原因 | 解决方案 |
|------|----------|----------|
| 状态栏不显示 | 插件未正确加载 | 检查 `.opencode/opencode.json` 中 plugin 配置，确认 OpenCode 启动日志无报错 |
| 指标全为 0 | 事件未触发或预估未生效 | 检查 OpenCode 版本是否 ≥ v1.2（插件依赖 SDK v2 事件格式） |
| 状态栏格式错乱 | TUI 渲染异常 | 确认 `.opencode/opencode-bar.json` 配置文件为合法 JSON |
| TTFT 始终显示 `--` | 未检测到首个 text delta | 正常现象——某些模型（如纯 reasoning 模型）不产生 text delta |
| 子 session 请求显示了指标 | session.created 事件未及时到达 | 重启 OpenCode，确保插件在 session 创建前已初始化 |
| 日志无输出 | `enableLogging` 未设为 `true` | 在配置文件中添加 `"enableLogging": true` |

## 工作原理

```
用户发消息
    │
    ▼
session.status(busy) ──→ 重置旧指标
    │
    ▼
message.updated(user) ──→ 初始化 RequestMetrics，记录请求开始时间
    │
    ▼
message.part.delta × N ──→ 累加 text delta 长度/4 估算输出 token
    │                       记录首 token 时间（TTFT）
    │
    ▼
message.updated(assistant) ──→ 从 AssistantMessage.tokens 获取精确值覆盖
    │
    ▼
session.status(idle) ──→ 停止流式，保留 5s → 清空
```

流式过程中每 `refreshIntervalMs` 刷新一次状态栏显示。

## 技术备注

- Token 估算方式与 OpenCode 内部一致（`CHARS_PER_TOKEN = 4`）
- 依赖 OpenCode SDK v2 事件格式，需要 OpenCode ≥ v1.2
- 插件声明类型：`oc-plugin: ["tui"]`（纯 TUI 插件，无 server 端）
- 运行时：Bun
