# Maintainer architecture

Boundaries:

- `contracts.ts`: typed API contract for agents.
- `skills/browser-control/scripts/`: localhost HTTP/WebSocket daemon, protocol helpers, artifact extraction, and lifecycle CLI.
- `extension/`: default `extension` backend for real Chrome automation.
- `diagnostics/cli.js`: cross-platform diagnostics wrapper.
- `tests/`: protocol, artifact, and daemon HTTP regression tests.

