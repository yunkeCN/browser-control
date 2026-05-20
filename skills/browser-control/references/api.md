# Browser Control API Reference

Daemon URL defaults to `http://127.0.0.1:10087`; set `BROWSER_CONTROL_HOST`, `BROWSER_CONTROL_PORT`, and `BROWSER_CONTROL_ARTIFACT_DIR` as needed.

## Lifecycle CLI

```bash
node scripts/browser-control.js start --json
node scripts/browser-control.js status --json
node scripts/browser-control.js doctor --json
node scripts/browser-control.js diagnose daemon --json
node scripts/browser-control.js logs -n 100
node scripts/browser-control.js stop --json
```

`start --json` returns one of:

- `{ "ok": true, "started": true, "pid": 123, "port": 10087 }`
- `{ "ok": true, "alreadyRunning": true, "pid": 123, "port": 10087 }`
- `{ "ok": false, "code": "PORT_IN_USE_BY_OTHER", "port": 10087, "message": "..." }`

## HTTP endpoints

- `GET /health`: simple health and extension connection state.
- `GET /status`: detailed status, sessions, artifacts, PID, and uptime.
- `POST /command`: execute a browser command through the extension.

## Common commands

```json
{ "command": "navigate", "args": { "url": "https://example.com" }, "session": "work" }
{ "command": "snapshot", "args": {}, "session": "work" }
{ "command": "click", "args": { "selector": "@e1" }, "session": "work" }
{ "command": "type", "args": { "selector": "@e2", "text": "hello" }, "session": "work" }
{ "command": "press", "args": { "key": "Enter" }, "session": "work" }
{ "command": "screenshot", "args": { "format": "png", "fullPage": true }, "session": "work" }
{ "command": "close_session", "args": {}, "session": "work" }
```

Network helpers include `network_start`, `network_stop`, `network_detail`, and `network_events`.
