import type {
  ChromeControllerExtensionMessage,
  ChromeControllerHelloMessage,
  ChromeControllerMethod,
  ChromeControllerRequest,
} from "../protocol.js"
import { ChromeExtensionBrowserController } from "./controller.js"
import { type ChromeApi, getChromeApi } from "./chrome-api.js"
import { toErrorPayload } from "./errors.js"
import { errorMessage, isChromeControllerRequest, resultMessage } from "./messages.js"

export type ChromeExtensionMessageResponse = {
  ok: boolean
  message?: string
  payload?: unknown
}

export type ChromeExtensionProtocolClientOptions = {
  endpoint?: string
  reconnectMs?: number
  messageTimeoutMs?: number
  name?: string
  version?: string
  chromeApi?: ChromeApi
  controller?: ChromeExtensionBrowserController
}

const defaultEndpoint = "ws://127.0.0.1:5173/browser-control"
const defaultReconnectMs = 1000
const defaultMessageTimeoutMs = 30000
const keepAliveName = "bc-keepalive"
const keepAliveMinutes = 0.33 // ~20 seconds — keeps SW alive between the ~30s idle kill

type PendingExtensionMessage = {
  resolve: (value: ChromeExtensionMessageResponse) => void
  timeout: ReturnType<typeof setTimeout>
}

export class ChromeExtensionProtocolClient {
  private socket?: WebSocket
  private reconnectTimer?: ReturnType<typeof setTimeout>
  private running = false
  private controller: ChromeExtensionBrowserController
  private baseEndpoint: string
  private reconnectMs: number
  private messageTimeoutMs: number
  private name: string
  private version: string
  private chrome: ChromeApi
  private authKey: string = ""
  private clientId: string = ""
  private messageSeq = 1
  private pendingMessages = new Map<string, PendingExtensionMessage>()

  constructor(options: ChromeExtensionProtocolClientOptions = {}) {
    const chromeApi = options.chromeApi ?? getChromeApi()
    this.chrome = chromeApi
    this.controller = options.controller ?? new ChromeExtensionBrowserController(chromeApi)
    this.baseEndpoint = options.endpoint ?? defaultEndpoint
    this.reconnectMs = options.reconnectMs ?? defaultReconnectMs
    this.messageTimeoutMs = options.messageTimeoutMs ?? defaultMessageTimeoutMs
    this.name = options.name ?? "browser-control-chrome-extension"
    this.version = options.version ?? "0.2.0"
    this.loadStorageValues()
  }

