# opencode-bar

> OpenCode TUI 底部状态栏插件，实时显示 LLM API 调用的 token 性能指标。

## 显示效果

```
⚡ 42.5 t/s  ⏱ TTFT 312ms  ↓ 1.2K in  ↑ 639 out  ○ cr 200  ▹ 15.0s  [anthropic/claude-sonnet-4]
```

| 指标 | 含义 | 计算方式 |
|------|------|----------|
| `⚡ 42.5 t/s` | 平均 token 速度 | 输出 tokens / (当前时间 - 首 token 时间) |
| `⏱ TTFT 312ms` | 首 token 延迟 | 首个 text delta 到达时间 - 请求开始时间 |
| `↓ 1.2K in` | 输入 tokens | 流式中：用户消息文本长度/4 估算；完成后：API 精确值 |
| `↑ 639 out` | 输出 tokens（含 reasoning） | 流式中：delta 长度/4 逐 chunk 累加；完成后：API 精确值 |
| `○ cr 200` | 缓存读取命中 tokens | API 返回的 `tokens.cache.read` |
| `▹ 15.0s` | 当前请求运行时间 | 当前时间 - 请求开始时间 |
| `[anthropic/claude-sonnet-4]` | 模型标识 | `providerID/modelID` |

**行为特征：**
- 仅在**单次请求**的流式过程中实时显示
- 请求结束后保留（默认 5 秒，可配置为永久保留）
- 未发起请求时显示空白（回退到 OpenCode 默认 footer）
- 仅追踪**主 session**（parentID 为空），子 session 请求不显示
- 所有指标固定显示（无条件隐藏），可通过配置隐藏特定指标

## 安装

### 方式一：npm 安装（推荐，发布后可用）

在 `.opencode/tui.json` 中添加：

```jsonc
{
  "plugin": ["opencode-bar@latest"]
}
```

> **注意**：是 `tui.json`，不是 `opencode.json`。TUI 插件必须在 `tui.json` 中注册。

### 方式二：本地开发安装

```bash
# 1. 构建项目
cd /path/to/opencode-bar
bun install
bun run build

# 2. 在目标项目的 .opencode/tui.json 中引用本地构建
```

```jsonc
{
  "plugin": ["file:///absolute/path/to/opencode-bar/dist/index.js"]
}
```

> **注意**：`file://` 协议在 macOS 上必须使用绝对路径。

### 方式三：本项目自带的本地开发配置

本项目 `.opencode/tui.json` 已预置本地引用：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": ["file:///Volumes/raw/ai/opencodeBar/src/index.tsx"]
}
```

在项目目录下启动 OpenCode 即可自动加载（加载源 .tsx，由 Bun 运行时编译 JSX）。

## 配置

### 插件配置（opencode-bar.json）

插件配置位于两个位置（自动合并，项目级优先）：

1. **项目级**：`.opencode/opencode-bar.json`
2. **全局级**：`~/.config/opencode/opencode-bar.json`

完整配置：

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

| 配置项 | 默认值 | 说明 |
|--------|--------|------|
| `enableLogging` | `false` | 启用调试日志，写入 `.opencode/bar-debug.log` |
| `refreshIntervalMs` | `200` | UI 刷新间隔（毫秒），最小 100 |
| `holdDurationMs` | `5000` | 请求 idle 后保留显示时长（毫秒）。`0` = 永久显示，直到下一次请求开始 |
| `estimationRatio` | `4.0` | token 估算比率（字符数 / token），必须 > 0 |
| `visible.speed` | `true` | 显示/隐藏速度指标 `⚡ t/s` |
| `visible.ttft` | `true` | 显示/隐藏首 token 延迟 `⏱ TTFT` |
| `visible.input` | `true` | 显示/隐藏输入 tokens `↓ in` |
| `visible.output` | `true` | 显示/隐藏输出 tokens `↑ out` |
| `visible.cache` | `true` | 显示/隐藏缓存命中 `○ cr` |
| `visible.elapsed` | `true` | 显示/隐藏运行时间 `▹` |
| `visible.model` | `true` | 显示/隐藏模型标识 `[model]` |

### 配置示例

**永久显示，隐藏模型名：**
```jsonc
{
  "holdDurationMs": 0,
  "visible": { "model": false }
}
```

**仅显示速度和输出 tokens：**
```jsonc
{
  "visible": {
    "speed": true,
    "ttft": false,
    "input": false,
    "output": true,
    "cache": false,
    "elapsed": false,
    "model": false
  }
}
```

## 指标计算详解

### 数据源优先级

所有 token 指标采用**双通道**机制：

1. **估算值**（流式过程中）：基于文本字符长度 / `estimationRatio`，逐 chunk 累加
2. **精确值**（请求完成后）：来自 LLM API 返回的 `AssistantMessage.tokens`，覆盖估算值

### 事件处理流程

```
用户发消息
    │
    ▼
