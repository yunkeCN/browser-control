
/**
 * 网络请求列表项
 */
export interface NetworkListItem {
  /** 请求唯一标识 */
  id: string;
  /** 请求 URL */
  url: string;
  /** HTTP 方法 */
  method: string | null;
  /** 请求发起的高精度时间戳 */
  timestamp: number | null;
  /** 请求发起的 Unix 毫秒时间戳 */
  timestampMs: number | null;
  /** 是否缺少时间戳信息 */
  timestampMissing: boolean;
  /** 资源类型：'document'、'script'、'xhr'、'fetch' 等 */
  type: string | null;
  /** 捕获来源标识 */
  source: string;
  /** 所属标签页 ID */
  tabId: number | null;
  /** 请求状态：'success' | 'error' | 'pending' */
  status: string;
  /** HTTP 状态码 */
  statusCode: number | null;
  /** HTTP 状态文本 */
  statusText: string | null;
  /** 响应 MIME 类型 */
  mimeType: string | null;
  /** 请求体内容类型提示 */
  requestBody?: string;
  /** 响应体类型暗示 */
  responseBodyTypeHint?: string;
  /** 响应体字节长度 */
  bodyLength: number;
  /** 是否已获取响应体 */
  hasBody: boolean;
  /** 获取响应体时的错误信息 */
  bodyError: string | null;
}


export type NetworkListArgs = {
  /** 按标签页 ID 过滤 */
  tabId?: number;
  /** 按 HTTP 方法过滤：'GET'、'POST' 等 */
  method?: string;
  /** 按 HTTP 状态码过滤：200、404 等 */
  statusCode?: number;
  /** URL 过滤（子串匹配） */
  urlFilter?: string;
  /** 在响应体中全文搜索（大小写不敏感） */
  responseSearch?: string;
  /** 返回的最大请求数量 */
  limit?: number;
  /** 获取多少秒内发生请求 */
  lastSeconds?: number;
}

export type NetworkListResult = {
  /** 符合过滤条件的总记录数 */
  matched: number;
  /** 本次实际返回的记录数（受 limit 限制） */
  returned: number;
  /** 网络请求列表，**按时间倒序**（最新一条在 index 0） */
  requests: NetworkListItem[];
}

export type NetworkDetailArgs = {
  requestId: string
}

export type NetworkDetailResult = {
  id: string;
  url: string | null;
  method: string | null;
  tabId: number | null;
  status: string | null;
  statusCode: number | null;
  statusText: string | null;
  requestBody: string;
  responseBody: string;
  responseBodyTypeHint?: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  responseBodyLength: number;
  responseBodyError: string | null;
}
