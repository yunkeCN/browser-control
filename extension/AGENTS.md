<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-19 | Updated: 2026-05-19 -->

# extension

## Purpose

Chrome Manifest V3 extension that executes browser commands on behalf of the local daemon. Maintains a persistent WebSocket connection to the daemon, routes commands to content scripts, manages session/tab grouping, captures screenshots, and handles network traffic monitoring.

## Key Files

| File | Description |
|------|-------------|
| `manifest.json` | MV3 declaration. Permissions: activeTab, tabs, tabGroups, storage, scripting, webNavigation, downloads, pageCapture, debugger. Host permissions: `<all_urls>`. Content script matches all URLs, runs in all frames at document_idle. |
| `service-worker.js` | Core backend. WebSocket client connecting to `ws://127.0.0.1:10087/ws` with exponential backoff reconnection. Implements all 12 command handlers (navigate, snapshot, click, fill, evaluate, screenshot, network, upload, save_as_pdf, list_tabs, close_tab, close_session). Serializes DOM manipulation functions for `chrome.scripting.executeScript`. Session management via `Map<sessionName, Set<tabId>>`. Network capture via `chrome.webRequest` + `chrome.debugger`. PDF generation via CDP `Page.printToPDF`. |
| `content.js` | Injected into every page. Provides `getAccessibilitySnapshot()` (tree of visible/interactable elements with `@eN` references tagged as `data-agent-id`), `performClick()` (PointerEvent → MouseEvent → FocusEvent → native click), `performFill()` (3-mode: native input setter, contenteditable execCommand, select value), `performEvaluate()` (async IIFE wrapping), `getDomSnapshot()` (Playwright-style cleaned DOM), `scrollToElement()`. Also listens for `chrome.runtime.onMessage` with `ping` and `exec` messages. |
| `popup.html` | Status dashboard — daemon connection indicator (green/red dot), WebSocket state, active session count, managed tab count, session list. Connect/Disconnect buttons. 5-second auto-refresh via setInterval polling `chrome.runtime.sendMessage({type:'getStatus'})`. |
| `popup.js` | Popup logic: polls service worker for status every 5s, handles connect/disconnect button clicks, renders session list. |
| `options.html` | Settings page — configure daemon URL (default ws://127.0.0.1:10087), snapshot max depth, request timeout, action confirmation toggle. Saves to `chrome.storage.sync`. |
| `options.js` | Settings persistence: loads from `chrome.storage.sync` on page open, saves on change. |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `icons/` | Extension icons in 16px, 48px, 128px sizes — see `icons/AGENTS.md` |

## For AI Agents

### Working In This Directory

- **This is a Chrome Manifest V3 extension** — all background logic must use service workers (no persistent background page)
- **Service worker lifecycle**: Chrome may terminate the service worker at any time. The WebSocket reconnection logic handles this. Do NOT use `setTimeout`/`setInterval` for long-lived state — use `chrome.storage` or `chrome.tabs` APIs.
- **DOM functions in `service-worker.js`** (lines 599-857) are **serialized and injected** via `chrome.scripting.executeScript` with `world: 'MAIN'`. They must be self-contained — no closures over service-worker scope variables.
- **`content.js` is injected at `document_idle` in all frames**. Its `chrome.runtime.onMessage` listener handles `ping` and `exec` messages. However, the current service-worker implementation prefers direct `chrome.scripting.executeScript` over message-based content script calls.
- **`@e` references**: elements are tagged with `data-agent-id` during snapshot. Both service-worker's serialized snapshot and content.js's snapshot now tag elements. The `findElement()` function resolves `@eN` by querying `[data-agent-id="@eN"]`.
- **CSS selector fallback**: when `@e` refs don't resolve, standard `document.querySelector()` is used.
- **Event dispatch sequence** for click: `pointerover → pointerdown → pointerup` (PointerEvent) → `mouseover → mousedown → mouseup → click` (MouseEvent) → `focus` (FocusEvent) → `el.click()` (native)

### Known Limitations

- **`isTrusted: false`**: All events are synthetic. Sites checking `event.isTrusted` may reject interactions.
- **Cross-origin iframes**: Operations target the main frame only. Navigate directly to iframe URLs for cross-origin content.
- **File upload**: Extension security limits file chooser automation — `performUpload` signals `needs_native_picker`.
- **No `selectOption` for custom dropdowns** (div-based). Use `click` + `evaluate` instead.

### Testing Requirements

- Load from `chrome://extensions/` → Developer mode → Load unpacked → select this directory
- Check service worker console at `chrome://extensions/` → "Inspect views: service worker"
- After any `service-worker.js` change: click "Update" on chrome://extensions, then reload the service worker console
- Content script changes require page refresh to take effect
- Verify popup shows green "Connected" dot when daemon is running

## Dependencies

### Internal

- `../skills/browser-control/scripts/` — HTTP + WebSocket server and helpers this extension connects to

### External

| API | Purpose |
|-----|---------|
| `chrome.tabs` | Create, update, remove tabs |
| `chrome.tabGroups` | Group session tabs with "🤖 session-name" labels |
| `chrome.scripting.executeScript` | Inject functions into page context |
| `chrome.runtime` | Service worker <-> popup messaging |
| `chrome.storage.sync` | Settings persistence |
| `chrome.webRequest` | Network request capture |
| `chrome.debugger` | CDP for PDF generation and network detail |
| `chrome.tabs.captureVisibleTab` | Screenshot capture |
| `WebSocket` (browser) | Communication with local daemon |

<!-- MANUAL: -->
