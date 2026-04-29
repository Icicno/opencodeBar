import { defineConfig } from "tsup"

export default defineConfig({
  entry: ["src/index.tsx"],
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  external: ["@opencode-ai/plugin", "@opencode-ai/sdk", "@opentui/solid", "@opentui/core", "solid-js"],
  target: "esnext",
  // JSX 由 @opentui/solid 运行时处理；本地开发时直接加载 .tsx 源文件
  esbuildOptions(options) {
    options.jsx = "preserve"
  },
})
