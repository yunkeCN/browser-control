# Browser Control

Browser Control 是面向 AI Agent 的本地 Chrome 自动化桥接工具。源码按两个核心模块组织：

```text
browser-control/
├── src/extension/             # Chrome MV3 扩展 TypeScript 源码
├── skills/browser-control/    # 自包含 Agent Skill 包、daemon、扩展产物和运行时依赖
│   ├── extension/             # 构建生成的 Load unpacked 扩展目录
│   └── scripts/vendor/ws/     # 自带 WebSocket 运行时依赖
└── extension/                 # 兼容旧文档/测试的扩展产物镜像
```

运行链路：

```text
AI Agent -> Browser Control skill scripts -> localhost HTTP daemon -> WebSocket -> Chrome extension -> browser DOM
```

Chrome 扩展让 Agent 可以操作用户真实、已登录的 Chrome。Skill 包包含面向 Agent 的 `SKILL.md`、参考文档、daemon CLI、诊断、产物辅助脚本和 session 工具。

## 开发快速开始

```bash
npm install
npm run build
npm run typecheck
npm test
npm run lint
node skills/browser-control/scripts/browser-control.js start --json
node skills/browser-control/scripts/browser-control.js doctor --json
```

扩展源码位于 `src/extension/`；运行 `npm run build` 后会生成自包含目录 `skills/browser-control/extension/`，同时刷新兼容镜像 `extension/`。打开 `chrome://extensions` 并启用开发者模式后，优先选择 `skills/browser-control/extension/`。

默认值：

- Daemon URL：`http://127.0.0.1:10087`
- Extension WebSocket：`ws://127.0.0.1:10087/ws`
- 产物目录：`~/.browser-control/artifacts`

可通过环境变量覆盖：`BROWSER_CONTROL_HOST`、`BROWSER_CONTROL_PORT`、`BROWSER_CONTROL_ARTIFACT_DIR`。

## 为 Agent 客户端安装 Skill

仓库提供安装 CLI，可将 `skills/browser-control` 复制或软链接到 Agent 客户端的 skill 目录：

```bash
node bin/browser-control-install-skill.js --client codex --dry-run --json
node bin/browser-control-install-skill.js --client codex --mode copy --force
```

使用 `--target <dir>` 指定安装目录，使用 `--mode copy|symlink` 选择复制或软链接，使用 `--client all` 尝试已知客户端。安装器输出会包含安装后需要加载的自包含 Chrome 扩展路径，即 `<skill>/extension`。

## Browser Control CLI

开发时可直接使用内置 CLI：

```bash
node skills/browser-control/scripts/browser-control.js <command> [options]
```

通过 package bin 或 skill 安装后，`browser-control` 也可能已在 `PATH` 中可用。

常用命令：

- `start [--json]`：启动或复用单例 daemon。
- `status [--json]`：查看 daemon 与扩展状态。
- `doctor [--json]`：执行 daemon、Chrome、扩展诊断。
- `diagnose daemon|chrome|extension [--json]`：只诊断某一层。
- `logs [-n N] [-f]`：打印或跟随 daemon 日志。
- `stop [--json]`：停止 daemon。

## 命令 API

向 `/command` POST 类型化 envelope：

```json
{
  "id": "req-1",
  "version": "2026-05-19",
  "session": "backoffice",
  "command": "navigate",
  "args": { "url": "https://example.com" },
  "timeoutMs": 30000
}
```

支持的命令包括：`navigate`、`find_tab`、`snapshot`、`click`、`fill`、`press`、`select_option`、`set_checked`、`wait_for`、`evaluate`、`screenshot`、`save_as_pdf`、`network_start`、`network_list`、`network_detail`、`network_stop`、`upload`、`download`、`list_tabs`、`close_tab`、`close_session`。

完整 API 与 CLI 参考见 `skills/browser-control/references/api.md`。

## 验证

- 扩展构建：`npm run build`
- 静态类型：`npm run typecheck`
- 单元/集成测试：`npm test`（会先构建扩展）
- JS 语法检查：`npm run lint`
- Fixture E2E：`npm run e2e:fixture`
- Live 扩展冒烟：加载扩展后运行 `npm run e2e:live`
