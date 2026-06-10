import type BrowserController from "../schemas/controller"
import type { PlaywrightController } from "../schemas/controller"

import { renderClick } from "./click"
import { renderClickTextByXy } from "./click_text_by_xy"
import { renderCloseSession } from "./close_session"
import { renderCreateSession } from "./create_session"
import { renderDownload } from "./download"
import { renderDrag } from "./drag"
import { renderEvaluate } from "./evaluate"
import { renderFillForm } from "./fill_form"
import { renderGetCookies } from "./get_cookies"
import { renderGetText } from "./get_text"
import { renderHandleDialog } from "./handle_dialog"
import { renderHover } from "./hover"
import { renderNavigate } from "./navigate"
import { renderNavigateBack } from "./navigate_back"
import { renderNetworkDetail } from "./network_detail"
import { renderNetworkList } from "./network_list"
import { renderPress } from "./press"
import { renderRunCodeUnsafe } from "./run_code_unsafe"
import { renderScreenshot } from "./screenshot"
import { renderScroll } from "./scroll"
import { renderSnapshot } from "./snapshot"
import { renderTabs } from "./tabs"
import { renderType } from "./type"
import { renderUploadFile } from "./upload_file"
import { renderWaitFor } from "./wait_for"
import type { RenderFn } from "./shared/types"

export type MethodName = keyof BrowserController
export type PlaywrightMethodName = keyof PlaywrightController

/**
 * 编译期保证：每个 PlaywrightController 方法（含 BrowserController 基础方法
 * 与 Playwright 专属方法）都有对应的 renderer，且 renderer 的 `result` 参数
 * 类型与方法返回值匹配。
 */
type Renderers = {
  [K in PlaywrightMethodName]: RenderFn<Awaited<ReturnType<PlaywrightController[K]>>>
}

export const renderers = {
  create_session: renderCreateSession,
  close_session: renderCloseSession,
  navigate: renderNavigate,
  navigate_back: renderNavigateBack,
  tabs: renderTabs,
  snapshot: renderSnapshot,
  get_text: renderGetText,
  network_list: renderNetworkList,
  network_detail: renderNetworkDetail,
  click: renderClick,
  click_text_by_xy: renderClickTextByXy,
  scroll: renderScroll,
  download: renderDownload,
  drag: renderDrag,
  fill_form: renderFillForm,
  upload_file: renderUploadFile,
  handle_dialog: renderHandleDialog,
  hover: renderHover,
  press: renderPress,
  type: renderType,
  evaluate: renderEvaluate,
  run_code_unsafe: renderRunCodeUnsafe,
  screenshot: renderScreenshot,
  wait_for: renderWaitFor,
  get_cookies: renderGetCookies,
} satisfies Renderers

export type { RenderFn } from "./shared/types"
export { renderArtifactFormatGuide } from "./shared/format_guide"
