<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-19 | Updated: 2026-05-19 -->

# tests

## Purpose

End-to-end test suite for the Browser Control. Validates the complete stack: daemon → extension → browser operations using only curl and shell utilities.

## Key Files

| File | Description |
|------|-------------|
| `e2e-test.sh` | 10-test end-to-end suite. Tests: (1) daemon health, (2) extension connection, (3) navigate to data URL, (4) accessibility snapshot, (5) fill email input, (6) click submit button, (7) evaluate JavaScript, (8) screenshot via API, (9) list session tabs, (10) close session. Tracks pass/fail counts with colored output. Exit 0 on all pass, 1 on failures, 2 if extension not connected. |

## For AI Agents

### Working In This Directory

- **Prerequisites**: daemon must be running, Chrome must be open with the extension installed
- **Test isolation**: each test run creates a unique session (`test-{timestamp}`) and cleans up via `close_session`
- **Test 2 exit behavior**: if extension is not connected, the script exits with code 2 (not failure — skipped browser tests), which allows CI to distinguish "daemon issue" from "extension unavailable"
- **Data URL pages**: test 3 uses `data:text/html,...` URLs which require no network — tests can run offline
- **Add new tests** by following the pattern: `info "Test N: description"` → `RESULT=$(api_call ...)` → `check "description" "expected" "$actual"`
- The `check()` function increments PASS or FAIL counters and prints colored results

### Testing Requirements

- Run with daemon started: `node ../skills/browser-control/scripts/daemon.js &` then `bash e2e-test.sh`
- Clean exit should show "All tests passed!" in green
- Non-zero exit means either daemon issue or test failure — check output
- Each test is independent but sequential (later tests depend on earlier ones for session state)

## Dependencies

### External

| Tool | Purpose |
|------|---------|
| `curl` | HTTP calls to daemon API |
| `jq` | JSON result parsing |
| `date` | Timestamp for unique session names |

<!-- MANUAL: -->
