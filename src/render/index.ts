import type BrowserController from "../schemas/controller.js"
import type { PlaywrightController } from "../schemas/controller.js"

import { renderClick } from "./click.js"
import { renderClickTextByXy } from "./click_text_by_xy.js"
import { renderCloseSession } from "./close_session.js"
import { renderCreateSession } from "./create_session.js"
import { renderDownload } from "./download.js"
import { renderDrag } from "./drag.js"
import { renderEvaluate } from "./evaluate.js"
import { renderFillForm } from "./fill_form.js"
import { renderGetCookies } from "./get_cookies.js"
import { renderGetText } from "./get_text.js"
import { renderHandleDialog } from "./handle_dialog.js"
import { renderHover } from "./hover.js"
import { renderNavigate } from "./navigate.js"
import { renderNavigateBack } from "./navigate_back.js"
import { renderNetworkDetail } from "./network_detail.js"
import { renderNetworkList } from "./network_list.js"
import { renderPress } from "./press.js"
import { renderRunCodeUnsafe } from "./run_code_unsafe.js"
import { renderScreenshot } from "./screenshot.js"
import { renderScroll } from "./scroll.js"
import { renderSnapshot } from "./snapshot.js"
import { renderTabs } from "./tabs.js"
import { renderType } from "./type.js"
import { renderUploadFile } from "./upload_file.js"
import { renderWaitFor } from "./wait_for.js"
import type { RenderFn } from "./shared/types.js"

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

export type { RenderFn } from "./shared/types.js"
export type { RenderOptions } from "./shared/options.js"
export { renderArtifactFormatGuide } from "./shared/format_guide.js"
