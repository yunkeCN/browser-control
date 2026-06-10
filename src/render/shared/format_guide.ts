/**
 * 统一的 artifact 格式说明，供 system prompt 拼接使用。
 *
 * 设计动机：
 *   旧版做法是每次落盘 artifact 都在 inline 输出里追加一份 TS interface 或多行
 *   legend，描述 YAML 的解析规则。这有两个问题：
 *     1) 严重重复 —— 同一格式的说明随每次调用复制一次
 *     2) 多数渲染产物（aria-yaml / dom-mutation-yaml）的形态已经和原 schema 脱节，
 *        贴 TS interface 反而误导 LLM
 *
 *   新做法：consumer 把本函数返回值拼接进 system prompt 一次；renderer 在 artifact
 *   pointer 块里只输出短 tag `legend: aria-yaml` / `legend: dom-mutation-yaml`，
 *   LLM 通过 guide 解码 tag 即可。
 */

export function renderArtifactFormatGuide(): string {
  return ARTIFACT_FORMAT_GUIDE
}

const ARTIFACT_FORMAT_GUIDE = `# Artifact format guide

Browser-control commands offload large structured payloads to **artifact files**
on disk and embed a compact pointer block inline. Use this guide to interpret
artifact contents; per-call output will not repeat these conventions.

## Artifact pointer block

When a command writes an artifact, you will see:

\`\`\`
[full data → <absolute-path>, <size>, <key>=<value>...]
format: <format-name>
legend: <legend-tag>            # optional — see formats below
schema (<TypeName>):            # optional — present when artifact is plain JSON/YAML
\`\`\`ts
interface <TypeName> { ... }
\`\`\`
\`\`\`

- \`<absolute-path>\` — read this file for the full payload.
- \`<size>\` — human-readable byte count (\`84.0 KB\`).
- \`<key>=<value>\` — per-call summary stats (\`nodes=412\`, \`count=12\`, …).
- \`format:\` — file format on disk (\`yaml\` / \`json\` / \`text\` / \`png\` / …).
- \`legend:\` — when present, names a non-1:1 rendering convention documented
  below. The file contents do **not** match a plain TS interface.
- \`schema:\` — when present, the file is a direct serialization of the named
  TS interface; parse it as such.

## legend: aria-yaml

Used by: \`snapshot\`, \`navigate\`, \`navigate_back\`, \`wait_for\` (accessibility tree).

One accessibility-tree node per line:

\`\`\`
<role> [<tag>] ["name"] [ref=@e… state… props… box=x,y,wxh]
\`\`\`

- \`<role>\` — ARIA role (\`button\`, \`link\`, \`heading\`, \`generic\`, …).
- \`<tag>\` — HTML tag, included **only when it adds semantics beyond role**
  (e.g. \`<iframe>\`, \`<svg>\`). Omitted when redundant (button↔button,
  generic↔div, link↔a, heading↔h1-h6, list↔ul, …).
- \`"name"\` — accessible name; for leaf nodes, falls back to visible text.
- \`ref=@e<structureId>_<revision>\` — addressable token for interaction
  commands (\`click\`, \`type\`, …).
- State flags (presence = true unless \`=\` value):
  \`disabled\` | \`pressed\` | \`selected\` | \`active\` | \`checked=BOOL\` |
  \`expanded=BOOL\` | \`level=N\`.
- Custom props: \`key="value"\` (e.g. \`placeholder="Search"\`, \`href="..."\`).
- \`box=x,y,wxh\` — viewport-relative bounding rect in CSS pixels.
- Children: **indented 2 spaces** under \`parent:\`.

Example:

\`\`\`yaml
- main:
  - heading "Welcome" [level=1]
  - button "Sign in" [ref=@e7]
  - generic <iframe> [box=0,200,800x600]:
    - link "Help" [ref=@e12]
\`\`\`

## legend: dom-mutation-yaml

Used by: \`domDiff\` artifacts inside observations.

One mutation per top-level entry. Forms:

\`\`\`yaml
- added [ref=@e…] <tag#id> ["text"]:        # subtree follows on next lines
    - <subtree>
- removed [ref=@e…] <tag#id> ["text"]: [<tag>, <tag#id> "text", ...]
- attribute [ref=@e…] <tag#id> attr-name: "old" → "new"
- text [ref=@e…] <tag#id> "old" → "new"
\`\`\`

\`target.text\` is suppressed when the added/removed subtree already includes
the same text (avoids redundant duplication of subtree contents).

**DOM subtree conventions** (inside an \`added\` body):

- \`<div> > <button>: "click"\` — single-child chain collapsed onto one line.
- \`<div>:\` followed by indented children — branching subtree.
- \`- "text"\` (bare quoted string) — pure text leaf.
- Noise tags (\`StaticText\`, \`InlineTextBox\`, \`text\`, \`generic\`) and CSS
  pseudo-elements (\`::before\`, \`::after\`) are stripped; their text is merged
  into surrounding content. Per-character splits (e.g. Chinese InlineTextBox)
  are restored.
- Empty wrappers (\`<div>\` / \`<span>\` / \`<section>\` / \`<p>\` with no content)
  are dropped. Semantic-bearing empty elements (\`<img>\`, \`<svg>\`, \`<input>\`,
  …) are kept.
- All children being plain text → folded into parent (space-joined).
- Tag-name prefix \`/\` (\`</placeholder>\`) is normalized to plain \`<placeholder>\`.

Example:

\`\`\`yaml
- added ref=@e1406 <div>:
  - <div>:
    - <button> > <span>: "close"
    - <form>:
      - <label>: "* 所属产品 :"
      - <input#rc_select_2>
- attribute ref=@e1 <body> active: "true" → null
\`\`\`

## Other formats

- \`format: json\` / \`format: yaml\` (no \`legend:\`) — direct serialization of
  the TS interface shown in the \`schema (...):\` fence next to the pointer.
- \`format: text\` / \`format: markdown\` — opaque text; renderers note the
  intended content (e.g. \`schema (markdown text)\`) when relevant.
- \`format: png\` / \`jpeg\` / \`webp\` / \`binary\` — binary blobs; read via
  appropriate tools.
`
