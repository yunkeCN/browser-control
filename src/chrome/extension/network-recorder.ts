import type { NetworkDetailResult, NetworkListArgs, NetworkListItem, NetworkListResult } from "../../schemas/actions/network.js"
import type { CdpSession } from "./cdp-transport.js"
import { controllerError } from "./errors.js"

// ---------------------------------------------------------------------------
// Internal record
// ---------------------------------------------------------------------------

type NetworkRecord = NetworkListItem & {
  requestHeaders: Record<string, string>
  responseHeaders: Record<string, string>
  requestBody: string
  responseBody: string
  responseBodyError: string | null
}

const maxRecords = 1000

// ---------------------------------------------------------------------------
// CDP Network event parameter types (subset)
// ---------------------------------------------------------------------------

type CdpRequest = {
  url: string
  method: string
  headers?: Record<string, string>
  postData?: string
}

type CdpResponse = {
  url: string
  status: number
  statusText: string
  headers?: Record<string, string>
  mimeType: string
  encodedDataLength: number
}

type RequestWillBeSentParams = {
  requestId: string
  request: CdpRequest
  timestamp: number
  wallTime: number
  type: string
  frameId?: string
}

type ResponseReceivedParams = {
  requestId: string
  response: CdpResponse
  timestamp: number
  type: string
}

type LoadingFinishedParams = {
  requestId: string
  timestamp: number
  encodedDataLength: number
}

type LoadingFailedParams = {
  requestId: string
  timestamp: number
  type: string
  errorText: string
  canceled?: boolean
}

// ---------------------------------------------------------------------------
// CdpNetworkRecorder
// ---------------------------------------------------------------------------

export class CdpNetworkRecorder {
  private records: NetworkRecord[] = []
  private byRequestId = new Map<string, NetworkRecord>()
  private getTabUrl?: (tabId: number) => string | undefined

  /** Set a resolver that returns the current page URL for a tab. Used to filter out cross-host requests. */
  setTabUrlResolver(resolver: (tabId: number) => string | undefined): void {
    this.getTabUrl = resolver
  }

  /** Enable Network domain on session and start recording. */
  attach(session: CdpSession, tabId: number): void {
    // Fire-and-forget enable; events arrive async
    session.send("Network.enable", {
      maxTotalBufferSize: 10000000,
      maxResourceBufferSize: 5000000,
    }).catch(() => undefined)

    session.on("Network.requestWillBeSent", (raw) => {
      const params = raw as RequestWillBeSentParams
      this.onRequestWillBeSent(tabId, params)
    })

    session.on("Network.responseReceived", (raw) => {
      this.onResponseReceived(raw as ResponseReceivedParams)
    })

    session.on("Network.loadingFinished", (raw) => {
      this.onLoadingFinished(raw as LoadingFinishedParams)
    })

    session.on("Network.loadingFailed", (raw) => {
      this.onLoadingFailed(raw as LoadingFailedParams)
    })
  }

  // -- queries --

  size(): number {
    return this.records.length
  }

  recordsSince(index: number, tabIds?: Set<number>): Array<{ id: string; url: string; responded: boolean }> {
    return this.records
      .slice(index)
      .filter((r) => !tabIds || (r.tabId !== null && tabIds.has(r.tabId)))
      .map((r) => ({ id: r.id, url: r.url, responded: r.status !== "pending" }))
  }

  list(args: NetworkListArgs, tabIds?: Set<number>): NetworkListResult {
    const now = Date.now()
    let requests = this.records.filter((r) => !tabIds || (r.tabId !== null && tabIds.has(r.tabId)))

    if (args.tabId !== undefined) requests = requests.filter((r) => r.tabId === args.tabId)
    const method = args.method?.toUpperCase()
    if (method) requests = requests.filter((r) => r.method === method)
    if (args.statusCode !== undefined) requests = requests.filter((r) => r.statusCode === args.statusCode)
    if (args.urlFilter) requests = requests.filter((r) => r.url.includes(args.urlFilter!))
    if (args.lastSeconds !== undefined) {
      const since = now - Math.max(args.lastSeconds, 0) * 1000
      requests = requests.filter((r) => (r.timestampMs ?? 0) >= since)
    }
    if (args.responseSearch) {
      const needle = args.responseSearch.toLowerCase()
      requests = requests.filter((r) =>
        `${r.requestBody}\n${r.responseBody}`.toLowerCase().includes(needle),
      )
    }

    const matched = requests.length
    const limit = args.limit && args.limit > 0 ? args.limit : matched
    // 时间倒序返回（最新在前）——与 playwright controller 保持一致的契约，
    // 调用方通常关心"最近发生了什么"。
    const result = requests.slice(-limit).reverse().map(stripRecord)
    return {
      matched,
      returned: result.length,
      requests: result,
    }
  }

