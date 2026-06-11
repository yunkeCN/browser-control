/**
 * ARIA 快照树 diff 引擎。
 *
 * 输入 before / after 两棵 SnapshotNode[] 树，输出 DomMutation[]：
 *   - ref 精确匹配（@e<backendNodeId>）→ 检查 text / state / props 变化
 *   - DOM id 匹配（props.id）→ 同上
 *   - 指纹匹配（role + tag + name + text + path 相似度）→ 同上
 *   - 未匹配的 after 节点 → added
 *   - 未匹配的 before 节点 → removed
 *
 * 替代了原先基于 MutationObserver 操作日志 + 噪音过滤 + 去重 + ARIA 关联的整条链路。
 */

import type { DomMutation, DomMutationNode, SnapshotNode } from "../schemas/actions/common/index.js"

/**
 * added 子树递归最大深度。
 *
 * 调参背景:Chrome 的 AX 树会把 ant-form-item 多包一层 generic div wrapper
 * (`form → div(form-item) → div(control) → label/input`),从 added 根算下来
 * 需要 5–6 层才能完整呈现 form-item 内部结构。设为 6 留一格余量。
 *
 * 体积控制:单子元素透传不消耗深度;每层 children 上限 30;最深叶子由
 * collectInnerText 兜底文本摘要,不会输出空骨架。
 */
const MAX_ADDED_DEPTH = 6

// ---------------------------------------------------------------------------
// 展平：保留路径与深度，供后续匹配
// ---------------------------------------------------------------------------

interface FlatNode {
  node: SnapshotNode
  /** 从根到当前节点的路径（索引序列） */
  path: number[]
  depth: number
}

function flattenWithPath(nodes: SnapshotNode[]): FlatNode[] {
  const result: FlatNode[] = []
  function walk(list: SnapshotNode[], path: number[], depth: number) {
    for (let i = 0; i < list.length; i++) {
      const node = list[i]!
      const p = [...path, i]
      result.push({ node, path: p, depth })
      if (node.children?.length) walk(node.children, p, depth + 1)
    }
  }
  walk(nodes, [], 0)
  return result
}

// ---------------------------------------------------------------------------
// 指纹：用于无 ref / id 节点的模糊匹配
// ---------------------------------------------------------------------------

function nodeFingerprint(node: SnapshotNode): string {
  return [
    node.role,
    node.tag,
    node.name ?? "",
    node.text ?? "",
  ].join("|")
}

/**
 * 路径距离：共同前缀越长越相近。
 * 同父节点距离最小，跨树距离最大。
 */
function pathDistance(a: number[], b: number[]): number {
  let common = 0
  while (common < a.length && common < b.length && a[common] === b[common]) common++
  return (a.length - common) + (b.length - common)
}

/** 对 diff 有意义的节点：有 ref / id / name / text / 重要 role */
function isSignificantLeaf(node: SnapshotNode): boolean {
  if (node.ref) return true
  if (node.props?.id) return true
  if (node.name || node.text) return true
  // 即使没有文本，交互元素也值得追踪
  const interactive = new Set([
    "button", "link", "textbox", "checkbox", "radio", "combobox",
    "slider", "option", "tab", "menuitem", "switch", "heading",
  ])
  if (interactive.has(node.role)) return true
  // file input 等
  if (node.props?.type === "file") return true
  return false
}

/**
 * 祖先穿透：任何一个 significant 叶子的祖先链都标记为 significant，
 * 避免根容器（generic div）被剔除后导致整棵子树 fragment 成多条独立 added。
 */
function markSignificant(flat: FlatNode[]): Set<FlatNode> {
  const significant = new Set<FlatNode>()
  const byPath = new Map<string, FlatNode>()
  for (const fn of flat) byPath.set(fn.path.join(","), fn)

  for (const fn of flat) {
    if (!isSignificantLeaf(fn.node)) continue
    significant.add(fn)
    for (let i = 1; i < fn.path.length; i++) {
      const ancestor = byPath.get(fn.path.slice(0, i).join(","))
      if (ancestor) significant.add(ancestor)
    }
  }
  return significant
}

// ---------------------------------------------------------------------------
// 子节点递归：added → DomMutationNode, removed → flat list
// ---------------------------------------------------------------------------

/**
 * 将 ARIA 子树转为 DomMutationNode，递归深度上限 3。
 * 容器元素不输出自身文本（避免与子节点文本重复），
 * 叶子节点输出文本；深度耗尽时用 innerText 摘要。
 */
