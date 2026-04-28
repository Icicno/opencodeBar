import { defineConfig } from "tsup"

export default defineConfig({
  entry: ["src/index.tsx"],
  format: ["esm"],
  // DTS 生成需要 @opentui/solid/jsx-runtime 在本地安装
  // 本地开发时 OpenCode 直接加载 .tsx 源文件，不需要 tsup 产物
  // npm 发布时需先安装 peerDeps 再构建
  dts: false,
  sourcemap: true,
  clean: true,
  external: ["@opencode-ai/plugin", "@opencode-ai/sdk", "@opentui/solid", "@opentui/core", "solid-js"],
  target: "esnext",
  esbuildOptions(options) {
    options.jsx = "preserve"
  },
})
