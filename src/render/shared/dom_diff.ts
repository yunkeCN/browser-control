import type { DomDiffObservation, DomMutation, DomMutationNode } from "../../schemas/actions/common/index.js"
import { writeYamlArtifact, artifactPointerBlock } from "./artifact.js"
import { joinSections } from "./format.js"
import { RENDER_DEFAULTS } from "./options.js"

// 以下阈值已收敛到 RenderOptions.mutationInlineLimit；此处仅保留默认值引用。

export async function renderDomDiff(
  diff: DomDiffObservation | undefined,
  basePath: string,
  method: string,
  mutationInlineLimit?: number,
): Promise<string> {
  if (!diff) return ""

  const lines: string[] = []
  lines.push(`- **settle**: ${diff.settle}`)

  if (diff.mutations?.length) {
    lines.push(await renderMutations(diff.mutations, basePath, method, mutationInlineLimit))
  }

  return joinSections(...lines)
}

async function renderMutations(
  mutations: DomMutation[],
  basePath: string,
  method: string,
  mutationInlineLimit?: number,
): Promise<string> {
  const limit = mutationInlineLimit ?? RENDER_DEFAULTS.mutationInlineLimit

  // 条数未超限：全部内联，无需 artifact
  if (mutations.length <= limit) {
    const items = mutations.map((m) => `  - ${formatMutation(m)}`).join("\n")
    return [
      `**DOM mutations** (${mutations.length}):`,
      items,
    ].join("\n")
  }

  // 条数超限：写 artifact 存完整数据，markdown 仅展示预览
  const yaml = mutationsToYaml(mutations)
  const artifactRef = await writeYamlArtifact({
    basePath,
    method,
    field: "domdiff_mutations",
    yaml,
    meta: { count: mutations.length },
  })

  const pointer = artifactPointerBlock(artifactRef, { formatLegend: "legend: dom-mutation-yaml" })

  const preview = mutations.slice(0, 5).map((m) => `  - ${formatMutation(m)}`).join("\n")
  return [
    `**DOM mutations** (${mutations.length}):`,
    preview,
    `  ... _(${mutations.length - 5} more)_`,
    "",
    pointer,
  ].join("\n")
}

function formatMutation(m: DomMutation): string {
  const ref = m.ariaRef ? `\`${m.ariaRef}\` ` : ""

  switch (m.type) {
    case "added": {
      const textLeaves = collectLeaves(m.added, Infinity)
      const count = textLeaves.length
      const el = formatTarget(m.target, count > 0)
      const leaves = formatAddedLeaves(m.added)
      return `${ref}(${el}): +${count} item(s) added${leaves}`
    }
    case "removed": {
      const el = formatTarget(m.target, false)
      return `${ref}(${el}): -${m.removed?.length ?? 0} node(s) removed${formatRemovedNodes(m.removed)}`
    }
    case "attribute": {
      const el = formatTarget(m.target, false)
      if (m.attrName === "class") {
        return `${ref}(${el}): class ${diffClass(m.attrOld, m.attrNew)}`
      }
      return `${ref}(${el}): attr \`${m.attrName ?? "?"}\` ${m.attrOld ?? "(unset)"} → \`${trunc(m.attrNew ?? "", 80)}\``
    }
    case "text": {
      const el = formatTarget(m.target, false)
      return `${ref}(${el}): text "${trunc(m.textOld)}" → "${trunc(m.textNew)}"`
    }
  }
}

// ---------------------------------------------------------------------------
// target 格式化
// ---------------------------------------------------------------------------

/**
 * @param hasTextChildren 当 added 节点已递归展示了文本时，target 自身不再重复展示 text
 */
function formatTarget(t: DomMutation["target"], hasTextChildren: boolean): string {
  const parts: string[] = [t.tag]
  if (t.id) parts.push(`#${t.id}`)
  if (t.text && !hasTextChildren) parts.push(`"${trunc(t.text, 40)}"`)
  return parts.join(" ")
}

// ---------------------------------------------------------------------------
// added 叶子统计 / 预览
// ---------------------------------------------------------------------------

/** 收集所有有 text 的叶子节点 */
function collectLeaves(nodes: DomMutationNode[] | undefined, limit: number): string[] {
  if (!nodes) return []
  const result: string[] = []
  function walk(list: DomMutationNode[]) {
    for (const n of list) {
      if (result.length >= limit) return
      if (n.children?.length) walk(n.children)
      else if (n.text) result.push(n.text)
    }
  }
  walk(nodes)
  return result
}

