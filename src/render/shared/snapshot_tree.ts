import type { SnapshotNode } from "../../schemas/actions/common/index.js"
import { writeYamlArtifact, artifactPointerBlock } from "./artifact.js"
import { codeFence, sampleHeadMidTail, truncate } from "./format.js"

/**
 * SnapshotNode[] 全程用 YAML 格式表示（inline + artifact）。
 * 阈值：节点数 > 25 或 YAML 长度 > 2KB ⇒ 写 artifact + 一行式预览。
 */

import { RENDER_DEFAULTS } from "./options.js"
const INTERACTIVE_ROLES = new Set([
  "button",
  "link",
  "textbox",
  "combobox",
  "checkbox",
  "tab",
  "menuitem",
  "radio",
  "switch",
  "searchbox",
])
const LANDMARK_ROLES = new Set([
  "banner",
  "navigation",
  "main",
  "complementary",
  "contentinfo",
  "form",
  "search",
  "region",
])

export interface RenderTreeOptions {
  /** 父调用方法名，用于 artifact 文件命名前缀 */
  method: string
  /** artifact field 名，比如 "tree" / "snapshot" / "diff_added" */
  field: string
  /** 节点数超此值写 artifact（默认 25） */
  nodeInlineThreshold?: number
  /** YAML 超此字节数写 artifact（默认 2000） */
  yamlInlineBytes?: number
}

export interface TreeSummary {
  nodes: number
  interactive: number
  headings: number
  landmarks: number
  frames: number
}

export async function renderSnapshotTree(
  nodes: SnapshotNode[] | undefined,
  basePath: string,
  opts: RenderTreeOptions,
): Promise<string> {
  if (!nodes || nodes.length === 0) return "_(empty)_"

  const yaml = snapshotToYaml(nodes)
  const summary = summarizeTree(nodes)

  const nodeLimit = opts.nodeInlineThreshold ?? RENDER_DEFAULTS.snapshotNodeInlineThreshold
  const yamlLimit = opts.yamlInlineBytes ?? RENDER_DEFAULTS.snapshotYamlInlineBytes

  if (summary.nodes <= nodeLimit && yaml.length <= yamlLimit) {
    return codeFence(yaml, "yaml")
  }

  // 超阈值：artifact + 摘要 + interactive 一行预览
  //
  // 注意：故意不传 schemaName/schemaTs。我们渲染的是 Playwright 风格 aria-yaml
  // （扁平头部行），与 SnapshotNode JSON 结构已经脱节；ship TS interface 反而误导
  // LLM 去找 `.state.disabled` 这种实际不存在于 YAML 里的字段。改为一行式 legend。
  const ref = await writeYamlArtifact({
    basePath,
    method: opts.method,
    field: opts.field,
    yaml,
    meta: {
      nodes: summary.nodes,
      interactive: summary.interactive,
      frames: summary.frames,
    },
  })

  const summaryLines = [
    `- **nodes**: ${summary.nodes}`,
    `- **interactive**: ${summary.interactive}`,
    `- **headings**: ${summary.headings}`,
    `- **landmarks**: ${summary.landmarks}`,
    `- **frames**: ${summary.frames}`,
  ].join("\n")

  // 头/中/尾三段采样：页面变化经常发生在中段，单取头部会丢失关键节点。
  const allInteractive = collectInteractive(nodes, Number.POSITIVE_INFINITY)
  const sampled = sampleHeadMidTail(allInteractive, { head: 8, mid: 6, tail: 6 })

  let previewBlock = ""
  if (allInteractive.length > 0) {
    const sections: string[] = []
    sections.push(sampled.head.map(formatOneLineNode).join("\n"))
    if (sampled.dropAfterHead > 0) sections.push(`_… ${sampled.dropAfterHead} more …_`)
    if (sampled.mid.length > 0) sections.push(sampled.mid.map(formatOneLineNode).join("\n"))
    if (sampled.dropAfterMid > 0) sections.push(`_… ${sampled.dropAfterMid} more …_`)
    if (sampled.tail.length > 0) sections.push(sampled.tail.map(formatOneLineNode).join("\n"))

    const label = sampled.sampled
      ? `**Interactive nodes** (sampled head/mid/tail of ${allInteractive.length}):`
      : `**Interactive nodes** (${allInteractive.length}):`
    previewBlock = `\n\n${label}\n${sections.filter(Boolean).join("\n")}`
  }

  return `${summaryLines}${previewBlock}\n\n${artifactPointerBlock(ref, { formatLegend: "legend: aria-yaml" })}`
}

