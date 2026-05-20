# Protocol

The public API is a stable command/result contract. TypeScript source of truth lives in `contracts.ts`; runtime validation lives in `skills/browser-control/scripts/protocol.js`.

## Command envelope

Required fields: `id`, `version`, `session`, `command`, `args`, and `timeoutMs`.

Example:

```json
{
  "id": "req-1",
  "version": "2026-05-19",
  "session": "demo",
  "command": "snapshot",
  "args": {},
  "timeoutMs": 30000
}
```

## Result envelope

Every response includes `id`, `ok`, `command`, `backend`, `session`, `tab`, `startedAt`, `endedAt`, `durationMs`, `data`, `artifacts`, `error`, and `diagnostics`.

Errors use stable `code` values such as `VALIDATION_ERROR`, `UNKNOWN_COMMAND`, `TIMEOUT`, `BACKEND_UNAVAILABLE`, `BACKEND_ERROR`, `UNSUPPORTED`, and `NOT_FOUND`.

## Artifacts

Artifact-producing commands (`screenshot`, `save_as_pdf`, `download`, and large `network_detail` bodies) return file references and metadata. Normal responses do not include screenshot/PDF base64 payloads.

Use `BROWSER_CONTROL_ARTIFACT_DIR` to override artifact storage. Agents should prefer helper scripts such as `skills/browser-control/scripts/screenshot.sh` when they need file output.

## Network capture

`navigate` automatically starts network capture for the session before the target page loads, so initial API requests can be observed. Captures are scoped to the session's active tab, kept in a rolling buffer, and persisted in `chrome.storage.local` so `network_list` / `network_detail` can still query recent requests after service-worker restarts.

By default, capture is API-only: XHR/fetch requests are kept, while resource requests such as images, JavaScript, CSS, fonts, media, and the main document are filtered out. Use `network_start` with `args.includeResources: true` only when resource-level debugging is needed.

- `network_list` returns the latest captured requests; pass `args.filter` to match URL substrings.
- `network_detail` returns request/response headers, request body, response body, parsed JSON when available, and an artifact hint for large bodies.
- `network_start` manually resets/restarts the session capture, optionally with `args.filter` and `args.includeResources`.
- `network_stop` stops capture and clears the persisted buffer for that session.
