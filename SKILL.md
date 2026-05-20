---
name: browser-control
description: Control the user's real Chrome through the Browser Control skill package. The maintained skill lives in skills/browser-control with runtime scripts, references, and safety guidance for browser automation tasks.
---

# Browser Control skill entry

The canonical Browser Control skill package is `skills/browser-control/`.

Use that package when an agent needs to automate Chrome, interact with websites, inspect logged-in sessions, capture screenshots, collect DOM snapshots, inspect network requests, manage downloads, or operate browser tabs.

Start here:

- Skill instructions: `skills/browser-control/SKILL.md`
- API reference: `skills/browser-control/references/api.md`
- Troubleshooting: `skills/browser-control/references/troubleshooting.md`
- Chrome extension setup: `skills/browser-control/references/chrome-extension-setup.md`

Development commands:

```bash
node skills/browser-control/scripts/browser-control.js start --json
node skills/browser-control/scripts/browser-control.js doctor --json
bash skills/browser-control/scripts/health-check.sh
```
