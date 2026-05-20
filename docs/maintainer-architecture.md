# Maintainer architecture

Boundaries:

- `contracts.ts`: typed API contract for agents.
- `extension/`: Chrome MV3 extension for real browser automation.
- `skills/browser-control/`: portable agent skill package.
- `skills/browser-control/scripts/`: localhost HTTP/WebSocket daemon, protocol helpers, artifact extraction, lifecycle CLI, diagnostics, build, and lint helpers.
- `skills/browser-control/references/`: progressive-disclosure API, troubleshooting, and extension setup documentation.
- `bin/browser-control-install-skill.js`: repository-level installer that copies or symlinks the skill into agent client skill directories.
- `tests/`: protocol, artifact, lifecycle, installer, and daemon HTTP regression tests.