function snapshotToAddedTree(node: SnapshotNode, depth = MAX_ADDED_DEPTH): DomMutationNode {
  const result: DomMutationNode = { tag: node.tag }
  if (node.props?.id) result.id = node.props.id
  // ref 直接透传：LLM 拿到 added 子树后可直接对里面的 button/textbox 发交互命令，
  // 不必再发一次 snapshot 拿 ref。
  if (node.ref) result.ref = node.ref

  if (depth <= 0 || !node.children?.length) {
    // 自身 label 优先；否则把整棵子树文本汇总（Chrome 端 form-item 多一层 wrapper 会
    // 把 depth 吃光，自身 name/text 为空，必须兜底子树文本才不丢内容）
    const label = node.name || node.text || collectInnerText(node)
    if (label) result.text = truncate(label, 80)
    return result
  }

  // 容器：单子元素透传（跳过无意义 wrapper），多子元素正常递归
  const nextDepth = node.children.length === 1 ? depth : depth - 1
  const kids: DomMutationNode[] = []
  const limit = Math.min(node.children.length, 30)
  for (let i = 0; i < limit; i++) {
    kids.push(snapshotToAddedTree(node.children[i]!, nextDepth))
  }
  if (kids.length) result.children = kids
  return result
}

/**
 * 子树文本汇总：递归收集子节点的 name/text，空格连接，限制总长。
 * 用于深度耗尽时给"自身没 label 但子树有内容"的容器补一条摘要。
 */
function collectInnerText(node: SnapshotNode, max = 160): string {
  const parts: string[] = []
  function walk(n: SnapshotNode): void {
    if (parts.join(" ").length > max) return
    if (n.name) parts.push(n.name)
    else if (n.text) parts.push(n.text)
    if (n.children) {
      for (const c of n.children) walk(c)
    }
  }
  walk(node)
  return parts.join(" ").trim()
}

/** removed 节点：平铺，只取自身文本（不递归，与旧 MutationObserver briefRemoved 语义一致） */
function snapshotToRemovedNode(node: SnapshotNode): { tag: string; id?: string; text?: string } {
  const item: { tag: string; id?: string; text?: string } = { tag: node.tag }
  if (node.props?.id) item.id = node.props.id
  const label = node.name || node.text || collectInnerText(node)
  if (label) item.text = truncate(label, 80)
  return item
}

// ---------------------------------------------------------------------------
// 单节点 diff：匹配到的两个节点，检查变化
// ---------------------------------------------------------------------------

function diffNode(before: SnapshotNode, after: SnapshotNode): DomMutation[] {
  const results: DomMutation[] = []
  const target = buildTarget(after)

  // 文本 / 名称变化：优先 name，回退 text，避免 button name==text 时双倍输出
  const beforeLabel = before.name || before.text
  const afterLabel = after.name || after.text
  if (beforeLabel !== afterLabel) {
    results.push({
      type: "text",
      ariaRef: after.ref,
      target,
      textOld: beforeLabel,
      textNew: afterLabel,
    })
  }

  // 状态变化：每个 state key 单独输出一条 attribute mutation
  // 用 attrName="state.<key>" 表达语义，下游可按需聚合
  for (const change of diffState(before.state, after.state)) {
    results.push({
      type: "attribute",
      ariaRef: after.ref,
      target,
      attrName: `state.${change.key}`,
      attrOld: change.old,
      attrNew: change.new,
    })
  }

  // 属性变化（跳过 id 用于匹配、class 噪音过多）
  for (const [key, { old: ov, new: nv }] of diffProps(before.props, after.props)) {
    results.push({
      type: "attribute",
      ariaRef: after.ref,
      target,
      attrName: key,
      attrOld: ov ?? null,
      attrNew: nv ?? null,
    })
  }

  return results
}

/**
 * 把 state value 规范化为可比较的字符串。
 * undefined / null / false 都视为"未设"（多数 state 是布尔型，缺失 ≡ false 是默认）。
 * 这样可避免框架在两次 snapshot 间显式补 false 触发的虚假报告。
 */
function canonicalStateValue(v: unknown): string {
  if (v === undefined || v === null || v === false) return ""
  return String(v)
}

function diffState(
  before: SnapshotNode["state"],
  after: SnapshotNode["state"],
): Array<{ key: string; old: string | null; new: string | null }> {
  const changes: Array<{ key: string; old: string | null; new: string | null }> = []
  const allKeys = new Set<string>()
  for (const k of Object.keys(before ?? {})) allKeys.add(k)
  for (const k of Object.keys(after ?? {})) allKeys.add(k)

  for (const key of allKeys) {
    const ov = (before as Record<string, unknown> | undefined)?.[key]
    const nv = (after as Record<string, unknown> | undefined)?.[key]
    const ovc = canonicalStateValue(ov)
    const nvc = canonicalStateValue(nv)
    if (ovc === nvc) continue
    changes.push({
      key,
      old: ovc === "" ? null : ovc,
      new: nvc === "" ? null : nvc,
    })
  }
  return changes
}

