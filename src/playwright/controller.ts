import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"

import type { BrowserContext, ConsoleMessage, Locator, Page } from "playwright"

import type { ElementInfo, TabInfo } from "../schemas/actions/common"
import type {  PlaywrightController } from "../schemas/controller"
import type * as ClickType from "../schemas/actions/click"
import type * as CookiesType from "../schemas/actions/cookies"
import type * as DialogType from "../schemas/actions/dialog"
import type * as DownloadType from "../schemas/actions/download"
import type * as DragType from "../schemas/actions/drag"
import type * as EvaluateType from "../schemas/actions/evaluate"
import type * as FormType from "../schemas/actions/form"
import type * as HoverType from "../schemas/actions/hover"
import type * as NavigateType from "../schemas/actions/navigate"
import type * as NetworkType from "../schemas/actions/network"
import type * as PressType from "../schemas/actions/press"
import type * as RunCodeUnsafeType from "../schemas/actions/run_code_unsafe"
import type * as ScrollType from "../schemas/actions/scroll"
import type * as ScreenshotType from "../schemas/actions/screenshot"
import type * as SessionType from "../schemas/actions/session"
import type * as SnapshotType from "../schemas/actions/snapshot"
import type * as TabsType from "../schemas/actions/tabs"
import type * as TypeType from "../schemas/actions/type"
import type * as WaitType from "../schemas/actions/wait"
import { controllerError, toControllerError } from "../schemas/errors"
import {
  escapeRegExp,
  getActiveElementInfo,
  getElementInfo,
  getElementInfoAtPoint,
  resolveLocator,
} from "./locator"
import { observeAction } from "./observer"
import { captureSnapshot } from "./snapshot"
import { type BrowserSession, SessionManager } from "./session"
import {
  normalizeSessionName,
  parseTabId,
  validateClick,
  validateClickTextByXy,
  validateCloseSession,
  validateCreateSession,
  validateDownload,
  validateDrag,
  validateEvaluate,
  validateFillForm,
  validateGetCookies,
  validateGetText,
  validateHandleDialog,
  validateHover,
  validateNavigate,
  validateNavigateBack,
  validateNetworkDetail,
  validateNetworkList,
  validatePress,
  validateRunCodeUnsafe,
  validateScreenshot,
  validateScroll,
  validateSnapshot,
  validateTabs,
  validateType,
  validateUploadFile,
  validateWaitFor,
} from "./validation"