  private loadStorageValues(): void {
    this.chrome.storage.local.get(["authKey", "clientId"]).then((data: Record<string, unknown>) => {
      if (data.authKey) this.authKey = data.authKey as string
      if (data.clientId) this.clientId = data.clientId as string
    }).catch(() => undefined)
    this.chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return
      if (changes.authKey) {
        const oldKey = this.authKey
        this.authKey = (changes.authKey.newValue as string) ?? ""
        if (this.authKey !== oldKey) {
          this.socket?.close(1000, "auth key changed")
          this.socket = undefined
          if (this.running) this.connect()
        }
      }
      if (changes.clientId) {
        this.clientId = (changes.clientId.newValue as string) ?? ""
      }
    })
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.connect()
    this.startKeepAlive()
  }

  stop(): void {
    this.running = false
    this.stopKeepAlive()
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    this.rejectPendingMessages(new Error("extension stopped"))
    this.socket?.close(1000, "extension stopped")
    this.socket = undefined
  }

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }

  sendExtensionMessage(action: string, payload: unknown): Promise<ChromeExtensionMessageResponse> {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, message: "WebSocket 未连接" })
    }

    const id = `msg-${this.messageSeq++}`
    const message: ChromeControllerExtensionMessage = {
      type: "browser-control.message",
      id,
      action,
      payload,
    }

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.pendingMessages.delete(id)
        resolve({ ok: false, message: "任务消息等待服务端响应超时" })
      }, this.messageTimeoutMs)

      this.pendingMessages.set(id, { resolve, timeout })

      try {
        socket.send(JSON.stringify(message))
      } catch (error) {
        clearTimeout(timeout)
        this.pendingMessages.delete(id)
        resolve({ ok: false, message: error instanceof Error ? error.message : String(error) })
      }
    })
  }

  // ------------------------------------------------------------------
  // keep-alive (prevents SW termination every ~30s)
  // ------------------------------------------------------------------

  private startKeepAlive(): void {
    try {
      this.chrome.alarms.create(keepAliveName, { periodInMinutes: keepAliveMinutes })
      this.chrome.alarms.onAlarm.addListener(this.onKeepAlive)
    } catch {
      // alarms API may not be available in all contexts
    }
  }

  private stopKeepAlive(): void {
    try {
      this.chrome.alarms.onAlarm.removeListener(this.onKeepAlive)
      this.chrome.alarms.clear(keepAliveName)
    } catch {
      // ignore
    }
  }

  private onKeepAlive = (alarm: chrome.alarms.Alarm): void => {
    if (alarm.name !== keepAliveName) return
    // If the WebSocket unexpectedly dropped, trigger reconnect
    if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
      this.connect()
    }
  }

  // ------------------------------------------------------------------
  // connection
  // ------------------------------------------------------------------

  private connect(): void {
    if (!this.running) return
    if (
      this.socket
      && (this.socket.readyState === WebSocket.CONNECTING || this.socket.readyState === WebSocket.OPEN)
    ) return

    // Build endpoint URL with auth key + clientId as query params if set
    let endpoint = this.baseEndpoint
    if (this.authKey || this.clientId) {
      const url = new URL(endpoint)
      if (this.authKey) url.searchParams.set("auth_key", this.authKey)
      if (this.clientId) url.searchParams.set("client_id", this.clientId)
      endpoint = url.toString()
    }

    const socket = new WebSocket(endpoint)
    this.socket = socket

    socket.onopen = () => {
      if (this.socket !== socket) return
      const hello: Record<string, unknown> = {
        type: "browser-control.hello",
        name: this.name,
        version: this.version,
      }
      if (this.authKey) hello.authKey = this.authKey
      if (this.clientId) hello.clientId = this.clientId
      this.send(hello as ChromeControllerHelloMessage)
    }

    socket.onmessage = (event) => {
      if (this.socket !== socket) return
      void this.handleMessage(event.data)
    }

    socket.onclose = () => {
      if (this.socket !== socket) return
      this.socket = undefined
      this.rejectPendingMessages(new Error("WebSocket 已断开"))
      this.scheduleReconnect()
    }

    socket.onerror = () => {
      if (this.socket !== socket) return
      socket.close()
    }
  }

  private scheduleReconnect(): void {
    if (!this.running || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined
      this.connect()
    }, this.reconnectMs)
  }

  private async handleMessage(data: unknown): Promise<void> {
    let parsed: unknown
    try {
      parsed = JSON.parse(await messageToString(data))
    } catch {
      return
    }

    if (isExtensionMessageResponse(parsed)) {
      this.handleExtensionMessageResponse(parsed)
      return
    }

    if (!isChromeControllerRequest(parsed)) {
      return
    }

    await this.dispatch(parsed)
  }

  private handleExtensionMessageResponse(message: ChromeExtensionMessageResponse & { id: string }): void {
    const pending = this.pendingMessages.get(message.id)
    if (!pending) return

    clearTimeout(pending.timeout)
    this.pendingMessages.delete(message.id)
    pending.resolve({
      ok: message.ok,
      message: message.message,
      payload: message.payload,
    })
  }

  private async dispatch(request: ChromeControllerRequest): Promise<void> {
    const method = request.method
    try {
      const handler = this.controller[method as ChromeControllerMethod] as unknown
      if (typeof handler !== "function") {
        throw new Error(`Unknown controller method: ${method}`)
      }
      const result = await handler.call(this.controller, request.args)
      this.send(resultMessage(request.id, result, this.clientId))
    } catch (error) {
      this.send(errorMessage(request.id, toErrorPayload(method, error), this.clientId))
    }
  }

  private send(message: ChromeControllerHelloMessage | ReturnType<typeof resultMessage> | ReturnType<typeof errorMessage>): void {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify(message))
  }

  private rejectPendingMessages(error: Error): void {
    for (const [id, pending] of this.pendingMessages.entries()) {
      clearTimeout(pending.timeout)
      pending.resolve({ ok: false, message: error.message })
      this.pendingMessages.delete(id)
    }
  }
}

function isExtensionMessageResponse(value: unknown): value is ChromeExtensionMessageResponse & { id: string } {
  if (!value || typeof value !== "object") return false
  const message = value as Record<string, unknown>
  return message.type === "browser-control.message"
    && typeof message.id === "string"
    && typeof message.ok === "boolean"
}

async function messageToString(data: unknown): Promise<string> {
  if (typeof data === "string") return data
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data)
  const maybeBlob = data as { text?: () => Promise<string> }
  if (typeof maybeBlob?.text === "function") return await maybeBlob.text()
  return String(data)
}
