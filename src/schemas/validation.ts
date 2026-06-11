import { access } from "node:fs/promises"

import { controllerError } from "./errors.js"

// ---------------------------------------------------------------------------
// 内部常量
// ---------------------------------------------------------------------------

const allowedButtons = ["left", "right", "middle"] as const
const allowedModifiers = ["Alt", "Control", "Meta", "Shift"] as const
const allowedScreenshotFormats = ["png", "jpeg", "webp"] as const
const allowedTabActions = ["list", "close", "select"] as const

// ---------------------------------------------------------------------------
// 底层断言（模块内部复用，不外露）
// ---------------------------------------------------------------------------

function assertPlainObject(value: unknown, method: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw controllerError("INVALID_ARGUMENT", method, "参数必须是对象")
  }
}

function assertNonEmptyString(value: unknown, method: string, field: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw controllerError("INVALID_ARGUMENT", method, `${field} 必须是非空字符串`, { field })
  }
}

function assertOptionalNumber(value: unknown, method: string, field: string): void {
  if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
    throw controllerError("INVALID_ARGUMENT", method, `${field} 必须是有限数字`, { field })
  }
}

function assertPositiveInteger(value: unknown, method: string, field: string): asserts value is number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw controllerError("INVALID_ARGUMENT", method, `${field} 必须是正整数`, { field })
  }
}

function assertUrl(value: unknown, method: string, field: string): asserts value is string {
  assertNonEmptyString(value, method, field)
  try {
    new URL(value)
  } catch (error) {
    throw controllerError("INVALID_ARGUMENT", method, `${field} 必须是完整 URL`, { field, cause: error })
  }
}

function assertOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  method: string,
  field: string,
): asserts value is T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw controllerError("INVALID_ARGUMENT", method, `${field} 必须是 ${allowed.join(" | ")} 之一`, { field })
  }
}

function assertOptionalOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  method: string,
  field: string,
): void {
  if (value !== undefined) assertOneOf(value, allowed, method, field)
}

function assertOptionalBoolean(value: unknown, method: string, field: string): void {
  if (value !== undefined && typeof value !== "boolean") {
    throw controllerError("INVALID_ARGUMENT", method, `${field} 必须是布尔值`, { field })
  }
}

// ---------------------------------------------------------------------------
// click 系列共享的辅助校验
// ---------------------------------------------------------------------------

type BaseClickArgs = {
  obsSeconds?: number
  force?: boolean
  clickCount?: number
  modifiers?: string[]
  button?: string
}

function validateBaseClickArgs(args: Record<string, unknown>, method: string): void {
  assertOptionalNumber(args.obsSeconds, method, "obsSeconds")
  assertOptionalBoolean(args.force, method, "force")
  if (args.clickCount !== undefined) assertPositiveInteger(args.clickCount, method, "clickCount")
  assertOptionalOneOf(args.button, allowedButtons, method, "button")
  if (args.modifiers !== undefined) {
    if (!Array.isArray(args.modifiers)) {
      throw controllerError("INVALID_ARGUMENT", method, "modifiers 必须是数组", { field: "modifiers" })
    }
    for (const m of args.modifiers) assertOneOf(m, allowedModifiers, method, "modifiers")
  }
}

// ---------------------------------------------------------------------------
// 对外的工具函数
// ---------------------------------------------------------------------------

export function normalizeSessionName(name: string | undefined): string {
  const trimmed = name?.trim()
  return trimmed || "default"
}

export function parseTabId(tabId: string | number | undefined, method: string, required = false): number | undefined {
  if (tabId === undefined || tabId === "") {
    if (required) throw controllerError("INVALID_ARGUMENT", method, "tabId 必须提供", { field: "tabId" })
    return undefined
  }
  const parsed = typeof tabId === "number" ? tabId : Number(tabId)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw controllerError("INVALID_ARGUMENT", method, "tabId 必须是正整数", { field: "tabId" })
  }
  return parsed
}

