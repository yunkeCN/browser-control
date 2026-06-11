import type { BrowserContext, Page, Request, Response } from "playwright"

import type {
  NetworkDetailResult,
  NetworkListArgs,
  NetworkListItem,
  NetworkListResult,
} from "../schemas/actions/network.js"
import { controllerError } from "../schemas/errors.js"

export type NetworkRecord = {
  id: string
  url: string
  method: string | null
  timestamp: number | null
  timestampMs: number | null
  timestampMissing: boolean
  type: string | null
  source: string
  tabId: number | null
  status: "success" | "error" | "pending"
  statusCode: number | null
  statusText: string | null
  mimeType: string | null
  requestBody: string
  responseBdoy: string
  responseBdoyTypeHint?: string
  requestHeaders: Record<string, string>
  responseHeaders: Record<string, string>
  responseBodyLength: number
  responseBodyError: string | null
  bodyPromise?: Promise<void>
}

/** API 类请求的资源类型：页面导航、XHR/Fetch、WebSocket、SSE。图片/CSS/字体/脚本等静态资源不纳入监听。 */
const apiResourceTypes = new Set(["document", "xhr", "fetch", "websocket", "eventsource"])

/** 内存中保留的最大记录数，超出时淘汰最旧的记录。 */
const MAX_RECORDS = 10000

type ListenerDisposer = () => void

/**
 * 将 Playwright 网络事件收敛成稳定的 requestId 记录，供 list/detail/observation 复用。
 */
export class NetworkRecorder {
  private nextId = 1
  private records: NetworkRecord[] = []
  private recordMap = new Map<string, NetworkRecord>()
  private requestIds = new WeakMap<Request, string>()
  private disposers: ListenerDisposer[] = []

  constructor(private getTabIdForPage: (page: Page) => number | null) {}

  attach(context: BrowserContext): void {
    const onRequest = (request: Request) => this.onRequest(request)
    const onResponse = (response: Response) => this.onResponse(response)
    const onRequestFailed = (request: Request) => this.onRequestFailed(request)

    context.on("request", onRequest)
    context.on("response", onResponse)
    context.on("requestfailed", onRequestFailed)

    this.disposers.push(
      () => context.off("request", onRequest),
      () => context.off("response", onResponse),
      () => context.off("requestfailed", onRequestFailed),
    )
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose()
    this.disposers = []
  }

  size(): number {
    return this.records.length
  }

  recordsSince(index: number): NetworkRecord[] {
    return this.records.slice(index)
  }

  async list(args: NetworkListArgs): Promise<NetworkListResult> {
    const filtered: NetworkRecord[] = []
    const now = Date.now()
    const search = args.responseSearch?.toLowerCase()

    for (const record of this.records) {
      // 先用不依赖 body 的条件快速过滤，避免无谓的 IO 等待
      if (args.tabId !== undefined && record.tabId !== args.tabId) continue
      if (args.method && record.method?.toUpperCase() !== args.method.toUpperCase()) continue
      if (args.statusCode !== undefined && record.statusCode !== args.statusCode) continue
      if (args.urlFilter && !record.url.includes(args.urlFilter)) continue
      if (args.lastSeconds !== undefined && record.timestampMs !== null && record.timestampMs < now - args.lastSeconds * 1000) continue

      // 只有需要全文搜索响应体时，才等待 body 下载完成
      if (search) {
        await record.bodyPromise
        if (!record.responseBdoy.toLowerCase().includes(search)) continue
      }

      filtered.push(record)
    }

    const limit = args.limit && args.limit > 0 ? args.limit : 100
    // 时间倒序返回（最新在前）——调用方通常关心"最近发生了什么"，
    // 先取末尾 `limit` 条（保留最新），再 reverse 让 index 0 是最新一条。
    const requests = filtered.slice(-limit).reverse().map(recordToListItem)
    return {
      matched: filtered.length,
      returned: requests.length,
      requests,
    }
  }

  async detail(requestId: string): Promise<NetworkDetailResult> {
    const record = this.recordMap.get(requestId)
    if (!record) {
      throw controllerError("NETWORK_NOT_FOUND", "network_detail", `未找到网络请求: ${requestId}`, { field: "requestId" })
    }
    await record.bodyPromise
    return recordToDetail(record)
  }

