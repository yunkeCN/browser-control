import type { SnapshotNode } from "../schemas/actions/common/index.js"

// ---------------------------------------------------------------------------
// 共享的快照树工具
//
// 这些函数被 Playwright 端和 Chrome Extension 端共同消费：
//   - Playwright 端用 ariaSnapshot 文本解析出 SnapshotNode[]，再调用 filterSnapshotTree
//   - Extension 端从 CDP Accessibility.getFullAXTree + DOMSnapshot 构建 SnapshotNode[]，
//     再调用同一个 filterSnapshotTree，保证两端过滤语义完全一致
// ---------------------------------------------------------------------------

export type SnapshotFilter = {
  boxes?: boolean
  roles?: string[]
  tags?: string[]
  textIncludes?: string
  visibleTextOnly?: boolean
  viewportOnly?: boolean
  /** 由调用方注入的 viewport 尺寸，用于 viewportOnly 判断 */
  viewport?: { width: number; height: number }
}

// ---------------------------------------------------------------------------
// 平展、统计、遍历
// ---------------------------------------------------------------------------

export function flattenSnapshot(tree: SnapshotNode[]): SnapshotNode[] {
  const nodes: SnapshotNode[] = []
  walkSnapshot(tree, (node) => nodes.push(node))
  return nodes
}

export function countSnapshotTexts(tree: SnapshotNode[]): number {
  let count = 0
  walkSnapshot(tree, (node) => {
    if (node.role === "text" || node.text || node.name) count++
  })
  return count
}

export function walkSnapshot(tree: SnapshotNode[], visitor: (node: SnapshotNode) => void): void {
  for (const node of tree) {
    visitor(node)
    if (node.children) walkSnapshot(node.children, visitor)
  }
}

// ---------------------------------------------------------------------------
// 过滤：保留命中的节点 + 任何祖先链上有命中节点的容器（骨架完整）
// ---------------------------------------------------------------------------

export function filterSnapshotTree(
  tree: SnapshotNode[],
  filter: SnapshotFilter,
): { tree: SnapshotNode[]; filtered: number } {
  let filtered = 0
  const roles = new Set(filter.roles?.map((role) => role.toLowerCase()))
  const tags = new Set(filter.tags?.map((tag) => tag.toLowerCase()))
  const textNeedle = filter.textIncludes?.toLowerCase()

  const visit = (node: SnapshotNode): SnapshotNode | undefined => {
    const children = node.children?.map(visit).filter((child): child is SnapshotNode => !!child)
    const matchesSelf = matchesSnapshotNode(node, { roles, tags, textNeedle, filter })

    if (!matchesSelf && (!children || children.length === 0)) {
      filtered++
      return undefined
    }

    const next: SnapshotNode = { ...node }
    if (children?.length) next.children = children
    else delete next.children

    if (!filter.boxes) delete next.box
    return next
  }

  return {
    tree: tree.map(visit).filter((node): node is SnapshotNode => !!node),
    filtered,
  }
}

function matchesSnapshotNode(
  node: SnapshotNode,
  args: {
    roles: Set<string>
    tags: Set<string>
    textNeedle?: string
    filter: SnapshotFilter
  },
): boolean {
  if (args.roles.size && !args.roles.has(node.role.toLowerCase())) return false
  if (args.tags.size && !args.tags.has(node.tag.toLowerCase())) return false
  if (args.filter.visibleTextOnly && !snapshotNodeText(node)) return false
  if (args.textNeedle && !snapshotNodeText(node).toLowerCase().includes(args.textNeedle)) return false
  if (args.filter.viewportOnly && !isNodeInViewport(node, args.filter.viewport)) return false
  return true
}

function snapshotNodeText(node: SnapshotNode): string {
  return [node.name, node.text].filter(Boolean).join(" ").trim()
}

function isNodeInViewport(node: SnapshotNode, viewport?: { width: number; height: number }): boolean {
  if (!node.box) return false
  const right = node.box.x + node.box.width
  const bottom = node.box.y + node.box.height
  const viewportWidth = viewport?.width ?? Number.POSITIVE_INFINITY
  const viewportHeight = viewport?.height ?? Number.POSITIVE_INFINITY
  return node.box.width > 0
    && node.box.height > 0
    && right >= 0
    && bottom >= 0
    && node.box.x <= viewportWidth
    && node.box.y <= viewportHeight
}

// ---------------------------------------------------------------------------
// ARIA role → 默认 HTML tag 映射（用于无 DOM 信息时的兜底）
// ---------------------------------------------------------------------------

export function roleToTag(role: string): string {
  const map: Record<string, string> = {
    button: "button",
    link: "a",
    textbox: "input",
    checkbox: "input",
    radio: "input",
    combobox: "select",
    img: "img",
    heading: "h",
    list: "ul",
    listitem: "li",
    table: "table",
    row: "tr",
    cell: "td",
  }
  return map[role] ?? role
}
