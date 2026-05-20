<!-- Parent: ../AGENTS.md -->
<!-- Updated: 2026-05-20 -->

# tests

## Purpose

Regression tests for the Browser Control two-module architecture. The suite covers protocol validation, artifact stripping, daemon HTTP behavior, singleton/idempotent startup, installer behavior, package entrypoints, and mocked extension WebSocket fixture e2e.

## Key files

| File | Purpose |
|------|---------|
| `protocol.test.js` | Runtime command validation and envelope behavior. |
| `artifact-store.test.js` | Artifact extraction and base64 stripping. |
| `daemon-http.test.js` | Daemon health and backend-unavailable behavior without a real extension. |
| `daemon-singleton.test.js`, `singleton-start.test.js` | Idempotent singleton daemon startup. |
| `fixture-e2e.test.js` | Mock extension WebSocket end-to-end command dispatch. |
| `installer.test.js` | Skill installer copy/symlink/dry-run/force behavior. |
| `package-scripts.test.js` | Root package scripts and bin entrypoints. |
| `e2e-test.sh` | Live Chrome extension smoke test. |

## Test commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e:fixture
```

Live browser testing requires Chrome with the extension loaded from `extension/` or `dist/extension/`, then:

```bash
npm run e2e:live
```

If live e2e exits because the extension is not connected, treat it as an environment blocker and run `node skills/browser-control/scripts/browser-control.js doctor --json`.
