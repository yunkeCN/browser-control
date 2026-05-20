# Chrome extension setup

Browser Control uses a Chrome Manifest V3 extension as the browser-side module.

## Development load

1. Run `npm run build` when you want the built artifact, or use the source extension during local development.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Click **Load unpacked**.
5. Select one of these directories:
   - Source: `<repo>/extension`
   - Build output: `<repo>/dist/extension`
6. Start the daemon with `node skills/browser-control/scripts/browser-control.js start`.
7. Confirm connection with `node skills/browser-control/scripts/browser-control.js doctor --json`.

`doctor --json` reports the repository source path, built path, and (when Chrome profile data is readable) the currently loaded unpacked extension path. It also reports extension runtime metadata after the extension connects to the daemon. Missing runtime metadata is a warning for stale/legacy extension builds, not a global command blocker.

## Reload matrix

| Change made | If Chrome loads `<repo>/extension` | If Chrome loads `<repo>/dist/extension` |
| --- | --- | --- |
| Daemon or CLI code under `skills/browser-control/scripts/` | Run `browser-control restart`; extension reload usually not required. | Run `npm run build`, then `browser-control restart` if using built skill scripts. |
| Extension service worker or `manifest.json` | Click **Reload** for the unpacked extension in `chrome://extensions`. | Run `npm run build`, then click **Reload** for the built unpacked extension. |
| `content.js` | Reload the extension, then refresh already-open target pages. | Run `npm run build`, reload the extension, then refresh already-open target pages. |
| Docs/tests only | No browser reload required. | No browser reload required. |

The built extension includes sanitized `browser-control-build.json` metadata (timestamp, git hash when available, dirty flag). Source extension loads intentionally do not include local private paths in runtime metadata.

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
