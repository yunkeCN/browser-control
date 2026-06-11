import {
  BrowserControllerError,
  type BrowserControllerErrorCode,
  controllerError,
} from "../../schemas/errors.js"
import type { ChromeControllerErrorPayload } from "../protocol.js"

export { BrowserControllerError, controllerError }
export type { BrowserControllerErrorCode }

export function toErrorPayload(method: string, error: unknown): ChromeControllerErrorPayload {
  if (error instanceof BrowserControllerError) {
    return {
      code: error.code,
      message: error.message,
      method: error.method || method,
      field: error.field,
      details: serializeCause(error.cause),
    }
  }

  return {
    code: "CONTROLLER_ERROR",
    message: error instanceof Error ? error.message : String(error),
    method,
    details: serializeCause(error),
  }
}

function serializeCause(value: unknown): unknown {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    }
  }
  return value
}
