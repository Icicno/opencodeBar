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

![alt text](image.png)

错误发生在 SolidJS/opentui 渲染链的 `H().length` 处，`H()` 返回 `undefined` 而非 JSX 元素。

## 二、根因分析

> **更新于 2026-04-29**: 初始诊断仅覆盖了三个表层原因。深入 OpenCode 插件加载源码后发现了两个更根本的原因。

### 调用链追踪

```
OpenCode TUI 加载插件
  → .opencode/opencode.json: "file:///Volumes/raw/ai/opencodeBar/src/index.tsx"
  → readV1Plugin() 检测 mod.default 是否有 tui 属性
  → 若没有 tui 属性 → 按 Server 插件加载 → api 是 PluginInput → api.slots 不存在
  → 若有 tui 属性 → 按 TUI 插件加载
  → Bun 动态 import .tsx 文件 → 需要编译 JSX
  → @jsxImportSource @opentui/solid → Bun 需解析 @opentui/solid/jsx-runtime
  → @opentui/solid 不在本项目的 node_modules → 解析失败 → JSX 编译失败
  → 未编译的 JSX 语法被当作 JavaScript 执行 → H().length 崩溃
```

### 根因清单（按优先级）

| # | 类别 | 根因 | 来源文件 | 说明 |
|---|------|------|----------|------|
| **A** | **插件导出格式** | 未使用 v1 模块格式 | `src/index.ts` | 必须 `export default { id, tui: fn }`，而非 `export default fn`。OpenCode 的 `readV1Plugin()` (shared.ts:272-303) 通过检测 `mod.default.tui` 来区分 TUI/Server 插件 |
| **B** | **JSX 模块解析** | @opentui/solid 未安装 | `src/index.tsx` | Bun 编译 JSX 时需解析 `@opentui/solid/jsx-runtime`，但该包不在本项目的 `node_modules` 中 |
| **C** | **file:// URL 格式** | 相对路径在 macOS 不合法 | `.opencode/opencode.json` | `file://../src/index.tsx` 会报 `File URL host must be "localhost" or empty on darwin`，需用绝对路径 |
| **1** | 渲染方式 | `require("@opentui/solid")` | `BarFooter.tsx:47` | ESM 上下文中 `require` 不工作，`box()` 返回 `undefined` |
| **2** | 渲染方式 | 回退原始数组 `["box", ...]` | `BarFooter.tsx:55` | 不是有效的 SolidJS 虚拟 DOM 节点 |
| **3** | 渲染方式 | `BarFooter({...})` 直接函数调用 | `index.ts:183` | 绕过 SolidJS JSX 组件创建流程，应为 `<BarFooter />` |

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

### 3.0 修复 A — 插件导出格式（v1 模块格式）

**修复前**：
```typescript
export default plugin
export { plugin }
```
OpenCode 无法识别为 TUI 插件，按 Server 插件加载 → `api.slots` 不存在。

**修复后**：
```typescript
const pluginModule: { id: string; tui: TuiPlugin } = {
  id: "opencode-bar",
  tui: plugin,
}
export default pluginModule
```

### 3.1 修复 B — 安装 @opentui/solid

```bash
bun add solid-js @opentui/solid @opentui/core
```

Bun 编译 JSX 时需解析 `@opentui/solid/jsx-runtime`，该包必须在项目 `node_modules` 中。

### 3.2 修复 C — file:// URL 使用绝对路径

**修复前**：
```jsonc
{ "plugin": ["file://../src/index.tsx"] }
// 报错: File URL host must be "localhost" or empty on darwin
```

**修复后**：
```jsonc
{ "plugin": ["file:///Volumes/raw/ai/opencodeBar/src/index.tsx"] }
```

### 3.3 BarFooter.tsx — 标准 JSX 渲染（根因 1、2）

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

### 3.4 index.ts → index.tsx — JSX + 正确 slot 签名 + 正确导出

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

### 3.5 加载方式 — 源 .tsx 而非预构建 .js，@opentui/solid 已安装

**修复前**：`.opencode/opencode.json` 指向预构建产物
```jsonc
{ "plugin": ["file://../dist/index.js"] }
```
问题：tsup 无法正确编译 `@opentui/solid` 的 JSX（需要特殊 SolidJS transform）

**最终方案**：加载源 .tsx 文件（Bun 运行时编译 JSX）+ 本地安装 @opentui/solid：

```jsonc
// .opencode/opencode.json — 使用绝对路径
{ "plugin": ["file:///Volumes/raw/ai/opencodeBar/src/index.tsx"] }
```

```bash
# 安装 JSX 运行时依赖
bun add solid-js @opentui/solid @opentui/core
```

### 3.6 tsup 配置适配

```ts
export default defineConfig({
  entry: ["src/index.tsx"],
  external: ["@opencode-ai/plugin", "@opencode-ai/sdk", "@opentui/solid", "@opentui/core", "solid-js"],
  dts: true,  // @opentui/solid/jsx-runtime 已本地安装，DTS 可正常生成
  esbuildOptions(options) {
    options.jsx = "preserve"  // JSX 由 Bun 运行时处理
  },
})
```

## 四、关键知识点

1. **TUI 插件必须使用 v1 模块导出格式**：`export default { id, tui: fn }`，而非 `export default fn`
2. **`@opentui/solid` 必须作为项目 dependency 安装**：Bun 编译 JSX 时需要解析 `@opentui/solid/jsx-runtime`
3. **`file://` URL 在 macOS 上必须使用绝对路径**：`file:///absolute/path`，不能用相对路径
4. **TUI 插件 slot 函数签名为 `(context, props) => JSX.Element`**——不是零参数
5. **不要在 TUI 插件中直接调用组件函数**——必须通过 JSX 语法（`<Component />`）
6. **本地开发时加载源 .tsx 文件**——Bun 运行时原生支持 TypeScript + JSX
7. **`api.slots.register` 仅存在于 TUI 插件上下文中**——Server 插件的 api 是 `PluginInput`

## 五、参考

- OpenCode 官方 TUI 插件示例: `opencode/.opencode/plugins/tui-smoke.tsx`
- `@opentui/solid` 文档: https://github.com/anomalyco/opentui
- TuiPluginApi 类型: `@opencode-ai/plugin/tui`
- OpenCode JSX 配置: `opencode/packages/opencode/bunfig.toml` (preload `@opentui/solid/preload`)
