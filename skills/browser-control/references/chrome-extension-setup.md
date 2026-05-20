# Chrome 扩展设置

Browser Control 使用 Chrome Manifest V3 扩展作为浏览器侧模块。

## 开发加载

1. 如果需要构建产物，运行 `npm run build`；本地开发时也可以直接使用源码扩展。
2. 打开 `chrome://extensions`。
3. 启用 Developer mode。
4. 点击 **Load unpacked**。
5. 选择以下目录之一：
   - 源码：`<repo>/extension`
   - 构建输出：`<repo>/dist/extension`
6. 启动 daemon：`node skills/browser-control/scripts/browser-control.js start`。
7. 确认连接：`node skills/browser-control/scripts/browser-control.js doctor --json`。

## 默认连接

- Daemon HTTP：`http://127.0.0.1:10087`
- 扩展 WebSocket：`ws://127.0.0.1:10087/ws`

如果修改 `BROWSER_CONTROL_PORT`，请确保扩展配置连接到相同端口。

## Live 冒烟测试

加载扩展后运行：

```bash
node skills/browser-control/scripts/browser-control.js start
node skills/browser-control/scripts/browser-control.js doctor --json
npm run e2e:live
```

如果 live test 报告扩展缺失，请重新加载 unpacked 扩展，并在重新运行测试前再次执行 doctor 检查。
