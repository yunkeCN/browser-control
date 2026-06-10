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
import { ChromeBrowserController } from "@yunke/browser-control/chrome"
```

```ts
import type { BrowserController } from "@yunke/browser-control/schemas"
```

## Build

```bash
bun run build
```

The build writes JavaScript bundles and declaration files to `dist/`, and also packages the Chrome extension:

- `dist/index.js`
- `dist/src/schemas/index.js`
- `dist/src/playwright/index.js`
- `dist/src/chrome/index.js`
- `dist/types/**`
- `.static/chrome-extension/**`
- `.static/browser-control.zip`

## Publishing Check

```bash
npm pack --dry-run
```

The package uses a `files` whitelist, so only `dist/**`, `README.md`, and npm-required metadata are included. `.static/**` is a deployment artifact for extension upload, not part of the npm package.
