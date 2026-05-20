# Browser Control Troubleshooting

## Daemon will not start

Run:

```bash
node scripts/browser-control.js start --json
node scripts/browser-control.js logs -n 100
```

If JSON reports `PORT_IN_USE_BY_OTHER`, set `BROWSER_CONTROL_PORT` to a free port or stop the other service. Stale PID files under `~/.browser-control/daemon.pid` are cleaned automatically when HTTP is not reachable and the process is gone.

## Extension disconnected

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Load unpacked from the repository `extension/` path or built `dist/extension/` path.
4. Run `node scripts/browser-control.js doctor --json`.

## Screenshot helper fails

Install `curl`, `jq`, and `base64`. Then run:

```bash
bash scripts/health-check.sh --json
bash scripts/screenshot.sh -p
```
