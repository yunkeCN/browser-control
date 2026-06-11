import type { Page } from "playwright"

import type { SnapshotNode } from "../schemas/actions/common/index.js"
import {
  countSnapshotTexts,
  filterSnapshotTree,
  flattenSnapshot,
  roleToTag,
  type SnapshotFilter,
} from "../shared/snapshot-tree.js"

export type { SnapshotFilter } from "../shared/snapshot-tree.js"
export {
  countSnapshotTexts,
  filterSnapshotTree,
  flattenSnapshot,
  roleToTag,
} from "../shared/snapshot-tree.js"

export type SnapshotCapture = {
  snapshotId: string
  tree: SnapshotNode[]
  raw: string
  filtered: number
  frames: number
  texts: number
}

type ParseFrame = {
  indent: number
  node: SnapshotNode
}

/**
 * Playwright AI snapshot 是 YAML 风格文本，这里只解析本项目需要的角色、名称、ref、状态和 box。
 */
export function parseAriaSnapshot(raw: string): SnapshotNode[] {
  const roots: SnapshotNode[] = []
  const stack: ParseFrame[] = []

  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^(\s*)-\s+(.+)$/)
    if (!match) continue

    const indent = match[1]?.length ?? 0
    const node = parseSnapshotLine(match[2] ?? "")
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop()

    const parent = stack[stack.length - 1]?.node
    if (parent) {
      parent.children ??= []
      parent.children.push(node)
    } else {
      roots.push(node)
    }

    stack.push({ indent, node })
  }

  return roots
}

export function parseSnapshotLine(input: string): SnapshotNode {
  const line = input.trim().replace(/:$/, "")
  if (line.startsWith("text:")) {
    return {
      role: "text",
      tag: "text",
      text: unquote(line.slice("text:".length).trim()),
    }
  }

  const attrs = parseBracketAttributes(line)
  const withoutAttrs = line.replace(/\s*\[[^\]]+\]/g, "").replace(/:$/, "").trim()
  const roleMatch = withoutAttrs.match(/^([^\s:]+)(?:\s+"((?:\\.|[^"])*)")?(?::\s*(.*))?$/)
  const role = roleMatch?.[1] ?? "generic"
  const name = roleMatch?.[2] ? unescapeQuoted(roleMatch[2]) : undefined
  const text = roleMatch?.[3] ? unquote(roleMatch[3].trim()) : undefined

  const node: SnapshotNode = {
    role,
    tag: roleToTag(role),
  }
  if (name) node.name = name
  if (text) node.text = text
  if (attrs.ref) node.ref = normalizeRefForOutput(attrs.ref)
  if (attrs.box) node.box = attrs.box
  if (Object.keys(attrs.state).length) node.state = attrs.state
  if (Object.keys(attrs.props).length) node.props = attrs.props

  return node
}

export function normalizeRef(value: string): string {
  return value.trim().replace(/^@/, "")
}

export function normalizeRefForOutput(value: string): string {
  const ref = normalizeRef(value)
  return ref ? `@${ref}` : value
}

export async function captureSnapshot(page: Page, snapshotId: string, filter: SnapshotFilter): Promise<SnapshotCapture> {
  const needsBoxes = !!filter.boxes || !!filter.viewportOnly
  const raw = await page.ariaSnapshot({ mode: "ai", boxes: needsBoxes })
  const tree = parseAriaSnapshot(raw)
  await enrichSnapshotNodes(page, tree, needsBoxes)
  await injectHiddenFileInputs(page, tree)

  const viewport = filter.viewportOnly ? await page.evaluate(() => {
    const win = globalThis as any
    return { width: win.innerWidth as number, height: win.innerHeight as number }
  }) : undefined
  const filtered = filterSnapshotTree(tree, { ...filter, viewport })
  return {
    snapshotId,
    tree: filtered.tree,
    raw,
    filtered: filtered.filtered,
    frames: Math.max(page.frames().length - 1, 0),
    texts: countSnapshotTexts(filtered.tree),
  }
}

async function enrichSnapshotNodes(page: Page, tree: SnapshotNode[], includeBox: boolean): Promise<void> {
  const nodes = flattenSnapshot(tree).filter((node) => node.ref)
  await Promise.all(nodes.map(async (node) => {
    try {
      const ref = normalizeRef(node.ref!)
      const info = await page.locator(`aria-ref=${ref}`).first().evaluate((element, shouldIncludeBox) => {
        const rect = element.getBoundingClientRect()
        const attrs: Record<string, string> = {}
        for (const name of ["id", "class", "type", "name", "placeholder", "href", "title", "aria-label"]) {
          const value = element.getAttribute(name)
          if (value) attrs[name] = value
        }

        return {
          tag: element.tagName.toLowerCase(),
          text: (element as any).innerText || element.textContent || "",
          props: attrs,
          box: shouldIncludeBox ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : undefined,
        }
      }, includeBox)

      node.tag = info.tag || node.tag
      if (!node.text && info.text) node.text = truncateVisibleText(info.text)
      if (Object.keys(info.props).length) node.props = { ...node.props, ...info.props }
      if (info.box) node.box = info.box
    } catch {
      // ref 可能已经因为页面变化失效；snapshot 本身仍可返回。
    }
  }))
}

type HiddenFileInputInfo = {
  selector: string
  accept: string
  name: string
  id: string
  multiple: boolean
  disabled: boolean
  label: string
}

/**
 * 扫描页面上所有 <input type="file">，将未出现在 snapshot 树中的注入为合成节点。
 * 许多 UI 框架（如 Ant Design）会把 file input 隐藏（display:none），导致 ariaSnapshot 跳过它们。
 */
