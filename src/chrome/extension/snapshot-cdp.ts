/**
 * CDP-native captureSnapshot + resolveElement.
 *
 * 取代 page-runtime 中手写的 DOM 遍历版本。直接使用 Chromium 内置的:
 *   - Accessibility.getFullAXTree   → 语义化的角色/名称/状态(等价 Playwright 的 ariaSnapshot ai 模式)
 *   - DOMSnapshot.captureSnapshot   → 一次 RPC 拿到全 DOM 属性 + 布局 + 计算样式
 *
 * 两源通过 backendDOMNodeId 关联,ref 直接使用 `@e<backendNodeId>` 字符串,
 * 不再依赖页面侧的 WeakMap 状态。
 */

import type { SnapshotNode } from "../../schemas/actions/common/index.js"
import type { SnapshotArgs, SnapshotResult } from "../../schemas/actions/snapshot.js"
import {
  countSnapshotTexts,
  filterSnapshotTree,
  roleToTag,
} from "../../shared/snapshot-tree.js"
import type { CdpSession } from "./cdp-transport.js"
import { controllerError } from "./errors.js"

// ---------------------------------------------------------------------------
// CDP payload 类型(只声明用到的字段)
// ---------------------------------------------------------------------------

type AxValue = { type?: string; value?: unknown }

type AxNode = {
  nodeId: string
  ignored: boolean
  role?: AxValue
  name?: AxValue
  description?: AxValue
  value?: AxValue
  properties?: Array<{ name: string; value: AxValue }>
  childIds?: string[]
  backendDOMNodeId?: number
  parentId?: string
}

type DomNodeArray = {
  parentIndex?: number[]
  nodeType: number[]
  nodeName: number[]                 // index into strings
  nodeValue?: number[]
  backendNodeId: number[]
  attributes: number[][]              // each entry: [keyIdx, valIdx, keyIdx, valIdx, ...]
  textValue?: { index: number[]; value: number[] }
  inputValue?: { index: number[]; value: number[] }
  inputChecked?: { index: number[] }
  isClickable?: { index: number[] }
}

type DomLayout = {
  nodeIndex: number[]
  bounds: number[][]                 // [x, y, w, h]
  text?: number[]
  styles?: number[][]                // per layout index; columns match computedStyles request
}

type DomDocument = {
  nodes: DomNodeArray
  layout: DomLayout
}

type DomSnapshotResult = {
  documents: DomDocument[]
  strings: string[]
}

type DomNodeInfo = {
  tag: string
  attrs: Record<string, string>
  /** 布局矩形(viewport 坐标,CSS 像素) */
  box?: { x: number; y: number; width: number; height: number }
  /** 计算样式 display/visibility/opacity(若调用方请求了 computedStyles 才会有) */
  style?: { display?: string; visibility?: string; opacity?: string }
}

// ---------------------------------------------------------------------------
// 对外接口
// ---------------------------------------------------------------------------

export type CdpResolveElementResult = {
  found: boolean
  tag?: string
  x?: number
  y?: number
  width?: number
  height?: number
  centerX?: number
  centerY?: number
  visible?: boolean
  info?: {
    tag: string
    xpath: string
    id?: string
    className?: string
    role?: string
    text?: string
    name?: string
    type?: string
  }
  error?: string
  errorCode?: string
}

export async function cdpCaptureSnapshot(
  cdpSession: CdpSession,
  snapshotId: string,
  args: SnapshotArgs,
): Promise<SnapshotResult> {
  const needBoxes = !!args.boxes || !!args.viewportOnly

  const { ax, dom } = await collectAxAndDom(cdpSession, needBoxes)
  const domInfo = indexDomByBackendId(dom, needBoxes)
  const roots = buildSnapshotTree(ax, domInfo, args)
  injectHiddenFileInputs(roots, dom, domInfo)

  let viewport: { width: number; height: number } | undefined
  if (args.viewportOnly) {
    viewport = await readViewportSize(cdpSession)
  }

  const filtered = filterSnapshotTree(roots, { ...args, viewport })
  return {
    snapshotId,
    url: null,
    filtered: filtered.filtered,
    frames: Math.max(dom.documents.length - 1, 0),
    texts: countSnapshotTexts(filtered.tree),
    tree: filtered.tree,
  }
}

