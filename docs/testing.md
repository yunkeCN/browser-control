# Testing

Required checks before release:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e:fixture
```

Automated tests cover protocol validation, artifact output behavior, daemon health, validation failures, and backend-unavailable mapping.

`npm run e2e:fixture` starts a mocked extension WebSocket client and validates the daemon command envelope, artifact stripping, and extension transport path without requiring Chrome.

Live E2E requires Chrome and the extension:

```text
Please load the extension from <repo>/browser-control/dist/extension in chrome://extensions, then run npm run e2e:live.
```

The live script starts a local fixture server and exercises navigation, snapshot, fill, select, checkbox, keypress, wait, click, evaluate, screenshot artifact output, PDF artifact output when Chrome debugger permission is available, network list/detail, direct download, multi-tab session metadata, and session cleanup.

If the extension is not loaded, `tests/e2e-test.sh` exits with code 2 and prints the operator handoff:

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Load unpacked from `<repo>/browser-control/dist/extension`.
4. Confirm `<daemon>/health` reports `extensionConnected=true`.

Treat that state as an environment blocker rather than a product assertion failure.
