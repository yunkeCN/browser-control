---
name: browser-control
description: Control the user's real Chrome through a local Browser Control daemon and Chrome extension. Use when a task requires browser or webpage automation, screenshots, DOM snapshots, authenticated sessions, form interaction, network inspection, downloads, PDFs, or direct website interaction from an agent.
---

# Browser Control

Browser Control lets an agent operate the user's real Chrome profile through a localhost daemon and a Chrome Manifest V3 extension.

```text
agent -> scripts/browser-control.js -> localhost HTTP daemon -> WebSocket -> Chrome extension -> Chrome DOM
```

Use this skill for browser work that benefits from the user's installed Chrome, logged-in sessions, extension environment, or visible tabs.

## Quick start

Run commands from this skill directory unless `browser-control` is already on `PATH`:

```bash
node scripts/browser-control.js start --json
node scripts/browser-control.js status --json
bash scripts/health-check.sh
```

The daemon listens on `http://127.0.0.1:10087` by default and the extension connects to `ws://127.0.0.1:10087/ws`.

If Chrome is not connected, load the extension directory reported by `node scripts/browser-control.js doctor --json` in `chrome://extensions` with Developer mode enabled.

- `node scripts/browser-control.js start [--json]` starts the singleton daemon, reusing an existing healthy daemon when present.
- `node scripts/browser-control.js status [--json]` reports daemon, extension, sessions, and artifact directory state.
- `node scripts/browser-control.js doctor [--json]` diagnoses daemon, Chrome, and extension setup.
- `node scripts/browser-control.js stop [--json]` stops the daemon when it owns the PID file.
- `bash scripts/screenshot.sh -p` captures a screenshot and prints the saved file path.
- `bash scripts/session-cleanup.sh --dry-run` reviews idle sessions before closing them.

1. Start or reuse the singleton daemon: `node scripts/browser-control.js start --json`.
2. Confirm readiness: `node scripts/browser-control.js doctor --json` or `bash scripts/health-check.sh`.
3. Navigate or find a tab with the command API.
4. Take a `snapshot` before interacting. Prefer returned `@e` element references for `click`, `fill`, `press`, `select_option`, and `set_checked`.
5. Verify page changes with another `snapshot`; use screenshots only when visual evidence is needed.
6. Close tabs or sessions with `close_tab` / `close_session` when finished.

## Command API

Send typed command envelopes to `POST http://127.0.0.1:10087/command`:

```json
{
  "id": "req-1",
  "version": "2026-05-19",
  "session": "demo",
  "command": "snapshot",
  "args": {},
  "timeoutMs": 30000
}
```

Common commands: `navigate`, `find_tab`, `snapshot`, `click`, `fill`, `press`, `select_option`, `set_checked`, `wait_for`, `evaluate`, `screenshot`, `save_as_pdf`, `network_start`, `network_list`, `network_detail`, `network_stop`, `upload`, `download`, `list_tabs`, `close_tab`, and `close_session`.

Load `references/api.md` for the full command and CLI reference.

## Screenshots and artifacts

Do not paste raw screenshot or PDF base64 into context. Use the bundled artifact helpers:

```bash
bash scripts/screenshot.sh -s demo -f png
```

Artifact-producing commands return file references and metadata. Default artifact storage is `~/.browser-control/artifacts`; override it with `BROWSER_CONTROL_ARTIFACT_DIR` when needed.

## Safety rules

- Browser Control is localhost-only; do not expose the daemon to public interfaces.
- Ask for confirmation before submitting forms, purchases, destructive actions, or sensitive personal data.
- Use `snapshot` before `@e` interactions so the target is explicit and current.
- Do not bypass browser, site, or account safety warnings.
- Prefer user-visible, reversible actions; report when a task requires credentials, MFA, payment, or privileged access.
- Always close task-specific sessions when work is done.

## Troubleshooting

Start with:

```bash
node scripts/browser-control.js status --json
node scripts/browser-control.js doctor --json
node scripts/browser-control.js logs -n 100
```

If the daemon is reachable but `extension_connected` is false, reload the Chrome extension and verify it points to the same host and port. If commands fail with `Element not found`, take a fresh `snapshot` and rebuild the locator.

Load `references/troubleshooting.md` for detailed recovery steps and known limitations.