  detail(requestId: string): NetworkDetailResult {
    const record = this.byRequestId.get(requestId)
    if (!record) throw controllerError("NETWORK_NOT_FOUND", "network_detail", `Request not found: ${requestId}`, { field: "requestId" })

    return {
      id: record.id,
      url: record.url,
      method: record.method,
      tabId: record.tabId,
      status: record.status,
      statusCode: record.statusCode,
      statusText: record.statusText,
      requestBody: record.requestBody,
      responseBody: record.responseBody,
      responseBodyTypeHint: record.responseBodyTypeHint,
      requestHeaders: record.requestHeaders,
      responseHeaders: record.responseHeaders,
      responseBodyLength: record.responseBody.length,
      responseBodyError: record.responseBodyError,
    }
  }

  /** Fetch a response body via CDP.  Caller provides the session for the relevant tab. */
  async fetchResponseBody(
    session: CdpSession,
    requestId: string,
  ): Promise<{ body: string; base64Encoded: boolean }> {
    return await session.send<{ body: string; base64Encoded: boolean }>(
      "Network.getResponseBody",
      { requestId },
    )
  }

  /** Fetch a request body (POST data) via CDP. */
  async fetchRequestBody(
    session: CdpSession,
    requestId: string,
  ): Promise<string> {
    const result = await session.send<{ postData: string }>(
      "Network.getRequestPostData",
      { requestId },
    )
    return result.postData ?? ""
  }

  /** Remove all records for a tab (called when tab is closed). */
  removeTab(tabId: number): void {
    this.records = this.records.filter((r) => r.tabId !== tabId)
    this.byRequestId.clear()
    for (const r of this.records) this.byRequestId.set(r.id, r)
  }

  // -- CDP event handlers --

  private onRequestWillBeSent(tabId: number, params: RequestWillBeSentParams): void {
    // 过滤与当前页面 host 不一致的跨域请求
    if (this.getTabUrl) {
      const pageUrl = this.getTabUrl(tabId)
      if (pageUrl && !isSameHost(params.request.url, pageUrl)) return
    }

    const record: NetworkRecord = {
      id: params.requestId,
      url: params.request.url,
      method: params.request.method?.toUpperCase() ?? null,
      timestamp: params.timestamp,
      timestampMs: params.wallTime * 1000,
      timestampMissing: false,
      type: params.type ?? null,
      source: "cdp.Network",
      tabId,
      status: "pending",
      statusCode: null,
      statusText: null,
      mimeType: null,
      requestBody: params.request.postData ?? "",
      responseBodyTypeHint: undefined,
      bodyLength: 0,
      hasBody: false,
      bodyError: null,
      requestHeaders: headersToRecord(params.request.headers),
      responseHeaders: {},
      responseBody: "",
      responseBodyError: null,
    }
    this.upsert(record)
  }

  private onResponseReceived(params: ResponseReceivedParams): void {
    const record = this.byRequestId.get(params.requestId)
    if (!record) return

    record.responseHeaders = headersToRecord(params.response.headers)
    record.statusCode = params.response.status ?? record.statusCode
    record.statusText = params.response.statusText ?? record.statusText
    record.mimeType = params.response.mimeType?.split(";")[0]?.trim() ?? null
    record.responseBodyTypeHint = record.mimeType ?? undefined
  }

  private onLoadingFinished(params: LoadingFinishedParams): void {
    const record = this.byRequestId.get(params.requestId)
    if (!record) return

    record.status = "success"
    record.bodyLength = params.encodedDataLength
    record.hasBody = params.encodedDataLength > 0
    // Response body is fetched on-demand via fetchResponseBody()
  }

  private onLoadingFailed(params: LoadingFailedParams): void {
    const record = this.byRequestId.get(params.requestId)
    if (!record) return

    record.status = "error"
    record.statusText = params.errorText ?? record.statusText
    record.bodyError = params.errorText ?? record.bodyError
    record.responseBodyError = params.errorText ?? record.responseBodyError
  }

  // -- internal --

  private upsert(record: NetworkRecord): void {
    this.byRequestId.set(record.id, record)
    this.records.push(record)
    if (this.records.length <= maxRecords) return

    const removed = this.records.splice(0, this.records.length - maxRecords)
    for (const item of removed) this.byRequestId.delete(item.id)
  }
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function headersToRecord(headers: Record<string, string> | undefined): Record<string, string> {
  if (!headers) return {}
  const result: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers)) {
    result[name.toLowerCase()] = value
  }
  return result
}

/** 比较两个 URL 的 host 是否一致。协议不支持或解析失败时不拦截。 */
function isSameHost(requestUrl: string, pageUrl: string): boolean {
  try {
    const pageHost = new URL(pageUrl).host
    if (!pageHost) return true // 当前页面没有有意义的 host（如 about:blank），不过滤
    const reqHost = new URL(requestUrl).host
    if (!reqHost) return true // 请求也没有有意义的 host，不过滤
    return reqHost === pageHost
  } catch {
    return true // URL 解析失败，不过滤
  }
}

function stripRecord(record: NetworkRecord): NetworkListItem {
  const {
    requestHeaders: _rh,
    responseHeaders: _rsh,
    requestBody: _rb,
    responseBody: _rsp,
    responseBodyError: _rbe,
    ...item
  } = record
  return item
}
