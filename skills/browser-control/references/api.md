# Browser Control API 参考

## 运行时端点

- HTTP API：`http://127.0.0.1:10087`
- 扩展 WebSocket：`ws://127.0.0.1:10087/ws`
- 健康检查：`GET /health`
- 状态：`GET /status`
- 命令：`POST /command`

可使用 `BROWSER_CONTROL_HOST` 和 `BROWSER_CONTROL_PORT` 覆盖 host 与 port。可使用 `BROWSER_CONTROL_ARTIFACT_DIR` 覆盖产物输出目录。

## CLI

使用 skill 包内置 CLI：

```bash
node skills/browser-control/scripts/browser-control.js <command> [options]
```

通过 package 或 skill 安装器安装后，`browser-control` 命令也可能已在 `PATH` 中可用。

命令：

- `start [--json]`：启动单例 daemon；如果已有健康的 Browser Control daemon，则报告已在运行。
- `stop [--json]`：停止由 Browser Control 状态跟踪的 daemon。
- `restart`：停止后重新启动 daemon。
- `status [--json]`：报告 daemon 可达性、PID 状态、端口、扩展连接、sessions、产物/日志路径。
- `doctor [--json]`：执行 daemon、Chrome 和扩展诊断，并给出下一步建议。
- `diagnose daemon|chrome|extension [--json]`：显示某一层的诊断子集。
- `logs [-n N] [-f]`：打印或跟随 daemon 日志。
- `e2e --help`：打印 live 端到端测试交接说明。

## Command envelope

每个浏览器操作都使用类型化 command envelope：

```json
{
  "id": "req-1",
  "version": "2026-05-19",
  "session": "demo",
  "command": "navigate",
  "args": { "url": "https://example.com" },
  "timeoutMs": 30000
}
```

字段：

- `id`：调用方生成的请求 ID。
- `version`：协议版本字符串。
- `session`：逻辑浏览器 session。session tab 会在多次调用之间保持。
- `command`：下方支持的命令名之一。
- `args`：命令专属参数。
- `timeoutMs`：命令超时时间，单位毫秒。

## Result envelope

响应包含：

- `id`、`ok`、`command`、`backend`、`session`、`tab`
- `startedAt`、`endedAt`、`durationMs`
- `data`：普通命令输出
- `artifacts`：截图、PDF、下载、大型 network body 等生成文件
- `error`：稳定的 `code`、`message`，以及可选的 `retryable` 和 `details`
- `diagnostics`：可用时的额外上下文

常见错误码：`VALIDATION_ERROR`、`UNKNOWN_COMMAND`、`TIMEOUT`、`BACKEND_UNAVAILABLE`、`BACKEND_ERROR`、`UNSUPPORTED`、`NOT_FOUND`。

## 浏览器命令

### `navigate`

在新标签或现有标签中打开 URL。

```json
{"id":"n1","version":"2026-05-19","session":"demo","command":"navigate","args":{"url":"https://example.com","newTab":true},"timeoutMs":30000}
```

参数：必填 `url`，可选 `newTab`、`tabId`。

### `find_tab`

按 URL、标题或 active 状态查找已有标签页。

参数：可选 `urlIncludes`、`titleIncludes`、`active`。

### `snapshot`

返回 accessibility/DOM snapshot，包含当前页面状态中的可见文本、role、name、attributes、bounding boxes、CSS selectors 和稳定的 `@e` 引用。

参数：可选 `tabId`、`maxDepth`。

### `click`

通过 `@e` 引用或 CSS selector 点击元素。

参数：必填 `selector`，可选 `tabId`。

### `fill`

清空并填充 input、textarea、contenteditable 元素或 select。

参数：必填 `selector` 和 `value`，可选 `tabId`。

### `press`

按下键盘按键，也可以先定位到目标元素。

参数：必填 `key`，可选 `selector`、`tabId`。

### `select_option`

设置原生 `<select>` 的值。

参数：必填 `selector` 和 `value`，可选 `tabId`。

### `set_checked`

设置 checkbox 或 radio 的 checked 状态。

参数：必填 `selector` 和 `checked`，可选 `tabId`。

### `wait_for`

等待 selector 或文本出现。

参数：可选 `selector`、`text`、`timeoutMs`、`tabId`。

### `evaluate`

在页面上下文中执行 JavaScript。

参数：必填 `code`，可选 `tabId`。

建议使用自包含表达式或 IIFE，避免全局重复声明冲突。

### `screenshot`

捕获 viewport 或 full-page 截图。

参数：可选 `tabId`，`format`（`png` 或 `jpeg`）、`quality`、`fullPage`。

日常截图请使用 `bash skills/browser-control/scripts/screenshot.sh`，这样 Agent 收到的是文件路径，而不是大量图片 base64 数据。

### `save_as_pdf`

在 Chrome 权限允许时将页面导出为 PDF。

参数：可选 `tabId`、`paper_format`、`landscape`、`scale`、`print_background`、`file_name`。

### Network 命令

- `network_start`：开始或重置捕获；参数 `filter`、`includeResources`。
- `network_list`：列出已捕获请求；参数 `filter`。
- `network_detail`：按 `requestId` 获取请求/响应详情。
- `network_stop`：停止捕获并清空该 session 的持久化捕获状态。

`navigate` 也会在页面加载前为 session 启动面向 API 的 network capture。

### 文件和标签页命令

- `upload`：参数 `selector`、`files`，可选 `tabId`。浏览器安全限制可能需要用户配合。
- `download`：可选参数 `url`、`filename`、`timeoutMs`。
- `list_tabs`：列出 session 已知标签页。
- `close_tab`：关闭当前或指定标签页；可选 `tabId`。
- `close_session`：关闭 session 中所有标签页并移除 session 状态。

## 已安装 skill 布局

```text
skills/browser-control/
├── SKILL.md
├── scripts/
│   ├── browser-control.js
│   ├── daemon.js
│   ├── protocol.js
│   ├── artifact-store.js
│   ├── health-check.sh
│   ├── screenshot.sh
│   └── session-cleanup.sh
└── references/
    ├── api.md
    ├── chrome-extension-setup.md
    └── troubleshooting.md
```
