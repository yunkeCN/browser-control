export type ChromeClientId = string

/**
 * 服务端接入层传给 ChromeClientManager 的最小连接能力。
 *
 * 入站消息由调用方通过 `handleMessage(connection, message)` 转交；
 * 这里不要求连接对象提供 onmessage 订阅能力，以兼容 Bun 这类集中派发回调的运行时。
 */
export interface ChromeTransportConnection {
  send(data: string): unknown | Promise<unknown>
  close(code?: number, reason?: string): unknown
}

export type ChromeIncomingMessage =
  | string
  | ArrayBuffer
  | Uint8Array
  | Buffer

export type ChromeClientMetadata = {
  name?: string
  version?: string
  authKey?: string
  userId?: string
  profile?: string
  capabilities?: string[]
  /** 插件 hello 中自报的 clientId；不会覆盖服务端 attach 时指定的 clientId。 */
  reportedClientId?: string
}

export type ChromeClientInfo = ChromeClientMetadata & {
  clientId: ChromeClientId
  connectedAt: number
  lastSeenAt: number
  connected: boolean
}

export type ChromeClientManagerOptions = {
  requestTimeoutMs?: number
  maxPayloadBytes?: number
  duplicateClientPolicy?: "replace" | "reject"
}

export type AttachChromeClientOptions = {
  clientId: ChromeClientId
  metadata?: ChromeClientMetadata
}
