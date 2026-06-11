import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { chromium } from "playwright"

import index from "./index.html"
import type BrowserController from "../schemas/controller.js"
import { PlaywrightBrowserController } from "../playwright/index.js"
import { ChromeBrowserController, ChromeControllerError, chromeControllerError } from "../chrome/index.js"
import type {
  WsBridge,
  ChromeControllerMethod,
  ChromeControllerErrorPayload,
  ChromeControllerInboundMessage,
  ChromeControllerPluginInfo,
  ChromeControllerRequest,
  ControllerArgs,
  ControllerResult,
} from "../chrome/index.js"
import { renderers } from "../render/index.js"

// ============================================================
// WebSocket 桥接 — 原 src/chrome/ws-controller.ts 实现移入此处，
// 让 src/chrome 目录只保留纯接口/协议/控制器层。
// ============================================================

type SocketData = {
  clientId: number
}

type PendingRequest = {
  method: ChromeControllerMethod
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

type ConnectionWaiter = {
  resolve: () => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

const defaultPath = "/browser-control"
const defaultHostname = "127.0.0.1"
const defaultConnectTimeoutMs = 5000
const defaultRequestTimeoutMs = 30000
const defaultMaxPayloadBytes = 4 * 1024 * 1024

export type DebugAppBridgeOptions = {
  hostname?: string
  port: number
  path?: string
  connectTimeoutMs?: number
  requestTimeoutMs?: number
  maxPayloadBytes?: number
}

class DebugAppBridge implements WsBridge {
  private activeSocket?: Bun.ServerWebSocket<SocketData>
  private pending = new Map<string, PendingRequest>()
  private waiters = new Set<ConnectionWaiter>()
  private requestSeq = 1
  private clientSeq = 1
  private pluginInfo?: ChromeControllerPluginInfo
  private hostname: string
  private port: number

  readonly path: string
  readonly connectTimeoutMs: number
  readonly requestTimeoutMs: number
  readonly maxPayloadBytes: number

  constructor(options: DebugAppBridgeOptions) {
    this.hostname = options.hostname ?? defaultHostname
    this.port = options.port
    this.path = normalizePath(options.path)
    this.connectTimeoutMs = options.connectTimeoutMs ?? defaultConnectTimeoutMs
    this.requestTimeoutMs = options.requestTimeoutMs ?? defaultRequestTimeoutMs
    this.maxPayloadBytes = options.maxPayloadBytes ?? defaultMaxPayloadBytes
  }

  get endpoint(): string {
    return `ws://${this.hostname}:${this.port}${this.path}`
  }

  get connected(): boolean {
    return !!this.activeSocket
  }

  get plugin(): ChromeControllerPluginInfo | undefined {
    return this.pluginInfo
  }

  waitForConnection(timeoutMs = this.connectTimeoutMs): Promise<void> {
    if (this.activeSocket) return Promise.resolve()

    return new Promise((resolve, reject) => {
      const waiter: ConnectionWaiter = {
        resolve,
        reject,
        timeout: setTimeout(() => {
          this.waiters.delete(waiter)
          reject(chromeControllerError(
            "CHROME_EXTENSION_NOT_CONNECTED",
            `Chrome 插件未在 ${timeoutMs}ms 内连接到 ${this.endpoint}`,
          ))
        }, timeoutMs),
      }
      this.waiters.add(waiter)
    })
  }

  async request<TMethod extends ChromeControllerMethod>(
    type: "browser-control.request",
    method: TMethod,
    args: ControllerArgs<TMethod>,
  ): Promise<ControllerResult<TMethod>> {
    await this.waitForConnection()
    const socket = this.activeSocket
    if (!socket) {
      throw chromeControllerError("CHROME_EXTENSION_NOT_CONNECTED", "Chrome 插件未连接", { method })
    }

    const id = String(this.requestSeq++)
    const payload: ChromeControllerRequest<TMethod> = {
      type,
      id,
      method,
      args,
    }

    return await new Promise<ControllerResult<TMethod>>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(chromeControllerError(
          "CHROME_EXTENSION_TIMEOUT",
          `Chrome 插件执行 ${method} 超时`,
          { method },
        ))
      }, this.requestTimeoutMs)

      this.pending.set(id, {
        method,
        resolve: (value) => resolve(value as ControllerResult<TMethod>),
        reject,
        timeout,
      })

      try {
        socket.send(JSON.stringify(payload))
      } catch (error) {
        clearTimeout(timeout)
        this.pending.delete(id)
        reject(chromeControllerError(
          "CHROME_EXTENSION_DISCONNECTED",
          "发送请求到 Chrome 插件失败",
          { method, cause: error },
        ))
      }
    })
  }

  dispose(): void {
    this.rejectAllPending(chromeControllerError("CHROME_EXTENSION_DISCONNECTED", "Chrome WS 控制器已关闭"))
    this.rejectAllWaiters(chromeControllerError("CHROME_EXTENSION_DISCONNECTED", "Chrome WS 控制器已关闭"))
    this.activeSocket?.close(1000, "controller disposed")
    this.activeSocket = undefined
  }

  // --- Public callbacks for the owning Bun server ---

  /** Call from the server's fetch handler to upgrade a WS request. */
  tryUpgrade(request: Request, server: Bun.Server<SocketData>): Response | undefined {
    const url = new URL(request.url)
    if (url.pathname !== this.path) return undefined

    const upgraded = server.upgrade(request, {
      data: { clientId: this.clientSeq++ },
    })
    if (upgraded) return undefined
    return new Response("Expected WebSocket upgrade", { status: 426 })
  }

  /** Call from the server's websocket.open. */
  onOpen = (socket: Bun.ServerWebSocket<SocketData>): void => {
    if (this.activeSocket) {
      socket.close(1013, "another Chrome extension is already connected")
      return
    }

    this.activeSocket = socket
    this.pluginInfo = { connectedAt: Date.now() }
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timeout)
      waiter.resolve()
    }
    this.waiters.clear()
  }

  /** Call from the server's websocket.message. */
  onMessage = (socket: Bun.ServerWebSocket<SocketData>, message: string | Buffer): void => {
    if (socket !== this.activeSocket) return

    let parsed: ChromeControllerInboundMessage
    try {
      parsed = parseIncomingMessage(message, this.maxPayloadBytes)
    } catch (error) {
      socket.close(1003, error instanceof Error ? error.message : "invalid message")
      return
    }

    if (parsed.type === "browser-control.hello") {
      this.pluginInfo = {
        name: parsed.name,
        version: parsed.version,
        connectedAt: this.pluginInfo?.connectedAt ?? Date.now(),
      }
      return
    }

    const pending = this.pending.get(parsed.id)
    if (!pending) return

    clearTimeout(pending.timeout)
    this.pending.delete(parsed.id)

    if ("error" in parsed) {
      pending.reject(errorFromPayload(parsed.error, pending.method))
      return
    }

    pending.resolve(parsed.result)
  }

  /** Call from the server's websocket.close. */
  onClose = (socket: Bun.ServerWebSocket<SocketData>): void => {
    if (socket !== this.activeSocket) return

    this.activeSocket = undefined
    this.pluginInfo = undefined
    this.rejectAllPending(chromeControllerError(
      "CHROME_EXTENSION_DISCONNECTED",
      "Chrome 插件连接已断开",
    ))
  }

  // --- internals ---

  private rejectAllPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeout)
      pending.reject(error)
    }
    this.pending.clear()
  }

  private rejectAllWaiters(error: Error): void {
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timeout)
      waiter.reject(error)
    }
    this.waiters.clear()
  }
}

