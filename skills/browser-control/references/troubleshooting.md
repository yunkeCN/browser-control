# Browser Control 故障排查

## 首先检查

```bash
node skills/browser-control/scripts/browser-control.js status --json
node skills/browser-control/scripts/browser-control.js doctor --json
bash skills/browser-control/scripts/health-check.sh
```

确认三层都正常：

1. daemon 可通过 `127.0.0.1` 访问。
2. Chrome 已安装并正在运行。
3. Browser Control 扩展已加载并连接。

## daemon 不可访问

运行：

```bash
node skills/browser-control/scripts/browser-control.js start --json
node skills/browser-control/scripts/browser-control.js logs -n 100
```

如果启动报告端口被其他服务占用，请停止该服务，或为 daemon 和扩展设置同一个空闲的 `BROWSER_CONTROL_PORT`。

如果报告 stale PID，请重新运行 `start`；CLI 会在启动新 daemon 前清理 stale Browser Control PID 状态。

## 扩展未连接

1. 打开 `chrome://extensions`。
2. 启用 Developer mode。
3. 加载 `doctor --json` 打印的 unpacked extension 路径。
4. 如果扩展已经加载，重新加载扩展。
5. 重新运行 `doctor --json`，确认 `extension_connected` 为 true。

开发时源码路径通常是 `<repo>/extension`。构建后使用 `<repo>/dist/extension`。

## 命令超时

- 检查页面是否仍在加载。
- 对确实较慢的操作增大 `timeoutMs`。
- 使用 `snapshot` 验证目标标签页和可见页面状态。
- 使用 `logs -n 100` 查看后端错误。

## 找不到元素

- 重新获取 `snapshot`；`@e` 引用只对当前页面状态有效。
- 优先使用最新 snapshot 返回的 `@e` 引用。
- 必要时回退到稳定 CSS selector，例如 `[data-testid="..."]`。
- 不要在未验证 DOM 是否变化的情况下反复重试同一个 stale selector。

## 截图或 PDF 输出过大

使用辅助脚本，不要把 base64 嵌入对话上下文：

```bash
bash skills/browser-control/scripts/health-check.sh
bash skills/browser-control/scripts/screenshot.sh -p
```

产物默认写入 `~/.browser-control/artifacts`，除非设置了 `BROWSER_CONTROL_ARTIFACT_DIR`。

## Network capture 缺少请求

- 捕获范围限定在当前 session 标签页。
- `navigate` 会在加载前启动面向 API 的捕获。
- 默认过滤资源请求。只有在调试图片、字体、CSS、脚本或文档加载时，才使用带 `includeResources: true` 的 `network_start`。
- Service worker 重启会影响时序；遇到疑似时序问题时，重启捕获并重复操作。

## 已知限制

- 合成 DOM 事件的 `isTrusted` 为 false；检查 trusted user gesture 的站点可能拒绝点击或填写。
- 主 frame 无法完整控制跨域 iframe；可行时请直接导航到 iframe URL。
- 文件上传受 Chrome 扩展和浏览器安全限制。
- 自定义 dropdown 不是原生 select；需要通过点击序列或页面 evaluate 代码交互。
- 除非请求 `fullPage`，截图仅覆盖 viewport。
