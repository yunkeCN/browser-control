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

export type ChromeControllerInboundMessage =
  | ChromeControllerResultMessage
  | ChromeControllerErrorMessage
  | ChromeControllerHelloMessage

export type ChromeControllerOutboundMessage =
  | ChromeControllerRequest

export function parseChromeControllerInboundMessage(
  message: ChromeIncomingMessage,
  maxPayloadBytes: number,
): ChromeControllerInboundMessage {
  const raw = messageToString(message)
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
  if (value.type === "browser-control.hello") {
    return value as ChromeControllerHelloMessage
  }

  if (typeof value.id !== "string" || !value.id) {
    throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件响应缺少 id")
  }
  if ("error" in value) {
    if (!isErrorPayload(value.error)) {
      throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件 error 响应格式不正确")
    }
    return value as ChromeControllerErrorMessage
  }
  if ("result" in value) {
    return value as ChromeControllerResultMessage
  }

  throw chromeControllerError("CHROME_EXTENSION_PROTOCOL_ERROR", "Chrome 插件响应必须包含 result 或 error")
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

function isErrorPayload(value: unknown): value is ChromeControllerErrorPayload {
  return !!value
    && typeof value === "object"
    && typeof (value as { message?: unknown }).message === "string"
}