function diffProps(
  before: Record<string, string> | undefined,
  after: Record<string, string> | undefined,
): Map<string, { old: string | undefined; new: string | undefined }> {
  const changes = new Map<string, { old: string | undefined; new: string | undefined }>()
  const allKeys = new Set<string>()
  for (const k of Object.keys(before ?? {})) allKeys.add(k)
  for (const k of Object.keys(after ?? {})) allKeys.add(k)

  for (const key of allKeys) {
    // 跳过 id（用于匹配，不是变化）和 class（太频繁，由 role/state 覆盖语义）
    if (key === "id" || key === "class") continue
    const ov = before?.[key]
    const nv = after?.[key]
    if (ov !== nv) changes.set(key, { old: ov, new: nv })
  }
  return changes
}

// ---------------------------------------------------------------------------
// 构建 target 摘要
// ---------------------------------------------------------------------------

function buildTarget(node: SnapshotNode): { tag: string; id?: string; text?: string } {
  return {
    tag: node.tag,
    id: node.props?.id,
    text: truncate(node.name || node.text, 80),
  }
}

function buildAddedMutation(node: SnapshotNode): DomMutation {
  return {
    type: "added",
    ariaRef: node.ref,
    target: buildTarget(node),
    added: [snapshotToAddedTree(node)],
  }
}

function buildRemovedMutation(node: SnapshotNode): DomMutation {
  // 注意：ariaRef 留空。before snapshot 的 ref 在 after snapshot 中已经失效，
  // 下游若按 ref 反查 after 树一定查不到——干脆不暴露。target.text 已经给出语义定位。
  return {
    type: "removed",
    target: buildTarget(node),
    removed: [snapshotToRemovedNode(node)],
  }
}

// ---------------------------------------------------------------------------
// 主入口
// ---------------------------------------------------------------------------

export function diffAriaTrees(
  before: SnapshotNode[],
  after: SnapshotNode[],
): DomMutation[] {
  // 展平 + 祖先穿透：保留 significant 叶子的所有祖先链，
  // 避免 generic 容器被剔除后整棵子树 fragment
  const beforeFlatAll = flattenWithPath(before)
  const afterFlatAll = flattenWithPath(after)
  const beforeSig = markSignificant(beforeFlatAll)
  const afterSig = markSignificant(afterFlatAll)
  const beforeFlat = beforeFlatAll.filter((f) => beforeSig.has(f))
  const afterFlat = afterFlatAll.filter((f) => afterSig.has(f))

  // ---- Phase 1: match by ref ----
  const afterByRef = new Map<string, FlatNode>()
  const beforeByRef = new Map<string, FlatNode>()
  for (const n of afterFlat) {
    if (n.node.ref) afterByRef.set(n.node.ref, n)
  }
  for (const n of beforeFlat) {
    if (n.node.ref) beforeByRef.set(n.node.ref, n)
  }

  const matched = new Map<FlatNode, FlatNode>() // before → after
  const consumedAfter = new Set<FlatNode>()

  for (const [ref, bNode] of beforeByRef) {
    const aNode = afterByRef.get(ref)
    if (aNode) {
      matched.set(bNode, aNode)
      consumedAfter.add(aNode)
    }
  }

  // ---- Phase 2: match remaining by DOM id ----
  const remainingBefore = beforeFlat.filter((n) => !matched.has(n) && !n.node.ref)
  const remainingAfterById = new Map<string, FlatNode>()
  for (const n of afterFlat) {
    if (!consumedAfter.has(n) && !n.node.ref && n.node.props?.id) {
      remainingAfterById.set(n.node.props.id, n)
    }
  }

  for (const bNode of remainingBefore) {
    const id = bNode.node.props?.id
    if (!id) continue
    const aNode = remainingAfterById.get(id)
    if (aNode && !consumedAfter.has(aNode)) {
      matched.set(bNode, aNode)
      consumedAfter.add(aNode)
    }
  }

  // ---- Phase 3: match remaining by fingerprint ----
  const stillBefore = beforeFlat.filter((n) => !matched.has(n))
  const stillAfter = afterFlat.filter((n) => !consumedAfter.has(n))

  // 按指纹分组
  const afterByFp = new Map<string, FlatNode[]>()
  for (const n of stillAfter) {
    const fp = nodeFingerprint(n.node)
    if (!afterByFp.has(fp)) afterByFp.set(fp, [])
    afterByFp.get(fp)!.push(n)
  }

  for (const bNode of stillBefore) {
    const fp = nodeFingerprint(bNode.node)
    const candidates = afterByFp.get(fp)
    if (!candidates?.length) continue
    // 优先匹配路径相近的，再按深度差 tiebreak —— 解决同指纹多候选（5 个 "请选择"）的错配
    const best = candidates
      .filter((c) => !consumedAfter.has(c))
      .sort((a, b) => {
        const ad = pathDistance(bNode.path, a.path)
        const bd = pathDistance(bNode.path, b.path)
        if (ad !== bd) return ad - bd
        return Math.abs(a.depth - bNode.depth) - Math.abs(b.depth - bNode.depth)
      })[0]
    if (best) {
      matched.set(bNode, best)
      consumedAfter.add(best)
    }
  }

  // ---- Phase 4: suppress contained nodes ----
  // 一整棵新子树出现时，只报告最顶层根节点作为 added，抑制其子孙节点的独立 added。
  // 同样，一整棵子树消失时只报告根 removed。
  const addedCandidates = afterFlat.filter((n) => !consumedAfter.has(n))
  const removedCandidates = beforeFlat.filter((n) => !matched.has(n))

  const addedRoots = suppressContained(addedCandidates)
  const removedRoots = suppressContained(removedCandidates)

  // ---- Phase 5: generate mutations ----
  const mutations: DomMutation[] = []

  // Changed (matched)
  for (const [bNode, aNode] of matched) {
    mutations.push(...diffNode(bNode.node, aNode.node))
  }

  // Added: only subtree roots
  for (const n of addedRoots) {
    mutations.push(buildAddedMutation(n.node))
  }

  // Removed: only subtree roots
  for (const n of removedRoots) {
    mutations.push(buildRemovedMutation(n.node))
  }

  return mutations
}

