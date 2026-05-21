# 维护者架构说明

Browser Control 有三个面向产品的核心目录：

- `src/extension/`：Chrome Manifest V3 扩展 TypeScript 源码。
- `skills/browser-control/`：自包含 Agent skill 包。负责 `SKILL.md`、参考文档、daemon/运行时脚本、生命周期 CLI、诊断、产物辅助工具、session 工具、`extension/` Load unpacked 产物和 `scripts/vendor/ws/` 运行时依赖。
- `extension/`：根目录兼容镜像，由构建脚本从 `skills/browser-control/extension/` 同步生成。

仓库根级文件用于支持打包、测试、TypeScript 契约和安装：

- `contracts.ts`：供 Agent 和测试使用的命令/结果类型协议。
- `bin/browser-control-install-skill.js`：将 skill 包安装到支持的 Agent 客户端或显式目标目录。
- `tests/`：协议、产物、daemon HTTP、安装器、单例生命周期和扩展传输回归测试。
- `docs/`：维护者和测试文档。

运行边界：

```text
agent command envelope
  -> skills/browser-control/scripts/browser-control.js
  -> skills/browser-control/scripts/daemon.js
  -> WebSocket
  -> skills/browser-control/extension/service-worker.js
  -> skills/browser-control/extension/content.js
  -> Chrome DOM
```

daemon、Chrome 扩展产物和 WebSocket 运行时依赖都有意作为 skill 包的一部分存在，这样只复制 `skills/browser-control/` 后 Agent 仍能启动 daemon，并能指引用户从 `<skill>/extension` 加载浏览器侧模块。
