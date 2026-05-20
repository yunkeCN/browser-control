<!-- Generated: 2026-05-19 | Updated: 2026-05-19 -->

# browser-control

## Purpose

Browser Control — production-grade browser automation system for AI agents. Three-layer architecture: AI Agent → Local Daemon (HTTP/WebSocket) → Chrome Extension → Browser DOM. Provides 12 browser control commands through a simple HTTP JSON API on `127.0.0.1:10087`.

## Architecture

```
AI Agent → curl HTTP(:10087) → Daemon (Node.js) → WebSocket → Chrome Extension (MV3) → Chrome DOM
```

- **Daemon**: Node.js HTTP + WebSocket server, localhost-only security
- **Extension**: Chrome Manifest V3, service worker + content script
- **Communication**: REST JSON API for agents, WebSocket for extension
- **Security**: All communication restricted to 127.0.0.1

## Key Files

| File | Description |
|------|-------------|
| `SKILL.md` | Complete AI agent skill document with API reference for all 12 tools, session model, best practices, and troubleshooting |
| `.gitignore` | Git ignore rules |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `extension/` | Chrome Manifest V3 extension (service worker, content script, popup, options) — see `extension/AGENTS.md` |
| `daemon/` | Node.js daemon (HTTP/WebSocket server, lifecycle CLI) — see `daemon/AGENTS.md` |
| `scripts/` | Shell scripts for AI agents (screenshot, health-check, session-cleanup, install) — see `scripts/AGENTS.md` |
| `diagnostics/` | Diagnostic scripts (extension detection, daemon status, Chrome launcher) — see `diagnostics/AGENTS.md` |
| `tests/` | End-to-end test suite — see `tests/AGENTS.md` |
| `docs/` | Additional documentation (currently empty, reserved for future docs) |

## For AI Agents

### Working In This Directory

- **Before any browser operation**: verify daemon + extension are healthy via `scripts/health-check.sh`
- **Screenshots**: never call the API directly — use `scripts/screenshot.sh` to avoid base64 context pollution
- **Element selection**: snapshot first for `@e` references, then click/fill with those references
- **Sessions**: use different session names for independent parallel tasks; always call `close_session` when done
- **Security**: all communication is localhost-only; never transmit sensitive data without user confirmation

### Testing Requirements

- Start the daemon: `browser-control start` (or `node daemon/daemon.js`)
- Load the extension in Chrome from `chrome://extensions/` (Developer mode → Load unpacked → select `extension/`)
- Run: `bash tests/e2e-test.sh`

### Common Patterns

- Each command follows: `POST /command` with `{ action, args, session }` → `{ ok, data }` response
- `@e` references (from snapshot) are preferred over CSS selectors for element targeting
- Session tabs are grouped in Chrome with "🤖 session-name" labels

## Dependencies

### External

| Package | Version | Purpose |
|---------|---------|---------|
| `ws` | ^8.18.0 | WebSocket server for extension communication |
| `node` | >=18.0.0 | JavaScript runtime for daemon |
| `curl` | any | HTTP client for AI agent → daemon communication |
| `jq` | any | JSON processing in shell scripts |
| `base64` | any | Image decoding in screenshot.sh |

<!-- MANUAL: -->