/**
 * 抓取页面当前 `document.activeElement` 的 ElementInfo,
 * 用于 click / press / type 的 focusBefore / focusAfter 字段。
 *
 * - 无 activeElement(或为 body / 退化情况)返回 undefined,语义与 Playwright 侧一致;
 * - Runtime.evaluate 失败一律降级 undefined,不打断主流程。
 */
export async function cdpGetActiveElement(
  cdpSession: CdpSession,
): Promise<CdpResolveElementResult["info"] | undefined> {
  const expression = `(function() {
    var el = document.activeElement;
    if (!el || el === document.body || el.nodeType !== 1) return null;
    function xpathFor(node) {
      var parts = [];
      var current = node;
      while (current && current.nodeType === 1) {
        var tag = current.tagName.toLowerCase();
        var index = 1;
        var sibling = current.previousElementSibling;
        while (sibling) {
          if (sibling.tagName.toLowerCase() === tag) index++;
          sibling = sibling.previousElementSibling;
        }
        parts.unshift(tag + '[' + index + ']');
        current = current.parentElement;
      }
      return '/' + parts.join('/');
    }
    var text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text.length > 500) text = text.slice(0, 500);
    var info = { tag: el.tagName.toLowerCase(), xpath: xpathFor(el) };
    var id = el.getAttribute('id');
    if (id) info.id = id;
    var cls = el.getAttribute('class');
    if (cls) info.className = cls;
    var role = el.getAttribute('role');
    if (role) info.role = role;
    if (text) info.text = text;
    var name = el.getAttribute('name');
    if (name) info.name = name;
    if (el.type) info.type = el.type;
    return info;
  })()`
  try {
    const result = await cdpSession.send<{ result: { value?: CdpResolveElementResult["info"] | null } }>(
      "Runtime.evaluate",
      { expression, returnByValue: true },
    )
    return result?.result?.value ?? undefined
  } catch {
    return undefined
  }
}

export async function cdpResolveElement(
  cdpSession: CdpSession,
  args: { target?: string; element?: string; focus?: boolean },
  method: string,
): Promise<CdpResolveElementResult> {
  try {
    const backendNodeId = await resolveBackendNodeId(cdpSession, args, method)
    const objectId = await resolveToObjectId(cdpSession, backendNodeId, method)
    const result = await describeResolvedElement(cdpSession, objectId, !!args.focus)
    if (!result.found) return result
    if ((result.width ?? 0) <= 0 || (result.height ?? 0) <= 0) {
      return { found: false, error: "Element has zero size", errorCode: "TARGET_NOT_FOUND" }
    }
    return result
  } catch (error) {
    if (isControllerError(error)) {
      return {
        found: false,
        error: error.message,
        errorCode: error.code,
      }
    }
    return {
      found: false,
      error: error instanceof Error ? error.message : String(error),
      errorCode: "CONTROLLER_ERROR",
    }
  }
}

// ---------------------------------------------------------------------------
// 采集
// ---------------------------------------------------------------------------

async function collectAxAndDom(
  cdpSession: CdpSession,
  needBoxes: boolean,
): Promise<{ ax: AxNode[]; dom: DomSnapshotResult }> {
  await cdpSession.send("DOM.enable").catch(() => undefined)
  await cdpSession.send("Accessibility.enable").catch(() => undefined)

  const axResult = await cdpSession.send<{ nodes: AxNode[] }>("Accessibility.getFullAXTree", {})

  const dom = await cdpSession.send<DomSnapshotResult>("DOMSnapshot.captureSnapshot", {
    computedStyles: needBoxes ? ["display", "visibility", "opacity"] : [],
    includeDOMRects: needBoxes,
    includePaintOrder: false,
  })

  return { ax: axResult.nodes ?? [], dom }
}

