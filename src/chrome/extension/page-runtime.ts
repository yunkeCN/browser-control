import type { ClickTextByXyArgs } from "../../schemas/actions/click.js"
import type { EvaluateArgs } from "../../schemas/actions/evaluate.js"
import type { FillFormArgs, UploadFileArgs } from "../../schemas/actions/form.js"

export type PageCommand =
  | { name: "get_text"; args: { target?: string; element?: string } }
  | { name: "click_text_by_xy"; args: ClickTextByXyArgs }
  | { name: "fill_form"; args: FillFormArgs }
  | { name: "mark_upload_target"; args: UploadFileArgs }
  | { name: "clear_upload_marker"; marker: string }
  | { name: "evaluate"; args: EvaluateArgs }

export type PageCommandResponse =
  | { ok: true; value: unknown }
  | { ok: false; error: { code?: string; message: string; field?: string; details?: unknown } }

/**
 * Invoked via CDP Runtime.evaluate — must be entirely self-contained.
 *
 * 注意:snapshot 与 resolve_element 已迁移到 src/chrome/extension/snapshot-cdp.ts
 * 通过 Accessibility.getFullAXTree + DOMSnapshot.captureSnapshot 直接在浏览器侧完成。
 * controller.pageCommand 会先把所有 `@e<backendNodeId>` ref 翻译为 marker 选择器,
 * 所以此处的 resolveElement 只需处理普通 CSS selector。
 */