function domToMarkdown(root: Element): string {
  const SKIP_TAGS = new Set(["script", "style", "noscript", "template", "svg", "canvas", "head", "meta", "link", "object", "embed", "iframe"])
  const BLOCK_TAGS = new Set(["address", "article", "aside", "details", "dialog", "div", "dl", "dd", "dt", "fieldset", "figure", "figcaption", "footer", "form", "header", "main", "nav", "section", "summary", "tr"])

  function normalizeInline(value: string): string {
    return (value || "").replace(/\s+/g, " ")
  }

  function isHidden(el: Element): boolean {
    const tag = el.tagName?.toLowerCase?.() || ""
    if (SKIP_TAGS.has(tag)) return true
    if ((el as HTMLElement).hidden || el.getAttribute("hidden") !== null || el.getAttribute("aria-hidden") === "true") return true
    let style: CSSStyleDeclaration | null = null
    try { style = window.getComputedStyle(el) } catch { return false }
    if (!style) return false
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return true
    return false
  }

  function renderChildren(el: Element, ctx: { listDepth: number }): string {
    let out = ""
    for (const child of Array.from(el.childNodes)) out += render(child, ctx)
    return out
  }

  function renderList(listEl: Element, ordered: boolean, ctx: { listDepth: number }): string {
    const items: string[] = []
    let index = 0
    const indent = "  ".repeat(ctx.listDepth)
    for (const li of Array.from(listEl.children)) {
      if (li.tagName.toLowerCase() !== "li" || isHidden(li)) continue
      index += 1
      const marker = ordered ? `${index}. ` : "- "
      const inner = renderChildren(li, { listDepth: ctx.listDepth + 1 }).replace(/\n{3,}/g, "\n\n").trim()
      if (!inner) continue
      const lines = inner.split("\n")
      const first = `${indent}${marker}${lines[0]}`
      const rest = lines.slice(1).map((l: string) => (l ? `${indent}  ${l}` : l)).join("\n")
      items.push(rest ? `${first}\n${rest}` : first)
    }
    return items.length ? `\n\n${items.join("\n")}\n\n` : ""
  }

  function renderTable(tableEl: Element, ctx: { listDepth: number }): string {
    const rows: string[][] = []
    for (const tr of Array.from(tableEl.querySelectorAll("tr"))) {
      if (isHidden(tr)) continue
      const cells: string[] = []
      for (const cell of Array.from(tr.children)) {
        const ct = cell.tagName.toLowerCase()
        if (ct !== "td" && ct !== "th") continue
        const value = isHidden(cell) ? "" : normalizeInline(renderChildren(cell, ctx)).trim().replace(/\|/g, "\\|")
        cells.push(value)
      }
      if (cells.length) rows.push(cells)
    }
    if (!rows.length) return ""
    const colCount = Math.max(...rows.map((r) => r.length))
    const pad = (r: string[]) => { const c = r.slice(); while (c.length < colCount) c.push(""); return c }
    const header = pad(rows[0]!)
    const lines = [`| ${header.join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`]
    for (const r of rows.slice(1)) lines.push(`| ${pad(r).join(" | ")} |`)
    return `\n\n${lines.join("\n")}\n\n`
  }

  function render(node: Node, ctx: { listDepth: number }): string {
    if (node.nodeType === Node.TEXT_NODE) return normalizeInline(node.nodeValue || "")
    if (node.nodeType !== Node.ELEMENT_NODE) return ""
    const el = node as Element
    if (isHidden(el)) return ""
    const tag = el.tagName.toLowerCase()

    switch (tag) {
      case "br": return "\n"
      case "hr": return "\n\n---\n\n"
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
        const text = normalizeInline(renderChildren(el, ctx)).trim()
        return text ? `\n\n${"#".repeat(Number(tag[1]))} ${text}\n\n` : ""
      }
      case "p": {
        const text = renderChildren(el, ctx).trim()
        return text ? `\n\n${text}\n\n` : ""
      }
      case "blockquote": {
        const inner = renderChildren(el, ctx).replace(/\n{3,}/g, "\n\n").trim()
        if (!inner) return ""
        const quoted = inner.split("\n").map((l: string) => (l ? `> ${l}` : ">")).join("\n")
        return `\n\n${quoted}\n\n`
      }
      case "pre": {
        const code = (el.textContent || "").replace(/\n+$/, "")
        return code.trim() ? `\n\n\`\`\`\n${code}\n\`\`\`\n\n` : ""
      }
      case "code": {
        if ((el as any).closest?.("pre")) return renderChildren(el, ctx)
        const text = normalizeInline(el.textContent || "").trim()
        return text ? "`" + text + "`" : ""
      }
      case "a": {
        const inner = normalizeInline(renderChildren(el, ctx)).trim()
        const raw = el.getAttribute("href") || ""
        const href = (el as HTMLAnchorElement).href || ""
        const bad = !raw || raw.startsWith("#") || raw.toLowerCase().startsWith("javascript:")
        return inner && href && !bad ? `[${inner}](${href})` : inner
      }
      case "img": {
        const alt = normalizeInline(el.getAttribute("alt") || "").trim()
        const src = (el as HTMLImageElement).src || ""
        return alt && src ? `![${alt}](${src})` : ""
      }
      case "ul": return renderList(el, false, ctx)
      case "ol": return renderList(el, true, ctx)
      case "table": return renderTable(el, ctx)
      case "input": case "textarea": case "select": case "option": return ""
      default: {
        const inner = renderChildren(el, ctx)
        if (BLOCK_TAGS.has(tag)) {
          const text = inner.trim()
          return text ? `\n\n${text}\n\n` : ""
        }
        return inner
      }
    }
  }

  const raw = renderChildren(root, { listDepth: 0 })
  return raw.replace(/[ \t]+(\n)/g, "$1").replace(/\n{3,}/g, "\n\n").trim()
}

export class PlaywrightBrowserController implements PlaywrightController {
  private sessions: SessionManager
  private snapshotSeq = 1
  private downloadSeq = 1

  constructor(context: BrowserContext) {
    this.sessions = new SessionManager(context)
  }

  async dispose(): Promise<void> {
    await this.sessions.closeAll()
  }

  async create_session(args: SessionType.CreateSessionArgs): Promise<SessionType.CreateSessionResult> {
    return this.run("create_session", async () => {
      const { name } = validateCreateSession(args)
      const { created } = await this.sessions.createSession(name)
      return { created }
    })
  }

  async close_session(args: SessionType.CloseSessionArgs): Promise<SessionType.CloseSessionResult> {
    return this.run("close_session", async () => {
      const validated = validateCloseSession(args)
      return await this.sessions.closeSession(validated.name)
    })
  }

