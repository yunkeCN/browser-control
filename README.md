# Browser Control

Browser Control is a local Chrome automation bridge for AI agents:

```text
AI agent -> localhost HTTP daemon -> WebSocket -> Chrome extension -> browser DOM
```

The source tree has two core modules: `extension/` for the Chrome MV3 extension and `skills/browser-control/` for the agent-facing skill package and daemon scripts.

## Quick start

```bash
npm install
npm run typecheck
npm test
npm run build
browser-control start --json
browser-control doctor --json
```

Load the extension from `dist/extension` after `npm run build` (or `extension/` while developing) in `chrome://extensions` with Developer Mode enabled.

## Install the skill for agents

```bash
node bin/browser-control-install-skill.js --client codex --dry-run --json
node bin/browser-control-install-skill.js --client codex --mode copy --force
```

Use `--target DIR` for a custom skills directory, `--client claude` for Claude Code style installs, or `--client all` to try known clients. The installer prints the Chrome extension path to load.

Daemon URL: `http://127.0.0.1:10087`  
Extension WebSocket: `ws://127.0.0.1:10087/ws`  
Default artifact directory: `~/.browser-control/artifacts` (override with `BROWSER_CONTROL_ARTIFACT_DIR`).

## Commands

POST `/command` with a typed envelope:

```json
{
  "id": "req-1",
  "version": "2026-05-19",
  "session": "backoffice",
  "command": "navigate",
  "args": { "url": "https://example.com" },
  "timeoutMs": 30000
}
```

Supported commands include `navigate`, `find_tab`, `snapshot`, `click`, `fill`, `press`, `select_option`, `set_checked`, `wait_for`, `evaluate`, `screenshot`, `save_as_pdf`, `network_start`, `network_list`, `network_detail`, `network_stop`, `upload`, `download`, `list_tabs`, `close_tab`, and `close_session`.

## Validation

- Static: `npm run typecheck`
- Unit/integration: `npm test`
- Build artifacts: `npm run build`
- JS syntax lint: `npm run lint`
- Live extension smoke: `npm run e2e:live` after loading the extension.