async function readViewportSize(cdpSession: CdpSession): Promise<{ width: number; height: number } | undefined> {
  try {
    const result = await cdpSession.send<{ result: { value: { w: number; h: number } } }>(
      "Runtime.evaluate",
      { expression: "({w: window.innerWidth, h: window.innerHeight})", returnByValue: true },
    )
    const value = result?.result?.value
    if (value && Number.isFinite(value.w) && Number.isFinite(value.h)) {
      return { width: value.w, height: value.h }
    }
  } catch {
    // ignore
  }
  return undefined
}

// ---------------------------------------------------------------------------
// DOMSnapshot 索引:backendNodeId → DomNodeInfo
// ---------------------------------------------------------------------------

function indexDomByBackendId(dom: DomSnapshotResult, needBoxes: boolean): Map<number, DomNodeInfo> {
  const map = new Map<number, DomNodeInfo>()
  const strings = dom.strings ?? []

  // computedStyles 列序对应请求时传入的数组:["display", "visibility", "opacity"]
  // 当 needBoxes=false 时未请求,styles 列为空。
  const styleColumns: Array<keyof NonNullable<DomNodeInfo["style"]>> = needBoxes
    ? ["display", "visibility", "opacity"]
    : []

  for (const doc of dom.documents ?? []) {
    const nodes = doc.nodes
    const layout = doc.layout

    // 先建 nodeIndex → layoutIndex 的映射,以及 nodeIndex → bounds/style 的快速查表
    const layoutByNodeIndex = new Map<number, number>()
    for (let i = 0; i < layout.nodeIndex.length; i++) {
      layoutByNodeIndex.set(layout.nodeIndex[i]!, i)
    }

    // 第一次扫描:收集所有节点的基础信息
    const count = nodes.backendNodeId.length
    const nodeIndexToBackendId = new Map<number, number>()
    const nodeIndexToTag = new Map<number, string>()
    const nodeIndexToAttrs = new Map<number, Record<string, string>>()

    for (let nodeIndex = 0; nodeIndex < count; nodeIndex++) {
      const backendId = nodes.backendNodeId[nodeIndex]
      if (backendId === undefined) continue
      if (nodes.nodeType[nodeIndex] !== 1 /* ELEMENT_NODE */) continue

      const tagStrIdx = nodes.nodeName[nodeIndex]
      const tag = (tagStrIdx !== undefined ? strings[tagStrIdx] ?? "" : "").toLowerCase()

      const attrs: Record<string, string> = {}
      const attrArr = nodes.attributes[nodeIndex] ?? []
      for (let a = 0; a + 1 < attrArr.length; a += 2) {
        const key = strings[attrArr[a]!]
        const value = strings[attrArr[a + 1]!]
        if (key && value !== undefined) attrs[key] = value
      }

      nodeIndexToBackendId.set(nodeIndex, backendId)
      nodeIndexToTag.set(nodeIndex, tag)
      nodeIndexToAttrs.set(nodeIndex, attrs)

      const info: DomNodeInfo = { tag, attrs }

      const layoutIdx = layoutByNodeIndex.get(nodeIndex)
      if (layoutIdx !== undefined) {
        const bounds = layout.bounds[layoutIdx]
        if (bounds && bounds.length >= 4) {
          info.box = { x: bounds[0]!, y: bounds[1]!, width: bounds[2]!, height: bounds[3]! }
        }
        if (styleColumns.length && layout.styles) {
          const styleRow = layout.styles[layoutIdx]
          if (styleRow) {
            const style: NonNullable<DomNodeInfo["style"]> = {}
            for (let s = 0; s < styleColumns.length; s++) {
              const valIdx = styleRow[s]
              if (valIdx !== undefined && valIdx >= 0) {
                style[styleColumns[s]!] = strings[valIdx]
              }
            }
            if (Object.keys(style).length) info.style = style
          }
        }
      }

      map.set(backendId, info)
    }

    // 第二次扫描:为 file input 推断关联的 label 文本
    // 1) 通过 <label for="..."> 关联
    // 2) 通过 input.closest("label") —— 用 parentIndex 上溯
    const labelTextByFor = new Map<string, string>() // id → label text
    const labelBackendByFor = new Map<string, number>()
    for (const [nodeIndex, tag] of nodeIndexToTag) {
      if (tag !== "label") continue
      const attrs = nodeIndexToAttrs.get(nodeIndex)
      const forId = attrs?.for
      if (!forId) continue
      const text = readNodeText(nodes, layout, layoutByNodeIndex, strings, nodeIndex)
      if (text) labelTextByFor.set(forId, text)
      const backendId = nodeIndexToBackendId.get(nodeIndex)
      if (backendId !== undefined) labelBackendByFor.set(forId, backendId)
    }

    for (const [nodeIndex, tag] of nodeIndexToTag) {
      if (tag !== "input") continue
      const attrs = nodeIndexToAttrs.get(nodeIndex)
      if (!attrs || (attrs.type || "").toLowerCase() !== "file") continue
      const backendId = nodeIndexToBackendId.get(nodeIndex)
      if (backendId === undefined) continue
      const info = map.get(backendId)
      if (!info) continue

      let labelText: string | undefined
      // 显式 for=id 关联
      if (attrs.id && labelTextByFor.has(attrs.id)) {
        labelText = labelTextByFor.get(attrs.id)
      }
      // 嵌套在 <label> 内
      if (!labelText && nodes.parentIndex) {
        let cur: number | undefined = nodes.parentIndex[nodeIndex]
        let hops = 0
        while (cur !== undefined && cur >= 0 && hops < 8) {
          if (nodeIndexToTag.get(cur) === "label") {
            labelText = readNodeText(nodes, layout, layoutByNodeIndex, strings, cur)
            break
          }
          cur = nodes.parentIndex[cur]
          hops++
        }
      }
      if (labelText) info.attrs = { ...info.attrs, "data-bc-label": labelText }
    }
  }
  return map
}

