# Agent usage

Browser Control is delivered to agents as the `skills/browser-control` package. Run scripts relative to that skill directory unless the `browser-control` executable is already on `PATH`.

## Startup

1. Start or reuse the singleton daemon:

   ```bash
   node skills/browser-control/scripts/browser-control.js start --json
   ```

2. Verify daemon, Chrome, and extension readiness:

   ```bash
   node skills/browser-control/scripts/browser-control.js doctor --json
   bash skills/browser-control/scripts/health-check.sh
   ```

3. If Chrome is not connected, load `extension/` during development or `dist/extension/` after a build in `chrome://extensions` with Developer mode enabled.

## Browser workflow

1. Use `navigate` or `find_tab` to establish the working tab.
2. Call `snapshot` before interacting.
3. Prefer `@e` references from the latest snapshot for `click`, `fill`, `press`, `select_option`, and `set_checked`.
4. Verify state changes with a new `snapshot` or, when visual evidence matters, with `skills/browser-control/scripts/screenshot.sh`.
5. Close tabs or sessions with `close_tab` / `close_session` when done.

Example:

```bash
curl -s http://127.0.0.1:10087/command \
  -H 'content-type: application/json' \
  -d '{"id":"snap-1","version":"2026-05-19","command":"snapshot","session":"demo","args":{},"timeoutMs":30000}'
```

Recovery: `BACKEND_UNAVAILABLE` usually means the extension is not connected. Run `browser-control doctor --json` or the equivalent skill CLI command, then reload the extension if needed.
