import type BrowserController from "../schemas/controller.js"
import type {
  WsBridge,
  ChromeControllerMethod,
  ControllerArgs,
  ControllerResult,
} from "./protocol.js"

/**
 * Chrome 插件版 BrowserController。
 *
 * 控制器侧只负责把 BrowserController 方法名和参数通过 WsBridge 发给插件，
 * 插件执行真实浏览器逻辑后，再把返回值按同一个 request id 回传。
 */
export class ChromeBrowserController implements BrowserController {
  private bridge: WsBridge

  constructor(bridge: WsBridge) {
    this.bridge = bridge
  }

  get endpoint(): string {
    return this.bridge.endpoint
  }

  get connected(): boolean {
    return this.bridge.connected
  }

  async waitForConnection(timeoutMs?: number): Promise<void> {
    await this.bridge.waitForConnection(timeoutMs)
  }

  dispose(): void {
    this.bridge.dispose()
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
    return this.bridge.request("browser-control.request", method, args)
  }
}


