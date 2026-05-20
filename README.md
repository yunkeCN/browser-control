# Browser Control

Browser Control is a local Chrome automation bridge for AI agents. The source tree is organized around two core modules:

```text
browser-control/
├── extension/                 # Chrome MV3 extension
└── skills/browser-control/    # Agent skill package + daemon/runtime scripts
```

Runtime flow:

```text
AI agent -> Browser Control skill scripts -> localhost HTTP daemon -> WebSocket -> Chrome extension -> browser DOM
```

The Chrome extension lets agents work in the user's real logged-in Chrome. The skill package contains the agent-facing `SKILL.md`, reference docs, daemon CLI, diagnostics, artifact helpers, and session utilities.

## Quick start for development

```bash
npm install
npm run typecheck
npm test
npm run lint
npm run build
node skills/browser-control/scripts/browser-control.js start --json
node skills/browser-control/scripts/browser-control.js doctor --json
```

Load the extension from `dist/extension` after `npm run build`, or from `extension/` while developing, in `chrome://extensions` with Developer mode enabled.

Defaults:

- Daemon URL: `http://127.0.0.1:10087`
- Extension WebSocket: `ws://127.0.0.1:10087/ws`
- Artifact directory: `~/.browser-control/artifacts`

Environment overrides: `BROWSER_CONTROL_HOST`, `BROWSER_CONTROL_PORT`, and `BROWSER_CONTROL_ARTIFACT_DIR`.

## Install the skill for an agent client

The repository exposes an installer CLI for copying or symlinking `skills/browser-control` into an agent client's skill directory:

```bash
node bin/browser-control-install-skill.js --client codex --dry-run --json
node bin/browser-control-install-skill.js --client codex --mode copy --force
```

Use `--target <dir>` for explicit installs, `--mode copy|symlink`, and `--client all` to attempt known clients. Installer output includes the Chrome extension path to load.

## Browser Control CLI

Use the bundled CLI directly during development:

```bash
node skills/browser-control/scripts/browser-control.js <command> [options]
```

When installed through package bins or an agent skill install, `browser-control` may be available on `PATH`.

Common commands:

- `start [--json]`: start or reuse the singleton daemon.
- `status [--json]`: show daemon and extension state.
- `doctor [--json]`: run daemon, Chrome, and extension diagnostics.
- `diagnose daemon|chrome|extension [--json]`: inspect one layer.
- `logs [-n N] [-f]`: print or follow daemon logs.
- `stop [--json]`: stop the daemon.

## Command API

POST typed envelopes to `/command`:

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

See `skills/browser-control/references/api.md` for the full API and CLI reference.

## Validation

- Static: `npm run typecheck`
- Unit/integration: `npm test`
- JS syntax lint: `npm run lint`
- Build artifacts: `npm run build`
- Fixture E2E: `npm run e2e:fixture`
- Live extension smoke: `npm run e2e:live` after loading the extension.