export function parseObsSeconds(value: number | undefined, fallbackSeconds = 0.5): number {
  if (value === undefined) return fallbackSeconds
  if (!Number.isFinite(value) || value < 0) return fallbackSeconds
  return Math.min(value, 10)
}

// ---------------------------------------------------------------------------
// 按方法维度的参数校验器
// ---------------------------------------------------------------------------

// --- session ---

export function validateCreateSession(args: unknown): { name: string } {
  assertPlainObject(args, "create_session")
  assertNonEmptyString((args as Record<string, unknown>).name, "create_session", "name")
  return { name: (args as Record<string, unknown>).name as string }
}

export function validateCloseSession(args: unknown): { name?: string } {
  assertPlainObject(args, "close_session")
  return args as { name?: string }
}

// --- navigate ---

export function validateNavigate(args: unknown): { url: string; newTab?: boolean; timeoutMs?: number } {
  assertPlainObject(args, "navigate")
  const obj = args as Record<string, unknown>
  assertUrl(obj.url, "navigate", "url")
  assertOptionalBoolean(obj.newTab, "navigate", "newTab")
  if (obj.timeoutMs !== undefined) assertPositiveInteger(obj.timeoutMs, "navigate", "timeoutMs")
  return args as { url: string; newTab?: boolean; timeoutMs?: number }
}

export function validateNavigateBack(args: unknown): { tabId: number } {
  assertPlainObject(args, "navigate_back")
  const tabId = parseTabId((args as Record<string, unknown>).tabId as string | number | undefined, "navigate_back", true)!
  return { tabId }
}

// --- tabs ---

export function validateTabs(args: unknown): { action: "list" | "close" | "select"; tabId?: string; match?: string } {
  assertPlainObject(args, "tabs")
  const obj = args as Record<string, unknown>
  assertOneOf(obj.action, allowedTabActions, "tabs", "action")
  return args as { action: "list" | "close" | "select"; tabId?: string; match?: string }
}

// --- snapshot ---

export function validateSnapshot(args: unknown): {
  tabId?: number
  filter: {
    boxes?: boolean
    roles?: string[]
    tags?: string[]
    textIncludes?: string
    visibleTextOnly?: boolean
    viewportOnly?: boolean
  }
} {
  assertPlainObject(args, "snapshot")
  const { tabId, ...filter } = args as Record<string, unknown>
  const parsedTabId = parseTabId(tabId as string | number | undefined, "snapshot", false)
  return { tabId: parsedTabId, filter: filter as ReturnType<typeof validateSnapshot>["filter"] }
}

// --- get_text ---

export function validateGetText(args: unknown): { target?: string; element?: string } {
  assertPlainObject(args, "get_text")
  return args as { target?: string; element?: string }
}

// --- network ---

export function validateNetworkList(args: unknown): {
  tabId?: number
  method?: string
  statusCode?: number
  urlFilter?: string
  responseSearch?: string
  limit?: number
  lastSeconds?: number
} {
  assertPlainObject(args, "network_list")
  const obj = args as Record<string, unknown>
  if (obj.tabId !== undefined) parseTabId(obj.tabId as string | number | undefined, "network_list", false)
  if (obj.statusCode !== undefined) assertPositiveInteger(obj.statusCode, "network_list", "statusCode")
  if (obj.limit !== undefined) assertPositiveInteger(obj.limit, "network_list", "limit")
  if (obj.lastSeconds !== undefined) assertOptionalNumber(obj.lastSeconds, "network_list", "lastSeconds")
  return obj as ReturnType<typeof validateNetworkList>
}

export function validateNetworkDetail(args: unknown): { requestId: string } {
  assertPlainObject(args, "network_detail")
  assertNonEmptyString((args as Record<string, unknown>).requestId, "network_detail", "requestId")
  return { requestId: (args as Record<string, unknown>).requestId as string }
}

// --- click ---

