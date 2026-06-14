import { ChromeBrowserController, type ChromeClientController } from "./controller.js"
import type {
  ChromeClientInfo,
  ChromeClientMetadata,
  ChromeTransportConnection,
} from "./connection.js"
import { chromeControllerError } from "./errors.js"
import {
  chromeControllerErrorFromPayload,
  type ChromeControllerInboundMessage,
  type ChromeControllerMethod,
  type ChromeControllerRequest,
  type ControllerArgs,
  type ControllerResult,
} from "./protocol.js"

type PendingRequest = {
  method: ChromeControllerMethod
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

export type ChromeClientSessionOptions = {
  clientId: string
  connection: ChromeTransportConnection
  metadata?: ChromeClientMetadata
  requestTimeoutMs: number
}

export class ChromeClientSession {
  private connection?: ChromeTransportConnection
  private clientInfo: ChromeClientInfo
  private pending = new Map<string, PendingRequest>()
  private requestSeq = 1
  private requestTimeoutMs: number

  readonly controller: ChromeClientController

  constructor(options: ChromeClientSessionOptions) {
    const now = Date.now()
    this.connection = options.connection
    this.clientInfo = {
      ...options.metadata,
      clientId: options.clientId,
      connectedAt: now,
      lastSeenAt: now,
      connected: true,
    }
    this.requestTimeoutMs = options.requestTimeoutMs
    this.controller = new ChromeBrowserController(this)
  }

  get info(): ChromeClientInfo {
    return { ...this.clientInfo }
  }

  get connected(): boolean {
    return this.clientInfo.connected
  }

  async sendRequest<TMethod extends ChromeControllerMethod>(
    method: TMethod,
    args: ControllerArgs<TMethod>,
  ): Promise<ControllerResult<TMethod>> {
    const connection = this.connection
    if (!connection) {
      throw chromeControllerError("CHROME_EXTENSION_NOT_CONNECTED", "Chrome 插件未连接", { method })
    }

    const id = String(this.requestSeq++)
    const payload: ChromeControllerRequest<TMethod> = {
      type: "browser-control.request",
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

      let sent: unknown
      try {
        sent = connection.send(JSON.stringify(payload))
      } catch (error) {
        clearTimeout(timeout)
        this.pending.delete(id)
        reject(chromeControllerError(
          "CHROME_EXTENSION_DISCONNECTED",
          "发送请求到 Chrome 插件失败",
          { method, cause: error },
        ))
        return
      }

      Promise.resolve(sent).catch((error) => {
        clearTimeout(timeout)
        this.pending.delete(id)
        reject(chromeControllerError(
          "CHROME_EXTENSION_DISCONNECTED",
          "发送请求到 Chrome 插件失败",
          { method, cause: error },
        ))
      })
    })
  }

  handleInbound(message: ChromeControllerInboundMessage): void {
    this.touch()

    if (message.type === "browser-control.hello") {
      this.updateMetadata({
        name: message.name,
        version: message.version,
        authKey: message.authKey,
        reportedClientId: message.clientId,
        capabilities: message.capabilities,
      })
      return
    }

    const pending = this.pending.get(message.id)
    if (!pending) return

    clearTimeout(pending.timeout)
    this.pending.delete(message.id)

    if ("error" in message) {
      pending.reject(chromeControllerErrorFromPayload(message.error, pending.method))
      return
    }

    pending.resolve(message.result)
  }

  disconnect(error: Error = chromeControllerError("CHROME_EXTENSION_DISCONNECTED", "Chrome 插件连接已断开")): void {
    this.connection = undefined
    this.clientInfo = {
      ...this.clientInfo,
      connected: false,
      lastSeenAt: Date.now(),
    }
    this.rejectAllPending(error)
  }

  dispose(): void {
    const connection = this.connection
    this.disconnect(chromeControllerError("CHROME_EXTENSION_DISCONNECTED", "Chrome 客户端会话已关闭"))
    connection?.close(1000, "chrome client session disposed")
  }

  private updateMetadata(metadata: ChromeClientMetadata): void {
    this.clientInfo = {
      ...this.clientInfo,
      ...definedEntries(metadata),
      lastSeenAt: Date.now(),
    }
  }

  private touch(): void {
    this.clientInfo = {
      ...this.clientInfo,
      lastSeenAt: Date.now(),
    }
  }

  private rejectAllPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timeout)
      pending.reject(error)
    }
    this.pending.clear()
  }

}

function definedEntries(metadata: ChromeClientMetadata): ChromeClientMetadata {
  return Object.fromEntries(
    Object.entries(metadata).filter(([, value]) => value !== undefined),
  ) as ChromeClientMetadata
}
