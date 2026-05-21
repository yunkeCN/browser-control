<!-- Parent: ../AGENTS.md -->
<!-- Updated: 2026-05-21 -->

# extension

## Purpose

Compatibility mirror of the generated Chrome Manifest V3 browser-side package for Browser Control. The self-contained skill copy lives in `../skills/browser-control/extension/`, and editable source lives in `../src/extension/`; run `npm run build:extension` to regenerate both generated directories. The extension maintains a WebSocket connection to the local skill daemon, receives command envelopes, manages tabs/sessions, injects DOM helpers, captures screenshots/PDFs/downloads/network traffic, and exposes popup/options UI.

## Key files

| File | Description |
|------|-------------|
| `manifest.json` | MV3 declaration, permissions, host permissions, content script registration, action popup, options page, icons. |
| `service-worker.js` | WebSocket client, command routing, tab/session management, network capture, downloads, screenshots, PDF/CDP support, injected browser operations. |
| `content.js` | Page-side helpers for snapshots, `@e` references, click/fill/evaluate support, DOM inspection, and runtime messages. |
| `popup.html`, `popup.js` | Status dashboard for daemon connection, WebSocket state, sessions, and managed tabs. |
| `options.html`, `options.js` | Extension settings such as daemon URL, snapshot depth, timeout, and action confirmation. |
| `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png` | Extension icons used by toolbar, extension management, install dialogs, and distribution. |

## For AI agents

- Prefer loading `../skills/browser-control/extension/` in Chrome because that path is included when the skill is shared.
- Do not edit generated runtime files in this directory directly; edit `../src/extension/**` and run `npm run build:extension`.
- This is a Chrome MV3 extension; background logic must work with service worker lifecycle restarts.
- Keep injected functions self-contained because `chrome.scripting.executeScript` serializes them into the page context.
- Refresh pages after `content.js` changes; reload/update the extension after `service-worker.js` or manifest changes.
- `@e` references come from snapshot tagging and can become stale after page changes; re-snapshot before interactions.
- Synthetic events have `isTrusted: false`; sites that require trusted gestures may reject automation.
- Cross-origin iframes are not fully controlled from the main frame; navigate directly when practical.
- File uploads may require native/user cooperation due to browser security limits.

## Icon notes

- Required icon files are `icon16.png`, `icon48.png`, and `icon128.png`; names must match `manifest.json`.
- Current icons may be placeholders; replace with production brand assets before distribution.
- After icon changes, verify `chrome://extensions` and the pinned toolbar icon render correctly.

## Testing

1. Regenerate output after source edits: `npm run build:extension`.
2. Start the daemon: `node skills/browser-control/scripts/browser-control.js start --json`.
3. Load `skills/browser-control/extension/` in `chrome://extensions` with Developer mode enabled.
4. Confirm `doctor --json` reports `extension_connected=true`.
5. Run `npm run e2e:live` for live Chrome smoke coverage.

## Dependencies

- Internal daemon/runtime: `../skills/browser-control/scripts/`
- Chrome APIs: `tabs`, `tabGroups`, `scripting`, `runtime`, `storage`, `webRequest`, `debugger`, `downloads`, `pageCapture`
- Browser WebSocket API for daemon communication.
