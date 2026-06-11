/// <reference types="chrome" />

import { type ChromeApi, getChromeApi } from "./chrome-api.js"
import { controllerError } from "../../schemas/errors.js"

/**
 * chrome.debugger.attach 在以下情况下会拒绝附加：
 *  - chrome:// / chrome-untrusted:// / chrome-extension:// / devtools:// 等受限协议
 *  - Chrome Web Store 页面
 *  - 另一个调试器（如 DevTools）已经附加在该 tab 上
 * 这里把这些底层错误转换成可识别的 BrowserControllerError，便于上层统一处理。
 */
function wrapAttachError(error: unknown, tabId: number): Error {
  const message = error instanceof Error ? error.message : String(error)
  const lower = message.toLowerCase()
  if (lower.includes("chrome://") || lower.includes("cannot access")) {
    return controllerError(
      "TAB_NOT_DEBUGGABLE",
      "navigate",
      `Tab ${tabId} cannot be debugged (likely a chrome:// / extension / web-store page). ` +
        `Pass newTab=true or switch to a regular http(s) page first.`,
      { field: "tabId", cause: error },
    )
  }
  if (lower.includes("already attached") || lower.includes("another debugger")) {
    return controllerError(
      "TAB_NOT_DEBUGGABLE",
      "navigate",
      `Tab ${tabId} already has another debugger attached (DevTools open?). Close it and retry.`,
      { field: "tabId", cause: error },
    )
  }
  return error instanceof Error ? error : new Error(message)
}

/** CDP method → handler set */
type CdpListeners = Map<string, Set<(params: unknown) => void>>

/**
 * A debugger session bound to one tab.  Wraps chrome.debugger.sendCommand
 * and routes CDP events to registered listeners.
 */
export interface CdpSession {
  readonly tabId: number

  /** Send a CDP command and return the result object. */
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>): Promise<T>

  /** Listen for CDP events on the given domain.method. */
  on(method: string, handler: (params: unknown) => void): void

  /** Remove a listener previously added via on(). */
  off(method: string, handler: (params: unknown) => void): void
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

class CdpSessionImpl implements CdpSession {
  private listeners: CdpListeners = new Map()

  constructor(
    readonly tabId: number,
    private manager: CdpManager,
  ) {}

  async send<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    const result = await this.manager.sendRaw(this.tabId, method, params)
    return (result ?? {}) as T
  }

  on(method: string, handler: (params: unknown) => void): void {
    let set = this.listeners.get(method)
    if (!set) {
      set = new Set()
      this.listeners.set(method, set)
    }
    set.add(handler)
  }

  off(method: string, handler: (params: unknown) => void): void {
    this.listeners.get(method)?.delete(handler)
  }

  /** Route an incoming CDP event to matching listeners (called by CdpManager). */
  emit(method: string, params: unknown): void {
    this.listeners.get(method)?.forEach((fn) => fn(params))
  }

  /** Remove all listeners (called before detach). */
  clear(): void {
    this.listeners.clear()
  }
}

// ---------------------------------------------------------------------------
// CdpManager — singleton that owns debugger attach/detach lifecycle
// ---------------------------------------------------------------------------

export class CdpManager {
  private sessions = new Map<number, CdpSessionImpl>()
  private chrome: ChromeApi
  private disposed = false

  constructor(chromeApi?: ChromeApi) {
    this.chrome = chromeApi ?? getChromeApi()
    this.chrome.debugger.onEvent.addListener(this.onDebuggerEvent)
  }

  // -- public API --

  /** Ensure a CDP session exists for `tabId`, attaching the debugger if needed. */
  async session(tabId: number): Promise<CdpSession> {
    if (this.disposed) throw new Error("CdpManager is disposed")

    const existing = this.sessions.get(tabId)
    if (existing) return existing

    return await this.attach(tabId)
  }

  /** Detach and close the session for a single tab. */
  async close(tabId: number): Promise<void> {
    const session = this.sessions.get(tabId)
    if (!session) return

    session.clear()
    this.sessions.delete(tabId)
    await this.chrome.debugger.detach({ tabId }).catch(() => undefined)
  }

  /** Close every session and remove the global event listener. */
  dispose(): void {
    this.disposed = true
    this.chrome.debugger.onEvent.removeListener(this.onDebuggerEvent)

    for (const [tabId, session] of this.sessions) {
      session.clear()
      this.chrome.debugger.detach({ tabId }).catch(() => undefined)
    }
    this.sessions.clear()
  }

  /** Exposed so CdpSession can send commands without importing chrome. */
  async sendRaw(tabId: number, method: string, params?: Record<string, unknown>): Promise<unknown> {
    return await this.chrome.debugger.sendCommand({ tabId }, method, params)
  }

  // -- internals --

  private async attach(tabId: number): Promise<CdpSessionImpl> {
    // chrome.debugger.attach will throw if another debugger (e.g. DevTools) is
    // already attached, or if the target uses a restricted protocol (chrome://,
    // chrome-extension://, devtools://, the Chrome Web Store, ...).
    try {
      await this.chrome.debugger.attach({ tabId }, "1.3")
    } catch (error) {
      throw wrapAttachError(error, tabId)
    }
    const session = new CdpSessionImpl(tabId, this)
    this.sessions.set(tabId, session)
    return session
  }

  private onDebuggerEvent = (
    source: chrome.debugger.Debuggee,
    method: string,
    params?: unknown,
  ): void => {
    if (!source.tabId) return
    this.sessions.get(source.tabId)?.emit(method, params)
  }
}