/** 从 DOMSnapshot 的 layout.text 读取节点的文本(被规范化后的可见文本)。 */
function readNodeText(
  nodes: DomNodeArray,
  layout: DomLayout,
  layoutByNodeIndex: Map<number, number>,
  strings: string[],
  nodeIndex: number,
): string | undefined {
  const layoutIdx = layoutByNodeIndex.get(nodeIndex)
  if (layoutIdx !== undefined && layout.text) {
    const textStrIdx = layout.text[layoutIdx]
    if (textStrIdx !== undefined && textStrIdx >= 0) {
      const text = strings[textStrIdx]
      if (text) return text.replace(/\s+/g, " ").trim()
    }
  }
  // 兜底:看节点本身的 nodeValue(text node)
  if (nodes.nodeValue) {
    const valIdx = nodes.nodeValue[nodeIndex]
    if (valIdx !== undefined && valIdx >= 0) {
      const text = strings[valIdx]
      if (text) return text.replace(/\s+/g, " ").trim()
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// AX → SnapshotNode 树
// ---------------------------------------------------------------------------

function buildSnapshotTree(
  axNodes: AxNode[],
  domInfo: Map<number, DomNodeInfo>,
  args: SnapshotArgs,
): SnapshotNode[] {
  if (!axNodes.length) return []
  const axById = new Map(axNodes.map((n) => [n.nodeId, n]))

  // AX 根通常是第一个节点(RootWebArea / 或紧邻的 generic 包装)
  const root = axNodes[0]!
  return buildChildren(root.childIds ?? [], axById, domInfo, args)
}

function buildChildren(
  childIds: string[],
  axById: Map<string, AxNode>,
  domInfo: Map<number, DomNodeInfo>,
  args: SnapshotArgs,
): SnapshotNode[] {
  const out: SnapshotNode[] = []
  for (const childId of childIds) {
    const ax = axById.get(childId)
    if (!ax) continue
    if (ax.ignored) {
      // 把 ignored 节点的子节点提升上来,保持骨架完整
      out.push(...buildChildren(ax.childIds ?? [], axById, domInfo, args))
      continue
    }
    const node = buildOne(ax, axById, domInfo, args)
    if (node) out.push(node)
  }
  return out
}

function buildOne(
  ax: AxNode,
  axById: Map<string, AxNode>,
  domInfo: Map<number, DomNodeInfo>,
  args: SnapshotArgs,
): SnapshotNode | undefined {
  const role = readAxString(ax.role) ?? "generic"
  const dom = ax.backendDOMNodeId !== undefined ? domInfo.get(ax.backendDOMNodeId) : undefined
  const tag = dom?.tag || roleToTag(role)

  const node: SnapshotNode = { role, tag }

  const name = readAxString(ax.name)
  if (name) node.name = truncate(name, 200)

  // value 优先于 description 作为 text(input 的当前值更有用)
  const value = readAxValueAsString(ax.value)
  const description = readAxString(ax.description)
  const text = value || description
  if (text && text !== node.name) node.text = truncate(text, 500)

  if (dom?.attrs) {
    const props = pickKnownProps(dom.attrs)
    if (Object.keys(props).length) node.props = props
  }

  const state = stateFromAxProperties(ax.properties, role)
  if (Object.keys(state).length) node.state = state

  if (dom?.box && (args.boxes || args.viewportOnly)) {
    node.box = dom.box
  }

  // ref:对齐 Playwright 行为 —— 所有非 ignored 的 AX 节点都给 ref。
  // AX 树已经把 ignored 节点 / display:none 节点过滤掉了,这里不再做 isInteractive 过滤。
  // 要求 boxes 时,再额外校验布局可见性,避免给折叠 / 0×0 节点发 ref 让 LLM 误操作。
  const visibleEnough = (args.boxes || args.viewportOnly) ? isVisible(dom) : true
  if (visibleEnough && ax.backendDOMNodeId !== undefined) {
    node.ref = `@e${ax.backendDOMNodeId}`
  }

  const children = buildChildren(ax.childIds ?? [], axById, domInfo, args)
  if (children.length) node.children = children

  return node
}

function readAxString(value: AxValue | undefined): string | undefined {
  if (!value) return undefined
  const v = value.value
  if (typeof v === "string") return v.trim() || undefined
  return undefined
}

function readAxValueAsString(value: AxValue | undefined): string | undefined {
  if (!value) return undefined
  const v = value.value
  if (typeof v === "string") return v.trim() || undefined
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  return undefined
}

function pickKnownProps(attrs: Record<string, string>): Record<string, string> {
  const props: Record<string, string> = {}
  for (const name of ["id", "class", "type", "name", "placeholder", "href", "title", "aria-label"]) {
    const value = attrs[name]
    if (value) props[name] = truncate(value, 300)
  }
  return props
}

function stateFromAxProperties(
  properties: AxNode["properties"],
  role: string,
): Record<string, unknown> {
  const state: Record<string, unknown> = {}
  if (!properties) return state
  for (const prop of properties) {
    const raw = prop.value?.value
    switch (prop.name) {
      case "checked":
        // checked 可能是 "true"/"false"/"mixed"
        if (raw === "true" || raw === true) state.checked = true
        else if (raw === "false" || raw === false) state.checked = false
        break
      case "disabled":
        if (raw) state.disabled = true
        break
      case "expanded":
        if (raw === "true" || raw === true) state.expanded = true
        else if (raw === "false" || raw === false) state.expanded = false
        break
      case "pressed":
        if (raw === "true" || raw === true) state.pressed = true
        else if (raw === "false" || raw === false) state.pressed = false
        break
      case "selected":
        if (raw === "true" || raw === true) state.selected = true
        else if (raw === "false" || raw === false) state.selected = false
        break
      case "level":
        if (typeof raw === "number") state.level = raw
        else if (typeof raw === "string" && raw) state.level = Number(raw)
        break
    }
  }
  if (role === "heading" && state.level === undefined) {
    // 兜底从 role 解析不到 level,留空
  }
  return state
}

function isVisible(dom: DomNodeInfo | undefined): boolean {
  if (!dom) return false
  // 没要求 computedStyles 时,只能靠 box 判可见性
  if (!dom.box) return false
  if (dom.box.width <= 0 || dom.box.height <= 0) return false
  if (dom.style) {
    if (dom.style.display === "none") return false
    if (dom.style.visibility === "hidden" || dom.style.visibility === "collapse") return false
    const opacity = dom.style.opacity
    if (opacity !== undefined && Number(opacity) === 0) return false
  }
  return true
}

// ---------------------------------------------------------------------------
// 隐藏 file input 注入(Ant Design 等框架会把 file input 设为 display:none,
// AX 树通常不会暴露它们)
// ---------------------------------------------------------------------------

function injectHiddenFileInputs(
  roots: SnapshotNode[],
  dom: DomSnapshotResult,
  domInfo: Map<number, DomNodeInfo>,
): void {
  // 先把已经在树里出现的 file input id 收集起来,用于去重
  const existingIds = new Set<string>()
  let existingCount = 0
  walk(roots, (node) => {
    if (node.tag === "input" && node.props?.type === "file") {
      existingCount++
      if (node.props.id) existingIds.add(node.props.id)
    }
  })

  // 扫描 DOMSnapshot:所有 <input type="file">
  const fileInputs: Array<{ backendId: number; info: DomNodeInfo }> = []
  for (const [backendId, info] of domInfo) {
    if (info.tag !== "input") continue
    if ((info.attrs.type || "").toLowerCase() !== "file") continue
    fileInputs.push({ backendId, info })
  }
  if (existingCount >= fileInputs.length) return

  for (const { backendId, info } of fileInputs) {
    if (info.attrs.id && existingIds.has(info.attrs.id)) continue

    const node: SnapshotNode = {
      role: "file-input",
      tag: "input",
      props: { type: "file" },
      ref: `@e${backendId}`,
    }
    const label = info.attrs["data-bc-label"]
    if (label) node.name = label
    if (info.attrs.accept) node.props!.accept = info.attrs.accept
    if (info.attrs.name) node.props!.name = info.attrs.name
    if (info.attrs.id) node.props!.id = info.attrs.id
    if (info.attrs.multiple !== undefined) node.props!.multiple = "true"
    if (info.attrs.disabled !== undefined) node.state = { disabled: true }

    roots.push(node)
  }
  void dom
}

function walk(tree: SnapshotNode[], visitor: (node: SnapshotNode) => void): void {
  for (const node of tree) {
    visitor(node)
    if (node.children) walk(node.children, visitor)
  }
}

// ---------------------------------------------------------------------------
// resolveElement helpers
// ---------------------------------------------------------------------------

async function resolveBackendNodeId(
  cdpSession: CdpSession,
  args: { target?: string; element?: string },
  method: string,
): Promise<number> {
  const target = args.target?.trim()
  const selector = args.element?.trim()
  if (!target && !selector) {
    throw controllerError("INVALID_ARGUMENT", method, "target or element is required", { field: "target" })
  }
  if (target && target.startsWith("@e")) {
    const id = Number(target.slice(2))
    if (!Number.isFinite(id)) {
      throw controllerError("INVALID_ARGUMENT", method, `Invalid ref: ${target}`, { field: "target" })
    }
    return id
  }

  const query = target || selector!
  await cdpSession.send("DOM.enable").catch(() => undefined)
  let rootNodeId: number
  try {
    const docResult = await cdpSession.send<{ root: { nodeId: number } }>("DOM.getDocument", { depth: 0 })
    rootNodeId = docResult.root.nodeId
  } catch (error) {
    throw controllerError("CONTROLLER_ERROR", method, `DOM.getDocument failed: ${describeError(error)}`, { cause: error })
  }

  let nodeId: number
  try {
    const queryResult = await cdpSession.send<{ nodeId: number }>("DOM.querySelector", {
      nodeId: rootNodeId,
      selector: query,
    })
    nodeId = queryResult.nodeId
  } catch (error) {
    throw controllerError("INVALID_ARGUMENT", method, `Invalid selector: ${query}`, {
      field: target ? "target" : "element",
      cause: error,
    })
  }
  if (!nodeId) {
    throw controllerError("TARGET_NOT_FOUND", method, `Element not found: ${query}`, {
      field: target ? "target" : "element",
    })
  }

  try {
    const describe = await cdpSession.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { nodeId })
    return describe.node.backendNodeId
  } catch (error) {
    throw controllerError("TARGET_NOT_FOUND", method, `Could not describe element: ${query}`, {
      field: target ? "target" : "element",
      cause: error,
    })
  }
}

async function resolveToObjectId(
  cdpSession: CdpSession,
  backendNodeId: number,
  method: string,
): Promise<string> {
  try {
    const result = await cdpSession.send<{ object: { objectId?: string } }>(
      "DOM.resolveNode",
      { backendNodeId },
    )
    const objectId = result.object?.objectId
    if (!objectId) throw new Error("DOM.resolveNode returned no objectId")
    return objectId
  } catch (error) {
    throw controllerError(
      "STALE_TARGET",
      method,
      `ref @e${backendNodeId} is unavailable; take a fresh snapshot`,
      { field: "target", cause: error },
    )
  }
}

const RESOLVE_FN = `function(focus) {
  const el = this;
  if (!(el instanceof Element)) {
    return { found: false, error: "Resolved node is not an element", errorCode: "TARGET_NOT_FOUND" };
  }
  if (focus && typeof el.focus === "function") {
    try { el.focus({ preventScroll: true }); } catch (e) { /* best effort */ }
  }
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const x = rect.x, y = rect.y, w = rect.width, h = rect.height;
  const visible = style.display !== "none"
    && style.visibility !== "hidden"
    && Number(style.opacity || "1") > 0
    && w > 0 && h > 0;

  const trunc = (s, n) => s.length > n ? s.slice(0, n) + "..." : s;
  const ownText = ((el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim());

  // xpath(简版)
  const parts = [];
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const tag = cur.tagName.toLowerCase();
    let idx = 1;
    let sib = cur.previousElementSibling;
    while (sib) { if (sib.tagName.toLowerCase() === tag) idx++; sib = sib.previousElementSibling; }
    parts.unshift(tag + "[" + idx + "]");
    cur = cur.parentElement;
  }

  return {
    found: true,
    tag: el.tagName.toLowerCase(),
    x, y, width: w, height: h,
    centerX: x + w / 2,
    centerY: y + h / 2,
    visible,
    info: {
      tag: el.tagName.toLowerCase(),
      xpath: "/" + parts.join("/"),
      id: el.getAttribute("id") || undefined,
      className: el.getAttribute("class") || undefined,
      role: el.getAttribute("role") || undefined,
      text: trunc(ownText, 200),
      name: el.getAttribute("name") || undefined,
      type: el.type || undefined,
    },
  };
}`

async function describeResolvedElement(
  cdpSession: CdpSession,
  objectId: string,
  focus: boolean,
): Promise<CdpResolveElementResult> {
  const response = await cdpSession.send<{
    result: { value?: CdpResolveElementResult }
    exceptionDetails?: { exception?: { description?: string }; text?: string }
  }>("Runtime.callFunctionOn", {
    objectId,
    functionDeclaration: RESOLVE_FN,
    arguments: [{ value: focus }],
    returnByValue: true,
  })
  if (response.exceptionDetails) {
    const message = response.exceptionDetails.exception?.description
      || response.exceptionDetails.text
      || "Runtime.callFunctionOn threw"
    return { found: false, error: message, errorCode: "CONTROLLER_ERROR" }
  }
  return response.result?.value ?? { found: false, error: "callFunctionOn returned no value", errorCode: "CONTROLLER_ERROR" }
}

// ---------------------------------------------------------------------------
// 杂项
// ---------------------------------------------------------------------------

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit)}...` : value
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isControllerError(error: unknown): error is { code: string; message: string } {
  return !!error
    && typeof error === "object"
    && typeof (error as { code?: unknown }).code === "string"
    && typeof (error as { message?: unknown }).message === "string"
}
