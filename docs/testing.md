# 测试

发布前需要执行的检查：

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e:fixture
```

自动化测试覆盖协议校验、产物输出行为、daemon 健康检查、单例 daemon 启动、安装器行为、校验失败和后端不可用映射。

`npm run e2e:fixture` 会启动一个模拟的扩展 WebSocket 客户端，在不依赖 Chrome 的情况下验证 daemon command envelope、产物剥离和扩展传输路径。

Live E2E 需要 Chrome 和扩展：

```text
请在 chrome://extensions 中从 <repo>/dist/extension 加载扩展，然后运行 npm run e2e:live。
```

开发时，如果要直接测试源码改动，也可以加载 `<repo>/extension`。

`doctor --json` 会尽量报告 Chrome 当前加载的 unpacked extension 路径。若加载的是 `<repo>/dist/extension`，源码改动后必须先运行 `npm run build` 再在 `chrome://extensions` 中 Reload；若加载的是 `<repo>/extension`，service worker 或 manifest 改动后 Reload 扩展，`content.js` 改动后还要刷新目标页面。daemon/CLI 改动后运行 `browser-control restart`。

| 改动类型 | 必需动作 |
| --- | --- |
| daemon/CLI (`skills/browser-control/scripts/`) | `browser-control restart`；若测试 dist skill，先 `npm run build`。 |
| extension service worker / manifest | Reload unpacked extension；dist 加载时先 `npm run build`。 |
| content script | Reload unpacked extension，并刷新已有页面。 |
| dist build metadata | `npm run build` 后 Reload `<repo>/dist/extension`。 |

live 脚本会启动本地 fixture server，并覆盖导航、snapshot、fill、select、checkbox、keypress、wait、click、evaluate、screenshot 产物输出、在 Chrome debugger 权限可用时的 PDF 产物输出、network list/detail、直接下载、多标签 session 元数据和 session 清理。

如果扩展未加载，`tests/e2e-test.sh` 会以 code 2 退出，并打印操作提示：

1. 打开 `chrome://extensions`。
2. 启用 Developer mode。
3. 从 `doctor --json` 报告的 loaded path，或 `<repo>/dist/extension` / `<repo>/extension` 执行 Load unpacked。
4. 确认 `<daemon>/health` 返回 `extensionConnected=true`。

这种状态应视为环境阻塞，而不是产品断言失败。
