import type * as ClickType from "./actions/click.js"
import type * as CookiesType from "./actions/cookies.js"
import type * as DialogType from "./actions/dialog.js"
import type * as DownloadType from "./actions/download.js"
import type * as DragType from "./actions/drag.js"
import type * as EvaluateType from "./actions/evaluate.js"
import type * as FormType from "./actions/form.js"
import type * as HoverType from "./actions/hover.js"
import type * as NavigateType from "./actions/navigate.js"
import type * as NetworkType from "./actions/network.js"
import type * as PressType from "./actions/press.js"
import type * as RunCodeUnsafeType from "./actions/run_code_unsafe.js"
import type * as ScreenshotType from "./actions/screenshot.js"
import type * as ScrollType from "./actions/scroll.js"
import type * as SessionType from "./actions/session.js"
import type * as SnapshotType from "./actions/snapshot.js"
import type * as TabsType from "./actions/tabs.js"
import type * as TypeType from "./actions/type.js"
import type * as WaitType from "./actions/wait.js"

export default interface BrowserController {
  // page actions
  create_session(args: SessionType.CreateSessionArgs) : Promise<SessionType.CreateSessionResult>
  close_session(args: SessionType.CloseSessionArgs) : Promise<SessionType.CloseSessionResult>
  navigate(args: NavigateType.NavigateArgs): Promise<NavigateType.NavigateResult>
  navigate_back(args: NavigateType.NavigateBackArgs) : Promise<NavigateType.NavigateBackResult>
  tabs(args: TabsType.TabsArgs) : Promise<TabsType.TabsResult>
  
  // page state
  snapshot(args: SnapshotType.SnapshotArgs) : Promise<SnapshotType.SnapshotResult>
  get_text(args: SnapshotType.GetTextArgs) : Promise<SnapshotType.GetTextResult>
  network_list(args: NetworkType.NetworkListArgs) : Promise<NetworkType.NetworkListResult>
  network_detail(args: NetworkType.NetworkDetailArgs) : Promise<NetworkType.NetworkDetailResult>

  // interactions
  click(args: ClickType.ClickArgs) : Promise<ClickType.ClickResult>
  click_text_by_xy(args: ClickType.ClickTextByXyArgs) : Promise<ClickType.ClickResult>
  scroll(args: ScrollType.ScrollArgs) : Promise<ScrollType.ScrollResult>
  download(args: DownloadType.DownloadArgs) : Promise<DownloadType.DownloadResult>
  drag(args: DragType.DragArgs) : Promise<DragType.DragResult>
  fill_form(args: FormType.FillFormArgs) : Promise<FormType.FillFormResult>
  upload_file(args: FormType.UploadFileArgs) : Promise<FormType.UploadFileResult>
  handle_dialog(args: DialogType.HandleDialogArgs) : Promise<DialogType.HandleDialogResult>
  hover(args: HoverType.HoverArgs) : Promise<HoverType.HoverResult>
  press(args: PressType.PressArgs) : Promise<PressType.PressResult>
  type(args: TypeType.TypeArgs) : Promise<TypeType.TypeResult>
  evaluate(args: EvaluateType.EvaluateArgs) : Promise<EvaluateType.EvaluateResult>
  screenshot(args: ScreenshotType.ScreenshotArgs) : Promise<ScreenshotType.ScreenshotResult>

  // wait
  wait_for(args: WaitType.WaitForArgs) : Promise<WaitType.WaitForResult>

  // cookies
  get_cookies(args: CookiesType.GetCookiesArgs) : Promise<CookiesType.GetCookiesResult>
}

interface PlaywrightController extends BrowserController {
  /**
   * Run a Playwright code snippet.
   *
   * **Unsafe**：在 Playwright server 进程里执行任意 JavaScript，等同于 RCE。
   * 入参的 `code` 必须是一个形如 `async (page) => { ... }` 的函数字面量，会被 eval 后
   * 传入当前活动 page 调用；若提供 `filename`，则从磁盘加载脚本内容，`code` 被忽略。
   */
  run_code_unsafe(args: RunCodeUnsafeType.RunCodeUnsafeArgs): Promise<RunCodeUnsafeType.RunCodeUnsafeResult>
}

export type { PlaywrightController, BrowserController }
