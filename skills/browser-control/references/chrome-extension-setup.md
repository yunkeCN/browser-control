# Chrome extension setup

Browser Control uses a Chrome Manifest V3 extension as the browser-side module.

## Development load

1. Run `npm run build` from the repository root to generate `<repo>/extension` from `src/extension`.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Click **Load unpacked**.
5. Select `<repo>/extension`.
6. Start the daemon with `node skills/browser-control/scripts/browser-control.js start`.
7. Confirm connection with `node skills/browser-control/scripts/browser-control.js doctor --json`.

`doctor --json` reports the repository source path and, when Chrome profile data is readable, the currently loaded unpacked extension path. It also reports extension runtime metadata after the extension connects to the daemon. Missing runtime metadata is a warning for stale/legacy extensions, not a global command blocker.

## Reload matrix

| Change made | Required action |
| --- | --- |
| Daemon or CLI code under `skills/browser-control/scripts/` | Run `browser-control restart`; extension reload usually not required. |
| Extension source under `src/extension` affecting service worker or `manifest.json` | Run `npm run build`, then click **Reload** for the unpacked extension in `chrome://extensions`. |
| Extension source under `src/extension` affecting `content.js` | Run `npm run build`, reload the extension, then refresh already-open target pages. |
| Docs/tests only | No browser reload required. |

The extension reports source-channel runtime metadata and does not include local private source paths.

## Connection defaults

- Daemon HTTP: `http://127.0.0.1:10087`
- Extension WebSocket: `ws://127.0.0.1:10087/ws`

If you change `BROWSER_CONTROL_PORT`, make sure the extension is configured to connect to the same port.

## Live smoke test

After loading the extension:

```bash
npm run build
node skills/browser-control/scripts/browser-control.js start
node skills/browser-control/scripts/browser-control.js doctor --json
npm run e2e:live
```

If the live test reports that the extension is missing, reload the unpacked extension path reported by `doctor --json` (when available) and retry the doctor check before rerunning tests.