export function validateClick(args: unknown): {
  target?: string
  element?: string
  scrollToViewFirst?: boolean
  obsSeconds?: number
  force?: boolean
  clickCount?: number
  modifiers?: string[]
  button?: string
  interceptRequests?: { filter?: string; startIndex?: number; maxRequests?: number }
} {
  assertPlainObject(args, "click")
  const obj = args as Record<string, unknown>
  validateBaseClickArgs(obj, "click")
  assertOptionalBoolean(obj.scrollToViewFirst, "click", "scrollToViewFirst")
  return obj as ReturnType<typeof validateClick>
}

export function validateClickTextByXy(args: unknown): {
  text: string
  x: number
  y: number
  roles?: string[]
  obsSeconds?: number
  force?: boolean
  clickCount?: number
  modifiers?: string[]
  button?: string
  interceptRequests?: { filter?: string; startIndex?: number; maxRequests?: number }
} {
  assertPlainObject(args, "click_text_by_xy")
  const obj = args as Record<string, unknown>
  assertNonEmptyString(obj.text, "click_text_by_xy", "text")
  if (typeof obj.x !== "number" || !Number.isFinite(obj.x)) throw controllerError("INVALID_ARGUMENT", "click_text_by_xy", "x 必须是有限数字", { field: "x" })
  if (typeof obj.y !== "number" || !Number.isFinite(obj.y)) throw controllerError("INVALID_ARGUMENT", "click_text_by_xy", "y 必须是有限数字", { field: "y" })
  validateBaseClickArgs(obj, "click_text_by_xy")
  return obj as ReturnType<typeof validateClickTextByXy>
}

// --- scroll ---

export function validateScroll(args: unknown): {
  deltaX?: number
  deltaY?: number
  obsSeconds?: number
  mousePosition?: { in_target: string } | { pointX: number; pointY: number }
} {
  assertPlainObject(args, "scroll")
  const obj = args as Record<string, unknown>
  assertOptionalNumber(obj.deltaX, "scroll", "deltaX")
  assertOptionalNumber(obj.deltaY, "scroll", "deltaY")
  assertOptionalNumber(obj.obsSeconds, "scroll", "obsSeconds")
  if (obj.mousePosition !== undefined) {
    if (typeof obj.mousePosition !== "object" || obj.mousePosition === null) {
      throw controllerError("INVALID_ARGUMENT", "scroll", "mousePosition 必须是对象", { field: "mousePosition" })
    }
  }
  return obj as ReturnType<typeof validateScroll>
}

// --- download ---

export function validateDownload(args: unknown): {
  url: string
  filename?: string
  saveAs?: boolean
} {
  assertPlainObject(args, "download")
  const obj = args as Record<string, unknown>
  assertUrl(obj.url, "download", "url")
  assertOptionalBoolean(obj.saveAs, "download", "saveAs")
  return obj as ReturnType<typeof validateDownload>
}

// --- drag ---

export function validateDrag(args: unknown): {
  startX: number; startY: number; endX: number; endY: number
} | {
  startTarget: string; endTarget: string
} | {
  startTarget: string; endX: number; endY: number
} {
  assertPlainObject(args, "drag")
  const obj = args as Record<string, unknown>
  const isPoint = typeof obj.startX === "number" && typeof obj.startY === "number" && typeof obj.endX === "number" && typeof obj.endY === "number"
  const isTarget = typeof obj.startTarget === "string" && typeof obj.endTarget === "string"
  const isHybrid = typeof obj.startTarget === "string" && typeof obj.endX === "number" && typeof obj.endY === "number" && !("endTarget" in obj)
  if (!isPoint && !isTarget && !isHybrid) {
    throw controllerError("INVALID_ARGUMENT", "drag", "必须提供 (startX, startY, endX, endY) 或 (startTarget, endTarget) 或 (startTarget, endX, endY)", { field: "startTarget" })
  }
  return obj as ReturnType<typeof validateDrag>
}

// --- fill_form ---

