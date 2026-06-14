import type BrowserController from "../schemas/controller.js"
import type {
  ChromeControllerMethod,
  ControllerArgs,
  ControllerResult,
} from "./protocol.js"
import type { ChromeClientInfo } from "./connection.js"
import type { ChromeClientSession } from "./session.js"

export interface ChromeClientController extends BrowserController {
  readonly client: ChromeClientInfo
  readonly connected: boolean
  dispose(): void
}

/**
 * 单个 Chrome 插件客户端的 `BrowserController` 外观。
 *
 * `ChromeBrowserController` 负责把 `navigate`、`click`、`snapshot` 等
 * `BrowserController` 方法转成 Chrome 插件协议请求，并等待插件返回同 id 的
 * result/error。它不负责创建 WebSocket server、不做鉴权、不选择客户端，也不要求
 * 调用方理解 request id、pending promise、超时或错误分发细节。
 *
 * 使用者通常不需要、也不应该手动 `new ChromeBrowserController(...)`。对接时应创建
 * `ChromeClientManager`，在自己的 WebSocket server 中把连接生命周期转交给 manager，
 * 再通过 `getController(clientId)` 或 `getDefaultController()` 取得这个 controller。
 *
 * 对接边界：
 *
 * - 入站消息：你的 WebSocket server 收到插件消息后调用
 *   `clients.handleMessage(connection, message)`。
 * - 出站消息：业务代码调用 controller 方法，内部通过
 *   `connection.send(JSON.stringify(request))` 发给插件。
 * - 断开连接：WebSocket close 时调用 `clients.detach(connection)`。
 * - 多客户端：不要把 `clientId` 塞进 `navigate/click/...` 参数，而是在调用前用
 *   `clients.getController(clientId)` 选择目标客户端。
 *
 * @example Bun server
 *
 * ```ts
 * import { ChromeClientManager } from "@yunke/browser-control/chrome"
 *
 * type SocketData = { clientId: string }
 *
 * const clients = new ChromeClientManager()
 * let clientSeq = 1
 *
 * const server = Bun.serve<SocketData>({
 *   port: 5173,
 *   websocket: {
 *     open(socket) {
 *       clients.attach(socket, { clientId: socket.data.clientId })
 *     },
 *     message(socket, message) {
 *       clients.handleMessage(socket, message)
 *     },
 *     close(socket) {
 *       clients.detach(socket)
 *     },
 *   },
 *   fetch(request, server) {
 *     const url = new URL(request.url)
 *     if (url.pathname !== "/browser-control") {
 *       return new Response("Not Found", { status: 404 })
 *     }
 *
 *     const clientId = url.searchParams.get("client_id") ?? `chrome-${clientSeq++}`
 *     const upgraded = server.upgrade(request, { data: { clientId } })
 *     return upgraded
 *       ? undefined
 *       : new Response("Expected WebSocket upgrade", { status: 426 })
 *   },
 * })
 *
 * const controller = clients.getController("chrome-1")
 * await controller.navigate({ url: "https://example.com" })
 * ```
 *
 * @example Node server with the `ws` package
 *
 * ```ts
 * import { createServer } from "node:http"
 * import { Buffer } from "node:buffer"
 * import { randomUUID } from "node:crypto"
 * import { WebSocketServer, type RawData } from "ws"
 * import {
 *   ChromeClientManager,
 *   type ChromeIncomingMessage,
 *   type ChromeTransportConnection,
 * } from "@yunke/browser-control/chrome"
 *
 * const clients = new ChromeClientManager()
 * const httpServer = createServer()
 * const wss = new WebSocketServer({ server: httpServer, path: "/browser-control" })
 *
 * wss.on("connection", (socket, request) => {
 *   const clientId = new URL(request.url ?? "/", "ws://localhost")
 *     .searchParams.get("client_id") ?? randomUUID()
 *
 *   const connection: ChromeTransportConnection = {
 *     send: (data) => socket.send(data),
 *     close: (code, reason) => socket.close(code, reason),
 *   }
 *
 *   clients.attach(connection, { clientId })
 *   socket.on("message", (data) => {
 *     clients.handleMessage(connection, toIncomingMessage(data))
 *   })
 *   socket.on("close", () => {
 *     clients.detach(connection)
 *   })
 * })
 *
 * httpServer.listen(5173)
 *
 * function toIncomingMessage(data: RawData): ChromeIncomingMessage {
 *   return Array.isArray(data) ? Buffer.concat(data) : data
 * }
 *
 * const controller = clients.getController("known-client-id")
 * await controller.snapshot({})
 * ```
 */
