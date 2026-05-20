# 维护者架构说明

Browser Control 有两个面向产品的源码核心模块：

- `extension/`：Chrome Manifest V3 扩展。负责浏览器侧 content script、service worker 传输、popup/options UI 和图标。
- `skills/browser-control/`：面向 Agent 的 skill 包。负责 `SKILL.md`、参考文档、daemon/运行时脚本、生命周期 CLI、诊断、产物辅助工具和 session 工具。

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
  -> extension/service-worker.js
  -> extension/content.js
  -> Chrome DOM
```

daemon 有意作为 skill 包的一部分存在，这样安装后的 skill 就能自包含地供 Agent 操作。`extension/` 保持为唯一的浏览器侧核心模块。