  private onRequest(request: Request): void {
    // 只监听 API 类请求（页面导航、XHR/Fetch、WebSocket、SSE），跳过图片/CSS/字体/脚本等静态资源
    if (!apiResourceTypes.has(request.resourceType())) return

    // 过滤与当前页面 host 不一致的跨域请求
    if (!isRequestHostMatchingPage(request)) return

    const id = String(this.nextId++)
    this.requestIds.set(request, id)
    const record: NetworkRecord = {
      id,
      url: request.url(),
      method: request.method(),
      timestamp: request.timing()?.startTime ?? null,
      timestampMs: Date.now(),
      timestampMissing: !request.timing()?.startTime,
      type: request.resourceType(),
      source: "playwright",
      tabId: tabIdForRequest(request, this.getTabIdForPage),
      status: "pending",
      statusCode: null,
      statusText: null,
      mimeType: null,
      requestBody: request.postData() ?? "",
      responseBdoy: "",
      requestHeaders: request.headers(),
      responseHeaders: {},
      responseBodyLength: 0,
      responseBodyError: null,
    }
    this.recordMap.set(id, record)
    this.records.push(record)

    // 超出上限时淘汰最旧的记录
    if (this.records.length > MAX_RECORDS) {
      const removed = this.records.splice(0, this.records.length - MAX_RECORDS)
      for (const r of removed) this.recordMap.delete(r.id)
    }
  }

  private onResponse(response: Response): void {
    const request = response.request()
    const record = this.recordForRequest(request)
    if (!record) return

    const headers = response.headers()
    const contentType = headers["content-type"] ?? null
    record.status = response.status() >= 400 ? "error" : "success"
    record.statusCode = response.status()
    record.statusText = response.statusText()
    record.mimeType = contentType?.split(";")[0]?.trim() ?? null
    record.responseHeaders = headers
    record.responseBdoyTypeHint = isTextualMimeType(contentType) ? "text" : "binary"
    record.bodyPromise = this.captureResponseBody(record, response)
  }

  private onRequestFailed(request: Request): void {
    const record = this.recordForRequest(request)
    if (!record) return

    record.status = "error"
    record.responseBodyError = request.failure()?.errorText ?? "request failed"
  }

  private recordForRequest(request: Request): NetworkRecord | undefined {
    const id = this.requestIds.get(request)
    return id ? this.recordMap.get(id) : undefined
  }

  private async captureResponseBody(record: NetworkRecord, response: Response): Promise<void> {
    if (!canHaveResponseBody(response)) return

    try {
      const body = await response.body()
      record.responseBodyLength = body.length
      if (isTextualMimeType(response.headers()["content-type"])) {
        record.responseBdoy = body.toString("utf8")
      } else {
        record.responseBdoy = body.toString("base64")
      }
    } catch (error) {
      record.responseBodyError = error instanceof Error ? error.message : String(error)
    }
  }
}

export function recordToListItem(record: NetworkRecord): NetworkListItem {
  return {
    id: record.id,
    url: record.url,
    method: record.method,
    timestamp: record.timestamp,
    timestampMs: record.timestampMs,
    timestampMissing: record.timestampMissing,
    type: record.type,
    source: record.source,
    tabId: record.tabId,
    status: record.status,
    statusCode: record.statusCode,
    statusText: record.statusText,
    mimeType: record.mimeType,
    requestBody: record.requestBody || undefined,
    responseBdoyTypeHint: record.responseBdoyTypeHint,
    bodyLength: record.responseBodyLength,
    hasBody: record.responseBdoy.length > 0,
    bodyError: record.responseBodyError,
  }
}

export function recordToDetail(record: NetworkRecord): NetworkDetailResult {
  return {
    id: record.id,
    url: record.url,
    method: record.method,
    tabId: record.tabId,
    status: record.status,
    statusCode: record.statusCode,
    statusText: record.statusText,
    requestBody: record.requestBody,
    responseBdoy: record.responseBdoy,
    responseBdoyTypeHint: record.responseBdoyTypeHint,
    requestHeaders: record.requestHeaders,
    responseHeaders: record.responseHeaders,
    responseBodyLength: record.responseBodyLength,
    responseBodyError: record.responseBodyError,
  }
}

function tabIdForRequest(request: Request, getTabIdForPage: (page: Page) => number | null): number | null {
  try {
    return getTabIdForPage(request.frame().page())
  } catch {
    return null
  }
}

function canHaveResponseBody(response: Response): boolean {
  const status = response.status()
  return status !== 204 && status !== 304 && !(status >= 100 && status < 200)
}

/** 检查请求 URL 的 host 是否与所属页面的 host 一致。不一致时跳过记录。 */
function isRequestHostMatchingPage(request: Request): boolean {
  try {
    const page = request.frame().page()
    const pageUrl = page.url()
    const pageHost = new URL(pageUrl).host
    if (!pageHost) return true // 页面 host 无意义（about:blank 等），不过滤
    const reqHost = new URL(request.url()).host
    if (!reqHost) return true
    return reqHost === pageHost
  } catch {
    return true // URL 解析失败或 frame 已分离，不过滤
  }
}

function isTextualMimeType(contentType: string | null | undefined): boolean {
  if (!contentType) return false
  const mimeType = contentType.split(";")[0]?.trim().toLowerCase() ?? ""
  return mimeType.startsWith("text/")
    || mimeType.includes("json")
    || mimeType.includes("xml")
    || mimeType.includes("javascript")
    || mimeType.includes("x-www-form-urlencoded")
}
