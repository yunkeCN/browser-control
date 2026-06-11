import type { ElementInfo } from "../../schemas/actions/common/index.js"
import { truncate } from "./format.js"

/**
 * 单行渲染 ElementInfo：
 *   `button#submit.primary [role=button] "Sign in"  rect=12,84 200x40  xpath=…`
 */
export function renderElementInfo(el: ElementInfo | undefined, label = "target"): string {
  if (!el) return ""
  const parts: string[] = []
  let head = el.tag
  if (el.id) head += `#${el.id}`
  if (el.className) head += `.${el.className.split(/\s+/).filter(Boolean).slice(0, 2).join(".")}`
  parts.push(head)

  if (el.role) parts.push(`[role=${el.role}]`)
  if (el.name) parts.push(`name="${truncate(el.name, 60)}"`)
  if (el.type) parts.push(`type=${el.type}`)
  if (el.text) parts.push(`text="${truncate(el.text, 60)}"`)
  if (el.rect) {
    const r = el.rect
    parts.push(`rect=${r.x},${r.y} ${r.width}x${r.height}`)
  }
  // xpath 放最后，可能很长
  parts.push(`xpath=${truncate(el.xpath, 120)}`)

  return `- **${label}**: ${parts.join("  ")}`
}

/** 焦点变化：before → after，两侧都缺失就返回空串。 */
export function renderFocusChange(
  before: ElementInfo | undefined,
  after: ElementInfo | undefined,
): string {
  if (!before && !after) return ""
  const fmt = (el: ElementInfo | undefined): string => {
    if (!el) return "_(none)_"
    const head = el.tag + (el.id ? `#${el.id}` : "")
    const name = el.name ?? el.text
    return name ? `${head} "${truncate(name, 40)}"` : head
  }
  return `- **focus**: ${fmt(before)} → ${fmt(after)}`
}
