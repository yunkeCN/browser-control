# Diagnostics

Use the Node CLI for cross-platform diagnostics:

```bash
node daemon/cli.js status --json
node daemon/cli.js doctor --json
node daemon/cli.js diagnose daemon --json
node daemon/cli.js diagnose chrome --json
node daemon/cli.js diagnose extension --json
```

The doctor reports daemon reachability, PID status, Chrome/Chromium discovery, extension source/build paths, extension connection state, and next steps.