// ---------- 消息解析 helper ----------

function normalizePath(path: string | undefined): string {
  if (!path) return defaultPath
  return path.startsWith("/") ? path : `/${path}`
}

function parseIncomingMessage(message: string | Buffer, maxPayloadBytes: number): ChromeControllerInboundMessage {
  const raw = typeof message === "string" ? message : new TextDecoder().decode(message)
  if (new TextEncoder().encode(raw).byteLength > maxPayloadBytes) {
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件消息超过大小限制")
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件消息不是合法 JSON", { cause: error })
  }

  if (!parsed || typeof parsed !== "object") {
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件消息必须是对象")
  }

  const value = parsed as Record<string, unknown>
  if (value.type === "browser-control.hello") return value as ChromeControllerInboundMessage

  if (typeof value.id !== "string" || !value.id) {
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件响应缺少 id")
  }
  if ("error" in value) {
    if (!isErrorPayload(value.error)) {
      throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件 error 响应格式不正确")
    }
    return value as ChromeControllerInboundMessage
  }
  if ("result" in value) return value as ChromeControllerInboundMessage

  throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件响应必须包含 result 或 error")
}

function isErrorPayload(value: unknown): value is ChromeControllerErrorPayload {
  return !!value
    && typeof value === "object"
    && typeof (value as { message?: unknown }).message === "string"
}

