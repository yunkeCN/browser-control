import type { BrowserController } from "../../schemas/controller.js"
import type { ClickResult } from "../../schemas/actions/click.js"
import type { FullObservation, TabInfo } from "../../schemas/actions/common/index.js"
import { diffAriaTrees, isAriaTreeStable } from "../../shared/aria-diff.js"

/**
 * 稳定性轮询：连续拍 ARIA snapshot 直到相邻两次相同，
 * 抵御 React 异步 effect / fetch 触发的"snapshot 拍到一半"问题。
 */
const SETTLE_RETRY_INTERVAL_MS = 200
const SETTLE_MAX_RETRIES = 3
import type { DownloadResult } from "../../schemas/actions/download.js"
import type { FillFormResult, UploadFileResult } from "../../schemas/actions/form.js"
import type { SnapshotResult } from "../../schemas/actions/snapshot.js"
import type { ControllerArgs, ControllerResult } from "../protocol.js"
import { type ChromeApi, type ChromeDownloadItem, type ChromeTab, getChromeApi } from "./chrome-api.js"
import { type CdpSession, CdpManager } from "./cdp-transport.js"
import { BrowserControllerError, controllerError, type BrowserControllerErrorCode } from "./errors.js"
import {
  normalizeSessionName,
  parseObsSeconds,
  parseTabId,
  validateClick,
  validateClickTextByXy,
  validateCreateSession,
  validateCloseSession,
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
  validateScreenshot,
  validateScroll,
  validateSnapshot,
  validateTabs,
  validateType,
  validateUploadFile,
  validateWaitFor,
} from "../../schemas/validation.js"
import { cdpClick, cdpDrag, cdpInsertText, cdpMouseMove, cdpPressKey, cdpScroll as cdpScrollInput, cdpTypeChars } from "./input.js"
import { CdpNetworkRecorder } from "./network-recorder.js"
import { type PageCommand, type PageCommandResponse, runPageCommand } from "./page-runtime.js"
import { cdpCaptureSnapshot, cdpGetActiveElement, cdpResolveElement } from "./snapshot-cdp.js"

// ---------------------------------------------------------------------------
// types
// ---------------------------------------------------------------------------

type ExtensionSession = {
  name: string
  tabIds: Set<number>
  activeTabId?: number
  /** Chrome tab group ID for visual grouping in the browser UI */
  groupId?: number
}

const GROUP_COLORS = ["blue", "green", "purple", "red", "orange", "cyan", "pink", "yellow", "grey"] as const
type GroupColor = (typeof GROUP_COLORS)[number]

/** Assign a deterministic color from the pool based on session name hash. */
function groupColorForName(name: string): GroupColor {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0
  return GROUP_COLORS[Math.abs(hash) % GROUP_COLORS.length]!
}

type ObservedAction<T> = {
  result: T
  observation: FullObservation
}

