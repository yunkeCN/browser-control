import type BrowserController from "../schemas/controller.js"

/**
 * 与浏览器插件的通信桥梁。
 *
 * ChromeBrowserController 只依赖此接口，不关心底层传输方式。
 */
export interface WsBridge {
  readonly endpoint: string
  readonly connected: boolean

  dispose(): void
  waitForConnection(timeoutMs?: number): Promise<void>
  request<TMethod extends ChromeControllerMethod>(
    type: "browser-control.request",
    method: TMethod,
    args: ControllerArgs<TMethod>,
  ): Promise<ControllerResult<TMethod>>
}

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
}

export type ChromeControllerInboundMessage =
  | ChromeControllerResultMessage
  | ChromeControllerErrorMessage
  | ChromeControllerHelloMessage

export type ChromeControllerOutboundMessage =
  | ChromeControllerRequest

export type ChromeControllerPluginInfo = {
  name?: string
  version?: string
  connectedAt: number
}
