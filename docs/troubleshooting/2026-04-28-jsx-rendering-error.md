# opencode-bar 异常解决记录

> 日期: 2026-04-28
> 异常: `TypeError: undefined is not an object (evaluating 'H().length')`
> OpenCode 版本: 1.14.28

## 一、异常现象

将 opencode-bar 接入 OpenCode 后启动时，TUI 抛出：

```
TypeError: undefined is not an object (evaluating 'H().length')
    at when (/$bunfs/root/src/index.js:902:10326)
    at <anonymous> (/$bunfs/root/src/index.js:881:75627)
    ... (SolidJS 渲染链调用栈)
    at onKeyDown ...
```

错误发生在 SolidJS/opentui 渲染链的 `H().length` 处，`H()` 返回 `undefined` 而非 JSX 元素。

## 二、根因分析

### 调用链追踪

```
OpenCode TUI 加载插件
  → .opencode/opencode.json: "file://../dist/index.js"
  → 加载预构建的 dist/index.js
  → 执行 api.slots.register({ home_footer() { ... } })
  → slot 函数被调用 → 返回 BarFooter({...}) 的返回值
  → BarFooter 返回原始数组 ["box", {}, ["text", {}, "..."]] 或 require 返回值
  → SolidJS 渲染器期望 JSX.Element，收到 undefined/非标准格式
  → 内部 H().length 崩溃
```

### 三个并发根因

| # | 位置 | 问题 | 说明 |
|---|------|------|------|
| **1** | `BarFooter.tsx:47` | `require("@opentui/solid")` | ESM 上下文中 `require` 不工作，`box()` 返回 `undefined` |
| **2** | `BarFooter.tsx:55` | 回退 `["box", {}, ...]` 原始数组 | 不是有效的 SolidJS 虚拟 DOM 节点（应用期 `h()` 调用创建） |
| **3** | `index.ts:183` | `BarFooter({...})` 直接函数调用 | 绕过了 SolidJS JSX 组件创建流程（应为 `<BarFooter />`） |

### 对比正确模式

OpenCode 官方示例 `tui-smoke.tsx` 的正确做法：

```tsx
/** @jsxImportSource @opentui/solid */       // JSX pragma
api.slots.register({
  slots: {
    home_footer(_ctx, _props) {               // 标准 (ctx, props) 签名
      return <BarFooter {...props} />          // JSX 语法渲染组件
    },
  },
})
```

## 三、修复方案

### 3.1 BarFooter.tsx — 标准 JSX 渲染

**修复前**（错误）：
```tsx
import { createSignal } from "solid-js"

export function BarFooter(props): JSX.Element {
  const [display, setDisplay] = createSignal("")
  // ...
  try {
    const { box, text } = require("@opentui/solid")  // ❌ ESM 中 require 失败
    return box({ children: text({}, text) })           // ❌ 函数调用非 JSX
  } catch {
    return ["box", {}, ["text", {}, text]]             // ❌ 原始数组格式错误
  }
}
```

**修复后**：
```tsx
/** @jsxImportSource @opentui/solid */           // ✅ JSX pragma
import { createSignal } from "solid-js"

export function BarFooter(props) {
  const [display, setDisplay] = createSignal("")
  // ...
  return (
    <box width="100%" flexShrink={0} display={display() ? "flex" : "none"}>
      <text>{display()}</text>
    </box>
  )
}
```

### 3.2 index.ts → index.tsx — JSX + 正确 slot 签名

**修复后**：
```tsx
/** @jsxImportSource @opentui/solid */          // ✅ JSX pragma

api.slots.register({
  order: 100,
  slots: {
    home_footer(_ctx, _props) {                  // ✅ 标准 (ctx, props) 签名
      return (
        <BarFooter                                // ✅ JSX 语法
          getMetrics={() => currentRequest}
          refreshIntervalMs={config.refreshIntervalMs}
        />
      )
    },
  },
})
```

### 3.3 加载方式 — 源 .tsx 而非预构建 .js

**修复前**：`.opencode/opencode.json` 指向预构建产物
```jsonc
{ "plugin": ["file://../dist/index.js"] }
```
问题：tsup 无法正确编译 `@opentui/solid` 的 JSX（需要特殊 SolidJS transform）

**修复后**：指向源文件，由 OpenCode Bun 运行时直接加载
```jsonc
{ "plugin": ["file://../src/index.tsx"] }
```
OpenCode 的 Bun 运行时内置了 `@opentui/solid/preload` + `@opentui/solid/bun-plugin`，能在运行时正确编译 JSX。

### 3.4 tsup 配置适配

```ts
export default defineConfig({
  entry: ["src/index.tsx"],
  external: ["@opencode-ai/plugin", "@opentui/solid", "@opentui/core", "solid-js"],
  dts: false,  // DTS 需要 @opentui/solid/jsx-runtime 本地安装，发布前再开
  esbuildOptions(options) {
    options.jsx = "preserve"  // JSX 由 Bun 运行时处理
  },
})
```

## 四、关键知识点

1. **`@opentui/solid` 的 JSX 必须由 Bun 运行时编译**——esbuild/tsup 不持此 transform
2. **TUI 插件 slot 函数签名为 `(context, props) => JSX.Element`**——不是零参数
3. **TUI 插件中不要使用 `require`**——OpenCode 运行在 ESM 环境
4. **不要在 TUI 插件中直接调用组件函数**——必须通过 JSX 语法（`<Component />`）
5. **本地开发时加载源 .tsx 文件**——OpenCode Bun 运行时原生支持

## 五、参考

- OpenCode 官方 TUI 插件示例: `opencode/.opencode/plugins/tui-smoke.tsx`
- `@opentui/solid` 文档: https://github.com/anomalyco/opentui
- TuiPluginApi 类型: `@opencode-ai/plugin/tui`
- OpenCode JSX 配置: `opencode/packages/opencode/bunfig.toml` (preload `@opentui/solid/preload`)
