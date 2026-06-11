import { mkdir } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import type { BrowserContext, Dialog, Page } from "playwright"

import type { TabInfo } from "../schemas/actions/common/index.js"
import { controllerError } from "../schemas/errors.js"
import { NetworkRecorder } from "./network.js"
import { normalizeSessionName } from "./validation.js"

export type BrowserSession = {
  name: string
  context: BrowserContext
  pages: Map<number, Page>
  pageIds: WeakMap<Page, number>
  nextTabId: number
  activeTabId?: number
  network: NetworkRecorder
  pendingDialog?: Dialog
}

/**
 * SessionManager 管理页签映射和网络录制。
 * 浏览器生命周期（context 创建/关闭）由外部负责。
 */
export class SessionManager {
  private sessions = new Map<string, BrowserSession>()
  private activeSessionName?: string
  private downloadsDir: string

  constructor(
    private context: BrowserContext,
    downloadsDir?: string,
  ) {
    this.downloadsDir = downloadsDir ?? path.join(os.tmpdir(), "browser-control-downloads")
  }

  get downloadsPath(): string {
    return this.downloadsDir
  }

  async createSession(name: string): Promise<{ session: BrowserSession; created: boolean }> {
    const sessionName = normalizeSessionName(name)
    const existing = this.sessions.get(sessionName)
    if (existing) {
      this.activeSessionName = sessionName
      return { session: existing, created: false }
    }

    await mkdir(this.downloadsDir, { recursive: true })

    const session: BrowserSession = {
      name: sessionName,
      context: this.context,
      pages: new Map(),
      pageIds: new WeakMap(),
      nextTabId: 1,
      network: new NetworkRecorder((page) => this.tabIdForPage(session, page)),
    }

    session.network.attach(this.context)
    for (const page of this.context.pages()) this.registerPage(session, page)
    this.context.on("page", (page) => this.registerPage(session, page))

    this.sessions.set(sessionName, session)
    this.activeSessionName = sessionName
    await this.ensurePage(session)
    return { session, created: true }
  }

  async ensureSession(): Promise<BrowserSession> {
    if (this.activeSessionName) {
      const session = this.sessions.get(this.activeSessionName)
      if (session) return session
    }
    return (await this.createSession("default")).session
  }

  async closeSession(name?: string): Promise<{ closed: string; tabCount: number }> {
    const sessionName = normalizeSessionName(name ?? this.activeSessionName)
    const session = this.sessions.get(sessionName)
    if (!session) {
      throw controllerError("SESSION_NOT_FOUND", "close_session", `会话不存在: ${sessionName}`, { field: "name" })
    }

    const tabCount = session.pages.size
    session.network.dispose()
    // 不关闭 context —— 外部管理
    this.sessions.delete(sessionName)
    if (this.activeSessionName === sessionName) this.activeSessionName = this.sessions.keys().next().value
    return { closed: sessionName, tabCount }
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((name) => this.closeSession(name).catch(() => undefined)))
  }

  async ensurePage(session: BrowserSession, tabId?: number): Promise<Page> {
    if (tabId !== undefined) {
      const page = session.pages.get(tabId)
      if (!page || page.isClosed()) {
        throw controllerError("TAB_NOT_FOUND", "tabs", `标签页不存在: ${tabId}`, { field: "tabId" })
      }
      session.activeTabId = tabId
      return page
    }

    const active = session.activeTabId ? session.pages.get(session.activeTabId) : undefined
    if (active && !active.isClosed()) return active

    const first = [...session.pages.values()].find((page) => !page.isClosed())
    if (first) {
      session.activeTabId = this.tabIdForPage(session, first) ?? undefined
      return first
    }

    const page = await this.context.newPage()
    return page
  }

  async newPage(session: BrowserSession): Promise<Page> {
    const page = await this.context.newPage()
    session.activeTabId = this.tabIdForPage(session, page) ?? undefined
    return page
  }

  async selectPage(session: BrowserSession, tabId: number): Promise<Page> {
    const page = await this.ensurePage(session, tabId)
    await page.bringToFront()
    session.activeTabId = tabId
    return page
  }

  async closePage(session: BrowserSession, tabId?: number): Promise<number> {
    const page = await this.ensurePage(session, tabId)
    const id = this.tabIdForPage(session, page)
    if (!id) throw controllerError("TAB_NOT_FOUND", "tabs", "标签页不存在", { field: "tabId" })
    await page.close()
    return id
  }

  async listTabs(session: BrowserSession): Promise<TabInfo[]> {
    await this.ensurePage(session)
    return Promise.all([...session.pages.entries()].map(async ([id, page]) => this.tabInfo(session, id, page)))
  }

  tabIdForPage(session: BrowserSession, page: Page): number | null {
    return session.pageIds.get(page) ?? null
  }

  async tabInfo(session: BrowserSession, id: number, page: Page): Promise<TabInfo> {
    let title = ""
    try {
      title = await page.title()
    } catch {
      title = ""
    }

    return {
      id,
      title,
      url: page.url(),
      active: session.activeTabId === id,
    }
  }

  private registerPage(session: BrowserSession, page: Page): void {
    if (session.pageIds.has(page)) return

    const id = session.nextTabId++
    session.pageIds.set(page, id)
    session.pages.set(id, page)
    session.activeTabId ??= id

    page.on("close", () => {
      session.pages.delete(id)
      if (session.activeTabId === id) session.activeTabId = session.pages.keys().next().value
    })
    page.on("dialog", (dialog) => {
      session.pendingDialog = dialog
    })
  }
}