function formatAddedLeaves(nodes?: DomMutationNode[]): string {
  const all = collectLeaves(nodes, Infinity)
  if (!all.length) return ""
  const limit = all.length <= 15 ? all.length : 12
  const preview = all.slice(0, limit).map((l) => `"${trunc(l, 40)}"`).join(", ")
  const suffix = all.length > limit ? ` +${all.length - limit} more` : ""
  return `: ${preview}${suffix}`
}

// ---------------------------------------------------------------------------
// removed 摘要
// ---------------------------------------------------------------------------

function formatRemovedNodes(nodes?: { tag: string; text?: string }[]): string {
  if (!nodes?.length) return ""
  const limit = nodes.length <= 15 ? nodes.length : 12
  const preview = nodes.slice(0, limit).map((n) => n.text ? `"${trunc(n.text, 30)}"` : n.tag).join(", ")
  const suffix = nodes.length > limit ? ` +${nodes.length - limit} more` : ""
  return `: ${preview}${suffix}`
}

// ---------------------------------------------------------------------------
// class diff（只展示变化的部分）
// ---------------------------------------------------------------------------

function diffClass(oldVal: string | null | undefined, newVal: string | null | undefined): string {
  const oldTokens = new Set((oldVal || "").split(/\s+/).filter(Boolean))
  const newTokens = (newVal || "").split(/\s+/).filter(Boolean)

  const added: string[] = []
  const removed: string[] = []
  for (const t of newTokens) {
    if (!oldTokens.has(t)) added.push(t)
  }
  const newSet = new Set(newTokens)
  for (const t of oldTokens) {
    if (!newSet.has(t)) removed.push(t)
  }

  const parts: string[] = []
  if (removed.length) parts.push(...removed.map((t) => `-\`${t}\``))
  if (added.length) parts.push(...added.map((t) => `+\`${t}\``))
  return parts.join(" ") || "(no change)"
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

function trunc(s: string | null | undefined, max = 60): string {
  if (!s) return ""
  return s.length > max ? s.slice(0, max) + "…" : s
}

// ---------------------------------------------------------------------------
// YAML artifact — 紧凑一行式
//
// 每条 mutation 一行头：
//   - <type> [ref] <target>            (attribute / text 形)
//   - <type> [ref] <target>:           (added / removed 形，子节点缩进)
//
// 渲染 added 子树前先做语义化精简，再走链折叠。两次处理解决两个数据源
// （插件 CDP/AX-tree、Playwright AX snapshot）的常见噪声：
//
//   1) 噪声 tag — StaticText / InlineTextBox / text / generic：
//      这些都是 AX/layout-box 合成节点，没有 HTML tag 语义，统一坍塌为
//      纯文本节点 `- "..."`。同源文本（如中文按字拆分的 InlineTextBox 兄弟）
//      用空串拼接以恢复原文。
//
//   2) 伪元素 ::before / ::after：提取其中文本（如 `*`、`:`），空则丢。
//
//   3) 空 wrapper（无 text / 无 id / 无 children 的 div/span/section/p）：丢。
//      其它 tag（img/svg/input 等）即使空也保留——它们是有语义的元素。
//
//   4) 所有 child 都是纯文本 → 折叠进 parent.text；mixed 情况下保留分布
//      但仍渲染成裸文本叶子 `- "text"`。
//
//   5) `</placeholder>` 这类源数据里 tag 误带前导 `/`：去掉。
//
//   6) added/removed 非空时，header 不再展示 target.text —— 它本质上就是
//      added 子树的全文拼接，重复呈现只会浪费 token。
// ---------------------------------------------------------------------------

const NODE_INDENT = "  "
const TEXT_MAX = 80

/** 内部精简节点；`tag === undefined` 表示一个纯文本叶子（无 HTML 标签语义）。 */
interface SimNode {
  tag?: string
  id?: string
  ref?: string
  text?: string
  children?: SimNode[]
}

/** 把 tag 当噪声处理：合并文本、丢 wrapper。 */
const NOISE_TAGS = new Set(["StaticText", "InlineTextBox", "text", "generic"])
/** CSS 伪元素：只关心其中文本（`*`、`:` 等），结构本身丢弃。 */
const PSEUDO_TAGS = new Set(["::before", "::after"])
/** 当 wrapper 完全为空时可以丢；其它 tag 即使空也保留（img/svg/input 等元素本身有意义）。 */
const WRAPPER_TAGS = new Set(["div", "span", "section", "p"])

function mutationsToYaml(mutations: DomMutation[]): string {
  return mutations.map(mutationToYaml).join("\n")
}

function mutationToYaml(m: DomMutation): string {
  const refTag = m.ariaRef ? ` ref=${m.ariaRef}` : ""

  switch (m.type) {
    case "added": {
      const simplified = m.added ? simplifyDomTree(m.added) : []
      const target = formatTargetCompact(m.target, { includeText: simplified.length === 0 })
      const head = `- added${refTag} ${target}`
      if (!simplified.length) return head
      const body = simplified.map((n) => emitDomNode(n, 1)).join("\n")
      return `${head}:\n${body}`
    }
    case "removed": {
      const target = formatTargetCompact(m.target, { includeText: !m.removed?.length })
      const head = `- removed${refTag} ${target}`
      if (!m.removed?.length) return head
      const items = m.removed.map(formatRemovedTag).join(", ")
      return `${head}: [${items}]`
    }
    case "attribute": {
      const target = formatTargetCompact(m.target, { includeText: true })
      const head = `- attribute${refTag} ${target}`
      const name = m.attrName ?? "?"
      const old = quoteOrNull(m.attrOld)
      const next = quoteOrNull(m.attrNew)
      return `${head} ${name}: ${old} → ${next}`
    }
    case "text": {
      const target = formatTargetCompact(m.target, { includeText: false })
      const head = `- text${refTag} ${target}`
      const old = quoteOrNull(m.textOld)
      const next = quoteOrNull(m.textNew)
      return `${head} ${old} → ${next}`
    }
  }
}

/** target 一行式：`<tag>[#id] ["text"]`；includeText=false 时省略全文以避免与子树重复。 */
function formatTargetCompact(
  t: DomMutation["target"],
  opts: { includeText: boolean },
): string {
  const parts: string[] = [`<${cleanTag(t.tag)}${t.id ? `#${t.id}` : ""}>`]
  if (opts.includeText && t.text) parts.push(quoteText(t.text, TEXT_MAX))
  return parts.join(" ")
}

function formatRemovedTag(n: { tag: string; id?: string; text?: string }): string {
  const head = `<${cleanTag(n.tag)}${n.id ? `#${n.id}` : ""}>`
  if (n.text) return `${head} ${quoteText(n.text, 40)}`
  return head
}

/** 上游 tag 偶尔会写成 `/placeholder` 这种意外形态；去掉前导斜杠。 */
function cleanTag(tag: string): string {
  return tag.startsWith("/") ? tag.slice(1) : tag
}

// ---------------------------------------------------------------------------
// 语义化精简
// ---------------------------------------------------------------------------

function simplifyDomTree(nodes: DomMutationNode[]): SimNode[] {
  const out: SimNode[] = []
  for (const n of nodes) {
    for (const sim of simplifyOne(n)) out.push(sim)
  }
  return out
}

function simplifyOne(n: DomMutationNode): SimNode[] {
  const tag = cleanTag(n.tag ?? "")
  const simChildren = n.children ? simplifyDomTree(n.children) : []

  // 噪声 tag / 伪元素：合并文本，丢标签
  if (NOISE_TAGS.has(tag) || PSEUDO_TAGS.has(tag)) {
    return collapseNoise(n.text, simChildren)
  }

  // 空 wrapper（无 text / 无 id / 无 children）：丢
  if (
    !n.text
    && simChildren.length === 0
    && !n.id
    && WRAPPER_TAGS.has(tag)
  ) {
    return []
  }

  // 所有 child 都是裸文本 → 折叠到 parent.text（用空格拼接，便于人/LLM 读）
  if (
    simChildren.length > 0
    && simChildren.every((c) => c.tag === undefined && c.text !== undefined)
  ) {
    const combined = [n.text, ...simChildren.map((c) => c.text ?? "")]
      .map((s) => (s ?? "").trim())
      .filter((s) => s.length > 0)
      .join(" ")
    return [{ tag, id: n.id, ref: n.ref, text: combined || undefined }]
  }

  return [{
    tag,
    id: n.id,
    ref: n.ref,
    text: n.text,
    children: simChildren.length ? simChildren : undefined,
  }]
}

/**
 * 噪声 tag 收敛逻辑：
 *   - 同源文本（self.text + 文本后代）用空串拼接 ⇒ 还原"微服务-发布测试"被
 *     InlineTextBox 按字拆分的原文；
 *   - 偶有结构性后代（rare）则抬升出来，避免误吞 svg/img；
 *   - 完全没文本且没结构 ⇒ 返回空数组，节点被丢弃。
 */
function collapseNoise(selfText: string | undefined, children: SimNode[]): SimNode[] {
  const textParts: string[] = []
  const structural: SimNode[] = []
  if (selfText) textParts.push(selfText)
  for (const c of children) {
    if (c.tag === undefined) {
      if (c.text) textParts.push(c.text)
    } else {
      structural.push(c)
    }
  }
  const text = textParts.join("").trim()

  if (structural.length === 0) {
    if (!text) return []
    return [{ text }]
  }
  const result: SimNode[] = []
  if (text) result.push({ text })
  result.push(...structural)
  return result
}

// ---------------------------------------------------------------------------
// emit — SimNode → YAML（链折叠 + 紧凑头部）
// ---------------------------------------------------------------------------

/**
 * 紧凑 DOM 子树：
 *   - "bare text"            (纯文本叶子)
 *   - <div>:                 (多子节点)
 *       - <button>: "click"
 *   - <div> > <div> > <button>: "click"   (单子链压缩)
 *   - <button> "label"                    (叶子)
 */
function emitDomNode(n: SimNode, depth: number): string {
  const pad = NODE_INDENT.repeat(depth)

  // 纯文本叶子
  if (n.tag === undefined) {
    return `${pad}- ${quoteText(n.text ?? "", TEXT_MAX)}`
  }

  const { head, leaf } = collapseChain(n)
  if (leaf) {
    if (leaf.text) return `${pad}- ${head} ${quoteText(leaf.text, TEXT_MAX)}`
    return `${pad}- ${head}`
  }

  const tail = chainTail(n)
  if (!tail.children?.length) return `${pad}- ${head}`
  const body = tail.children.map((c) => emitDomNode(c, depth + 1)).join("\n")
  const textHint = tail.text ? ` ${quoteText(tail.text, TEXT_MAX)}` : ""
  return `${pad}- ${head}${textHint}:\n${body}`
}

/** 唯一 child；不存在 / 数量 ≠ 1 返回 undefined。 */
function onlyChild(n: SimNode): SimNode | undefined {
  if (!n.children || n.children.length !== 1) return undefined
  return n.children[0]
}

/** 唯一 tag 类型 child（裸文本不参与链折叠）。 */
function onlyTagChild(n: SimNode): SimNode | undefined {
  const c = onlyChild(n)
  if (!c || c.tag === undefined) return undefined
  return c
}

function collapseChain(node: SimNode): { head: string; leaf?: SimNode } {
  if (node.tag === undefined) return { head: "", leaf: node }
  const parts: string[] = [domTag(node)]
  let cur = node
  for (;;) {
    if (cur.text) break
    const child = onlyTagChild(cur)
    if (!child || child.text || !child.children?.length) break
    cur = child
    parts.push(domTag(cur))
  }
  // 末端折叠：若只有 1 child 且 child 是叶子（无 children，可能带 text），并入 head
  if (!cur.text) {
    const child = onlyChild(cur)
    if (child && !child.children?.length) {
      if (child.tag !== undefined) parts.push(domTag(child))
      return { head: parts.join(" > "), leaf: child }
    }
  }
  if (!cur.children?.length) {
    return { head: parts.join(" > "), leaf: cur }
  }
  return { head: parts.join(" > ") }
}

function chainTail(node: SimNode): SimNode {
  if (node.tag === undefined) return node
  let cur = node
  for (;;) {
    if (cur.text) break
    const child = onlyTagChild(cur)
    if (!child || child.text || !child.children?.length) break
    cur = child
  }
  return cur
}

function domTag(n: SimNode): string {
  if (n.tag === undefined) return quoteText(n.text ?? "", TEXT_MAX)
  let body = n.tag
  if (n.id) body += `#${n.id}`
  if (n.ref) body += ` ref=${n.ref}`
  return `<${body}>`
}

/** 文本字面量：截断 + 安全引号。 */
function quoteText(s: string, max: number): string {
  return JSON.stringify(s.length > max ? s.slice(0, max) + "…" : s)
}

function quoteOrNull(v: string | null | undefined): string {
  if (v === null || v === undefined) return "null"
  return quoteText(v, TEXT_MAX)
}
