export type ChromeControllerErrorCode = string

export type ChromeControllerErrorOptions = {
  code: ChromeControllerErrorCode
  method?: string
  field?: string
  cause?: unknown
}

/**
 * Chrome 插件控制器只负责通信层，因此错误也只描述连接、协议和插件返回的失败。
 */
export class ChromeControllerError extends Error {
  code: ChromeControllerErrorCode
  method?: string
  field?: string
  override cause?: unknown

  constructor(message: string, options: ChromeControllerErrorOptions) {
    super(message)
    this.name = "ChromeControllerError"
    this.code = options.code
    this.method = options.method
    this.field = options.field
    this.cause = options.cause
  }
}

export function chromeControllerError(
  code: ChromeControllerErrorCode,
  message: string,
  options: Omit<ChromeControllerErrorOptions, "code"> = {},
): ChromeControllerError {
  return new ChromeControllerError(message, { code, ...options })
}