/**
 * 渲染"小 SnapshotNode 集合"的精简版本——用于 domDiff 各侧。
 * 不写完整 YAML，只渲染前 N 个一行式 + 计数。
 */
export function renderTreePreview(nodes: SnapshotNode[], maxLines: number): string {
  if (nodes.length === 0) return "_(none)_"
  const lines = nodes.slice(0, maxLines).map(formatOneLineNode)
  if (nodes.length > maxLines) {
    lines.push(`_…and ${nodes.length - maxLines} more_`)
  }
  return lines.join("\n")
}

export function summarizeTree(nodes: SnapshotNode[]): TreeSummary {
  const acc: TreeSummary = { nodes: 0, interactive: 0, headings: 0, landmarks: 0, frames: 0 }
  walk(nodes, (n) => {
    acc.nodes += 1
    if (INTERACTIVE_ROLES.has(n.role)) acc.interactive += 1
    if (n.role === "heading") acc.headings += 1
    if (LANDMARK_ROLES.has(n.role)) acc.landmarks += 1
    if (n.tag === "iframe" || n.tag === "frame") acc.frames += 1
  })
  return acc
}

/**
 * 收集所有 interactive 节点。
 * `limit` 默认无穷大；传有限值时早停（用于将来可能的优化场景）。
 */
function collectInteractive(nodes: SnapshotNode[], limit = Number.POSITIVE_INFINITY): SnapshotNode[] {
  const out: SnapshotNode[] = []
  walk(nodes, (n) => {
    if (out.length >= limit) return false
    if (INTERACTIVE_ROLES.has(n.role)) out.push(n)
    return undefined
  })
  return out
}

function walk(
  nodes: SnapshotNode[],
  visit: (n: SnapshotNode) => boolean | void | undefined,
): void {
  for (const n of nodes) {
    const stop = visit(n) === false
    if (stop) return
    if (n.children && n.children.length > 0) walk(n.children, visit)
  }
}

/**
 * 一行式预览，复用与 YAML 完全一致的节点头部格式，
 * 便于 LLM 在 inline 摘要里看到的语法和 artifact 里完全相同。
 */
function formatOneLineNode(n: SnapshotNode): string {
  return `- ${nodeHead(n)}`
}

// ----------------------------------------------------------------------------
// snapshotToYaml — Playwright 风格的紧凑 ARIA 树 serializer
//
//   - <role> ["<name>"] [ref=… state… props… box=…]
//   - <role>:
//       - <child>
//
// 设计目标：每个节点一行；信息尽量塞进 [ ] flags；丢弃与 role 重复的 tag；
// 仅在 tag 提供独立语义（iframe / frame / svg 等）时附加 `<tag>` 标注。
// ----------------------------------------------------------------------------

const INDENT = "  "

/** 节点行内文本最大长度（name / text / prop value）。 */
const LABEL_MAX = 80
const PROP_MAX = 60

export function snapshotToYaml(nodes: SnapshotNode[]): string {
  return nodes.map((n) => emitNode(n, 0)).join("\n")
}

function emitNode(node: SnapshotNode, depth: number): string {
  const pad = INDENT.repeat(depth)
  const head = `${pad}- ${nodeHead(node)}`
  if (!node.children?.length) return head
  const body = node.children.map((c) => emitNode(c, depth + 1)).join("\n")
  return `${head}:\n${body}`
}