export function validateFillForm(args: unknown): {
  fields: Array<{
    name: string
    type: string
    value: string
    inputTarget?: string
    inputElement?: string
  }>
} {
  assertPlainObject(args, "fill_form")
  const obj = args as Record<string, unknown>
  if (!Array.isArray(obj.fields) || obj.fields.length === 0) {
    throw controllerError("INVALID_ARGUMENT", "fill_form", "fields 必须至少包含一个字段", { field: "fields" })
  }
  for (const field of obj.fields) {
    if (!field || typeof field !== "object") throw controllerError("INVALID_ARGUMENT", "fill_form", "fields 中每项必须是对象", { field: "fields" })
    assertNonEmptyString((field as Record<string, unknown>).name, "fill_form", "fields[].name")
    assertNonEmptyString((field as Record<string, unknown>).value, "fill_form", "fields[].value")
  }
  return obj as unknown as ReturnType<typeof validateFillForm>
}

// --- upload_file ---

export async function validateUploadFile(args: unknown): Promise<{
  inputTarget?: string
  inputElement?: string
  paths: string[]
}> {
  assertPlainObject(args, "upload_file")
  const obj = args as Record<string, unknown>
  if (!Array.isArray(obj.paths) || obj.paths.length === 0) {
    throw controllerError("INVALID_ARGUMENT", "upload_file", "paths 必须至少包含一个文件路径", { field: "paths" })
  }
  for (const p of obj.paths) assertNonEmptyString(p, "upload_file", "paths")
  if (!obj.inputTarget && !obj.inputElement) {
    throw controllerError("INVALID_ARGUMENT", "upload_file", "必须提供 inputTarget 或 inputElement", { field: "inputTarget" })
  }
  // 校验文件可读性
  for (const filePath of obj.paths as string[]) {
    try {
      await access(filePath)
    } catch (error) {
      throw controllerError("INVALID_ARGUMENT", "upload_file", `文件不可读取: ${filePath}`, { field: "paths", cause: error })
    }
  }
  return obj as unknown as Awaited<ReturnType<typeof validateUploadFile>>
}

// --- handle_dialog ---

export function validateHandleDialog(args: unknown): {
  accept: boolean
  promptText?: string
} {
  assertPlainObject(args, "handle_dialog")
  const obj = args as Record<string, unknown>
  if (typeof obj.accept !== "boolean") throw controllerError("INVALID_ARGUMENT", "handle_dialog", "accept 必须是布尔值", { field: "accept" })
  return { accept: obj.accept as boolean, promptText: obj.promptText as string | undefined }
}

// --- hover ---

export function validateHover(args: unknown): {
  target?: string
  element?: string
} {
  assertPlainObject(args, "hover")
  return args as { target?: string; element?: string }
}

// --- press ---

export function validatePress(args: unknown): {
  target?: string
  element?: string
  key: string
  modifiers?: string[]
  obsSeconds?: number
} {
  assertPlainObject(args, "press")
  const obj = args as Record<string, unknown>
  assertNonEmptyString(obj.key, "press", "key")
  if (obj.modifiers !== undefined) {
    if (!Array.isArray(obj.modifiers)) throw controllerError("INVALID_ARGUMENT", "press", "modifiers 必须是数组", { field: "modifiers" })
    for (const m of obj.modifiers) assertOneOf(m, allowedModifiers, "press", "modifiers")
  }
  assertOptionalNumber(obj.obsSeconds, "press", "obsSeconds")
  return obj as ReturnType<typeof validatePress>
}

// --- type ---

export function validateType(args: unknown): {
  target?: string
  element?: string
  text: string
  submit?: boolean
  slowly?: boolean
  obsSeconds?: number
} {
  assertPlainObject(args, "type")
  const obj = args as Record<string, unknown>
  assertNonEmptyString(obj.text, "type", "text")
  assertOptionalBoolean(obj.submit, "type", "submit")
  assertOptionalBoolean(obj.slowly, "type", "slowly")
  assertOptionalNumber(obj.obsSeconds, "type", "obsSeconds")
  return obj as ReturnType<typeof validateType>
}

// --- evaluate ---

