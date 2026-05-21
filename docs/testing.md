# 测试

发布前需要执行的检查：

```bash
npm run build
npm run typecheck
npm run lint
npm test
npm run e2e:fixture
```

自动化测试覆盖协议校验、产物输出行为、daemon 健康检查、单例 daemon 启动、安装器行为、校验失败和后端不可用映射。

`npm run build` 会从 `src/extension/` 生成可加载的 `skills/browser-control/extension/` 目录，并刷新根目录 `extension/` 兼容镜像；`npm run e2e:fixture` 会启动一个模拟的扩展 WebSocket 客户端，在不依赖 Chrome 的情况下验证 daemon command envelope、产物剥离和扩展传输路径。

Live E2E 需要 Chrome 和扩展：

```text
先运行 npm run build，然后在 chrome://extensions 中从 <repo>/skills/browser-control/extension 加载生成的扩展，再运行 npm run e2e:live。
```

`doctor --json` 会尽量报告 Chrome 当前加载的 unpacked extension 路径。扩展源码改动位于 `src/extension/`；先运行 `npm run build` 生成 `skills/browser-control/extension/`，然后 service worker 或 manifest 改动需要 Reload 扩展，content script 改动后还要刷新目标页面。daemon/CLI 改动后运行 `browser-control restart`。

| 改动类型 | 必需动作 |
| --- | --- |
| daemon/CLI (`skills/browser-control/scripts/`) | `browser-control restart`。 |
| `src/extension` 中的 service worker / manifest 源码 | `npm run build`，然后 Reload unpacked extension。 |
| `src/extension` 中的 content script 源码 | `npm run build`，然后 Reload unpacked extension，并刷新已有页面。 |

live 脚本会启动本地 fixture server，并覆盖导航、snapshot、fill、select、checkbox、keypress、wait、click、evaluate、screenshot 产物输出、在 Chrome debugger 权限可用时的 PDF 产物输出、network list/detail、直接下载、多标签 session 元数据和 session 清理。

如果扩展未加载，`tests/e2e-test.sh` 会以 code 2 退出，并打印操作提示：

1. 打开 `chrome://extensions`。
2. 启用 Developer mode。
3. 从 `doctor --json` 报告的 loaded path，或 `<repo>/skills/browser-control/extension` 执行 Load unpacked。
4. 确认 `<daemon>/health` 返回 `extensionConnected=true`。

这种状态应视为环境阻塞，而不是产品断言失败。
