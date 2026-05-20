---
name: browser-control
description: |
  Browser Control — production-grade browser automation for AI agents.
  Control Chrome via a local daemon + Chrome Extension. Navigate, click, type,
  screenshot, snapshot, evaluate JS, capture network, upload files, and manage
  tabs/sessions through a simple HTTP JSON API.
---

# Browser Control

Use this skill when the user needs browser automation — navigating pages,
clicking, typing, taking screenshots, reading page content, capturing network
traffic, or interacting with authenticated/logged-in websites.

## Architecture

```
AI Agent → curl HTTP(:10087) → Daemon → WebSocket → Chrome Extension → Chrome DOM
```

- **Daemon**: Node.js server on `127.0.0.1:10087`
- **Extension**: Chrome Manifest V3, installed from `extension/` directory
- **Communication**: REST JSON API for agents, WebSocket for extension

## Health Check

Before any browser operation, verify the daemon is running and the extension
is connected:

```bash
~/.browser-control/scripts/health-check.sh
```

Expected output:
```
Daemon: RUNNING
Extension: CONNECTED
All systems healthy.
```

If the daemon is not running:
```bash
browser-control start
```

If the extension is not connected, ensure Chrome is running and the extension
is installed from `chrome://extensions/` (Developer mode → Load unpacked).

## API Reference

All commands use: `POST http://127.0.0.1:10087/command`

Request format:
```json
{
  "action": "<action>",
  "args": { ... },
  "session": "my-session"
}
```

Response format:
```json
{
  "ok": true,
  "data": { ... }
}
```

### 12 Core Tools

#### 1. navigate — Open a URL
```json
{"action":"navigate","args":{"url":"https://example.com","newTab":true},"session":"demo"}
```
- `url` (required): Target URL
- `newTab` (boolean, default: true): Open in new tab or reuse current

#### 2. snapshot — Get accessibility tree
```json
{"action":"snapshot","args":{},"session":"demo"}
```
Returns elements with `@e` references, CSS selectors, roles, accessible names,
visible text, bounding boxes, and attributes — ordered by DOM depth.

Element reference: `@e1`, `@e2`, etc. Use these as selectors for click/fill.
They are more robust than CSS selectors against DOM changes.

#### 3. click — Click an element
```json
{"action":"click","args":{"selector":"@e42"},"session":"demo"}
```
Supports `@e` references and CSS selectors. Dispatches full click event sequence
(mouseover, mousedown, mouseup, click) + native click().

#### 4. fill — Type text into an input
```json
{"action":"fill","args":{"selector":"@e15","value":"hello@example.com"},"session":"demo"}
```
Automatically detects input mode:
- `<input>/<textarea>`: Uses native value setter + events (compatible with React/Vue)
- `[contenteditable]`: Uses execCommand('insertText') for rich text editors
- `<select>`: Sets value directly
- Clears existing content before inserting (clear-and-fill semantics)

#### 5. evaluate — Run JavaScript in page
```json
{"action":"evaluate","args":{"code":"return document.title"},"session":"demo"}
```
Execute arbitrary JS in the page context. Wrap in IIFE to avoid redeclaration issues:
```json
{"code":"(() => { const els = document.querySelectorAll('.price'); return [...els].map(e => e.textContent); })()"}
```

#### 6. screenshot — Capture page image
```json
{"action":"screenshot","args":{"format":"png"},"session":"demo"}
```

IMPORTANT: Do NOT call this directly. The response contains base64 image data
that will overwhelm context. Use the wrapper script instead:

```bash
bash scripts/screenshot.sh -s demo -f png
```

This saves the image to disk and returns only the file path.

