# Agent usage

1. Check health: `node daemon/cli.js doctor --json`.
2. Start if needed: `node daemon/cli.js start`.
3. Load the extension from `dist/extension` or `extension/`.
4. Use `POST /command` envelopes.
5. Prefer `snapshot` first, then interact via returned `@e` references.
6. Close sessions with `close_session` when done.

Example:

```bash
curl -s http://127.0.0.1:10087/command \
  -H 'content-type: application/json' \
  -d '{"command":"snapshot","session":"demo","args":{}}'
```

Recovery: `BACKEND_UNAVAILABLE` usually means the extension is not connected; run `browser-control doctor --json` and reload the extension.
