# @yunke/browser-control

Browser control schemas and controller implementations for Playwright and the Browser Control Chrome extension.

## Install

```bash
npm install @yunke/browser-control
```

## Usage

```ts
import { PlaywrightBrowserController } from "@yunke/browser-control/playwright"
```

```ts
import { ChromeClientManager } from "@yunke/browser-control/chrome"

const clients = new ChromeClientManager({
  async onExtensionMessage(message, context) {
    if (message.action === "run_task") {
      // Use context.client.clientId from the attached WebSocket,
      // not a clientId supplied by the message payload.
      await context.controller.snapshot({})
      context.reply({ ok: true, message: "accepted" })
    }
  },
})

// ws 是实现 send(data: string) / close(...) 的 WebSocket-like 连接。
clients.attach(ws, { clientId: "chrome-a" })
clients.handleMessage(ws, message)

const controller = clients.getController("chrome-a")
await controller.navigate({ url: "https://example.com" })
```

```ts
import type { BrowserController } from "@yunke/browser-control/schemas"
```

## Build

```bash
bun run build
```

The build writes JavaScript bundles and declaration files to `dist/`. Extension and site artifacts are written outside the npm payload:

- `dist/index.js`
- `dist/src/schemas/index.js`
- `dist/src/playwright/index.js`
- `dist/src/chrome/index.js`
- `dist/types/**`
- `~/Documents/chrome-extension/browser-control/v{version}/`
- `.static/assets/browser-control.zip`
- `.static/index.html`

## Publishing Check

```bash
npm pack --dry-run
```

The package uses a `files` whitelist, so only `dist/**`, `README.md`, and npm-required metadata are included. `.static/**` is a deployment artifact for extension upload, not part of the npm package.
