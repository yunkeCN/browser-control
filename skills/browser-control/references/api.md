# Browser Control API reference

## Runtime endpoints

- HTTP API: `http://127.0.0.1:10087`
- Extension WebSocket: `ws://127.0.0.1:10087/ws`
- Health: `GET /health`
- Status: `GET /status`
- Commands: `POST /command`

Override host and port with `BROWSER_CONTROL_HOST` and `BROWSER_CONTROL_PORT`. Override artifact output with `BROWSER_CONTROL_ARTIFACT_DIR`.

## CLI

Use the bundled CLI from the skill package:

```bash
node skills/browser-control/scripts/browser-control.js <command> [options]
```

When installed through the package or skill installer, the `browser-control` command may also be available on `PATH`.

Commands:

- `start [--json]`: start the singleton daemon or report that an existing Browser Control daemon is already running.
- `stop [--json]`: stop the daemon tracked by Browser Control state.
- `restart`: stop then start the daemon.
- `status [--json]`: report daemon reachability, PID state, port, extension connection, sessions, and artifact/log paths.
- `doctor [--json]`: run daemon, Chrome, and extension diagnostics with next steps.
- `diagnose daemon|chrome|extension [--json]`: show a focused diagnostic subset.
- `logs [-n N] [-f]`: print or follow daemon logs.
- `command <name> [--session <name>] [--args <json>] [--timeout-ms <ms>]`: send a browser command envelope to `POST /command`.
- `e2e --help`: print live end-to-end test handoff instructions.

Browser command helper examples:

```bash
node skills/browser-control/scripts/browser-control.js command snapshot --session demo --args '{}'
node skills/browser-control/scripts/browser-control.js command click --session demo --args '{"selector":"@e4"}'
```

## Command envelope

Every browser operation uses a typed command envelope:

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

Fields:

- `id`: caller-generated request id.
- `version`: protocol version string.
- `session`: logical browser session. Session tabs persist between calls.
- `command`: one of the supported command names below.
- `args`: command-specific arguments.
- `timeoutMs`: command timeout in milliseconds.

## Result envelope

Responses include:

- `id`, `ok`, `command`, `backend`, `session`, `tab`
- `startedAt`, `endedAt`, `durationMs`
- `data` for normal command output
- `artifacts` for generated files such as screenshots, PDFs, downloads, and large network bodies
- `error` with stable `code`, `message`, optional `retryable`, and optional `details`
- `diagnostics` for extra context when available

Common error codes: `VALIDATION_ERROR`, `UNKNOWN_COMMAND`, `TIMEOUT`, `BACKEND_UNAVAILABLE`, `BACKEND_ERROR`, `UNSUPPORTED`, and `NOT_FOUND`.

## Browser commands

### `navigate`

Open a URL in a new or existing tab.

```json
{"id":"n1","version":"2026-05-19","session":"demo","command":"navigate","args":{"url":"https://example.com","newTab":true},"timeoutMs":30000}
```

Arguments: `url` required, optional `newTab`, optional `tabId`.

### `find_tab`

Find an existing tab by URL, title, or active state.

Arguments: optional `urlIncludes`, `titleIncludes`, `active`.

### `snapshot`

Return an accessibility/DOM snapshot containing visible text, roles, names, attributes, bounding boxes, CSS selectors, and stable `@e` references for the current page state.

Arguments: optional `tabId`, optional `maxDepth`.

### `click`

Click an element by `@e` reference or CSS selector.

Arguments: `selector` required, optional `tabId`.

### `fill`

Clear and fill an input, textarea, contenteditable element, or select.

Arguments: `selector` and `value` required, optional `tabId`.

### `press`

Press a keyboard key, optionally targeting an element first.

Arguments: `key` required, optional `selector`, optional `tabId`.

### `select_option`

Set a native `<select>` value.

Arguments: `selector` and `value` required, optional `tabId`.

### `set_checked`

Set a checkbox or radio checked state.

Arguments: `selector` and `checked` required, optional `tabId`.

### `wait_for`

Wait for a selector or text to appear.

Arguments: optional `selector`, optional `text`, optional `timeoutMs`, optional `tabId`.

### `evaluate`

Evaluate JavaScript in the page context.

Arguments: `code` required, optional `tabId`.

Prefer self-contained expressions or IIFEs to avoid global redeclaration conflicts.

### `screenshot`

Capture a viewport or full-page screenshot.

Arguments: optional `tabId`, `format` (`png` or `jpeg`), `quality`, `fullPage`.

Use `bash skills/browser-control/scripts/screenshot.sh` for routine screenshots so the agent receives a file path instead of large image data.

### `save_as_pdf`

Export a page as PDF when Chrome permissions allow it.

Arguments: optional `tabId`, `paper_format`, `landscape`, `scale`, `print_background`, `file_name`.

### Network commands

- `network_start`: start or reset capture; args `filter`, `includeResources`.
- `network_list`: list captured requests; args `filter`.
- `network_detail`: fetch request/response detail by `requestId`.
- `network_stop`: stop capture and clear persisted capture state.

`navigate` also starts API-focused network capture for the session before page load.

### File and tab commands

- `upload`: args `selector`, `files`, optional `tabId`. Browser security may require user cooperation.
- `download`: args optional `url`, `filename`, `timeoutMs`.
- `list_tabs`: list tabs known to the session.
- `close_tab`: close current or selected tab; optional `tabId`.
- `close_session`: close all tabs in the session and remove session state.

## Installed skill layout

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
    ├── decision-guide.md
    ├── recipes.md
    ├── chrome-extension-setup.md
    └── troubleshooting.md
```