export function validateEvaluate(args: unknown): {
  target?: string
  element?: string
  function: string
} {
  assertPlainObject(args, "evaluate")
  const obj = args as Record<string, unknown>
  assertNonEmptyString(obj.function, "evaluate", "function")
  return obj as ReturnType<typeof validateEvaluate>
}

// --- run_code_unsafe ---

export function validateRunCodeUnsafe(args: unknown): {
  code?: string
  filename?: string
  obsSeconds?: number
} {
  assertPlainObject(args, "run_code_unsafe")
  const obj = args as Record<string, unknown>
  if (obj.code !== undefined) assertNonEmptyString(obj.code, "run_code_unsafe", "code")
  if (obj.filename !== undefined) assertNonEmptyString(obj.filename, "run_code_unsafe", "filename")
  if (!obj.code && !obj.filename) {
    throw controllerError("INVALID_ARGUMENT", "run_code_unsafe", "必须提供 code 或 filename", { field: "code" })
  }
  assertOptionalNumber(obj.obsSeconds, "run_code_unsafe", "obsSeconds")
  return obj as ReturnType<typeof validateRunCodeUnsafe>
}

// --- get_cookies ---

export function validateGetCookies(args: unknown): { tabId?: number } {
  assertPlainObject(args, "get_cookies")
  const parsedTabId = parseTabId((args as Record<string, unknown>).tabId as string | number | undefined, "get_cookies", false)
  return { tabId: parsedTabId }
}

// --- wait_for ---

export function validateWaitFor(args: unknown): {
  text?: string
  textGone?: string
  time?: number
  timeoutMs?: number
} {
  assertPlainObject(args, "wait_for")
  const obj = args as Record<string, unknown>
  if (!obj.text && !obj.textGone && obj.time === undefined) {
    throw controllerError("INVALID_ARGUMENT", "wait_for", "必须提供 text、textGone 或 time 中的至少一个")
  }
  if (obj.text !== undefined) assertNonEmptyString(obj.text, "wait_for", "text")
  if (obj.textGone !== undefined) assertNonEmptyString(obj.textGone, "wait_for", "textGone")
  if (obj.time !== undefined) {
    if (typeof obj.time !== "number" || !Number.isFinite(obj.time) || obj.time <= 0) {
      throw controllerError("INVALID_ARGUMENT", "wait_for", "time 必须是正数", { field: "time" })
    }
  }
  if (obj.timeoutMs !== undefined) assertPositiveInteger(obj.timeoutMs, "wait_for", "timeoutMs")
  return obj as ReturnType<typeof validateWaitFor>
}

// --- screenshot ---

export function validateScreenshot(args: unknown): {
  tabId?: number
  format?: string
  quality?: number
  clip?: { x: number; y: number; width: number; height: number; scale?: number }
  fullPage?: boolean
} {
  assertPlainObject(args, "screenshot")
  const obj = args as Record<string, unknown>
  assertOptionalOneOf(obj.format, allowedScreenshotFormats, "screenshot", "format")
  if (obj.quality !== undefined) {
    if (typeof obj.quality !== "number" || obj.quality < 0 || obj.quality > 100) {
      throw controllerError("INVALID_ARGUMENT", "screenshot", "quality 必须是 0-100 之间的数字", { field: "quality" })
    }
  }
  assertOptionalBoolean(obj.fullPage, "screenshot", "fullPage")
  if (obj.clip !== undefined) {
    if (typeof obj.clip !== "object" || obj.clip === null) throw controllerError("INVALID_ARGUMENT", "screenshot", "clip 必须是对象", { field: "clip" })
    const clip = obj.clip as Record<string, unknown>
    if (typeof clip.x !== "number" || typeof clip.y !== "number" || typeof clip.width !== "number" || typeof clip.height !== "number") {
      throw controllerError("INVALID_ARGUMENT", "screenshot", "clip 必须包含 x, y, width, height", { field: "clip" })
    }
  }
  return obj as ReturnType<typeof validateScreenshot>
}
