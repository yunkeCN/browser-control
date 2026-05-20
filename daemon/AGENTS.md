<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-19 | Updated: 2026-05-19 -->

# daemon

## Purpose

Local Node.js daemon that bridges AI agents (via HTTP JSON API) with the Chrome browser (via WebSocket to the extension). Runs on `127.0.0.1:10087` for localhost-only security. Supports 12 browser control commands, session management, health checks, and graceful lifecycle management.

## Key Files

| File | Description |
|------|-------------|
| `daemon.js` | HTTP + WebSocket server. POST /command (12 actions), GET /health, GET /status, GET /. WebSocket at /ws accepts only localhost connections. PID file management, graceful shutdown on SIGINT/SIGTERM. |
| `cli.js` | Lifecycle CLI (`browser-control`). Commands: status (daemon + extension state), start (detached spawn with health polling), stop (SIGTERM with SIGKILL fallback), restart, logs (-n N, -f follow). |
| `package.json` | Node.js package with `ws` ^8.18.0 dependency, bin entry `browser-control → cli.js`, engine requirement node >=18. |

## For AI Agents

### Working In This Directory

- **Dependencies**: run `npm install` before first use — only `ws` required
- **Default port**: 10087 (chosen to avoid conflict with Kimi's 10086)
- **Log file**: `~/.browser-control/daemon.log` — JSON-lines format with timestamp, level, message, data
- **PID file**: `~/.browser-control/daemon.pid`
- **Max log size**: 10MB (no auto-rotation yet)
- **Request timeout**: 30s per command (hardcoded in daemon.js:150)
- **Only one extension connection** at a time — new connections replace old ones
- **do NOT modify the `host` or `port` without updating** `SKILL.md`, all scripts, and extension popup options defaults

### Architecture Notes

- The daemon uses a **request/response with message ID matching** protocol over WebSocket
- `pendingRequests` (Map<requestId, {resolve, reject, timer, session}>) tracks outstanding commands
- On extension disconnect, **all pending requests are rejected** with "Extension disconnected"
- Session data is **in-memory only** — sessions are lost on daemon restart

### API Response Pattern

```json
// Success
{ "ok": true, "data": { ... } }

// Error
{ "ok": false, "error": "message" }
```

### Testing Requirements

- Verify startup: `node daemon.js` → check for "Daemon listening on http://127.0.0.1:10087"
- Verify health: `curl -s http://127.0.0.1:10087/health` → returns `{"status":"ok","running":true,...}`
- Verify CLI: `node cli.js status` → shows daemon status
- After changes: restart daemon, run `bash ../tests/e2e-test.sh`

## Dependencies

### Internal

- `../extension/` — Chrome extension that connects via WebSocket

### External

| Package | Version | Purpose |
|---------|---------|---------|
| `ws` | ^8.18.0 | WebSocket server implementation |
| `node:http` | built-in | HTTP server |
| `node:fs` | built-in | PID file, log file I/O |
| `node:path` | built-in | Path resolution |
| `node:os` | built-in | Home directory for ~/.browser-control |
| `node:child_process` | built-in | Spawning daemon in CLI (cli.js) |

<!-- MANUAL: -->