  async navigate(args: NavigateType.NavigateArgs): Promise<NavigateType.NavigateResult> {
    return this.run("navigate", async () => {
      const { url, newTab, timeoutMs } = validateNavigate(args)

      const session = await this.sessions.ensureSession()
      const page = newTab ? await this.sessions.newPage(session) : await this.sessions.ensurePage(session)
      const beforeUrl = page.url()
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs ?? 30000 })
      await page.waitForLoadState("load", { timeout: 5000 }).catch(() => undefined)

      const tabId = this.tabIdOrThrow(session, page, "navigate")
      const snapshot = await captureSnapshot(page, this.nextSnapshotId(), {})
      return {
        tabId,
        url: page.url(),
        title: await page.title().catch(() => ""),
        navigationComplete: true,
        session: session.name,
        warnings: beforeUrl !== page.url() && url !== page.url() ? [`URL redirected from ${url} to ${page.url()}`] : [],
        snapshot: snapshot.tree,
      }
    })
  }

  async navigate_back(args: NavigateType.NavigateBackArgs): Promise<NavigateType.NavigateBackResult> {
    return this.run("navigate_back", async () => {
      const { tabId } = validateNavigateBack(args)
      const session = await this.sessions.ensureSession()
      const page = await this.sessions.ensurePage(session, tabId)
      await page.goBack({ waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => undefined)
      await page.waitForLoadState("load", { timeout: 5000 }).catch(() => undefined)

      const snapshot = await captureSnapshot(page, this.nextSnapshotId(), {})
      return {
        url: page.url(),
        title: await page.title().catch(() => ""),
        navigationComplete: true,
        session: session.name,
        warnings: [],
        snapshot: snapshot.tree,
      }
    })
  }

  async tabs(args: TabsType.TabsArgs): Promise<TabsType.TabsResult> {
    return this.run("tabs", async () => {
      const validated = validateTabs(args)

      const session = await this.sessions.ensureSession()
      if (validated.action === "list") {
        return { session: session.name, tabs: this.filterTabs(await this.sessions.listTabs(session), validated.match) }
      }

      if (validated.action === "close") {
        const tabIds = await this.resolveTabIds(session, validated.tabId, validated.match, "tabs", false)
        if (tabIds.length === 0) {
          await this.sessions.closePage(session)
          return { session: session.name, closed: 1 }
        }
        for (const tabId of tabIds) await this.sessions.closePage(session, tabId)
        return { session: session.name, closed: tabIds.length }
      }

      const [tabId] = await this.resolveTabIds(session, validated.tabId, validated.match, "tabs", true)
      const page = await this.sessions.selectPage(session, tabId!)
      return { session: session.name, tab: await this.sessions.tabInfo(session, tabId!, page) }
    })
  }

  async snapshot(args: SnapshotType.SnapshotArgs): Promise<SnapshotType.SnapshotResult> {
    return this.run("snapshot", async () => {
      const { tabId, filter } = validateSnapshot(args)
      const session = await this.sessions.ensureSession()
      const page = await this.sessions.ensurePage(session, tabId)
      const snapshot = await captureSnapshot(page, this.nextSnapshotId(), filter)
      return {
        snapshotId: snapshot.snapshotId,
        filtered: snapshot.filtered,
        frames: snapshot.frames,
        texts: snapshot.texts,
        tree: snapshot.tree,
      }
    })
  }

  async get_text(args: SnapshotType.GetTextArgs): Promise<SnapshotType.GetTextResult> {
    return this.run("get_text", async () => {
      const validated = validateGetText(args)
      const { page } = await this.activePage()
      const resolved = await resolveLocator(page, validated, "get_text", false)

      const target = resolved ? resolved.locator : page.locator("body")
      const text: string = await target.evaluate(domToMarkdown).catch(() => "")

      return {
        text,
        url: page.url() || null,
        title: await page.title().catch(() => ""),
      }
    })
  }

  async network_list(args: NetworkType.NetworkListArgs): Promise<NetworkType.NetworkListResult> {
    return this.run("network_list", async () => {
      const validated = validateNetworkList(args)
      const session = await this.sessions.ensureSession()
      return await session.network.list(validated)
    })
  }

  async network_detail(args: NetworkType.NetworkDetailArgs): Promise<NetworkType.NetworkDetailResult> {
    return this.run("network_detail", async () => {
      const { requestId } = validateNetworkDetail(args)
      const session = await this.sessions.ensureSession()
      return await session.network.detail(requestId)
    })
  }

  async click(args: ClickType.ClickArgs): Promise<ClickType.ClickResult> {
    return this.run("click", async () => {
      const validated = validateClick(args)

      const { session, page } = await this.activePage()
      const resolved = await resolveLocator(page, validated, "click")
      // scrollIntoViewIfNeeded 放在 observe 外部执行，避免滚动触发的 DOM 变化
      //（如懒加载、无限滚动）污染 click 动作本身的 domDiff 观察结果
      if (validated.scrollToViewFirst) await resolved!.locator.scrollIntoViewIfNeeded()

      const target = await getElementInfo(resolved!.locator)
      const focusBefore = await getActiveElementInfo(page)
      const observed = await this.observe(session, page, validated.obsSeconds, async () => {
        await resolved!.locator.click({
          button: validated.button as "left" | "right" | "middle" | undefined,
          clickCount: validated.clickCount,
          force: validated.force,
          modifiers: validated.modifiers as ("Alt" | "Control" | "Meta" | "Shift")[] | undefined,
        })
      })
      const focusAfter = await getActiveElementInfo(page)

      return {
        clicked: true,
        target,
        focusBefore,
        focusAfter,
        Observation: this.applyInterceptFilter(observed.observation, validated.interceptRequests),
      }
    })
  }

  async click_text_by_xy(args: ClickType.ClickTextByXyArgs): Promise<ClickType.ClickResult> {
    return this.run("click_text_by_xy", async () => {
      const validated = validateClickTextByXy(args)

      const { session, page } = await this.activePage()
      const focusBefore = await getActiveElementInfo(page)
      let target: ElementInfo | undefined

      const observed = await this.observe(session, page, validated.obsSeconds, async () => {
        // 1. 获取坐标处的 DOM 元素
        const handle = await page.evaluateHandle(
          ({ x, y }) => document.elementFromPoint(x, y),
          { x: validated.x, y: validated.y },
        )
        const element = handle.asElement()
        if (!element) {
          await handle.dispose()
          throw controllerError("TARGET_NOT_FOUND", "click_text_by_xy",
            `坐标 (${validated.x}, ${validated.y}) 处未找到元素`,
          )
        }

        try {
          // 2. 校验元素文本是否匹配（大小写不敏感、子串匹配）
          const elementTag = await element.evaluate((el) => el.tagName.toLowerCase())
          const elementText = await element.evaluate(
            (el) => (el.textContent || "").replace(/\s+/g, " ").trim(),
          )
          if (!elementText.toLowerCase().includes(validated.text.toLowerCase())) {
            throw controllerError("TEXT_MISMATCH", "click_text_by_xy",
              `坐标 (${validated.x}, ${validated.y}) 处 <${elementTag}> 的文本不匹配：期望包含 "${validated.text}"，实际为 "${elementText.slice(0, 100)}"`,
              { field: "text" },
            )
          }

          // 3. 可选：按 ARIA 角色过滤
          if (validated.roles && validated.roles.length > 0) {
            const elementRole = await element.evaluate((el) => el.getAttribute("role") || el.tagName.toLowerCase())
            if (!validated.roles.includes(elementRole)) {
              throw controllerError("TEXT_MISMATCH", "click_text_by_xy",
                `坐标 (${validated.x}, ${validated.y}) 处 <${elementTag}> 的角色不匹配：期望 [${validated.roles.join(", ")}]，实际 "${elementRole}"，其文本为 "${elementText.slice(0, 100)}"`,
                { field: "roles" },
              )
            }
          }

          // 4. 获取结果用的 ElementInfo
          target = await getElementInfoAtPoint(page, validated.x, validated.y)

          // 5. 通过 ElementHandle 点击，尊重 force / clickCount / modifiers 等参数
          await element.click({
            button: validated.button as "left" | "right" | "middle" | undefined,
            clickCount: validated.clickCount,
            force: validated.force,
            modifiers: validated.modifiers as ("Alt" | "Control" | "Meta" | "Shift")[] | undefined,
          })
        } finally {
          await element.dispose()
        }
      })
      const focusAfter = await getActiveElementInfo(page)

      return {
        clicked: true,
        target,
        focusBefore,
        focusAfter,
        Observation: this.applyInterceptFilter(observed.observation, validated.interceptRequests),
      }
    })
  }

  async scroll(args: ScrollType.ScrollArgs): Promise<ScrollType.ScrollResult> {
    return this.run("scroll", async () => {
      const validated = validateScroll(args)
      const { session, page } = await this.activePage()
      const deltaX = args.deltaX ?? 0
      const deltaY = args.deltaY ?? 0

      // 零位移滚动为无操作，跳过 observe 避免不必要的快照与 diff 计算
      if (deltaX === 0 && deltaY === 0) {
        return { scrolled: false, scrollX: 0, scrollY: 0 }
      }

      // 若指定了鼠标位置目标，提前解析 locator，用于后续读取目标元素的滚动位置
      let scrollTarget: Awaited<ReturnType<typeof resolveLocator>> | undefined
      if (args.mousePosition && "in_target" in args.mousePosition) {
        scrollTarget = await resolveLocator(page, { target: args.mousePosition.in_target }, "scroll")
      }

      const observed = await this.observe(session, page, args.obsSeconds, async () => {
        if (scrollTarget) {
          const box = await scrollTarget.locator.boundingBox()
          if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        } else if (args.mousePosition && "pointX" in args.mousePosition) {
          await page.mouse.move(args.mousePosition.pointX, args.mousePosition.pointY)
        }
        await page.mouse.wheel(deltaX, deltaY)
      })

      // 优先读取目标元素的 scrollTop/scrollLeft，fallback 到 window.scrollX/Y
      const scrollState = await this.readScrollState(page, scrollTarget?.locator)
      return {
        scrolled: true,
        scrollX: scrollState.x,
        scrollY: scrollState.y,
        Observation: observed.observation,
      }
    })
  }

  async download(args: DownloadType.DownloadArgs): Promise<DownloadType.DownloadResult> {
    return this.run("download", async () => {
      const { url, filename } = validateDownload(args)

      const { session, page } = await this.activePage()
      await mkdir(this.sessions.downloadsPath, { recursive: true })
      const downloadId = this.downloadSeq++
      const suggestedName = filename || path.basename(new URL(url).pathname) || `download-${downloadId}`

      const download = await this.triggerPageDownload(page, url, suggestedName)
      if (download) {
        const fileName = filename || download.suggestedFilename()
        const filePath = path.join(this.sessions.downloadsPath, fileName)
        await download.saveAs(filePath)
        const fileStat = await stat(filePath).catch(() => undefined)
        const failure = await download.failure()
        return {
          id: downloadId,
          state: failure ? "interrupted" : "complete",
          path: filePath,
          fileName,
          url: download.url(),
          mimeType: null,
          sizeBytes: fileStat?.size ?? null,
        }
      }

      const response = await session.context.request.get(url)
      const body = await response.body()
      const filePath = path.join(this.sessions.downloadsPath, suggestedName)
      await writeFile(filePath, body)
      return {
        id: downloadId,
        state: response.ok() ? "complete" : "interrupted",
        path: filePath,
        fileName: suggestedName,
        url,
        mimeType: response.headers()["content-type"]?.split(";")[0]?.trim() ?? null,
        sizeBytes: body.length,
      }
    })
  }

  async drag(args: DragType.DragArgs): Promise<DragType.DragResult> {
    return this.run("drag", async () => {
      const validated = validateDrag(args)
      const { session, page } = await this.activePage()
      let target: Awaited<ReturnType<typeof getElementInfo>> | undefined

      const observed = await this.observe(session, page, undefined, async () => {
        if ("startTarget" in validated && "endTarget" in validated) {
          const start = await resolveLocator(page, { target: validated.startTarget }, "drag")
          const end = await resolveLocator(page, { target: validated.endTarget }, "drag")
          target = await getElementInfo(start!.locator)
          await start!.locator.dragTo(end!.locator)
          return
        }

        if ("startTarget" in validated) {
          // hybrid: startTarget + endX/endY
          const start = await resolveLocator(page, { target: validated.startTarget }, "drag")
          target = await getElementInfo(start!.locator)
          const box = await start!.locator.boundingBox()
          if (!box) throw controllerError("TARGET_NOT_FOUND", "drag", "无法获取起始元素的位置", { field: "startTarget" })
          const cx = box.x + box.width / 2
          const cy = box.y + box.height / 2
          await page.mouse.move(cx, cy)
          await page.mouse.down()
          await page.mouse.move(validated.endX, validated.endY)
          await page.mouse.up()
          return
        }

        await page.mouse.move(validated.startX, validated.startY)
        await page.mouse.down()
        await page.mouse.move(validated.endX, validated.endY)
        await page.mouse.up()
      })

      return {
        dragged: true,
        target,
        Observation: observed.observation,
      }
    })
  }

  async fill_form(args: FormType.FillFormArgs): Promise<FormType.FillFormResult> {
    return this.run("fill_form", async () => {
      const { fields } = validateFillForm(args)

      const { session, page } = await this.activePage()
      const filled: FormType.FillFormResult["filled"] = []
      const failed: FormType.FillFormResult["failed"] = []
      const observed = await this.observe(session, page, undefined, async () => {
        for (const field of fields as FormType.FillFormArgs["fields"]) {
          try {
            const locator = await this.locatorForFormField(page, field)
            await this.fillOneField(locator, field)
            filled.push({ name: field.name, value: field.value })
          } catch (error) {
            failed.push({ name: field.name, reason: error instanceof Error ? error.message : String(error) })
          }
        }
      })

      return {
        filled,
        failed,
        Observation: observed.observation,
      }
    })
  }

  async upload_file(args: FormType.UploadFileArgs): Promise<FormType.UploadFileResult> {
    return this.run("upload_file", async () => {
      const validated = await validateUploadFile(args)

      const { page } = await this.activePage()
      const resolved = await resolveLocator(page, { target: validated.inputTarget, element: validated.inputElement }, "upload_file")
      await resolved!.locator.setInputFiles(validated.paths)
      return { filled: true }
    })
  }

  async handle_dialog(args: DialogType.HandleDialogArgs): Promise<DialogType.HandleDialogResult> {
    return this.run("handle_dialog", async () => {
      const { accept, promptText } = validateHandleDialog(args)
      const session = await this.sessions.ensureSession()
      const dialog = session.pendingDialog
      if (!dialog) throw controllerError("DIALOG_NOT_FOUND", "handle_dialog", "当前没有待处理 dialog")

      const beforeNetworkIndex = session.network.size()
      if (accept) await dialog.accept(promptText)
      else await dialog.dismiss()
      session.pendingDialog = undefined

      return {
        networks: session.network.recordsSince(beforeNetworkIndex)
          .map((record) => ({ id: record.id, url: record.url, responded: record.status !== "pending" })),
      }
    })
  }

  async hover(args: HoverType.HoverArgs): Promise<HoverType.HoverResult> {
    return this.run("hover", async () => {
      const validated = validateHover(args)
      const { session, page } = await this.activePage()
      const resolved = await resolveLocator(page, validated, "hover")
      const observed = await this.observe(session, page, undefined, async () => {
        await resolved!.locator.hover()
      })
      return { hovered: true, Observation: observed.observation }
    })
  }

  async press(args: PressType.PressArgs): Promise<PressType.PressResult> {
    return this.run("press", async () => {
      const validated = validatePress(args)

      const { session, page } = await this.activePage()
      const resolved = await resolveLocator(page, validated, "press", false)
      const target = resolved ? await getElementInfo(resolved.locator) : undefined
      const focusBefore = await getActiveElementInfo(page)
      const observed = await this.observe(session, page, validated.obsSeconds, async () => {
        if (resolved) await resolved.locator.focus()
        await pressKeyboardWithModifiers(page, validated.key, validated.modifiers)
      })
      const focusAfter = await getActiveElementInfo(page)
      return {
        pressed: true,
        target,
        focusBefore,
        focusAfter,
        Observation: observed.observation,
      }
    })
  }

  async type(args: TypeType.TypeArgs): Promise<TypeType.TypeResult> {
    return this.run("type", async () => {
      const validated = validateType(args)

      const { session, page } = await this.activePage()
      const resolved = await resolveLocator(page, validated, "type")
      const target = await getElementInfo(resolved!.locator)
      const focusBefore = await getActiveElementInfo(page)
      const observed = await this.observe(session, page, validated.obsSeconds, async () => {
        if (validated.slowly) await resolved!.locator.pressSequentially(validated.text)
        else await resolved!.locator.fill(validated.text)
        if (validated.submit) await resolved!.locator.press("Enter")
      })
      const focusAfter = await getActiveElementInfo(page)

      return {
        typed: true,
        target,
        focusBefore,
        focusAfter,
        Observation: observed.observation,
      }
    })
  }

  async evaluate(args: EvaluateType.EvaluateArgs): Promise<EvaluateType.EvaluateResult> {
    return this.run("evaluate", async () => {
      const validated = validateEvaluate(args)

      const { session, page } = await this.activePage()
      const resolved = await resolveLocator(page, validated, "evaluate", false)
      const consoleMessages: string[] = []
      const listener = (message: ConsoleMessage) => {
        consoleMessages.push(`[${message.type()}] ${message.text()}`)
      }
      page.on("console", listener)

      let result: unknown
      try {
        await this.observe(session, page, undefined, async () => {
          if (resolved) {
            result = await resolved.locator.evaluate(async (element, expression) => {
              const value = eval(`(${expression})`)
              return typeof value === "function" ? await value(element) : value
            }, validated.function)
          } else {
            result = await page.evaluate(async (expression) => {
              const value = eval(`(${expression})`)
              return typeof value === "function" ? await value() : value
            }, validated.function)
          }
        })
      } finally {
        page.off("console", listener)
      }

      return {
        result: JSON.stringify(result, null, 2) ?? "undefined",
        consoleMessages,
      }
    })
  }

  async run_code_unsafe(args: RunCodeUnsafeType.RunCodeUnsafeArgs): Promise<RunCodeUnsafeType.RunCodeUnsafeResult> {
    return this.run("run_code_unsafe", async () => {
      const validated = validateRunCodeUnsafe(args)

      // filename 优先于 code
      let source: string
      if (validated.filename) {
        try {
          source = await readFile(validated.filename, "utf8")
        } catch (error) {
          throw controllerError("INVALID_ARGUMENT", "run_code_unsafe", `无法读取脚本文件: ${validated.filename}`, { field: "filename", cause: error })
        }
      } else {
        source = validated.code as string
      }

      const trimmed = source.trim().replace(/;+\s*$/, "")
      let fn: unknown
      try {
        // 注意：这是显式的 RCE 入口（schema 上已标注 unsafe）。
        // eslint-disable-next-line no-eval
        fn = eval(`(${trimmed})`)
      } catch (error) {
        throw controllerError("INVALID_ARGUMENT", "run_code_unsafe", "无法解析脚本：必须是一个 `(page) => {...}` 形式的函数字面量", { field: validated.filename ? "filename" : "code", cause: error })
      }
      if (typeof fn !== "function") {
        throw controllerError("INVALID_ARGUMENT", "run_code_unsafe", "脚本必须求值为函数 (page) => any", { field: validated.filename ? "filename" : "code" })
      }

      const { session, page } = await this.activePage()
      const consoleMessages: string[] = []
      const listener = (message: ConsoleMessage) => {
        consoleMessages.push(`[${message.type()}] ${message.text()}`)
      }
      page.on("console", listener)

      let result: unknown
      try {
        await this.observe(session, page, validated.obsSeconds, async () => {
          result = await (fn as (page: Page) => unknown)(page)
        })
      } finally {
        page.off("console", listener)
      }

      return {
        result: JSON.stringify(result, null, 2) ?? "undefined",
        consoleMessages,
      }
    })
  }

  async get_cookies(args: CookiesType.GetCookiesArgs): Promise<CookiesType.GetCookiesResult> {
    return this.run("get_cookies", async () => {
      const { tabId } = validateGetCookies(args)
      const session = await this.sessions.ensureSession()
      const page = await this.sessions.ensurePage(session, tabId)
      const cookies = await page.context().cookies()
      const cookiesStr = cookies.map((c) => `${c.name}=${c.value}`).join("; ") + (cookies.length ? "; " : "")
      let host = ""
      try { host = new URL(page.url()).host } catch { host = "" }
      return { host, cookies: cookiesStr }
    })
  }

  async screenshot(args: ScreenshotType.ScreenshotArgs): Promise<ScreenshotType.ScreenshotResult> {
    return this.run("screenshot", async () => {
      const validated = validateScreenshot(args)
      const { page } = await this.activePage()

      const format = (validated.format ?? "png") as "png" | "jpeg"

      if (validated.fullPage) {
        const buffer = await page.screenshot({ fullPage: true, type: format })
        return { data: buffer.toString("base64"), format, width: 0, height: 0 }
      }

      const options: { type: "png" | "jpeg"; quality?: number; clip?: { x: number; y: number; width: number; height: number } } = { type: format }

      if (validated.quality !== undefined && format === "jpeg") {
        options.quality = validated.quality
      }

      let width = 0
      let height = 0
      if (validated.clip) {
        options.clip = { x: validated.clip.x, y: validated.clip.y, width: validated.clip.width, height: validated.clip.height }
        width = Math.round(validated.clip.width * (validated.clip.scale ?? 1))
        height = Math.round(validated.clip.height * (validated.clip.scale ?? 1))
      } else {
        const viewport = page.viewportSize()
        width = viewport?.width ?? 0
        height = viewport?.height ?? 0
      }

      const buffer = await page.screenshot(options)
      return { data: buffer.toString("base64"), format, width, height }
    })
  }

  async wait_for(args: WaitType.WaitForArgs): Promise<WaitType.WaitForResult> {
    return this.run("wait_for", async () => {
      const validated = validateWaitFor(args)
      const { page } = await this.activePage()
      const timeout = validated.timeoutMs ?? 30000
      const start = Date.now()

      // 1. 等待固定时间
      if (validated.time) {
        const ms = Math.min(validated.time * 1000, timeout)
        await page.waitForTimeout(ms)
      }

      // 2. 等待文本消失
      if (validated.textGone) {
        await page.getByText(validated.textGone).first().waitFor({ state: "hidden", timeout })
      }

      // 3. 等待文本出现
      if (validated.text) {
        await page.getByText(validated.text).first().waitFor({ state: "visible", timeout })
      }

      const elapsed = Date.now() - start
      const parts: string[] = []
      if (validated.time) parts.push(`${validated.time}s`)
      if (validated.textGone) parts.push(`text gone: "${validated.textGone}"`)
      if (validated.text) parts.push(`text: "${validated.text}"`)

      const snapshot = await captureSnapshot(page, this.nextSnapshotId(), {})
      return {
        waited: parts.join(", "),
        elapsed,
        snapshot: snapshot.tree,
      }
    })
  }

  private async activePage(): Promise<{ session: BrowserSession; page: Page }> {
    const session = await this.sessions.ensureSession()
    const page = await this.sessions.ensurePage(session)
    return { session, page }
  }

  private async observe<T>(session: BrowserSession, page: Page, obsSeconds: number | undefined, action: () => Promise<T>) {
    return await observeAction({
      page,
      network: session.network,
      listTabs: () => this.sessions.listTabs(session),
      nextSnapshotId: () => this.nextSnapshotId(),
      obsSeconds,
      action,
    })
  }

  private nextSnapshotId(): string {
    return `snapshot-${this.snapshotSeq++}`
  }

  /**
   * 读取滚动位置：若指定了目标 locator 则读取其 scrollTop/scrollLeft，
   * 否则读取 window.scrollX/Y。目标 locator 可能因 DOM 变化而失效，此时 fallback 到 window。
   */
  private async readScrollState(page: Page, locator?: Locator): Promise<{ x: number; y: number }> {
    if (locator) {
      try {
        return await locator.evaluate((el) => ({
          x: (el as HTMLElement).scrollLeft ?? 0,
          y: (el as HTMLElement).scrollTop ?? 0,
        }))
      } catch {
        // locator 可能已失效，fallback 到 window 滚动位置
      }
    }
    return await page.evaluate(() => {
      const win = globalThis as any
      return { x: win.scrollX as number, y: win.scrollY as number }
    })
  }

  private tabIdOrThrow(session: BrowserSession, page: Page, method: string): number {
    const tabId = this.sessions.tabIdForPage(session, page)
    if (!tabId) throw controllerError("TAB_NOT_FOUND", method, "当前页面没有 tabId")
    return tabId
  }

  private applyInterceptFilter(
    observation: ClickType.ClickResult["Observation"],
    intercept?: ClickType.InterceptRequestsOptions,
  ): ClickType.ClickResult["Observation"] {
    if (!intercept || !observation.networks) return observation

    const startIndex = Math.max(intercept.startIndex ?? 0, 0)
    const maxRequests = intercept.maxRequests && intercept.maxRequests > 0 ? intercept.maxRequests : observation.networks.length
    const filtered = observation.networks
      .filter((item) => !intercept.filter || item.url.includes(intercept.filter))
      .slice(startIndex, startIndex + maxRequests)
    return { ...observation, networks: filtered }
  }

  private async locatorForFormField(page: Page, field: FormType.FillFormArgs["fields"][number]): Promise<Locator> {
    if (field.inputTarget || field.inputElement) {
      return (await resolveLocator(page, { target: field.inputTarget, element: field.inputElement }, "fill_form"))!.locator
    }

    const candidates: Locator[] = [
      page.getByLabel(field.name).first(),
      page.getByPlaceholder(field.name).first(),
      page.getByRole(roleForFieldType(field.type), { name: new RegExp(escapeRegExp(field.name), "i") }).first(),
    ]

    for (const locator of candidates) {
      if (await locator.count()) return locator
    }
    throw controllerError("TARGET_NOT_FOUND", "fill_form", `未找到表单字段: ${field.name}`, { field: "fields" })
  }

  private async fillOneField(locator: Locator, field: FormType.FillFormArgs["fields"][number]): Promise<void> {
    if (field.type === "checkbox" || field.type === "radio") {
      await locator.setChecked(field.value === "true")
      return
    }
    if (field.type === "combobox") {
      await locator.selectOption({ label: field.value })
      return
    }
    if (field.type === "slider") {
      await locator.evaluate((element, value) => {
        const input = element as any
        const valueSetter = Object.getOwnPropertyDescriptor(input, "value")?.set
        const prototypeValueSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set
        if (prototypeValueSetter && valueSetter !== prototypeValueSetter) prototypeValueSetter.call(input, value)
        else input.value = value
        input.dispatchEvent(new Event("input", { bubbles: true }))
        input.dispatchEvent(new Event("change", { bubbles: true }))
      }, field.value)
      return
    }
    await locator.fill(field.value)
  }

  private filterTabs(tabs: TabInfo[], match?: string): TabInfo[] {
    if (!match) return tabs
    return tabs.filter((tab) => tab.title.includes(match) || tab.url.includes(match))
  }

  private async resolveTabIds(
    session: BrowserSession,
    tabId: string | undefined,
    match: string | undefined,
    method: string,
    required: boolean,
  ): Promise<number[]> {
    const parsedTabId = parseTabId(tabId, method, false)
    if (parsedTabId !== undefined) return [parsedTabId]
    if (!match) {
      if (required) throw controllerError("INVALID_ARGUMENT", method, "必须提供 tabId 或 match", { field: "tabId" })
      return []
    }
    const matched = this.filterTabs(await this.sessions.listTabs(session), match)
    if (required && matched.length === 0) {
      throw controllerError("TAB_NOT_FOUND", method, `未找到匹配标签页: ${match}`, { field: "match" })
    }
    return matched.map((tab) => tab.id)
  }

  private async triggerPageDownload(page: Page, url: string, filename: string) {
    const downloadPromise = page.waitForEvent("download", { timeout: 5000 }).catch(() => undefined)
    await page.evaluate(({ href, download }) => {
      const doc = (globalThis as any).document
      const anchor = doc.createElement("a")
      anchor.href = href
      anchor.download = download
      anchor.rel = "noopener"
      doc.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    }, { href: url, download: filename })
    return await downloadPromise
  }

  private async run<T>(method: string, callback: () => Promise<T>): Promise<T> {
    try {
      return await callback()
    } catch (error) {
      throw toControllerError(method, error)
    }
  }
}

export function createPlaywrightBrowserController(context: BrowserContext): PlaywrightBrowserController {
  return new PlaywrightBrowserController(context)
}

async function pressKeyboardWithModifiers(page: Page, key: string, modifiers?: string[]): Promise<void> {
  for (const modifier of modifiers ?? []) await page.keyboard.down(modifier)
  try {
    await page.keyboard.press(key)
  } finally {
    for (const modifier of [...(modifiers ?? [])].reverse()) await page.keyboard.up(modifier)
  }
}

function roleForFieldType(type: FormType.FillFormArgs["fields"][number]["type"]): Parameters<Page["getByRole"]>[0] {
  if (type === "checkbox") return "checkbox"
  if (type === "radio") return "radio"
  if (type === "combobox") return "combobox"
  if (type === "slider") return "slider"
  return "textbox"
}