#### 7. network — Capture network traffic
```json
{"action":"network","args":{"cmd":"start","filter":""},"session":"demo"}
{"action":"network","args":{"cmd":"list","filter":"api"},"session":"demo"}
{"action":"network","args":{"cmd":"detail","requestId":"123"},"session":"demo"}
{"action":"network","args":{"cmd":"stop"},"session":"demo"}
```
- `start`: Begin capturing requests (optionally filtered by URL substring)
- `list`: List captured requests
- `detail`: Get response body for a specific request
- `stop`: Stop capturing

#### 8. upload — Upload files (limited)
```json
{"action":"upload","args":{"selector":"input[type=file]","files":["/path/to/file.pdf"]},"session":"demo"}
```
Note: Chrome extension file upload requires native file chooser interaction.
Full support requires user gesture. In practice, verify the input accepts
the file attribute.

#### 9. save_as_pdf — Export page as PDF
```json
{"action":"save_as_pdf","args":{"paper_format":"A4","landscape":false},"session":"demo"}
```
Returns base64-encoded PDF data. Use a wrapper script for file output:
```bash
curl -s -X POST http://127.0.0.1:10087/command \
  -H 'Content-Type: application/json' \
  -d '{"action":"save_as_pdf","args":{},"session":"demo"}' \
  | jq -r '.data.data' | base64 -d > page.pdf
```

#### 10. list_tabs — List session tabs
```json
{"action":"list_tabs","args":{},"session":"demo"}
```

#### 11. close_tab — Close a tab
```json
{"action":"close_tab","args":{},"session":"demo"}
```
Closes the current session tab. Pass `tabId` to close a specific tab.

#### 12. close_session — Close all session tabs
```json
{"action":"close_session","args":{},"session":"demo"}
```
Closes all tabs in the session and removes the session.

## Session Model

Sessions isolate parallel tasks. Each session gets its own tab group labeled
"🤖 session-name" in Chrome.

- Use different session names for independent tasks: `"login"`, `"scrape"`, `"test"`
- Session tabs persist across commands — reuse the same session to maintain state
- Always call `close_session` when done with a task to clean up tabs

## Best Practices

### Element Selection
1. Take a `snapshot` to discover elements and their `@e` references
2. Use `@e` references for click/fill — they're more robust than CSS
3. Fall back to CSS selectors from the snapshot's `cssSelector` field
4. Use `data-testid` when available (most stable)

### Screenshot Strategy
- Use `scripts/screenshot.sh` for screenshots — never call the API directly
- Take screenshots at key moments: after navigation, after form fills, after clicks
- For visual verification, prefer `snapshot` (cheaper) over screenshot (expensive)

### Page State Verification
- After navigation: wait for load, then snapshot
- After click: snapshot to confirm UI changed as expected
- After fill: snapshot to verify values were set correctly
- Don't snapshot unnecessarily — reuse recent snapshots until the page changes

### Error Recovery
- If click/fill returns "Element not found", re-snapshot and rebuild the locator
- If the daemon returns "Extension not connected", run health-check.sh
- If a command times out, check if the page is still loading (wait 2s, retry)
- Don't retry the same failing selector without a fresh snapshot

### Security
- All communication is localhost-only (127.0.0.1)
- Never transmit sensitive data without user confirmation
- Don't bypass browser safety warnings
- Always confirm before submitting forms with user data

## Troubleshooting

| Symptom | Check |
|---------|-------|
| "Extension not connected" | Chrome is running? Extension installed? |
| Daemon not reachable | `browser-control start` |
| Commands timing out | Page still loading? Network slow? |
| Element not found | Re-snapshot — the page may have changed |
| Screenshot corrupted | Check `base64` is available, format is valid |

## Known Limitations

- `isTrusted: false`: Click/fill use synthetic events. Sites checking `event.isTrusted` may reject them.
- Cross-origin iframes: Operations target the main frame only. Navigate directly to iframe URLs.
- File upload: Chrome Extension security limits file chooser automation.
- No `selectOption` for custom dropdowns (div-based). Use click + evaluate instead.
- Screenshots are viewport-only by default. Use `fullPage: true` for full page captures.
