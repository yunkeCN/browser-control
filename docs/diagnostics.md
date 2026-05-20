# Diagnostics

Use the Node CLI for cross-platform diagnostics:

```bash
browser-control status --json
browser-control doctor --json
browser-control diagnose daemon --json
browser-control diagnose chrome --json
browser-control diagnose extension --json
```

The doctor reports daemon reachability, PID status, Chrome/Chromium discovery, extension source/build paths, extension connection state, and next steps.
