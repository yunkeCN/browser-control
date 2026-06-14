import type BrowserController from "../schemas/controller.js"
import type { ChromeIncomingMessage } from "./connection.js"
import { ChromeControllerError, chromeControllerError } from "./errors.js"

export type ChromeControllerMethod = Extract<keyof BrowserController, string>

export type ControllerArgs<TMethod extends ChromeControllerMethod> =
  Parameters<BrowserController[TMethod]>[0]

export type ControllerResult<TMethod extends ChromeControllerMethod> =
  Awaited<ReturnType<BrowserController[TMethod]>>

export type ChromeControllerRequest<TMethod extends ChromeControllerMethod = ChromeControllerMethod> = {
  type: "browser-control.request"
  id: string
  method: TMethod
  args: ControllerArgs<TMethod>
}

export type ChromeControllerErrorPayload = {
  code?: string
  message: string
  method?: string
  field?: string
  details?: unknown
}

export type ChromeControllerResultMessage = {
  type?: "browser-control.result"
  id: string
  result: unknown
  clientId?: string
}

export type ChromeControllerErrorMessage = {
  type?: "browser-control.error"
  id: string
  error: ChromeControllerErrorPayload
  clientId?: string
}

export type ChromeControllerHelloMessage = {
  type: "browser-control.hello"
  name?: string
  version?: string
  authKey?: string
  clientId?: string
  capabilities?: string[]
}

export type ChromeControllerExtensionMessage<TPayload = unknown> = {
  type: "browser-control.message"
  id?: string
  action?: string
  payload?: TPayload
  ok?: boolean
  message?: string
  [key: string]: unknown
}

export type ChromeControllerInboundMessage =
  | ChromeControllerResultMessage
  | ChromeControllerErrorMessage
  | ChromeControllerHelloMessage

export type ChromeControllerOutboundMessage =
  | ChromeControllerRequest

export function parseChromeControllerInboundMessage(
  message: ChromeIncomingMessage,
  maxPayloadBytes: number,
): ChromeControllerInboundMessage | ChromeControllerExtensionMessage | undefined {
  const raw = messageToString(message)

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }

  if (!parsed || typeof parsed !== "object") {
    return undefined
  }

  const value = parsed as Record<string, unknown>
  const type = typeof value.type === "string" ? value.type : undefined
  if (type && !type.startsWith("browser-control.")) {
    return undefined
  }
  if (type === "browser-control.message") {
    return value as ChromeControllerExtensionMessage
  }
  if (type === "browser-control.hello") {
    assertProtocolPayloadSize(raw, maxPayloadBytes)
    return value as ChromeControllerHelloMessage
  }
  if (type && type !== "browser-control.result" && type !== "browser-control.error") {
    assertProtocolPayloadSize(raw, maxPayloadBytes)
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", `未知 Chrome 插件消息类型: ${type}`)
  }

  if (typeof value.id !== "string" || !value.id) {
    if (type) {
      assertProtocolPayloadSize(raw, maxPayloadBytes)
      throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件响应缺少 id")
    }
    return undefined
  }
  if (type === "browser-control.error") {
    assertProtocolPayloadSize(raw, maxPayloadBytes)
    if (!isErrorPayload(value.error)) {
      throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件 error 响应格式不正确")
    }
    return value as ChromeControllerErrorMessage
  }
  if (type === "browser-control.result") {
    assertProtocolPayloadSize(raw, maxPayloadBytes)
    if (!("result" in value)) {
      throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件 result 响应缺少 result")
    }
    return value as ChromeControllerResultMessage
  }
  if ("error" in value) {
    assertProtocolPayloadSize(raw, maxPayloadBytes)
    if (!isErrorPayload(value.error)) {
      throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件 error 响应格式不正确")
    }
    return value as ChromeControllerErrorMessage
  }
  if ("result" in value) {
    assertProtocolPayloadSize(raw, maxPayloadBytes)
    return value as ChromeControllerResultMessage
  }

  return undefined
}

export function chromeControllerErrorFromPayload(
  payload: ChromeControllerErrorPayload,
  method?: ChromeControllerMethod,
): ChromeControllerError {
  return new ChromeControllerError(payload.message, {
    code: payload.code || "CHROME_EXTENSION_PROTOCOL_ERROR",
    method: payload.method || method,
    field: payload.field,
    cause: payload.details,
  })
}

function messageToString(message: ChromeIncomingMessage): string {
  if (typeof message === "string") return message
  if (message instanceof ArrayBuffer) return new TextDecoder().decode(message)
  return new TextDecoder().decode(message)
}

function assertProtocolPayloadSize(raw: string, maxPayloadBytes: number): void {
  if (new TextEncoder().encode(raw).byteLength > maxPayloadBytes) {
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件消息超过大小限制")
  }
}

function isErrorPayload(value: unknown): value is ChromeControllerErrorPayload {
  return !!value
    && typeof value === "object"
    && typeof (value as { message?: unknown }).message === "string"
}