async function injectHiddenFileInputs(page: Page, tree: SnapshotNode[]): Promise<void> {
  // 如果 tree 中已经包含 file input 节点，说明 ariaSnapshot 已捕获，跳过
  const existingFileInputs = flattenSnapshot(tree).filter(
    (node) => node.tag === "input" && node.props?.type === "file",
  )

  const inputs: HiddenFileInputInfo[] = await page.evaluate(() => {
    /**
     * 为元素生成唯一 CSS selector：从自身向上遍历，遇到有 ID 的祖先即截断。
     * 每一层用 tag:nth-child(n) 保证路径段唯一，最终用 querySelectorAll 验证。
     */
    function uniqueSelector(el: Element): string {
      // 自身有 ID 直接返回
      if (el.id) return `#${CSS.escape(el.id)}`

      const segments: string[] = []
      let current: Element | null = el

      while (current && current !== document.documentElement) {
        if (current.id) {
          // 遇到有 ID 的祖先，用 ID 截断
          segments.unshift(`#${CSS.escape(current.id)}`)
          break
        }

        const tag = current.tagName.toLowerCase()
        const parent: Element | null = current.parentElement
        if (!parent) {
          segments.unshift(tag)
          break
        }

        // 计算在同标签兄弟中的位置
        const siblings = Array.from(parent.children).filter((c: Element) => c.tagName === current!.tagName)
        if (siblings.length === 1) {
          segments.unshift(tag)
        } else {
          const index = siblings.indexOf(current) + 1
          segments.unshift(`${tag}:nth-of-type(${index})`)
        }

        current = parent
      }

      const selector = segments.join(" > ")

      // 验证唯一性；若因 ID 截断后仍不唯一，继续向上补全路径直到 html
      if (document.querySelectorAll(selector).length === 1) return selector

      // 从截断处继续向上构建完整路径
      let ancestor: Element | null = current
      while (ancestor && ancestor !== document.documentElement) {
        const tag = ancestor.tagName.toLowerCase()
        const p: Element | null = ancestor.parentElement
        if (!p) { segments.unshift(tag); break }
        const sibs = Array.from(p.children).filter((c: Element) => c.tagName === ancestor!.tagName)
        segments.unshift(sibs.length === 1 ? tag : `${tag}:nth-of-type(${sibs.indexOf(ancestor) + 1})`)
        ancestor = p
      }
      return segments.join(" > ")
    }

    const results: {
      selector: string
      accept: string
      name: string
      id: string
      multiple: boolean
      disabled: boolean
      label: string
    }[] = []

    const fileInputs = document.querySelectorAll('input[type="file"]')

    for (const input of Array.from(fileInputs) as HTMLInputElement[]) {
      // 查找关联 label 文本
      const labelEl = input.labels?.[0] || input.closest("label")
      const label = labelEl?.textContent?.replace(/\s+/g, " ").trim() || ""

      results.push({
        selector: uniqueSelector(input),
        accept: input.accept || "",
        name: input.name || "",
        id: input.id || "",
        multiple: input.multiple,
        disabled: input.disabled,
        label,
      })
    }
    return results
  })

  if (!inputs.length) return

  // 如果已有的 file input 数量 >= 页面实际数量，说明全部已被捕获
  if (existingFileInputs.length >= inputs.length) return

  // 通过唯一 ID 去重：已在 aria tree 中有 ref 的 file input 不重复注入
  const existingIds = new Set(existingFileInputs.map((n) => n.props?.id).filter(Boolean))

  for (const input of inputs) {
    if (input.id && existingIds.has(input.id)) continue

    const node: SnapshotNode = {
      role: "file-input",
      tag: "input",
      props: {
        type: "file",
        selector: input.selector,
      },
    }
    if (input.label) node.name = input.label
    if (input.accept) node.props!.accept = input.accept
    if (input.name) node.props!.name = input.name
    if (input.id) node.props!.id = input.id
    if (input.multiple) node.props!.multiple = "true"
    if (input.disabled) node.state = { disabled: true }

    tree.push(node)
  }
}

function parseBracketAttributes(line: string): {
  ref?: string;
  box?: { x: number; y: number; width: number; height: number };
  state: NonNullable<SnapshotNode["state"]>;
  props: Record<string, string>;
} {
  const state: NonNullable<SnapshotNode["state"]> = {}
  const props: Record<string, string> = {}
  let ref: string | undefined
  let box: { x: number; y: number; width: number; height: number } | undefined

  for (const attrMatch of line.matchAll(/\[([^\]]+)\]/g)) {
    const attr = attrMatch[1] ?? ""
    const [key, ...rest] = attr.split("=")
    const value = rest.join("=")

    switch (key) {
      case "ref":
        ref = value
        break
      case "box": {
        const [x, y, width, height] = value.split(",").map(Number)
        if ([x, y, width, height].every((part) => Number.isFinite(part))) {
          box = { x: x!, y: y!, width: width!, height: height! }
        }
        break
      }
      case "level":
        state.level = Number(value)
        break
      case "checked":
      case "disabled":
      case "expanded":
      case "pressed":
      case "selected":
        state[key] = value === "" || value === "true"
        break
      default:
        if (key) props[key] = value || "true"
    }
  }

  return { ref, box, state, props }
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
    return unescapeQuoted(trimmed.slice(1, -1))
  }
  return trimmed
}

function unescapeQuoted(value: string): string {
  return value.replace(/\\"/g, "\"").replace(/\\\\/g, "\\")
}

function truncateVisibleText(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 500)
}