export class ChromeBrowserController implements ChromeClientController {
  private session: ChromeClientSession

  constructor(session: ChromeClientSession) {
    this.session = session
  }

  get client(): ChromeClientInfo {
    return this.session.info
  }

  get connected(): boolean {
    return this.session.connected
  }

  dispose(): void {
    this.session.dispose()
  }

  create_session(args: ControllerArgs<"create_session">): Promise<ControllerResult<"create_session">> {
    return this.forward("create_session", args)
  }

  close_session(args: ControllerArgs<"close_session">): Promise<ControllerResult<"close_session">> {
    return this.forward("close_session", args)
  }

  navigate(args: ControllerArgs<"navigate">): Promise<ControllerResult<"navigate">> {
    return this.forward("navigate", args)
  }

  navigate_back(args: ControllerArgs<"navigate_back">): Promise<ControllerResult<"navigate_back">> {
    return this.forward("navigate_back", args)
  }

  tabs(args: ControllerArgs<"tabs">): Promise<ControllerResult<"tabs">> {
    return this.forward("tabs", args)
  }

  snapshot(args: ControllerArgs<"snapshot">): Promise<ControllerResult<"snapshot">> {
    return this.forward("snapshot", args)
  }

  get_text(args: ControllerArgs<"get_text">): Promise<ControllerResult<"get_text">> {
    return this.forward("get_text", args)
  }

  network_list(args: ControllerArgs<"network_list">): Promise<ControllerResult<"network_list">> {
    return this.forward("network_list", args)
  }

  network_detail(args: ControllerArgs<"network_detail">): Promise<ControllerResult<"network_detail">> {
    return this.forward("network_detail", args)
  }

  click(args: ControllerArgs<"click">): Promise<ControllerResult<"click">> {
    return this.forward("click", args)
  }

  click_text_by_xy(args: ControllerArgs<"click_text_by_xy">): Promise<ControllerResult<"click_text_by_xy">> {
    return this.forward("click_text_by_xy", args)
  }

  scroll(args: ControllerArgs<"scroll">): Promise<ControllerResult<"scroll">> {
    return this.forward("scroll", args)
  }

  download(args: ControllerArgs<"download">): Promise<ControllerResult<"download">> {
    return this.forward("download", args)
  }

  drag(args: ControllerArgs<"drag">): Promise<ControllerResult<"drag">> {
    return this.forward("drag", args)
  }

  fill_form(args: ControllerArgs<"fill_form">): Promise<ControllerResult<"fill_form">> {
    return this.forward("fill_form", args)
  }

  upload_file(args: ControllerArgs<"upload_file">): Promise<ControllerResult<"upload_file">> {
    return this.forward("upload_file", args)
  }

  handle_dialog(args: ControllerArgs<"handle_dialog">): Promise<ControllerResult<"handle_dialog">> {
    return this.forward("handle_dialog", args)
  }

  hover(args: ControllerArgs<"hover">): Promise<ControllerResult<"hover">> {
    return this.forward("hover", args)
  }

  press(args: ControllerArgs<"press">): Promise<ControllerResult<"press">> {
    return this.forward("press", args)
  }

  type(args: ControllerArgs<"type">): Promise<ControllerResult<"type">> {
    return this.forward("type", args)
  }

  evaluate(args: ControllerArgs<"evaluate">): Promise<ControllerResult<"evaluate">> {
    return this.forward("evaluate", args)
  }

  get_cookies(args: ControllerArgs<"get_cookies">): Promise<ControllerResult<"get_cookies">> {
    return this.forward("get_cookies", args)
  }

  screenshot(args: ControllerArgs<"screenshot">): Promise<ControllerResult<"screenshot">> {
    return this.forward("screenshot", args)
  }

  wait_for(args: ControllerArgs<"wait_for">): Promise<ControllerResult<"wait_for">> {
    return this.forward("wait_for", args)
  }

  private forward<TMethod extends ChromeControllerMethod>(
    method: TMethod,
    args: ControllerArgs<TMethod>,
  ): Promise<ControllerResult<TMethod>> {
    return this.session.sendRequest(method, args)
  }
}
