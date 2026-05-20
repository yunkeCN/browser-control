# Maintainer architecture

Boundaries:

- `contracts.ts`: typed API contract for agents.
- `daemon/`: localhost HTTP/WebSocket daemon and artifact extraction.
- `extension/`: default `extension` backend for real Chrome automation.
- `diagnostics/cli.js`: cross-platform diagnostics wrapper.
- `tests/`: protocol, artifact, and daemon HTTP regression tests.


