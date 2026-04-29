// 终极诊断 — 零 import，最简函数
var _plugin: any = async function (api: any) {
  // 能用的最简单的探针：往 /dev/null 写
  try { var fs = require("fs"); fs.writeFileSync("/tmp/opencode-bar-exec.log", "OK\n") } catch (_: any) {}
  // 如果有 api，尝试 toast
  try { if (api && api.ui && api.ui.toast) api.ui.toast({ message: "bar OK", variant: "info", duration: 5000 }) } catch (_: any) {}
}

export default { id: "opencode-bar", tui: _plugin }
