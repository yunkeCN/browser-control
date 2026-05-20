# Chrome extension setup

Browser Control uses a Chrome Manifest V3 extension as the browser-side module.

## Development load

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click **Load unpacked**.
4. Select `<repo>/extension`.
5. Start the daemon with `node skills/browser-control/scripts/browser-control.js start`.
6. Confirm connection with `node skills/browser-control/scripts/browser-control.js doctor --json`.

`doctor --json` reports the repository source path and, when Chrome profile data is readable, the currently loaded unpacked extension path. It also reports extension runtime metadata after the extension connects to the daemon. Missing runtime metadata is a warning for stale/legacy extensions, not a global command blocker.

## Reload matrix

| Change made | Required action |
| --- | --- |
| Daemon or CLI code under `skills/browser-control/scripts/` | Run `browser-control restart`; extension reload usually not required. |
| Extension service worker or `manifest.json` | Click **Reload** for the unpacked extension in `chrome://extensions`. |
| `content.js` | Reload the extension, then refresh already-open target pages. |
| Docs/tests only | No browser reload required. |

The extension reports source-channel runtime metadata and does not include local private source paths.

## Connection defaults

- Daemon HTTP: `http://127.0.0.1:10087`
- Extension WebSocket: `ws://127.0.0.1:10087/ws`

If you change `BROWSER_CONTROL_PORT`, make sure the extension is configured to connect to the same port.

## Live smoke test

After loading the extension:

```bash
node skills/browser-control/scripts/browser-control.js start
node skills/browser-control/scripts/browser-control.js doctor --json
npm run e2e:live
```

If the live test reports that the extension is missing, reload the unpacked extension path reported by `doctor --json` (when available) and retry the doctor check before rerunning tests.