function errorFromPayload(payload: ChromeControllerErrorPayload, method: ChromeControllerMethod): ChromeControllerError {
  return new ChromeControllerError(payload.message, {
    code: errorCodeFromPayload(payload.code),
    method: payload.method || method,
    field: payload.field,
    cause: payload.details,
  })
}

function errorCodeFromPayload(code: string | undefined): ChromeControllerError["code"] {
  return code || "CHROME_EXTENSION_PROTOCOL_ERROR"
}

// ============================================================
// Debug App Server
// ============================================================

type ControllerKind = "playwright" | "extension"

// 所有 artifact 落在一个会话目录下，per-invocation 子目录避免文件名冲突 + 方便清理。
const SESSION_ID = `debug-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const ARTIFACTS_ROOT = path.join(os.tmpdir(), "browser-control-debug", SESSION_ID)
let invokeSeq = 0

function nextArtifactDir(method: string): string {
  invokeSeq += 1
  const slug = method.replace(/[^a-z0-9_]+/gi, "_")
  return path.join(ARTIFACTS_ROOT, `${String(invokeSeq).padStart(4, "0")}-${slug}`)
}

// Lazily construct controllers so the WS bridge / browser only spin up on demand.
let playwright: BrowserController | undefined

async function getPlaywright(): Promise<BrowserController> {
  if (!playwright) {
    const browser = await chromium.launch({ headless: false })
    const storageStatePath = path.join(process.cwd(), "storage-state.json")
    if (!await Bun.file(storageStatePath).exists()) {
      // 先创建一个空的 storage-state.json，Playwright 需要这个文件存在才能正确 load/save。
      await Bun.write(storageStatePath, JSON.stringify({ cookies: [], origins: [] }))
    }
    const context = await browser.newContext({ storageState: path.join(process.cwd(), "storage-state.json") })
    playwright = new PlaywrightBrowserController(context)
  }
  return playwright
}

async function controllerFor(kind: ControllerKind): Promise<BrowserController> {
  return kind === "extension" ? extController : await getPlaywright()
}

function serializeError(error: unknown) {
  if (error && typeof error === "object") {
    const e = error as { name?: string; code?: string; message?: string; field?: string }
    return {
      name: e.name,
      code: e.code,
      message: e.message ?? String(error),
      field: e.field,
    }
  }
  return { message: String(error) }
}

const PORT = Number(process.env.DEBUG_APP_PORT ?? 5173)

// Eagerly start the WS bridge so the extension can connect immediately.
const bridge = new DebugAppBridge({ port: PORT })
const extController = new ChromeBrowserController(bridge)

function getExtension(): ChromeBrowserController {
  return extController
}

const server = Bun.serve<SocketData>({
  port: PORT,
  development: true,
  // Bun 内置 HTML 路由：自动解析 <script type="module"> / <link rel="stylesheet">,
  // 处理裸模块 (react/react-dom)、JSX runtime、CSS（含 tailwind 插件）和 HMR。
  routes: {
    "/": index,
  },
  websocket: {
    open: (socket) => bridge.onOpen(socket),
    message: (socket, message) => bridge.onMessage(socket, message),
    close: (socket) => bridge.onClose(socket),
  },
  async fetch(req, srv) {
    // 1. WebSocket upgrade at /browser-control
    const upgraded = bridge.tryUpgrade(req, srv)
    if (upgraded !== undefined) return upgraded

    const url = new URL(req.url)
    const method = req.method

    // 2. API routes
    if (url.pathname === "/api/status") {
      return Response.json({
        playwright: { ready: !!playwright },
        extension: {
          connected: extController.connected,
          endpoint: extController.endpoint,
          plugin: undefined,
        },
      })
    }

    if (url.pathname === "/api/invoke" && method === "POST") {
      const started = performance.now()
      let body: { controller: ControllerKind; method: string; args: Record<string, unknown> }
      try {
        body = await req.json()
      } catch {
        return Response.json(
          { ok: false, error: { message: "请求体不是合法 JSON" }, durationMs: 0 },
          { status: 400 },
        )
      }

      const { controller, method: invokeMethod, args } = body
      const target = await controllerFor(controller) as unknown as Record<string, (a: unknown) => Promise<unknown>>
      const fn = target[invokeMethod]
      if (typeof fn !== "function") {
        return Response.json(
          { ok: false, error: { message: `未知方法: ${invokeMethod}` }, durationMs: 0 },
          { status: 400 },
        )
      }

      const artifactDir = nextArtifactDir(invokeMethod)
      try {
        const result = await fn.call(target, args ?? {})
        const aiMarkdown = await renderResult(invokeMethod, result, artifactDir)
        return Response.json({ ok: true, result, aiMarkdown, artifactDir, durationMs: Math.round(performance.now() - started) })
      } catch (error) {
        const aiMarkdown = await renderResult(invokeMethod, error instanceof Error ? error : new Error(String(error)), artifactDir)
        return Response.json({ ok: false, error: serializeError(error), aiMarkdown, artifactDir, durationMs: Math.round(performance.now() - started) })
      }
    }

    if (url.pathname === "/api/artifact") {
      const requested = url.searchParams.get("path")
      if (!requested) return new Response("missing path", { status: 400 })
      const resolved = path.resolve(requested)
      const root = path.resolve(ARTIFACTS_ROOT)
      if (!resolved.startsWith(root + path.sep) && resolved !== root) {
        return new Response("forbidden", { status: 403 })
      }
      try {
        const data = await readFile(resolved)
        const ext = path.extname(resolved).slice(1).toLowerCase()
        return new Response(new Uint8Array(data), { headers: { "content-type": mimeForExt(ext) } })
      } catch {
        return new Response("not found", { status: 404 })
      }
    }

    // 前端静态资源 (client.tsx / styles.css / components/*) 由 Bun 的 HTML
    // 路由自动 bundle 并以哈希文件名挂载，这里不再手动转译。
    return new Response("Not Found", { status: 404 })
  },
})

async function renderResult(method: string, result: unknown, artifactDir: string): Promise<string | undefined> {
  const r = (renderers as Record<string, ((res: unknown, opts: { artifactBasePath: string }) => Promise<string>) | undefined>)[method]
  if (!r) return undefined
  try {
    return await r(result, { artifactBasePath: artifactDir })
  } catch (e) {
    return `_(renderer threw: ${e instanceof Error ? e.message : String(e)})_`
  }
}

function mimeForExt(ext: string): string {
  switch (ext) {
    case "json": return "application/json; charset=utf-8"
    case "yaml": case "yml": return "text/yaml; charset=utf-8"
    case "md": return "text/markdown; charset=utf-8"
    case "txt": return "text/plain; charset=utf-8"
    case "png": return "image/png"
    case "jpeg": case "jpg": return "image/jpeg"
    case "webp": return "image/webp"
    default: return "application/octet-stream"
  }
}


console.log(`\n  browser-control 调试台  →  http://localhost:${server.port}`)
console.log(`  WebSocket endpoint     →  ${bridge.endpoint}\n`)