/** Shape returned by the resolve_element page command. */
type ResolveElementResult = {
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

const allowedErrorCodes = new Set<BrowserControllerErrorCode>([
  "INVALID_ARGUMENT",
  "SESSION_NOT_FOUND",
  "TAB_NOT_FOUND",
  "TAB_NOT_DEBUGGABLE",
  "TARGET_NOT_FOUND",
  "STALE_TARGET",
  "NETWORK_NOT_FOUND",
  "DIALOG_NOT_FOUND",
  "CONTROLLER_ERROR",
])

type HostAccessMode = "whitelist" | "blacklist"

type HostAccessConfig = {
  mode: HostAccessMode
  patterns: string[]
}

const DEFAULT_HOST_ACCESS_MODE: HostAccessMode = "whitelist"
const DEFAULT_HOST_ACCESS_PATTERNS = ["*"]
const HOST_ACCESS_MODE_KEY = "hostAccessMode"
const HOST_ACCESS_PATTERNS_KEY = "hostAccessPatterns"

/**
 * chrome.debugger 无法附加到这些协议的 tab。复用已有 active tab 之前必须排除掉，
 * 否则 ensureCdpWithNetwork → debugger.attach 会直接抛 "Cannot access a chrome:// URL"。
 */
const UNDEBUGGABLE_URL = /^(chrome|chrome-untrusted|chrome-extension|chrome-search|devtools|edge|view-source):/i

// ---------------------------------------------------------------------------
// controller
// ---------------------------------------------------------------------------

export class ChromeExtensionBrowserController implements BrowserController {
  private sessions = new Map<string, ExtensionSession>()
  private activeSessionName?: string
  private snapshotSeq = 1
  private downloadSeq = 1
  private network: CdpNetworkRecorder
  private cdp: CdpManager
  private networkEnabled = new Set<number>()
  /** 缓存各 tab 的当前页面 URL，供网络记录器做 host 过滤 */
  private tabPageUrls = new Map<number, string>()

  constructor(private chromeApi: ChromeApi = getChromeApi()) {
    this.cdp = new CdpManager(chromeApi)
    this.network = new CdpNetworkRecorder()
    this.network.setTabUrlResolver((tabId) => this.tabPageUrls.get(tabId))
    this.chromeApi.tabs.onRemoved.addListener(this.onTabRemoved)
    this.chromeApi.tabs.onCreated.addListener(this.onTabCreated)
  }

  dispose(): void {
    this.chromeApi.tabs.onRemoved.removeListener(this.onTabRemoved)
    this.chromeApi.tabs.onCreated.removeListener(this.onTabCreated)
    this.cdp.dispose()
  }

  // ====================================================================
  // session
  // ====================================================================

  async create_session(args: ControllerArgs<"create_session">): Promise<ControllerResult<"create_session">> {
    return await this.run("create_session", async () => {
      const { name } = validateCreateSession(args)

      const sessionName = normalizeSessionName(name)
      const existing = this.sessions.get(name)
      if (existing) {
        this.activeSessionName = name
        return { created: false }
      }

      this.sessions.set(name, { name, tabIds: new Set() })
      this.activeSessionName = name
      return { created: true }
    })
  }

  async close_session(args: ControllerArgs<"close_session">): Promise<ControllerResult<"close_session">> {
    return await this.run("close_session", async () => {
      const validated = validateCloseSession(args)
      const name = normalizeSessionName(validated.name ?? this.activeSessionName)
      const session = this.sessions.get(name)
      if (!session) throw controllerError("SESSION_NOT_FOUND", "close_session", `Session not found: ${name}`, { field: "name" })

      const tabIds = [...session.tabIds]
      // Detach CDP before closing tabs
      for (const tabId of tabIds) {
        await this.cdp.close(tabId).catch(() => undefined)
        this.networkEnabled.delete(tabId)
      }
      if (tabIds.length) await this.chromeApi.tabs.remove(tabIds).catch(() => undefined)
      this.sessions.delete(name)
      if (this.activeSessionName === name) this.activeSessionName = this.sessions.keys().next().value
      for (const tabId of tabIds) this.network.removeTab(tabId)
      return { closed: name, tabCount: tabIds.length }
    })
  }

  // ====================================================================
  // navigation
  // ====================================================================

  async navigate(args: ControllerArgs<"navigate">): Promise<ControllerResult<"navigate">> {
    return await this.run("navigate", async () => {
      const { url, newTab, timeoutMs } = validateNavigate(args)
      await this.assertHostAllowed(url, "navigate")

      const session = await this.ensureSession()
      const tab = newTab
        ? await this.createTrackedTab(session, "about:blank")
        : await this.ensureTab(session, undefined, "navigate")

      const cdpSession = await this.ensureCdpWithNetwork(tab.id!)
      this.trackTab(session, tab.id!)

      const beforeUrl = tab.url ?? ""
      const timeoutMsVal = timeoutMs ?? 30000

      // Navigate via CDP
      await cdpSession.send("Page.enable")
      await cdpSession.send("Page.navigate", { url: url })
      const loaded = await this.waitForPageLoad(cdpSession, timeoutMsVal)

      const latest = loaded.tab ?? await this.chromeApi.tabs.get(tab.id!)
      await this.assertHostAllowed(latest.url, "navigate")
      const snapshot = await this.captureSnapshot(cdpSession, tab.id!, {})
      const warnings: string[] = []
      if (!loaded.complete) warnings.push(`Navigation did not complete within ${timeoutMsVal}ms`)
      if (beforeUrl && latest.url && latest.url !== url && beforeUrl !== latest.url) {
        warnings.push(`URL redirected from ${url} to ${latest.url}`)
      }

      return {
        tabId: tab.id!,
        url: latest.url ?? url,
        title: latest.title ?? "",
        navigationComplete: loaded.complete,
        session: session.name,
        warnings,
        snapshot: snapshot.tree,
      }
    })
  }

  async navigate_back(args: ControllerArgs<"navigate_back">): Promise<ControllerResult<"navigate_back">> {
    return await this.run("navigate_back", async () => {
      const { tabId } = validateNavigateBack(args)
      const session = await this.ensureSession()
      const tab = await this.ensureTab(session, tabId, "navigate_back")

      const cdpSession = await this.ensureCdpWithNetwork(tab.id ?? tabId)
      await cdpSession.send("Page.enable")
      await cdpSession.send("Runtime.evaluate", { expression: "window.history.back()" })
      const loaded = await this.waitForPageLoad(cdpSession, 30000)
      const currentTab = await this.getExistingTab(tabId)
      const snapshot = await this.captureSnapshot(cdpSession, tabId, {})

      return {
        url: currentTab?.url ?? "",
        title: currentTab?.title ?? "",
        navigationComplete: loaded.complete,
        session: session.name,
        warnings: loaded.complete ? [] : [`Navigation did not complete within ${loaded.timeoutMs}ms`],
        snapshot: snapshot.tree,
      }
    })
  }

  // ====================================================================
  // tabs
  // ====================================================================

  async tabs(args: ControllerArgs<"tabs">): Promise<ControllerResult<"tabs">> {
    return await this.run("tabs", async () => {
      const validated = validateTabs(args)

      const session = await this.ensureSession()
      if (validated.action === "list") {
        return { session: session.name, tabs: this.filterTabs(await this.listSessionTabs(session), validated.match) }
      }

      if (validated.action === "close") {
        const tabIds = await this.resolveTabIds(session, validated.tabId, validated.match, false)
        const targets = tabIds.length ? tabIds : session.activeTabId ? [session.activeTabId] : []
        for (const targetTabId of targets) {
          const target = await this.getTabOrThrow(targetTabId, "tabs")
          await this.assertHostAllowed(target.url, "tabs")
        }
        // Detach CDP for closed tabs
        for (const tabId of targets) {
          await this.cdp.close(tabId).catch(() => undefined)
          this.networkEnabled.delete(tabId)
          this.network.removeTab(tabId)
        }
        if (targets.length) await this.chromeApi.tabs.remove(targets).catch(() => undefined)
        for (const tabId of targets) this.untrackTab(tabId)
        return { session: session.name, closed: targets.length }
      }

      const [tabId] = await this.resolveTabIds(session, validated.tabId, validated.match, true)
      const target = await this.getTabOrThrow(tabId!, "tabs")
      await this.assertHostAllowed(target.url, "tabs")
      await this.chromeApi.tabs.update(tabId!, { active: true })
      session.activeTabId = tabId
      return { session: session.name, tab: await this.tabInfo(tabId!) }
    })
  }

  // ====================================================================
  // page state
  // ====================================================================

  async snapshot(args: ControllerArgs<"snapshot">): Promise<ControllerResult<"snapshot">> {
    return await this.run("snapshot", async () => {
      validateSnapshot(args)
      const { tabId, cdpSession } = await this.activeContext("snapshot")
      const result = await this.captureSnapshot(cdpSession, tabId, args)
      const tab = await this.chromeApi.tabs.get(tabId).catch(() => undefined)
      return { ...result, url: tab?.url ?? null }
    })
  }

  async get_text(args: ControllerArgs<"get_text">): Promise<ControllerResult<"get_text">> {
    return await this.run("get_text", async () => {
      validateGetText(args)
      const { cdpSession } = await this.activeContext("get_text")
      return await this.pageCommand<ControllerResult<"get_text">>(cdpSession, { name: "get_text", args }, "get_text")
    })
  }

  async network_list(args: ControllerArgs<"network_list">): Promise<ControllerResult<"network_list">> {
    return await this.run("network_list", async () => {
      const validated = validateNetworkList(args)
      const session = await this.ensureSession()
      return this.network.list(validated, session.tabIds)
    })
  }

  async network_detail(args: ControllerArgs<"network_detail">): Promise<ControllerResult<"network_detail">> {
    return await this.run("network_detail", async () => {
      const { requestId } = validateNetworkDetail(args)

      const detail = this.network.detail(requestId)

      // Attempt to fetch response body via CDP
      try {
        if (detail.tabId !== null) {
          const cdpSession = await this.cdp.session(detail.tabId)
          const { body, base64Encoded } = await this.network.fetchResponseBody(cdpSession, requestId)
          detail.responseBody = base64Encoded ? `[base64:${body.length} bytes]` : body
          detail.responseBodyLength = body.length
          detail.responseBodyError = null
        }
      } catch {
        // Keep cached values
      }

      return detail
    })
  }

  // ====================================================================
  // screenshot
  // ====================================================================

  async get_cookies(args: ControllerArgs<"get_cookies">): Promise<ControllerResult<"get_cookies">> {
    return await this.run("get_cookies", async () => {
      const { tabId } = validateGetCookies(args)
      const session = await this.ensureSession()
      const tab = await this.ensureTab(session, tabId, "get_cookies")
      const cdpSession = await this.ensureCdpWithNetwork(tab.id!)

      const result = await cdpSession.send<{ cookies: Array<{ name: string; value: string }> }>(
        "Network.getCookies",
        tab.url ? { urls: [tab.url] } : {},
      )
      const cookiesStr = (result.cookies || [])
        .map((c) => `${c.name}=${c.value}`)
        .join("; ") + (result.cookies?.length ? "; " : "")
      let host = ""
      try { host = tab.url ? new URL(tab.url).host : "" } catch { host = "" }
      return { host, cookies: cookiesStr }
    })
  }

  async screenshot(args: ControllerArgs<"screenshot">): Promise<ControllerResult<"screenshot">> {
    return await this.run("screenshot", async () => {
      validateScreenshot(args)
      const { cdpSession } = await this.activeContext("screenshot")

      const format = args.format ?? "png"
      const params: Record<string, unknown> = { format }

      if (format === "jpeg" || format === "webp") {
        params.quality = args.quality ?? 80
      }

      if (args.clip) {
        params.clip = {
          x: args.clip.x,
          y: args.clip.y,
          width: args.clip.width,
          height: args.clip.height,
          scale: args.clip.scale ?? 1,
        }
      }

      if (args.fullPage) {
        params.captureBeyondViewport = true
      }

      const result = await cdpSession.send<{ data: string }>("Page.captureScreenshot", params)

      // Resolve dimensions
      let width = 0
      let height = 0
      if (args.clip) {
        width = Math.round(args.clip.width * (args.clip.scale ?? 1))
        height = Math.round(args.clip.height * (args.clip.scale ?? 1))
      } else {
        try {
          const dims = await cdpSession.send<{ result: { value: { w: number; h: number } } }>(
            "Runtime.evaluate",
            { expression: "({w: window.innerWidth, h: window.innerHeight})", returnByValue: true },
          )
          width = dims.result?.value?.w ?? 0
          height = dims.result?.value?.h ?? 0
        } catch {
          // dimensions are best-effort
        }
      }

      return { data: result.data, format, width, height }
    })
  }

  // ====================================================================
  // CDP-based interactions (click, type, press, hover, scroll, drag)
  // ====================================================================

  async click(args: ControllerArgs<"click">): Promise<ControllerResult<"click">> {
    return await this.run("click", async () => {
      const validated = validateClick(args)
      const { session, tabId, cdpSession } = await this.activeContext("click")

      const resolved = await this.resolveElement(cdpSession, validated.target, validated.element, "click")
      if (!resolved.found) throw controllerError("TARGET_NOT_FOUND", "click", resolved.error || "Element not found", { field: "target" })
      if (!validated.force && !resolved.visible) {
        throw controllerError("TARGET_NOT_FOUND", "click", "Element is not visible", { field: "target" })
      }

      const focusBefore = await cdpGetActiveElement(cdpSession)
      const observed = await this.observe(session, cdpSession, tabId, validated.obsSeconds, async () => {
        await cdpClick(cdpSession, resolved.centerX!, resolved.centerY!, {
          button: (validated.button as "left" | "middle" | "right") ?? "left",
          clickCount: validated.clickCount,
          modifiers: validated.modifiers,
        })
        return { clicked: true, target: resolved.info }
      })
      const focusAfter = await cdpGetActiveElement(cdpSession)

      return {
        ...observed.result,
        focusBefore,
        focusAfter,
        Observation: this.applyInterceptFilter(observed.observation, validated.interceptRequests),
      }
    })
  }

  async click_text_by_xy(args: ControllerArgs<"click_text_by_xy">): Promise<ControllerResult<"click_text_by_xy">> {
    return await this.run("click_text_by_xy", async () => {
      const validated = validateClickTextByXy(args)
      const { session, tabId, cdpSession } = await this.activeContext("click_text_by_xy")

      // For point-based clicks, use CDP Input directly
      if (validated.x !== undefined && validated.y !== undefined) {
        const focusBefore = await cdpGetActiveElement(cdpSession)
        const observed = await this.observe(session, cdpSession, tabId, validated.obsSeconds, async () => {
          await cdpClick(cdpSession, validated.x!, validated.y!, {
            button: (validated.button as "left" | "middle" | "right") ?? "left",
            clickCount: validated.clickCount,
            modifiers: validated.modifiers,
          })
          return { clicked: true }
        })
        const focusAfter = await cdpGetActiveElement(cdpSession)
        return {
          ...observed.result,
          focusBefore,
          focusAfter,
          Observation: this.applyInterceptFilter(observed.observation, validated.interceptRequests),
        }
      }

      // Text-based finding: delegate to page-runtime (complex DOM traversal)
      const observedText = await this.observe(session, cdpSession, tabId, validated.obsSeconds, async () => {
        return await this.pageCommand<Omit<ClickResult, "Observation">>(
          cdpSession,
          { name: "click_text_by_xy", args },
          "click_text_by_xy",
        )
      })
      return {
        ...observedText.result,
        Observation: this.applyInterceptFilter(observedText.observation, validated.interceptRequests),
      }
    })
  }

  async scroll(args: ControllerArgs<"scroll">): Promise<ControllerResult<"scroll">> {
    return await this.run("scroll", async () => {
      const validated = validateScroll(args)
      const deltaX = validated.deltaX ?? 0
      const deltaY = validated.deltaY ?? 0
      const { session, tabId, cdpSession } = await this.activeContext("scroll")

      let scrollX: number, scrollY: number

      if (validated.mousePosition && "in_target" in validated.mousePosition) {
        const resolved = await this.resolveElement(cdpSession, validated.mousePosition.in_target, undefined, "scroll")
        if (!resolved.found) throw controllerError("TARGET_NOT_FOUND", "scroll", resolved.error || "Target not found", { field: "mousePosition" })
        scrollX = resolved.centerX!
        scrollY = resolved.centerY!
      } else if (validated.mousePosition && "pointX" in validated.mousePosition) {
        scrollX = validated.mousePosition.pointX
        scrollY = validated.mousePosition.pointY
      } else {
        const dims = await cdpSession.send<{ result: { value: { w: number; h: number } } }>(
          "Runtime.evaluate",
          { expression: "({w: window.innerWidth, h: window.innerHeight})", returnByValue: true },
        )
        scrollX = (dims.result?.value?.w ?? 800) / 2
        scrollY = (dims.result?.value?.h ?? 600) / 2
      }

      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        await cdpScrollInput(cdpSession, scrollX, scrollY, deltaX, deltaY)
        return { scrolled: true, scrollX: deltaX, scrollY: deltaY }
      })

      return { ...observed.result, Observation: observed.observation }
    })
  }

  async drag(args: ControllerArgs<"drag">): Promise<ControllerResult<"drag">> {
    return await this.run("drag", async () => {
      const validated = validateDrag(args)
      const { session, tabId, cdpSession } = await this.activeContext("drag")

      let startX: number, startY: number, endX: number, endY: number

      if ("startTarget" in validated && "endTarget" in validated) {
        const startResolved = await this.resolveElement(cdpSession, validated.startTarget, undefined, "drag")
        const endResolved = await this.resolveElement(cdpSession, validated.endTarget, undefined, "drag")
        if (!startResolved.found) throw controllerError("TARGET_NOT_FOUND", "drag", startResolved.error || "Start target not found", { field: "startTarget" })
        if (!endResolved.found) throw controllerError("TARGET_NOT_FOUND", "drag", endResolved.error || "End target not found", { field: "endTarget" })
        startX = startResolved.centerX!
        startY = startResolved.centerY!
        endX = endResolved.centerX!
        endY = endResolved.centerY!
      } else if ("startTarget" in validated) {
        // hybrid: startTarget + endX/endY
        const startResolved = await this.resolveElement(cdpSession, validated.startTarget, undefined, "drag")
        if (!startResolved.found) throw controllerError("TARGET_NOT_FOUND", "drag", startResolved.error || "Start target not found", { field: "startTarget" })
        startX = startResolved.centerX!
        startY = startResolved.centerY!
        endX = validated.endX
        endY = validated.endY
      } else {
        startX = validated.startX
        startY = validated.startY
        endX = validated.endX
        endY = validated.endY
      }

      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        await cdpDrag(cdpSession, startX, startY, endX, endY)
        return { dragged: true }
      })

      return { ...observed.result, Observation: observed.observation }
    })
  }

  async hover(args: ControllerArgs<"hover">): Promise<ControllerResult<"hover">> {
    return await this.run("hover", async () => {
      const validated = validateHover(args)
      const { session, tabId, cdpSession } = await this.activeContext("hover")

      const resolved = await this.resolveElement(cdpSession, validated.target, validated.element, "hover")
      if (!resolved.found) throw controllerError("TARGET_NOT_FOUND", "hover", resolved.error || "Element not found", { field: "target" })

      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        await cdpMouseMove(cdpSession, resolved.centerX!, resolved.centerY!)
        return { hovered: true }
      })

      return { ...observed.result, Observation: observed.observation }
    })
  }

  async press(args: ControllerArgs<"press">): Promise<ControllerResult<"press">> {
    return await this.run("press", async () => {
      const validated = validatePress(args)

      const { session, tabId, cdpSession } = await this.activeContext("press")

      // If target is specified, focus it first(直接走 CDP,一次调用同时解析 + focus)
      // 注意: focus 会改变 document.activeElement, 所以 focusBefore 必须在 resolve+focus 之前抓
      const focusBefore = await cdpGetActiveElement(cdpSession)
      let targetInfo: ResolveElementResult["info"] | undefined
      if (validated.target || validated.element) {
        const resolved = await cdpResolveElement(
          cdpSession,
          { target: validated.target, element: validated.element, focus: true },
          "press",
        )
        if (!resolved.found) throw controllerError("TARGET_NOT_FOUND", "press", resolved.error || "Element not found", { field: "target" })
        targetInfo = resolved.info
      }

      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        await cdpPressKey(cdpSession, validated.key, { modifiers: validated.modifiers })
        return { pressed: true }
      })
      const focusAfter = await cdpGetActiveElement(cdpSession)

      return {
        ...observed.result,
        target: targetInfo,
        focusBefore,
        focusAfter,
        Observation: observed.observation,
      }
    })
  }

  async type(args: ControllerArgs<"type">): Promise<ControllerResult<"type">> {
    return await this.run("type", async () => {
      const validated = validateType(args)

      const { session, tabId, cdpSession } = await this.activeContext("type")

      // focus 会改变 document.activeElement, focusBefore 必须在 resolve+focus 之前抓
      const focusBefore = await cdpGetActiveElement(cdpSession)

      // Resolve + focus the element(一次 CDP 调用同时完成解析与 focus)
      const resolved = await cdpResolveElement(
        cdpSession,
        { target: validated.target, element: validated.element, focus: true },
        "type",
      )
      if (!resolved.found) throw controllerError("TARGET_NOT_FOUND", "type", resolved.error || "Element not found", { field: "target" })

      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        if (validated.slowly) {
          await cdpTypeChars(cdpSession, validated.text)
        } else {
          await cdpInsertText(cdpSession, validated.text)
        }
        if (validated.submit) {
          await cdpPressKey(cdpSession, "Enter")
        }
        return { typed: true, target: resolved.info }
      })
      const focusAfter = await cdpGetActiveElement(cdpSession)

      return {
        ...observed.result,
        focusBefore,
        focusAfter,
        Observation: observed.observation,
      }
    })
  }

  // ====================================================================
  // page-runtime based interactions
  // ====================================================================

  async fill_form(args: ControllerArgs<"fill_form">): Promise<ControllerResult<"fill_form">> {
    return await this.run("fill_form", async () => {
      validateFillForm(args)
      const { session, tabId, cdpSession } = await this.activeContext("fill_form")
      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        return await this.pageCommand<Omit<FillFormResult, "Observation">>(cdpSession, { name: "fill_form", args }, "fill_form")
      })
      return { ...observed.result, Observation: observed.observation }
    })
  }

  async upload_file(args: ControllerArgs<"upload_file">): Promise<UploadFileResult> {
    return await this.run("upload_file", async () => {
      const validated = await validateUploadFile(args)

      const { tabId, cdpSession } = await this.activeContext("upload_file")

      // 1. Mark the file input element via page-runtime
      const marked = await this.pageCommand<{ marker: string }>(
        cdpSession,
        { name: "mark_upload_target", args: validated },
        "upload_file",
      )

      try {
        // 2. Find the marked input via CDP DOM and set files
        await cdpSession.send("DOM.enable")
        const docResult = await cdpSession.send<{ root: { nodeId: number } }>("DOM.getDocument", { depth: -1, pierce: true })
        const rootNodeId = numberAt(docResult, ["root", "nodeId"])
        if (rootNodeId === undefined) throw controllerError("TARGET_NOT_FOUND", "upload_file", "Could not read document root")

        const selector = `[data-browser-control-upload-marker="${marked.marker.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`
        const queryResult = await cdpSession.send<{ nodeId: number }>("DOM.querySelector", { nodeId: rootNodeId, selector })
        const nodeId = numberAt(queryResult, ["nodeId"])
        if (nodeId === undefined || nodeId === 0) {
          throw controllerError("TARGET_NOT_FOUND", "upload_file", "Marked file input was not found", { field: "inputTarget" })
        }

        await cdpSession.send("DOM.setFileInputFiles", { nodeId, files: validated.paths })
      } finally {
        await this.pageCommand(cdpSession, { name: "clear_upload_marker", marker: marked.marker }, "upload_file").catch(() => undefined)
      }
      return { filled: true }
    })
  }

  async handle_dialog(args: ControllerArgs<"handle_dialog">): Promise<ControllerResult<"handle_dialog">> {
    return await this.run("handle_dialog", async () => {
      const { accept, promptText } = validateHandleDialog(args)
      const { session, tabId, cdpSession } = await this.activeContext("handle_dialog")

      const observed = await this.observe(session, cdpSession, tabId, undefined, async () => {
        try {
          await cdpSession.send("Page.enable")
          await cdpSession.send("Page.handleJavaScriptDialog", {
            accept: accept,
            promptText: promptText,
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (message.toLowerCase().includes("dialog")) {
            throw controllerError("DIALOG_NOT_FOUND", "handle_dialog", "No pending JavaScript dialog is available", { cause: error })
          }
          throw error
        }
        return {}
      })

      return observed.observation
    })
  }

  // ====================================================================
  // download
  // ====================================================================

  async download(args: ControllerArgs<"download">): Promise<ControllerResult<"download">> {
    return await this.run("download", async () => {
      const { url, filename, saveAs } = validateDownload(args)
      if (!this.chromeApi.downloads) throw controllerError("CONTROLLER_ERROR", "download", "chrome.downloads API is unavailable")

      const id = await this.chromeApi.downloads.download({
        url: url,
        filename: filename,
        saveAs: saveAs,
      }) || this.downloadSeq++

      // Wait for download to reach a terminal state
      const item = await this.waitForDownload(id)
      return downloadResult(id, url, item)
    })
  }

  // ====================================================================
  // evaluate
  // ====================================================================

  async evaluate(args: ControllerArgs<"evaluate">): Promise<ControllerResult<"evaluate">> {
    return await this.run("evaluate", async () => {
      validateEvaluate(args)
      const { cdpSession } = await this.activeContext("evaluate")
      return await this.pageCommand<ControllerResult<"evaluate">>(cdpSession, { name: "evaluate", args }, "evaluate")
    })
  }

  // ====================================================================
  // wait
  // ====================================================================

  async wait_for(args: ControllerArgs<"wait_for">): Promise<ControllerResult<"wait_for">> {
    return await this.run("wait_for", async () => {
      const validated = validateWaitFor(args)
      const { tabId, cdpSession } = await this.activeContext("wait_for")
      const timeout = validated.timeoutMs ?? 30000
      const start = Date.now()

      // 1. 等待固定时间
      if (validated.time) {
        await wait(Math.min(validated.time * 1000, timeout))
      }

      // 2. 等待文本消失
      if (validated.textGone) {
        await this.waitForTextCondition(cdpSession, validated.textGone, "gone", timeout)
      }

      // 3. 等待文本出现
      if (validated.text) {
        await this.waitForTextCondition(cdpSession, validated.text, "visible", timeout)
      }

      const elapsed = Date.now() - start
      const parts: string[] = []
      if (validated.time) parts.push(`${validated.time}s`)
      if (validated.textGone) parts.push(`text gone: "${validated.textGone}"`)
      if (validated.text) parts.push(`text: "${validated.text}"`)

      const snapshot = await this.captureSnapshot(cdpSession, tabId, {})
      return {
        waited: parts.join(", "),
        elapsed,
        snapshot: snapshot.tree,
      }
    })
  }

  // ====================================================================
  // private: context helpers
  // ====================================================================

  private async activeContext(method: string): Promise<{ session: ExtensionSession; tabId: number; cdpSession: CdpSession }> {
    const session = await this.ensureSession()
    const tab = await this.ensureTab(session, undefined, method)
    const cdpSession = await this.ensureCdpWithNetwork(tab.id!)
    return { session, tabId: tab.id!, cdpSession }
  }

  private async ensureCdpWithNetwork(tabId: number): Promise<CdpSession> {
    const session = await this.cdp.session(tabId)
    if (!this.networkEnabled.has(tabId)) {
      this.network.attach(session, tabId)
      this.networkEnabled.add(tabId)

      // 缓存初始页面 URL 并监听导航变化，供网络记录器做 host 过滤
      try {
        const tab = await this.chromeApi.tabs.get(tabId)
        if (tab.url) this.tabPageUrls.set(tabId, tab.url)
      } catch { /* best effort */ }
      session.on("Page.frameNavigated", (raw) => {
        const params = raw as { frame?: { parentId?: string; url?: string } } | undefined
        const frame = params?.frame
        if (frame && !frame.parentId && frame.url) {
          this.tabPageUrls.set(tabId, frame.url)
        }
      })
    }
    return session
  }

  private async resolveElement(cdpSession: CdpSession, target?: string, element?: string, method?: string): Promise<ResolveElementResult> {
    return await cdpResolveElement(cdpSession, { target, element }, method ?? "resolve_element")
  }

  /**
   * 通过 CDP 轮询页面文本，等待指定文本出现或消失。
   * @param mode "visible" — 等待文本出现；"gone" — 等待文本消失
   */
  private async waitForTextCondition(
    cdpSession: CdpSession,
    text: string,
    mode: "visible" | "gone",
    timeoutMs: number,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs
    const escapedText = JSON.stringify(text)
    const expression = mode === "visible"
      ? `document.body && document.body.innerText.includes(${escapedText})`
      : `!document.body || !document.body.innerText.includes(${escapedText})`

    while (Date.now() < deadline) {
      try {
        const result = await cdpSession.send<{ result: { value?: boolean } }>(
          "Runtime.evaluate",
          { expression, returnByValue: true },
        )
        if (result.result?.value === true) return
      } catch {
        // 页面可能正在导航，忽略评估错误继续轮询
      }
      await wait(Math.min(250, deadline - Date.now()))
    }

    const desc = mode === "visible" ? `文本 "${text}" 未在 ${timeoutMs}ms 内出现` : `文本 "${text}" 未在 ${timeoutMs}ms 内消失`
    throw controllerError("CONTROLLER_ERROR", "wait_for", desc)
  }

  // ====================================================================
  // private: session / tab management
  // ====================================================================

  private async ensureSession(): Promise<ExtensionSession> {
    if (this.activeSessionName) {
      const active = this.sessions.get(this.activeSessionName)
      if (active) return active
    }

    const session: ExtensionSession = { name: "default", tabIds: new Set() }
    this.sessions.set(session.name, session)
    this.activeSessionName = session.name
    return session
  }

  private async ensureTab(session: ExtensionSession, requestedTabId?: number, method = "tabs"): Promise<ChromeTab> {
    if (requestedTabId !== undefined) {
      const tab = await this.getTabOrThrow(requestedTabId, "tabs")
      await this.assertHostAllowed(tab.url, method)
      this.trackTab(session, requestedTabId)
      return tab
    }

    if (session.activeTabId !== undefined) {
      const active = await this.getExistingTab(session.activeTabId)
      if (active && isDebuggableTab(active)) {
        await this.assertHostAllowed(active.url, method)
        return active
      }
      session.activeTabId = undefined
    }

    for (const tabId of session.tabIds) {
      const tab = await this.getExistingTab(tabId)
      if (tab && isDebuggableTab(tab)) {
        await this.assertHostAllowed(tab.url, method)
        session.activeTabId = tabId
        return tab
      }
      session.tabIds.delete(tabId)
      this.networkEnabled.delete(tabId)
      this.network.removeTab(tabId)
    }

    // 复用浏览器当前 active tab 之前，必须排除 chrome:// / 扩展页 / DevTools 等
    // 不可调试协议，否则 ensureCdpWithNetwork 阶段 debugger.attach 会直接抛错。
    const [current] = await this.chromeApi.tabs.query({ active: true, currentWindow: true })
    if (current?.id !== undefined && isDebuggableTab(current)) {
      await this.assertHostAllowed(current.url, method)
      this.trackTab(session, current.id)
      return current
    }

    return await this.createTrackedTab(session, "about:blank")
  }

  private async getHostAccessConfig(): Promise<HostAccessConfig> {
    const raw = await this.chromeApi.storage.local.get([HOST_ACCESS_MODE_KEY, HOST_ACCESS_PATTERNS_KEY]) as Record<string, unknown>
    const mode = raw[HOST_ACCESS_MODE_KEY] === "whitelist" || raw[HOST_ACCESS_MODE_KEY] === "blacklist"
      ? raw[HOST_ACCESS_MODE_KEY] as HostAccessMode
      : DEFAULT_HOST_ACCESS_MODE
    const patterns = Object.prototype.hasOwnProperty.call(raw, HOST_ACCESS_PATTERNS_KEY)
      ? parseHostPatterns(raw[HOST_ACCESS_PATTERNS_KEY])
      : DEFAULT_HOST_ACCESS_PATTERNS

    return { mode, patterns }
  }

  private async assertHostAllowed(url: string | undefined, method: string): Promise<void> {
    const host = getHostnameFromUrl(url)
    if (!host) return

    const config = await this.getHostAccessConfig()
    const isMatch = config.patterns.some((pattern) => hostMatchesPattern(host, pattern))

    if (config.mode === "whitelist" && (config.patterns.length === 0 || !isMatch)) {
      throw controllerError("INVALID_ARGUMENT", method, `当前主机未通过白名单: ${host}`)
    }
    if (config.mode === "blacklist" && isMatch) {
      throw controllerError("INVALID_ARGUMENT", method, `当前主机在黑名单内: ${host}`)
    }
  }

  private async createTrackedTab(session: ExtensionSession, url: string): Promise<ChromeTab> {
    const tab = await this.chromeApi.tabs.create({ url, active: true })
    if (tab.id === undefined) throw controllerError("TAB_NOT_FOUND", "tabs", "Chrome did not return a tab id")
    this.trackTab(session, tab.id)
    return tab
  }

  private async trackTab(session: ExtensionSession, tabId: number): Promise<void> {
    session.tabIds.add(tabId)
    session.activeTabId = tabId
    // Fire-and-forget is fine here — grouping is cosmetic and will resolve in background
    this.addToSessionGroup(session, tabId)
  }

  private async addToSessionGroup(session: ExtensionSession, tabId: number): Promise<void> {
    try {
      if (session.groupId) {
        // Add the new tab to the existing group
        await chrome.tabs.group({ tabIds: [tabId], groupId: session.groupId })
      } else {
        // Create a new group from this tab
        const groupId = await chrome.tabs.group({ tabIds: [tabId] })
        session.groupId = groupId
        // Use tabGroups.update() — the dedicated API for title/color
        await chrome.tabGroups.update(groupId, {
          title: `🤖 ${session.name}`,
          color: groupColorForName(session.name),
        })
      }
    } catch {
      // Chrome may not support tabGroups (e.g. older versions) — silently degrade
    }
  }

  private untrackTab(tabId: number): void {
    for (const session of this.sessions.values()) {
      session.tabIds.delete(tabId)
      if (!session.tabIds.size) session.groupId = undefined
      if (session.activeTabId === tabId) session.activeTabId = session.tabIds.values().next().value
    }
    // Ungroup from any Chrome tab group
    chrome.tabs.ungroup(tabId).catch(() => undefined)
    this.network.removeTab(tabId)
    this.networkEnabled.delete(tabId)
    this.tabPageUrls.delete(tabId)
  }

  private async listSessionTabs(session: ExtensionSession): Promise<TabInfo[]> {
    await this.ensureTab(session)
    const tabs: TabInfo[] = []
    for (const tabId of [...session.tabIds]) {
      const tab = await this.getExistingTab(tabId)
      if (!tab) {
        this.untrackTab(tabId)
        continue
      }
      tabs.push(toTabInfo(tab, session.activeTabId === tabId))
    }
    return tabs
  }

  private filterTabs(tabs: TabInfo[], match?: string): TabInfo[] {
    if (!match) return tabs
    return tabs.filter((tab) => tab.title.includes(match) || tab.url.includes(match))
  }

  private async resolveTabIds(session: ExtensionSession, tabId: string | undefined, match: string | undefined, required: boolean): Promise<number[]> {
    const parsed = parseTabId(tabId, "tabs", false)
    if (parsed !== undefined) return [parsed]
    if (!match) {
      if (required) throw controllerError("INVALID_ARGUMENT", "tabs", "tabId or match is required", { field: "tabId" })
      return []
    }

    const matched = this.filterTabs(await this.listSessionTabs(session), match).map((tab) => tab.id)
    if (required && matched.length === 0) throw controllerError("TAB_NOT_FOUND", "tabs", `No tab matched: ${match}`, { field: "match" })
    return matched
  }

  private async tabInfo(tabId: number): Promise<TabInfo> {
    const session = await this.ensureSession()
    const tab = await this.getTabOrThrow(tabId, "tabs")
    return toTabInfo(tab, session.activeTabId === tabId)
  }

  private async getExistingTab(tabId: number): Promise<ChromeTab | undefined> {
    return await this.chromeApi.tabs.get(tabId).catch(() => undefined)
  }

  private async getTabOrThrow(tabId: number, method: string): Promise<ChromeTab> {
    const tab = await this.getExistingTab(tabId)
    if (!tab) throw controllerError("TAB_NOT_FOUND", method, `Tab not found: ${tabId}`, { field: "tabId" })
    return tab
  }

  // ====================================================================
  // private: CDP helpers
  // ====================================================================

  private async waitForPageLoad(
    cdpSession: CdpSession,
    timeoutMs: number,
  ): Promise<{ complete: boolean; timeoutMs: number; tab?: ChromeTab }> {
    // Check if already loaded
    try {
      const ready = await cdpSession.send<{ result: { value: string } }>(
        "Runtime.evaluate",
        { expression: "document.readyState", returnByValue: true },
      )
      if (ready.result?.value === "complete") return { complete: true, timeoutMs }
    } catch {
      // proceed with event-based wait
    }

    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        cdpSession.off("Page.loadEventFired", listener)
        resolve({ complete: false, timeoutMs })
      }, timeoutMs)

      const listener = () => {
        clearTimeout(timer)
        cdpSession.off("Page.loadEventFired", listener)
        resolve({ complete: true, timeoutMs })
      }
      cdpSession.on("Page.loadEventFired", listener)
    })
  }

  private async captureSnapshot(cdpSession: CdpSession, tabId: number, args: ControllerArgs<"snapshot">): Promise<SnapshotResult> {
    // tabId 当前未使用 —— CDP 会话已经绑定到具体 tab,保留参数便于未来按 tab 缓存
    void tabId
    return await cdpCaptureSnapshot(cdpSession, this.nextSnapshotId(), args)
  }

  /**
   * 稳定性轮询：连续拍 ARIA snapshot 直到相邻两次 isAriaTreeStable === true。
   * 抵御 React useEffect / 异步 fetch → render 触发的"snapshot 拍到一半"问题。
   * 每轮都会消耗一个 snapshotId,稳定即返回;最多重试 SETTLE_MAX_RETRIES 次后无论是否稳定都返回最新一次。
   */
  private async captureStableAriaSnapshot(
    cdpSession: CdpSession,
    tabId: number,
    args: ControllerArgs<"snapshot">,
  ): Promise<SnapshotResult> {
    let last = await this.captureSnapshot(cdpSession, tabId, args)
    for (let i = 0; i < SETTLE_MAX_RETRIES; i++) {
      await wait(SETTLE_RETRY_INTERVAL_MS)
      const next = await this.captureSnapshot(cdpSession, tabId, args)
      if (isAriaTreeStable(last.tree, next.tree)) return next
      last = next
    }
    return last
  }

  private async pageCommand<T>(cdpSession: CdpSession, command: PageCommand, method: string): Promise<T> {
    // captureSnapshot 已切到 CDP 实现,不再分配 in-page ref。
    // 为了让 page-runtime 内部的 case(get_text / fill_form / evaluate / upload 等)
    // 仍能接收 `@e<backendNodeId>` 形态的 ref,这里在调用前把所有 ref 通过 marker 属性
    // 翻译为 CSS 选择器,调用结束后清理。
    const rewritten = await this.rewriteRefsInCommand(cdpSession, command, method)
    const expression = `(${runPageCommand.toString()})(${JSON.stringify(rewritten.command)})`
    let result: { result: { value?: PageCommandResponse } }
    try {
      result = await cdpSession.send<{ result: { value?: PageCommandResponse } }>(
        "Runtime.evaluate",
        { expression, returnByValue: true },
      )
    } catch (error) {
      throw controllerError("CONTROLLER_ERROR", method, `Runtime.evaluate failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    } finally {
      await rewritten.cleanup().catch(() => undefined)
    }

    const response = result?.result?.value ?? result as unknown as PageCommandResponse
    if (!response) throw controllerError("CONTROLLER_ERROR", method, "Runtime.evaluate returned no result")
    if (!isPageResponseOk(response)) {
      throw controllerError(
        errorCode(response.error.code),
        method,
        response.error.message,
        { field: response.error.field, cause: response.error.details },
      )
    }
    return response.value as T
  }

  /**
   * 扫描 command 内所有形如 `@e<digits>` 的字符串字段:
   *   - 通过 DOM.resolveNode 拿到对应元素的 RemoteObject
   *   - 用 callFunctionOn 给元素打一个临时 marker 属性
   *   - 把原 ref 字符串替换为 `[data-bc-ref-marker="<uid>"]`,page-runtime 端就当成普通 selector
   * 返回重写后的 command 以及一个 cleanup() —— 调用结束后再用 callFunctionOn 移除 marker。
   */
  private async rewriteRefsInCommand(
    cdpSession: CdpSession,
    command: PageCommand,
    method: string,
  ): Promise<{ command: PageCommand; cleanup: () => Promise<void> }> {
    const refs = new Map<string, string>() // ref → marker uid
    collectRefStrings(command, (ref) => { if (!refs.has(ref)) refs.set(ref, "") })
    if (refs.size === 0) {
      return { command, cleanup: async () => undefined }
    }

    const objectIds: string[] = []
    let counter = 0
    for (const ref of refs.keys()) {
      const backendId = Number(ref.slice(2))
      if (!Number.isFinite(backendId)) {
        throw controllerError("INVALID_ARGUMENT", method, `Invalid ref: ${ref}`, { field: "target" })
      }
      let objectId: string
      try {
        const resolved = await cdpSession.send<{ object: { objectId?: string } }>("DOM.resolveNode", { backendNodeId: backendId })
        if (!resolved.object?.objectId) throw new Error("no objectId")
        objectId = resolved.object.objectId
      } catch (error) {
        throw controllerError("STALE_TARGET", method, `ref ${ref} is unavailable; take a fresh snapshot`, { field: "target", cause: error })
      }
      const marker = `bc-ref-${Date.now()}-${counter++}`
      try {
        await cdpSession.send("Runtime.callFunctionOn", {
          objectId,
          functionDeclaration: `function(m) { this.setAttribute("data-bc-ref-marker", m); }`,
          arguments: [{ value: marker }],
          returnByValue: true,
        })
      } catch (error) {
        throw controllerError("CONTROLLER_ERROR", method, `Failed to mark ref ${ref}`, { cause: error })
      }
      refs.set(ref, marker)
      objectIds.push(objectId)
    }

    const rewritten = rewriteRefStrings(command, (ref) => {
      const marker = refs.get(ref)
      return marker ? `[data-bc-ref-marker="${marker}"]` : ref
    }) as PageCommand

    const cleanup = async () => {
      for (const objectId of objectIds) {
        await cdpSession.send("Runtime.callFunctionOn", {
          objectId,
          functionDeclaration: `function() { this.removeAttribute("data-bc-ref-marker"); }`,
          returnByValue: true,
        }).catch(() => undefined)
      }
    }
    return { command: rewritten, cleanup }
  }

  // ====================================================================
  // private: observe
  // ====================================================================

  private async observe<T>(
    session: ExtensionSession,
    cdpSession: CdpSession,
    tabId: number,
    obsSeconds: number | undefined,
    action: () => Promise<T>,
  ): Promise<ObservedAction<T>> {
    // 需要 box 信息用于视觉维度 diff
    const snapshotArgs = { boxes: true } as ControllerArgs<"snapshot">

    const before = await this.captureSnapshot(cdpSession, tabId, snapshotArgs)
    const beforeTab = await this.getExistingTab(tabId)
    const beforeTabs = await this.listSessionTabs(session)
    const beforeNetworkIndex = this.network.size()
    const startedAt = Date.now()

    let result: T
    try {
      result = await action()
    } finally {
      await wait(Math.round(parseObsSeconds(obsSeconds) * 1000))
    }

    const after = await this.captureStableAriaSnapshot(cdpSession, tabId, snapshotArgs)
    const afterTab = await this.getExistingTab(tabId)
    const afterTabs = await this.listSessionTabs(session)

    // ARIA 树 diff（替代原先的 MutationObserver + correlateMutations 链路）
    const domMutations = diffAriaTrees(before.tree, after.tree)

    const observation: FullObservation = {
      beforeSnapshot: before.snapshotId,
      afterSnapshot: after.snapshotId,
      duration: `${Date.now() - startedAt}ms`,
      networks: this.network.recordsSince(beforeNetworkIndex, session.tabIds),
      domDiff: { settle: true, mutations: domMutations },
    }

    const newTab = afterTabs.find((tab) => !beforeTabs.some((bt) => bt.id === tab.id))
    if (newTab) observation.newTab = newTab
    if ((beforeTab?.url ?? "") !== (afterTab?.url ?? "")) observation.newUrl = afterTab?.url ?? ""
    if ((beforeTab?.title ?? "") !== (afterTab?.title ?? "")) observation.newTitle = true

    return { result: result!, observation }
  }

  private applyInterceptFilter(observation: FullObservation, intercept?: ControllerArgs<"click">["interceptRequests"]): FullObservation {
    if (!intercept || !observation.networks) return observation

    const startIndex = Math.max(intercept.startIndex ?? 0, 0)
    const maxRequests = intercept.maxRequests && intercept.maxRequests > 0 ? intercept.maxRequests : observation.networks.length
    return {
      ...observation,
      networks: observation.networks
        .filter((item) => !intercept.filter || item.url.includes(intercept.filter))
        .slice(startIndex, startIndex + maxRequests),
    }
  }

  // ====================================================================
  // private: download wait
  // ====================================================================

  private async waitForDownload(id: number): Promise<ChromeDownloadItem | undefined> {
    return await new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.chromeApi.downloads.onChanged.removeListener(listener)
        resolve(undefined)
      }, 300_000) // 5 minutes

      const listener = (delta: chrome.downloads.DownloadDelta) => {
        if (delta.id !== id) return
        if (delta.state?.current === "complete" || delta.state?.current === "interrupted") {
          clearTimeout(timeout)
          this.chromeApi.downloads.onChanged.removeListener(listener)
          this.chromeApi.downloads.search({ id }).then(([item]) => resolve(item)).catch(() => resolve(undefined))
        }
      }
      this.chromeApi.downloads.onChanged.addListener(listener)
    })
  }

  // ====================================================================
  // private: misc
  // ====================================================================

  private nextSnapshotId(): string {
    return `snapshot-${this.snapshotSeq++}`
  }

  private async run<T>(method: string, callback: () => Promise<T>): Promise<T> {
    try {
      return await callback()
    } catch (error) {
      if (error instanceof BrowserControllerError) throw error
      throw controllerError("CONTROLLER_ERROR", method, error instanceof Error ? error.message : String(error), { cause: error })
    }
  }

  private onTabRemoved = (tabId: number): void => {
    this.untrackTab(tabId)
    this.cdp.close(tabId).catch(() => undefined)
    this.networkEnabled.delete(tabId)
  }

  private onTabCreated = (tab: ChromeTab): void => {
    if (!tab.id) return
    // Auto-track tabs opened by tracked tabs (window.open / target=_blank)
    if (tab.openerTabId) {
      for (const session of this.sessions.values()) {
        if (session.tabIds.has(tab.openerTabId)) {
          this.trackTab(session, tab.id)
          return
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// factory
// ---------------------------------------------------------------------------

export function createChromeExtensionBrowserController(chromeApi?: ChromeApi): ChromeExtensionBrowserController {
  return new ChromeExtensionBrowserController(chromeApi)
}

// ---------------------------------------------------------------------------
// helpers (copied from original — unchanged)
// ---------------------------------------------------------------------------

/**
 * 当 tab.url 缺失（pending discarded tab）或仍是 about:blank/about:newtab 时，
 * 视为可调试 —— chrome.debugger 能附加到 about:* 页面。
 * 只有显式落在受限协议上的 URL 才被排除。
 */
function isDebuggableTab(tab: ChromeTab): boolean {
  const url = tab.url ?? tab.pendingUrl ?? ""
  if (!url) return true
  return !UNDEBUGGABLE_URL.test(url)
}

function toTabInfo(tab: ChromeTab, active: boolean): TabInfo {
  if (tab.id === undefined) throw controllerError("TAB_NOT_FOUND", "tabs", "Chrome tab is missing id")
  return {
    id: tab.id,
    title: tab.title ?? "",
    url: tab.url ?? "",
    active,
    openerTabId: tab.openerTabId,
  }
}

function downloadResult(id: number, url: string, item: ChromeDownloadItem | undefined): DownloadResult {
  return {
    id,
    state: downloadState(item?.state),
    path: item?.filename ?? null,
    fileName: item?.filename?.split(/[\\/]/).pop() ?? null,
    url: item?.url ?? url,
    mimeType: item?.mime ?? null,
    sizeBytes: item?.fileSize && item.fileSize >= 0 ? item.fileSize : item?.totalBytes && item.totalBytes >= 0 ? item.totalBytes : null,
  }
}

function downloadState(state: string | undefined): DownloadResult["state"] {
  if (state === "in_progress" || state === "complete" || state === "interrupted") return state
  return "unknown"
}

function errorCode(code: string | undefined): BrowserControllerErrorCode {
  if (code && allowedErrorCodes.has(code as BrowserControllerErrorCode)) return code as BrowserControllerErrorCode
  return "CONTROLLER_ERROR"
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function numberAt(value: unknown, path: string[]): number | undefined {
  let current = value
  for (const key of path) {
    if (!current || typeof current !== "object") return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return typeof current === "number" ? current : undefined
}

function parseHostPatterns(raw: unknown): string[] {
  if (typeof raw === "string") {
    return raw
      .split(/\r?\n/)
      .map((line) => normalizeHostPattern(line))
      .filter((line): line is string => line.length > 0)
  }
  if (Array.isArray(raw)) {
    return raw
      .map(String)
      .map((line) => normalizeHostPattern(line))
      .filter((line): line is string => line.length > 0)
  }
  return []
}

function normalizeHostPattern(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ""
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
  return (withoutScheme.split("/")[0] ?? "").trim()
}

function getHostnameFromUrl(url: string | undefined): string {
  if (!url) return ""
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function hostMatchesPattern(host: string, rawPattern: string): boolean {
  const pattern = normalizeHostPattern(rawPattern)
  if (!pattern) return false
  if (pattern === "*") return true
  if (pattern.startsWith("*.") && pattern.length > 2) {
    const base = pattern.slice(2)
    return host === base || host.endsWith(`.${base}`)
  }
  if (pattern.includes("*")) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
    return new RegExp(`^${escaped}$`).test(host)
  }
  return host === pattern
}

function isPageResponseOk(value: unknown): value is { ok: true; value: unknown } {
  if (!value || typeof value !== "object") return false
  return (value as { ok?: unknown }).ok === true
}

const REF_PATTERN = /^@e\d+$/

/** 递归收集 value 内所有匹配 `@e<digits>` 的字符串字段。 */
function collectRefStrings(value: unknown, visit: (ref: string) => void): void {
  if (typeof value === "string") {
    if (REF_PATTERN.test(value)) visit(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectRefStrings(item, visit)
    return
  }
  if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) collectRefStrings(v, visit)
  }
}

/** 深拷贝 + 把所有匹配 `@e<digits>` 的字符串字段替换成 map(ref) 的返回值。 */
function rewriteRefStrings(value: unknown, map: (ref: string) => string): unknown {
  if (typeof value === "string") {
    return REF_PATTERN.test(value) ? map(value) : value
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteRefStrings(item, map))
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = rewriteRefStrings(v, map)
    }
    return out
  }
  return value
}
