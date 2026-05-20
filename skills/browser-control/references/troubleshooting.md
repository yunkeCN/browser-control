# Browser Control troubleshooting

## First checks

```bash
node skills/browser-control/scripts/browser-control.js status --json
node skills/browser-control/scripts/browser-control.js doctor --json
bash skills/browser-control/scripts/health-check.sh
```

Confirm all three layers:

1. The daemon is reachable on `127.0.0.1`.
2. Chrome is installed and running.
3. The Browser Control extension is loaded and connected.

## Daemon is not reachable

Run:

```bash
node skills/browser-control/scripts/browser-control.js start --json
node skills/browser-control/scripts/browser-control.js logs -n 100
```

If JSON reports `PORT_IN_USE_BY_OTHER`, set `BROWSER_CONTROL_PORT` to a free port or stop the other service. Stale PID files in the Browser Control config directory are cleaned automatically when HTTP is not reachable and the process is gone.

If a stale PID is reported, rerun `start`; the CLI cleans stale Browser Control PID state before spawning a new daemon.

## Extension is not connected

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Load the unpacked extension path printed by `doctor --json`.
4. Reload the extension if it was already loaded.
5. Re-run `doctor --json` and confirm `extension_connected` is true.

During development the source path is usually `<repo>/extension`. After a build, use `<repo>/dist/extension`.

## Command times out

- Check whether the page is still loading.
- Increase `timeoutMs` for legitimately slow operations.
- Use `snapshot` to verify the target tab and visible page state.
- Check `logs -n 100` for backend errors.

## Element not found

- Take a fresh `snapshot`; `@e` references are only valid for the snapshot's current page state.
- Prefer `@e` references returned by the latest snapshot.
- Fall back to stable CSS selectors such as `[data-testid="..."]` when available.
- Avoid retrying the exact same stale selector without verifying the DOM changed.

## Screenshot or PDF output is too large

Use helper scripts instead of embedding base64 in the conversation:

```bash
bash scripts/health-check.sh --json
the bundled screenshot helper -p
```

Artifacts are written under `~/.browser-control/artifacts` unless `BROWSER_CONTROL_ARTIFACT_DIR` is set.

## Network capture is missing requests

- Capture is scoped to the active session tab.
- `navigate` starts API-focused capture before load.
- Resource requests are filtered by default. Use `network_start` with `includeResources: true` only when debugging images, fonts, CSS, scripts, or document loads.
- Service-worker restarts can affect timing; restart capture and repeat the action when in doubt.

## Known limitations

- Synthetic DOM events have `isTrusted: false`; sites that require trusted user gestures may reject clicks or fills.
- Cross-origin iframes are not controlled from the main frame; navigate directly to the iframe URL when practical.
- File uploads are constrained by Chrome extension and browser security rules.
- Custom dropdowns are not native selects; interact with them through click sequences or evaluated page code.
- Screenshots are viewport-only unless `fullPage` is requested.
