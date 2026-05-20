# Diagnostics

Use the skill CLI for cross-platform diagnostics:

```bash
node skills/browser-control/scripts/browser-control.js status --json
node skills/browser-control/scripts/browser-control.js doctor --json
node skills/browser-control/scripts/browser-control.js diagnose daemon --json
node skills/browser-control/scripts/browser-control.js diagnose chrome --json
node skills/browser-control/scripts/browser-control.js diagnose extension --json
```

If the package bin is installed, the shorter form is equivalent:

```bash
browser-control doctor --json
```

The doctor reports daemon reachability, PID state, Chrome/Chromium discovery, extension source/build paths, extension connection state, artifact/log paths, and next steps.

## Common checks

- Daemon not reachable: run `browser-control start --json`, then `browser-control logs -n 100`.
- Extension disconnected: load or reload `extension/` or `dist/extension/` in `chrome://extensions`.
- Port conflict: set `BROWSER_CONTROL_PORT` to a free port and make sure the extension uses the same port.
- Artifact location: inspect `BROWSER_CONTROL_ARTIFACT_DIR` or the artifact path in `/status`.