/**
 * 抑制包含关系：对于同一棵树中的候选节点集合，
 * 只保留"不被其他候选节点包含"的根节点。
 * 排序：深度浅的优先（先处理祖先），后代被祖先抑制。
 */
function suppressContained(nodes: FlatNode[]): FlatNode[] {
  if (nodes.length <= 1) return nodes

  // 按深度升序：祖先先于后代
  const sorted = [...nodes].sort((a, b) => a.depth - b.depth)
  const result: FlatNode[] = []
  // 已保留的根节点路径（用于快速祖先判断）
  const rootPaths: number[][] = []

  for (const node of sorted) {
    const contained = rootPaths.some((rp) => isAncestorPath(rp, node.path))
    if (!contained) {
      result.push(node)
      rootPaths.push(node.path)
    }
  }

  return result
}

/** path A 是 path B 的前缀 → A 是 B 的祖先 */
function isAncestorPath(ancestor: number[], descendant: number[]): boolean {
  if (ancestor.length >= descendant.length) return false
  for (let i = 0; i < ancestor.length; i++) {
    if (ancestor[i] !== descendant[i]) return false
  }
  return true
}

// ---------------------------------------------------------------------------
// 稳定性校验：判断两棵 ARIA 树是否"语义等价"
// ---------------------------------------------------------------------------

/**
 * 用于稳定性轮询：比较两次 captureSnapshot 的结果，判断 ARIA 树是否已稳定。
 *
 * 比较策略：节点总数 + ref 集合 + 有名称/文本节点数。
 * 不做完整树对比（成本高），只看会影响 diff 结果的关键骨架。
 */
export function isAriaTreeStable(prev: SnapshotNode[], curr: SnapshotNode[]): boolean {
  const prevFlat = flattenWithPath(prev)
  const currFlat = flattenWithPath(curr)
  if (prevFlat.length !== currFlat.length) return false

  const prevRefs = new Set<string>()
  for (const f of prevFlat) if (f.node.ref) prevRefs.add(f.node.ref)
  const currRefs = new Set<string>()
  for (const f of currFlat) if (f.node.ref) currRefs.add(f.node.ref)
  if (prevRefs.size !== currRefs.size) return false
  for (const ref of prevRefs) if (!currRefs.has(ref)) return false

  let prevLabeled = 0
  for (const f of prevFlat) if (f.node.name || f.node.text) prevLabeled++
  let currLabeled = 0
  for (const f of currFlat) if (f.node.name || f.node.text) currLabeled++
  return prevLabeled === currLabeled
}

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------

function truncate(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined
  return value.length > max ? `${value.slice(0, max)}...` : value
}