message.updated(role=user)
    → 创建 RequestMetrics
    → 从用户消息内容估算输入 tokens
    → 记录 requestStartTime
    │
    ▼
message.part.delta(field=text) × N
    → 首次 delta 记录 firstTokenTime
    → 逐 chunk 累加 estimatedOutputTokens（text.length / ratio）
    → 更新 lastDeltaTime
    │
    ▼
message.updated(role=assistant)
    → 从 API tokens 精确覆盖所有 token 计数
    → 缓存 modelID / providerID
    │
    ▼
session.status(idle)
    → 标记完成
    → holdDurationMs > 0: 按配置时长后清空
    → holdDurationMs = 0: 永久保留直到下一次请求
```

### 子 session 过滤

通过监听 `session.created` / `session.updated` 事件获取 `parentID`，仅追踪 `parentID` 为空的主 session。

## 故障排查

| 现象 | 可能原因 | 解决方案 |
|------|----------|----------|
| 状态栏不显示 | 插件未正确加载 | 检查 `.opencode/tui.json` 配置，确认 OpenCode 启动日志无报错 |
| 插件加载报 "must default export an object with server()" | 插件配置写在了 `opencode.json` 而非 `tui.json` | 将 plugin 字段移到 `.opencode/tui.json` |
| JSX 渲染崩溃 `H().length` | `@opentui/solid` 未安装或 JSX pragma 缺失 | 运行 `bun add solid-js @opentui/solid @opentui/core`，确认源文件有 `@jsxImportSource` pragma |
| 指标全为 0 | 事件未触发 | 确认 OpenCode ≥ v1.2（依赖 SDK v2 事件格式） |
| TTFT 始终显示 `--` | 未检测到首个 text delta | 正常——某些模型不产生 text delta |
| `↓` 流式中显示 0 | 未收到用户消息的 content 数据 | 可能是 SDK 版本问题，不影响完成后精确值 |
| model 显示 `unknown` | modelID 未缓存 | 插件会自动从后续 assistant 消息缓存，首次可能为空 |
| `file://` 加载报错 | macOS 不支持相对路径 | 改用绝对路径 `file:///full/path/to/...` |

## 技术栈

- **运行时**：Bun（原生 TypeScript + JSX 支持）
- **UI 框架**：@opentui/solid（SolidJS for CLI）
- **插件接口**：@opencode-ai/plugin（TUI 插件 v1 模块格式）
- **构建**：tsup（仅用于类型检查和 DTS 生成）
- **测试**：bun test

## 项目结构

```
opencode-bar/
├── .opencode/
│   ├── tui.json              # TUI 插件注册（非 opencode.json！）
│   ├── opencode.json         # 项目配置（无 plugin 字段）
│   └── opencode-bar.json     # 插件运行时配置
├── src/
│   ├── index.tsx             # 主插件入口（V1 模块格式 + 事件处理 + slot 注册）
│   ├── types.ts              # 类型定义（RequestMetrics, BarConfig）
│   ├── metrics.ts            # 纯函数（token 估算、格式化、指标计算）
│   ├── config.ts             # 配置读取（双路径合并 + visible 支持）
│   ├── logger.ts             # 调试日志
│   └── components/
│       └── BarFooter.tsx     # SolidJS 渲染组件（setInterval 定期刷新）
├── tests/
│   ├── metrics.test.ts       # 单元测试（34 个）
│   └── integration.test.ts   # 集成测试（事件流 + 异常场景）
├── docs/
│   ├── troubleshooting/      # 异常排查文档
│   └── superpowers/          # 设计文档和实施计划
├── package.json
├── tsconfig.json
├── tsup.config.ts
└── README.md
```