/**
 * 把单个 SnapshotNode 拍成一行：`role ["label"] [flag1 flag2 ...]`。
 * 子节点由 emitNode 处理，不在这里。
 */
function nodeHead(n: SnapshotNode): string {
  const parts: string[] = [n.role]

  // tag 仅在与 role 不重复（提供新语义）时附加 — iframe / svg 等
  if (n.tag && !isRedundantTag(n.tag, n.role)) {
    parts.push(`<${n.tag}>`)
  }

  // 标签文本：name 优先；叶子节点上 text 可替代 name 作为标签
  const isLeaf = !n.children?.length
  const label = n.name ?? (isLeaf ? n.text : undefined)
  if (label) parts.push(quote(truncate(label, LABEL_MAX)))

  const flags: string[] = []
  if (n.ref) flags.push(`ref=${n.ref}`)

  // 非叶子节点上 text 与 name 不同 ⇒ 单独标注
  if (n.text && n.text !== n.name && !isLeaf) {
    flags.push(`text=${quote(truncate(n.text, PROP_MAX))}`)
  }

  if (n.state) {
    const s = n.state
    if (s.checked !== undefined) flags.push(`checked=${s.checked}`)
    if (s.disabled) flags.push("disabled")
    if (s.expanded !== undefined) flags.push(`expanded=${s.expanded}`)
    if (s.pressed) flags.push("pressed")
    if (s.selected) flags.push("selected")
    if (s.active) flags.push("active")
    if (s.level !== undefined) flags.push(`level=${s.level}`)
  }

  if (n.props) {
    for (const [k, v] of Object.entries(n.props)) {
      flags.push(`${propKey(k)}=${quote(truncate(v, PROP_MAX))}`)
    }
  }

  if (n.box) {
    flags.push(`box=${n.box.x},${n.box.y},${n.box.width}x${n.box.height}`)
  }

  if (flags.length) parts.push(`[${flags.join(" ")}]`)
  return parts.join(" ")
}

/**
 * role 与 tag 语义重合时不重复展示 tag。
 * 这里只列"几乎一定重复"的常见映射，其它 tag 保留以提供额外语义。
 */
const REDUNDANT_TAG_BY_ROLE: Record<string, ReadonlySet<string>> = {
  generic: new Set(["div", "span", "section", "article", "p"]),
  button: new Set(["button"]),
  link: new Set(["a"]),
  textbox: new Set(["input", "textarea"]),
  img: new Set(["img"]),
  heading: new Set(["h1", "h2", "h3", "h4", "h5", "h6"]),
  banner: new Set(["header"]),
  navigation: new Set(["nav"]),
  main: new Set(["main"]),
  complementary: new Set(["aside"]),
  contentinfo: new Set(["footer"]),
  list: new Set(["ul", "ol"]),
  listitem: new Set(["li"]),
  paragraph: new Set(["p"]),
  code: new Set(["code"]),
  table: new Set(["table"]),
  row: new Set(["tr"]),
  cell: new Set(["td"]),
  columnheader: new Set(["th"]),
  form: new Set(["form"]),
}

function isRedundantTag(tag: string, role: string): boolean {
  return !!REDUNDANT_TAG_BY_ROLE[role]?.has(tag)
}

/**
 * 字符串若不含空格/引号/反斜杠/方括号且非空，则裸输出；
 * 否则 JSON.stringify（保证双引号 + escape 安全）。
 */
function quote(value: string): string {
  if (value.length === 0) return `""`
  if (/[\s"\\\[\]]/.test(value)) return JSON.stringify(value)
  return `"${value}"`
}

/** props key：合法 identifier 直接裸输出，含 `:`/空格等用引号。 */
function propKey(key: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) return key
  return JSON.stringify(key)
}
