import type {
  ChromeControllerErrorMessage,
  ChromeControllerErrorPayload,
  ChromeControllerRequest,
  ChromeControllerResultMessage,
} from "../protocol.js"

export function isChromeControllerRequest(value: unknown): value is ChromeControllerRequest {
  if (!value || typeof value !== "object") return false
  const message = value as Record<string, unknown>
  return message.type === "browser-control.request"
    && typeof message.id === "string"
    && typeof message.method === "string"
    && "args" in message
}

export function resultMessage(id: string, result: unknown, clientId?: string): ChromeControllerResultMessage & { type: "browser-control.result" } {
  const msg: Record<string, unknown> = {
    type: "browser-control.result",
    id,
    result,
  }
  if (clientId) msg.clientId = clientId
  return msg as ChromeControllerResultMessage & { type: "browser-control.result" }
}

export function errorMessage(
  id: string,
  error: ChromeControllerErrorPayload,
  clientId?: string,
): ChromeControllerErrorMessage & { type: "browser-control.error" } {
  const msg: Record<string, unknown> = {
    type: "browser-control.error",
    id,
    error,
  }
  if (clientId) msg.clientId = clientId
  return msg as ChromeControllerErrorMessage & { type: "browser-control.error" }
}
