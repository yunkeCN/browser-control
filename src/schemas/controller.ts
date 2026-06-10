import type * as ClickType from "./actions/click"
import type * as CookiesType from "./actions/cookies"
import type * as DialogType from "./actions/dialog"
import type * as DownloadType from "./actions/download"
import type * as DragType from "./actions/drag"
import type * as EvaluateType from "./actions/evaluate"
import type * as FormType from "./actions/form"
import type * as HoverType from "./actions/hover"
import type * as NavigateType from "./actions/navigate"
import type * as NetworkType from "./actions/network"
import type * as PressType from "./actions/press"
import type * as RunCodeUnsafeType from "./actions/run_code_unsafe"
import type * as ScreenshotType from "./actions/screenshot"
import type * as ScrollType from "./actions/scroll"
import type * as SessionType from "./actions/session"
import type * as SnapshotType from "./actions/snapshot"
import type * as TabsType from "./actions/tabs"
import type * as TypeType from "./actions/type"
import type * as WaitType from "./actions/wait"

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
