# Maintainer architecture

Browser Control has two product-facing source modules:

- `extension/`: Chrome Manifest V3 extension. It owns browser-side content scripts, service-worker transport, popup/options UI, and icons.
- `skills/browser-control/`: agent-facing skill package. It owns `SKILL.md`, reference docs, daemon/runtime scripts, lifecycle CLI, diagnostics, artifact helpers, and session utilities.

Repository-level files support packaging, tests, TypeScript contracts, and installation:

- `contracts.ts`: typed command/result protocol for agents and tests.
- `bin/browser-control-install-skill.js`: installs the skill package into supported agent clients or explicit target directories.
- `tests/`: protocol, artifact, daemon HTTP, installer, singleton lifecycle, and extension transport regression tests.
- `docs/`: maintainer and operator documentation.

Runtime boundary:

```text
agent command envelope
  -> skills/browser-control/scripts/browser-control.js
  -> skills/browser-control/scripts/daemon.js
  -> WebSocket
  -> extension/service-worker.js
  -> extension/content.js
  -> Chrome DOM
```

The daemon is intentionally part of the skill package so an installed skill is self-contained for agent operation. The extension remains the only browser-side core module.
