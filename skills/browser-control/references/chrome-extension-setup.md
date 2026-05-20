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

If the live test reports that the extension is missing, reload the unpacked extension and retry the doctor check before rerunning tests.
