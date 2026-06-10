export type BrowserControllerErrorCode =
  | "INVALID_ARGUMENT"
  | "SESSION_NOT_FOUND"
  | "TAB_NOT_FOUND"
  | "TAB_NOT_DEBUGGABLE"
  | "TARGET_NOT_FOUND"
  | "STALE_TARGET"
  | "TEXT_MISMATCH"
  | "NETWORK_NOT_FOUND"
  | "DIALOG_NOT_FOUND"
  | "CONTROLLER_ERROR"

export type BrowserControllerErrorOptions = {
  code: BrowserControllerErrorCode;
  method: string;
  field?: string;
  cause?: unknown;
}

/**
 * 控制器统一错误，调用方可以用 code/method/field 做稳定判断。
 */
export class BrowserControllerError extends Error {
  code: BrowserControllerErrorCode
  method: string
  field?: string
  override cause?: unknown

  constructor(message: string, options: BrowserControllerErrorOptions) {
    super(message)
    this.name = "BrowserControllerError"
    this.code = options.code
    this.method = options.method
    this.field = options.field
    this.cause = options.cause
  }
}

export function controllerError(
  code: BrowserControllerErrorCode,
  method: string,
  message: string,
  options: { field?: string; cause?: unknown } = {},
): BrowserControllerError {
  return new BrowserControllerError(message, { code, method, ...options })
}

export function toControllerError(method: string, error: unknown): BrowserControllerError {
  if (error instanceof BrowserControllerError) return error

  const message = error instanceof Error ? error.message : String(error)
  return controllerError("CONTROLLER_ERROR", method, message, { cause: error })
}
