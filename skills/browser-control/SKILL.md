---
name: browser-control
description: Control a user's real Chrome through the local Browser Control daemon and MV3 extension. Use for browser, webpage, website, screenshot, DOM snapshot, authenticated-session, form-fill, navigation, or browser interaction tasks.
---

# Browser Control

Use this skill when you need to operate the user's real Chrome browser through the bundled localhost daemon and Chrome extension.

## Quick start

From this skill directory:

```bash
node scripts/browser-control.js start --json
node scripts/browser-control.js status --json
bash scripts/health-check.sh --json
```

Load the Chrome extension from the repository `extension/` directory (or `dist/extension/` after `npm run build`).

## Core commands

- `node scripts/browser-control.js start [--json]` starts the singleton daemon, reusing an existing healthy daemon when present.
- `node scripts/browser-control.js status [--json]` reports daemon, extension, sessions, and artifact directory state.
- `node scripts/browser-control.js doctor [--json]` diagnoses daemon, Chrome, and extension setup.
- `node scripts/browser-control.js stop [--json]` stops the daemon when it owns the PID file.
- `bash scripts/screenshot.sh` captures a screenshot and prints the saved file path.
- `bash scripts/session-cleanup.sh --dry-run` reviews idle sessions before closing them.

See `references/api.md` for the full HTTP command reference and `references/troubleshooting.md` for setup fixes.

## Safety rules

- The daemon listens on localhost only; do not expose it to public networks.
- Do not submit passwords, payment details, or sensitive forms without explicit user confirmation.
- Take a fresh `snapshot` before acting on `@e` element handles.
- Prefer named sessions and close them with `close_session` when finished.
- Keep screenshots and PDFs as artifact files; avoid pasting base64 into chat.

## Typical workflow

1. Start or reuse the daemon: `node scripts/browser-control.js start --json`.
2. Confirm extension connectivity: `node scripts/browser-control.js status --json`.
3. Navigate and snapshot through `POST /command` at `http://127.0.0.1:10087/command`.
4. Use returned element handles for clicks, typing, selection, and waits.
5. Save screenshots/PDFs as artifacts when visual evidence is needed.
6. Close browser sessions when done.
