<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-19 | Updated: 2026-05-19 -->

# scripts

## Purpose

Shell scripts designed for AI agents to interact with the Browser Control daemon. Each script focuses on a single operation with clear input/output contracts, error handling, and exit codes. Follows the pattern of printing diagnostics to stderr and results to stdout.

## Key Files

| File | Description |
|------|-------------|
| `screenshot.sh` | Takes browser screenshot via daemon API, decodes base64 → image file, prints ONLY the file path to stdout. Supports: `-o PATH`, `-s SESSION`, `-t TAB_ID`, `-f FORMAT` (png/jpeg), `-q QUALITY`, `-d URL`, `-p` (full page). Platform-aware base64 decode (macOS: `base64 -D`, Linux: `base64 -d`). Depends on curl, jq, base64. |
| `health-check.sh` | Verifies daemon + extension connectivity. Exit codes: 0=all healthy, 1=daemon issue, 2=extension not connected, 3=unknown. Supports `--json` for machine-readable output. Double-checks: HTTP 200 + extensionConnected flag. |
| `session-cleanup.sh` | Closes idle sessions exceeding `--max-idle N` minutes (default 30). Supports `--dry-run`. Iterates sessions from GET /status, calculates idle time, calls close_session per expired session. |
| `install.sh` | One-command installer. Copies daemon sources to `~/.browser-control/daemon/`, runs `npm install`. Copies scripts to `~/.browser-control/scripts/`. Creates bin symlinks in `~/.local/bin/`. Extension setup guidance. Supports `--no-start`, `--no-bin` flags. |

## For AI Agents

### Working In This Directory

- **All scripts use `set -euo pipefail`** — strict error handling, any failure exits immediately
- **Diagnostic messages go to stderr** (via `trace()` / `info()` functions), **results go to stdout**
- **Environment variables** for configuration:
  - `BROWSER_CONTROL_DAEMON_URL` — override default `http://127.0.0.1:10087`
  - `BROWSER_CONTROL_SCREENSHOT_DIR` — override default `/tmp/browser-control-screenshots`
- **When adding new scripts**: follow the stderr/stdout convention, add exit codes for each failure mode, provide `--json` output mode for machine parsing

### Screenshot Strategy

- **NEVER call the screenshot API directly** — the base64 response will overwhelm AI context windows
- Always use `screenshot.sh` which returns only the file path
- Set `BROWSER_CONTROL_SCREENSHOT_DIR` to control output location
- For jpeg format with quality: use `-f jpeg -q 80`

### Testing Requirements

- Each script has its own dependency checks (curl, jq, base64)
- Test with daemon running: `bash health-check.sh`
- Test with daemon stopped: should exit 1 gracefully
- Verify screenshot.sh produces valid image file: `file $(bash screenshot.sh -s test)`

## Dependencies

### External

| Tool | Purpose |
|------|---------|
| `curl` | HTTP client for daemon API calls |
| `jq` | JSON construction and parsing |
| `base64` | Image data decoding (macOS: `base64 -D`, Linux: `base64 -d`) |
| `date`, `mkdir`, `dirname` | Standard Unix utilities |

<!-- MANUAL: -->