export function runPageCommand(command: PageCommand): PageCommandResponse {
  type ElementTargetArgs = { target?: string; element?: string }
  type RectInfo = { x: number; y: number; width: number; height: number }
  type ElementInfo = {
    tag: string
    xpath: string
    id?: string
    className?: string
    role?: string
    text?: string
    rect?: RectInfo
    name?: string
    type?: string
  }

  try {
    switch (command.name) {
      case "get_text":
        return ok(getText(command.args))
      case "click_text_by_xy":
        return ok(clickTextByXy(command.args))
      case "fill_form":
        return ok(fillForm(command.args))
      case "mark_upload_target":
        return ok(markUploadTarget(command.args))
      case "clear_upload_marker":
        return ok(clearUploadMarker(command.marker))
      case "evaluate":
        return ok(evaluate(command.args))
      default:
        throw pageError("INVALID_ARGUMENT", "Unknown page command")
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        code: typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : "CONTROLLER_ERROR",
        message: error instanceof Error ? error.message : String(error),
        field: typeof (error as { field?: unknown }).field === "string" ? (error as { field: string }).field : undefined,
        details: typeof (error as { details?: unknown }).details === "undefined" ? undefined : (error as { details: unknown }).details,
      },
    }
  }

  function ok(value: unknown): PageCommandResponse {
    return { ok: true, value }
  }

  // ------------------------------------------------------------------
  // get_text
  // ------------------------------------------------------------------

  function getText(args: ElementTargetArgs) {
    const element = resolveElement(args, "get_text", false) || document.body
    return {
      text: ((element as HTMLElement).innerText || element.textContent || "").trim(),
      url: location.href || null,
      title: document.title || "",
    }
  }

  // ------------------------------------------------------------------
  // click_text_by_xy — page-level event dispatch (text finding is page‑side)
  // ------------------------------------------------------------------

  function clickTextByXy(args: ClickTextByXyArgs) {
    const focusBefore = activeElementInfo()
    let element: Element | null = null

    if (args.x !== undefined || args.y !== undefined) {
      if (typeof args.x !== "number" || typeof args.y !== "number") {
        throw pageError("INVALID_ARGUMENT", "x and y must be provided together", "x")
      }
      element = document.elementFromPoint(args.x, args.y)
      if (!element) throw pageError("TARGET_NOT_FOUND", "No element found at point", "x")
      dispatchPointerClick(element, {
        button: args.button,
        clickCount: args.clickCount,
        force: args.force,
        modifiers: args.modifiers,
      })
    } else {
      if (!args.text?.trim()) throw pageError("INVALID_ARGUMENT", "text is required", "text")
      element = findByText(args.text, args.roles)
      if (!element) throw pageError("TARGET_NOT_FOUND", `Text not found: ${args.text}`, "text")
      dispatchPointerClick(element, args)
    }

    return {
      clicked: true,
      target: elementInfo(element),
      focusBefore,
      focusAfter: activeElementInfo(),
    }
  }

  // ------------------------------------------------------------------
  // fill_form
  // ------------------------------------------------------------------

  function fillForm(args: FillFormArgs) {
    if (!Array.isArray(args.fields) || args.fields.length === 0) {
      throw pageError("INVALID_ARGUMENT", "fields must contain at least one item", "fields")
    }

    const filled: Array<{ name: string; value: string }> = []
    const failed: Array<{ name: string; reason: string }> = []
    for (const field of args.fields) {
      try {
        const element = findFormField(field)
        fillElement(element, field.value, field.type)
        filled.push({ name: field.name, value: field.value })
      } catch (error) {
        failed.push({ name: field.name, reason: error instanceof Error ? error.message : String(error) })
      }
    }
    return { filled, failed }
  }

  // ------------------------------------------------------------------
  // upload marker helpers
  // ------------------------------------------------------------------

  function markUploadTarget(args: UploadFileArgs) {
    const root = resolveElement({ target: args.inputTarget, element: args.inputElement }, "upload_file", true)
    const input = root instanceof HTMLInputElement && root.type === "file"
      ? root
      : root.querySelector('input[type="file"]')
    if (!(input instanceof HTMLInputElement) || input.type !== "file") {
      throw pageError("TARGET_NOT_FOUND", "Target is not a file input", "inputTarget")
    }

    const marker = `bc-upload-${Date.now()}-${Math.random().toString(36).slice(2)}`
    input.setAttribute("data-browser-control-upload-marker", marker)
    return { marker, target: elementInfo(input) }
  }

  function clearUploadMarker(marker: string) {
    const element = document.querySelector(`[data-browser-control-upload-marker="${cssEscape(marker)}"]`)
    element?.removeAttribute("data-browser-control-upload-marker")
    return { cleared: !!element }
  }

  // ------------------------------------------------------------------
  // evaluate
  // ------------------------------------------------------------------

  function evaluate(args: EvaluateArgs) {
    if (!args.function?.trim()) throw pageError("INVALID_ARGUMENT", "function is required", "function")

    const element = resolveElement(args, "evaluate", false)
    const consoleMessages: string[] = []
    const original = {
      log: console.log,
      warn: console.warn,
      error: console.error,
      info: console.info,
      debug: console.debug,
    }

    for (const key of Object.keys(original) as Array<keyof typeof original>) {
      console[key] = (...values: unknown[]) => {
        consoleMessages.push(`[${key}] ${values.map(String).join(" ")}`)
        original[key](...values)
      }
    }

    try {
      const value = (0, eval)(`(${args.function})`)
      const result = typeof value === "function" ? value(element ?? undefined) : value
      const serialized = JSON.stringify(result, null, 2)
      return {
        result: serialized === undefined ? "undefined" : serialized,
        consoleMessages,
      }
    } finally {
      console.log = original.log
      console.warn = original.warn
      console.error = original.error
      console.info = original.info
      console.debug = original.debug
    }
  }

  // ------------------------------------------------------------------
  // Element resolution
  // ------------------------------------------------------------------

  function resolveElement(args: ElementTargetArgs, method: string, required: false): Element | undefined
  function resolveElement(args: ElementTargetArgs, method: string, required?: true): Element
  function resolveElement(args: ElementTargetArgs, method: string, required = true): Element | undefined {
    const target = args.target?.trim()
    const selector = args.element?.trim()
    if (!target && !selector) {
      if (required) throw pageError("INVALID_ARGUMENT", "target or element is required", "target")
      return undefined
    }

    // 注意:`@e<backendNodeId>` ref 已由 controller 在调用前翻译为 marker 选择器,
    // 这里只会收到普通 CSS selector,不再需要处理 in-page ref 池。

    const query = target || selector!
    let element: Element | null = null
    try {
      element = document.querySelector(query)
    } catch (error) {
      throw pageError("INVALID_ARGUMENT", `Invalid selector: ${query}`, target ? "target" : "element", error)
    }
    if (!element) throw pageError("TARGET_NOT_FOUND", `Element not found: ${query}`, target ? "target" : "element")
    return element
  }

  // ------------------------------------------------------------------
  // Role / helpers shared by click_text_by_xy (findByText) and elementInfo
  // ------------------------------------------------------------------

  function roleFor(element: Element): string {
    const explicit = element.getAttribute("role")
    if (explicit) return explicit

    const tag = element.tagName.toLowerCase()
    if (tag === "a" && element.getAttribute("href")) return "link"
    if (tag === "button") return "button"
    if (tag === "textarea") return "textbox"
    if (tag === "select") return "combobox"
    if (tag === "img") return "img"
    if (tag === "li") return "listitem"
    if (tag === "ul" || tag === "ol") return "list"
    if (tag === "table") return "table"
    if (tag === "tr") return "row"
    if (tag === "td" || tag === "th") return "cell"
    if (/^h[1-6]$/.test(tag)) return "heading"
    if (tag === "input") {
      const type = ((element as HTMLInputElement).type || "text").toLowerCase()
      if (type === "checkbox") return "checkbox"
      if (type === "radio") return "radio"
      if (type === "range") return "slider"
      if (type === "button" || type === "submit" || type === "reset") return "button"
      return "textbox"
    }
    return "generic"
  }

  function rectFor(element: Element): RectInfo {
    const rect = element.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  }

  // ------------------------------------------------------------------
  // Element info
  // ------------------------------------------------------------------

  function elementInfo(element: Element | null | undefined): ElementInfo | undefined {
    if (!element) return undefined
    const rect = rectFor(element)
    return {
      tag: element.tagName.toLowerCase(),
      xpath: xpathForElement(element),
      id: element.getAttribute("id") ?? undefined,
      className: element.getAttribute("class") ?? undefined,
      role: element.getAttribute("role") ?? undefined,
      text: truncate(((element as HTMLElement).innerText || element.textContent || "").replace(/\s+/g, " ").trim(), 500),
      rect,
      name: element.getAttribute("name") ?? undefined,
      type: (element as HTMLInputElement).type || undefined,
    }
  }

  /** Compact info for CDP resolve_element responses. */
  function briefElementInfo(element: Element): ElementInfo | undefined {
    const rect = rectFor(element)
    return {
      tag: element.tagName.toLowerCase(),
      xpath: xpathForElement(element),
      id: element.getAttribute("id") ?? undefined,
      className: element.getAttribute("class") ?? undefined,
      role: element.getAttribute("role") ?? undefined,
      text: truncate(((element as HTMLElement).innerText || element.textContent || "").replace(/\s+/g, " ").trim(), 200),
      rect,
      name: element.getAttribute("name") ?? undefined,
      type: (element as HTMLInputElement).type || undefined,
    }
  }

  function activeElementInfo(): ElementInfo | undefined {
    return elementInfo(document.activeElement)
  }

  function xpathForElement(element: Element): string {
    const parts: string[] = []
    let current: Element | null = element
    while (current && current.nodeType === Node.ELEMENT_NODE) {
      const tag = current.tagName.toLowerCase()
      let index = 1
      let sibling = current.previousElementSibling
      while (sibling) {
        if (sibling.tagName.toLowerCase() === tag) index++
        sibling = sibling.previousElementSibling
      }
      parts.unshift(`${tag}[${index}]`)
      current = current.parentElement
    }
    return `/${parts.join("/")}`
  }

  // ------------------------------------------------------------------
  // Mouse / click helpers (used by click_text_by_xy)
  // ------------------------------------------------------------------

  function dispatchPointerClick(element: Element, options: { button?: string; clickCount?: number; modifiers?: string[]; force?: boolean }) {
    const box = rectFor(element)
    if (box.width <= 0 || box.height <= 0) throw pageError("TARGET_NOT_FOUND", "Element has no visible box", "target")

    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const hit = document.elementFromPoint(x, y)
    if (!options.force && hit && hit !== element && !element.contains(hit)) {
      throw pageError("TARGET_NOT_FOUND", "Element is covered at click point", "target", { hit: briefElementInfo(hit) })
    }

    if (element instanceof HTMLElement) element.focus({ preventScroll: true })
    const button = mouseButton(options.button)
    const clickCount = Math.max(1, options.clickCount ?? 1)
    for (const type of ["pointerover", "mouseover", "pointermove", "mousemove", "pointerdown", "mousedown", "pointerup", "mouseup"]) {
      element.dispatchEvent(mouseEvent(type, x, y, { bubbles: true, cancelable: true, button, buttons: type.includes("down") ? 1 : 0 }, options.modifiers))
    }
    for (let index = 0; index < clickCount; index++) {
      element.dispatchEvent(mouseEvent("click", x, y, { bubbles: true, cancelable: true, button, detail: index + 1 }, options.modifiers))
    }
    if (clickCount > 1) {
      element.dispatchEvent(mouseEvent("dblclick", x, y, { bubbles: true, cancelable: true, button, detail: 2 }, options.modifiers))
    }
  }

  function mouseEvent(type: string, x: number, y: number, init: MouseEventInit = {}, modifiers?: string[]): MouseEvent {
    const set = new Set((modifiers ?? []).map((m) => m.toLowerCase()))
    return new MouseEvent(type, {
      clientX: x,
      clientY: y,
      view: window,
      altKey: set.has("alt"),
      ctrlKey: set.has("control") || set.has("ctrl"),
      metaKey: set.has("meta"),
      shiftKey: set.has("shift"),
      ...init,
    })
  }

  function mouseButton(button: string | undefined): number {
    if (button === "middle") return 1
    if (button === "right") return 2
    return 0
  }

  // ------------------------------------------------------------------
  // findByText (used by click_text_by_xy)
  // ------------------------------------------------------------------

  function findByText(text: string, roles: string[] | undefined): Element | null {
    const roleSet = new Set((roles ?? []).map((r) => r.toLowerCase()))
    const needle = text.toLowerCase()
    // Only query semantic elements — no wildcard *
    const candidates = Array.from(document.querySelectorAll(
      "button,a,input,textarea,select,[role],label,h1,h2,h3,h4,h5,h6,li,td,th,summary,option,span,div,p",
    ))
    return candidates.find((element) => {
      if (roleSet.size && !roleSet.has(roleFor(element).toLowerCase())) return false
      return ((element as HTMLElement).innerText || element.textContent || element.getAttribute("aria-label") || "").toLowerCase().includes(needle)
    }) ?? null
  }

  // ------------------------------------------------------------------
  // Form field helpers
  // ------------------------------------------------------------------

  function findFormField(field: FillFormArgs["fields"][number]): Element {
    if (field.inputTarget || field.inputElement) {
      return resolveElement({ target: field.inputTarget, element: field.inputElement }, "fill_form", true)
    }

    const byLabel = Array.from(document.querySelectorAll("label")).find((label) => {
      return (label.textContent || "").trim().toLowerCase() === field.name.toLowerCase()
    })
    const labelFor = byLabel?.getAttribute("for")
    if (labelFor) {
      const element = document.getElementById(labelFor)
      if (element) return element
    }
    const nested = byLabel?.querySelector("input,textarea,select")
    if (nested) return nested

    const escaped = cssEscape(field.name)
    const selector = [
      `[name="${escaped}"]`,
      `[placeholder="${escaped}"]`,
      `[aria-label="${escaped}"]`,
      `input[id="${escaped}"]`,
      `textarea[id="${escaped}"]`,
      `select[id="${escaped}"]`,
    ].join(",")
    const element = document.querySelector(selector)
    if (!element) throw pageError("TARGET_NOT_FOUND", `Form field not found: ${field.name}`, "fields")
    return element
  }

  function fillElement(element: Element, value: string, type: FillFormArgs["fields"][number]["type"]): void {
    if (element instanceof HTMLInputElement && (type === "checkbox" || type === "radio")) {
      element.checked = value === "true"
      element.dispatchEvent(new Event("input", { bubbles: true }))
      element.dispatchEvent(new Event("change", { bubbles: true }))
      return
    }
    if (element instanceof HTMLSelectElement) {
      element.value = value
      element.dispatchEvent(new Event("input", { bubbles: true }))
      element.dispatchEvent(new Event("change", { bubbles: true }))
      return
    }
    setElementValue(element, value)
  }

  function setElementValue(element: Element, value: string): void {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const prototype = Object.getPrototypeOf(element) as HTMLInputElement | HTMLTextAreaElement
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set
      setter?.call(element, value)
      if (!setter) element.value = value
      element.dispatchEvent(new Event("input", { bubbles: true }))
      element.dispatchEvent(new Event("change", { bubbles: true }))
      return
    }
    if (element instanceof HTMLElement && element.isContentEditable) {
      element.textContent = value
      element.dispatchEvent(new Event("input", { bubbles: true }))
      return
    }
    throw pageError("TARGET_NOT_FOUND", "Target is not editable", "target")
  }

  // ------------------------------------------------------------------
  // Misc
  // ------------------------------------------------------------------

  function pageError(code: string, message: string, field?: string, details?: unknown): Error {
    const error = new Error(message) as Error & { code?: string; field?: string; details?: unknown }
    error.code = code
    error.field = field
    error.details = details
    return error
  }

  function truncate(value: string, limit: number): string {
    return value.length > limit ? `${value.slice(0, limit)}...` : value
  }

  function cssEscape(value: string): string {
    const css = (window as unknown as { CSS?: { escape?: (input: string) => string } }).CSS
    if (css?.escape) return css.escape(value)
    return value.replace(/["\\]/g, "\\$&")
  }
}
