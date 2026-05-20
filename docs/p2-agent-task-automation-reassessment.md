# P2 Agent Task Automation API Reassessment

- Date: 2026-05-20
- Ultragoal story: `G004-p2-reassessment`
- Precondition: `G003-p1b-bounded-observation-mvp` is complete.
- Scope: reassess whether Browser Control should design semantic locator, form, combobox, or framework-helper APIs. This document does not approve implementing P2 yet.

## Evidence reviewed

### Fixture validation

The fixture suite validates the P1b bounded observation MVP:

- `tests/observation-e2e.test.js` covers `observe_start` and `observe_diff` over daemon/WebSocket.
- It verifies added and removed visible text.
- It verifies network requests filtered by `sinceTimestampMs` / marker semantics.
- It verifies truncated observations create local `observation` artifacts instead of dumping large payloads.
- It verifies navigation invalidates a stored baseline and returns recoverable guidance to run `observe_start` again.

Command evidence:

- `npm test` passed 33/33 after P1b implementation.
- `npm run lint`, `npm run typecheck`, and `npm run build` passed.

### Real authenticated business-app validation

Validated on the logged-in MARS branch-management page:

- URL: `https://mars-test.myscrm.cn/branch-management?...`
- Session: `g004-real-observe`
- Authentication evidence: snapshot showed the MARS app shell and logged-in user name, plus branch-management content.
- Reversible workflow used: open the `新增分支` drawer, observe the UI/network delta, then close the drawer. No form was submitted.

Observed command evidence:

1. `observe_start` on the real page succeeded with baseline `obs-1779257267569-gn9ya1`.
2. `evaluate` clicked the visible `新增分支` button and returned `{ clicked: true, text: "新增分支" }`.
3. `observe_diff` returned added visible text including drawer/form labels such as `新增分支`, `所属产品`, `关联tapd需求`, `请选择分支类型`, `分支说明`, `测试人员`, `保存并前往详情`, and `取消`.
4. `observe_diff` returned eight API/XHR requests since the marker, labeled as `requests since marker; not proof of causation`.
5. A cleanup `evaluate` clicked the close control and returned `{ closed: true, text: "Close" }`.

This proves the observation layer works on at least one real authenticated business-app workflow and materially improves post-action understanding.

## Findings

### What P1b now solves

The observation layer reduces the agent's need to manually compare large snapshots after every UI action. In the MARS workflow it directly identified:

- drawer/form text that appeared after opening a reversible UI,
- relevant field labels and action buttons,
- network activity since the baseline marker,
- and the absence of URL/navigation changes.

This is enough to support safer step-by-step exploration and post-action verification.

### What P1b does not solve

The real workflow also showed remaining friction:

- `@e` references can become stale or ineffective after separate observation captures or DOM rerenders.
- Ant Design buttons/drawers/selects still require occasional `evaluate` workarounds.
- Observation tells the agent what changed, but it does not choose or operate the best control by label.
- Network marker filtering is intentionally not causation; background polling can appear in results.

## P2 decision

Do not implement broad P2 automation APIs yet.

Approve a narrow **P2 design phase only** for framework-agnostic semantic operation APIs, with no implementation until a separate ADR is accepted.

Recommended next design targets:

1. `find_text` / `click_text`
   - Locate and operate visible text with role/name filters.
   - Must use the same visibility, caps, and privacy rules as observation.

2. `fill_label`
   - Fill an input by associated label, placeholder, accessible name, or nearby text.
   - Must return a structured candidate list when ambiguous instead of guessing.

3. `select_label`
   - Select native or ARIA/AntD-style options by control label and option text.
   - Must support a dry-run/candidate mode first.

4. `form_summary`
   - Return visible form fields, labels, required/disabled state, and current non-sensitive values.
   - Must redact password/token-like fields.

Deferred:

- Framework-specific AntD/React/Vue helpers.
- Automatic submit/save workflows.
- Site-specific scripts.
- Bypassing user confirmation.
- Full Playwright-style locator parity.

## Gates before implementation

Before implementing any P2 API, require a new ADR that defines:

- exact response shape,
- ambiguity handling,
- dry-run mode,
- safety/confirmation boundaries,
- privacy/redaction behavior,
- fixture coverage for modal/drawer, combobox, duplicate labels, hidden labels, and rerendered DOM,
- at least two additional real business-app validation scenarios beyond the MARS branch drawer.

## Recommendation

Proceed next with a P2 design ADR for semantic locator/form operations, not direct implementation. Keep framework helpers deferred until generic APIs fail on multiple validated real workflows.
