import type {
  AttachChromeClientOptions,
  ChromeClientId,
  ChromeClientInfo,
  ChromeClientManagerOptions,
  ChromeExtensionMessageReply,
  ChromeIncomingMessage,
  ChromeTransportConnection,
} from "./connection.js"
import type { ChromeClientController } from "./controller.js"
import { chromeControllerError } from "./errors.js"
import type { ChromeControllerExtensionMessage } from "./protocol.js"
import { parseChromeControllerInboundMessage } from "./protocol.js"
import { ChromeClientSession } from "./session.js"

const defaultRequestTimeoutMs = 30000
const defaultMaxPayloadBytes = 4 * 1024 * 1024

export class ChromeClientManager {
  private sessionsByClientId = new Map<ChromeClientId, ChromeClientSession>()
  private sessionsByConnection = new Map<ChromeTransportConnection, ChromeClientSession>()
  private requestTimeoutMs: number
  private maxPayloadBytes: number
  private duplicateClientPolicy: "replace" | "reject"
  private onExtensionMessage: ChromeClientManagerOptions["onExtensionMessage"]

  constructor(options: ChromeClientManagerOptions = {}) {
    this.requestTimeoutMs = options.requestTimeoutMs ?? defaultRequestTimeoutMs
    this.maxPayloadBytes = options.maxPayloadBytes ?? defaultMaxPayloadBytes
    this.duplicateClientPolicy = options.duplicateClientPolicy ?? "replace"
    this.onExtensionMessage = options.onExtensionMessage
  }

  attach(
    connection: ChromeTransportConnection,
    options: AttachChromeClientOptions,
  ): ChromeClientInfo {
    const currentForConnection = this.sessionsByConnection.get(connection)
    if (currentForConnection) {
      this.removeSession(currentForConnection, false)
    }

    const existing = this.sessionsByClientId.get(options.clientId)
    if (existing) {
      if (this.duplicateClientPolicy === "reject") {
        connection.close(1013, "Chrome client id already connected")
        throw chromeControllerError(
          "CHROME_EXTENSION_CLIENT_ALREADY_CONNECTED",
          `Chrome 客户端 ${options.clientId} 已连接`,
        )
      }
      this.removeSession(existing, true)
    }

    const session = new ChromeClientSession({
      clientId: options.clientId,
      connection,
      metadata: options.metadata,
      requestTimeoutMs: this.requestTimeoutMs,
    })
    this.sessionsByClientId.set(options.clientId, session)
    this.sessionsByConnection.set(connection, session)
    return session.info
  }

  handleMessage(connection: ChromeTransportConnection, message: ChromeIncomingMessage): void {
    const session = this.sessionsByConnection.get(connection)
    if (!session) return

    try {
      const parsed = parseChromeControllerInboundMessage(message, this.maxPayloadBytes)
      if (!parsed) return
      if (parsed.type === "browser-control.message") {
        this.handleExtensionMessage(connection, session, parsed)
        return
      }
      session.handleInbound(parsed)
    } catch (error) {
      connection.close(1003, error instanceof Error ? error.message : "invalid Chrome extension message")
      this.detach(connection, error)
    }
  }

  detach(connection: ChromeTransportConnection, reason?: unknown): void {
    const session = this.sessionsByConnection.get(connection)
    if (!session) return

    const error = reason instanceof Error
      ? reason
      : chromeControllerError("CHROME_EXTENSION_DISCONNECTED", "Chrome 插件连接已断开", { cause: reason })
    this.removeSession(session, false, error)
  }

  listClients(): ChromeClientInfo[] {
    return Array.from(this.sessionsByClientId.values(), (session) => session.info)
  }

  getClient(clientId: ChromeClientId): ChromeClientInfo | undefined {
    return this.sessionsByClientId.get(clientId)?.info
  }

  getController(clientId: ChromeClientId): ChromeClientController {
    const session = this.sessionsByClientId.get(clientId)
    if (!session) {
      throw chromeControllerError(
        "CHROME_EXTENSION_NOT_CONNECTED",
        `Chrome 客户端 ${clientId} 未连接`,
      )
    }
    return session.controller
  }

  getDefaultController(): ChromeClientController {
    const sessions = Array.from(this.sessionsByClientId.values())
    if (sessions.length === 0) {
      throw chromeControllerError("CHROME_EXTENSION_NOT_CONNECTED", "Chrome 插件未连接")
    }
    if (sessions.length > 1) {
      throw chromeControllerError(
        "CHROME_EXTENSION_CLIENT_REQUIRED",
        "存在多个 Chrome 客户端，请显式指定 clientId",
      )
    }
    return sessions[0]!.controller
  }

  dispose(): void {
    for (const session of this.sessionsByClientId.values()) {
      session.dispose()
    }
    this.sessionsByClientId.clear()
    this.sessionsByConnection.clear()
  }

  private removeSession(session: ChromeClientSession, closeConnection: boolean, error?: Error): void {
    this.sessionsByClientId.delete(session.info.clientId)
    for (const [connection, current] of this.sessionsByConnection.entries()) {
      if (current === session) {
        this.sessionsByConnection.delete(connection)
        break
      }
    }

    if (closeConnection) {
      session.dispose()
      return
    }

    session.disconnect(error)
  }

  private handleExtensionMessage(
    connection: ChromeTransportConnection,
    session: ChromeClientSession,
    message: ChromeControllerExtensionMessage,
  ): void {
    const handler = this.onExtensionMessage
    if (!handler) return

    const reply = (response: ChromeExtensionMessageReply): void => {
      connection.send(JSON.stringify({
        type: "browser-control.message",
        id: message.id,
        ...response,
      }))
    }

    Promise.resolve(handler(message, {
      client: session.info,
      controller: session.controller,
      connection,
      reply,
    })).catch((error) => {
      if (!message.id) return
      reply({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      })
    })
  }
}
