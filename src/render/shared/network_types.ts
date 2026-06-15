/**
 * 网络请求类型推断的 HTTP 专用胶水层。
 *
 * - request body：JSON → URLSearchParams → 原始字符串 三级回退
 * - URL query：从 URL 解析 searchParams，重复键合并为数组
 * - 4 块装配：RequestHeaders / RequestQuery? / RequestBody? / ResponseBody
 *
 * 算法对齐 mt-cli src/utils/code.ts 的 parseRequsetToTsCode。
 */

import type * as NetworkType from "../../schemas/actions/network.js"
import { inferTypeAlias } from "./infer_ts.js"
import { parseJsonField } from "./parse_json_field.js"

export interface NetworkTypeBlocks {
  headerCode: string
  queryCode?: string
  requestBodyCode?: string
  responseBodyCode: string
  /** 实际参与推断的样本数（≥ 1） */
  sampleCount: number
}

type UnknownRecord = Record<string, unknown>

function appendValue(record: UnknownRecord, key: string, value: string): void {
  const current = record[key]
  if (current === undefined) {
    record[key] = value
  } else if (Array.isArray(current)) {
    current.push(value)
  } else {
    record[key] = [current, value]
  }
}

function parseFormBody(value: string): UnknownRecord | null {
  if (!value.includes("=")) return null

  const body: UnknownRecord = {}
  for (const [key, item] of new URLSearchParams(value)) {
    if (!key) return null
    appendValue(body, key, item)
  }

  return Object.keys(body).length > 0 ? body : null
}

/**
 * JSON → URL-encoded form → 原始字符串 三级回退。
 * 空体返回 undefined（调用方据此判定是否输出 RequestBody 块）。
 */
export function parseRequestBodyForInference(raw: string | null | undefined): unknown {
  if (raw == null) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  // 先走 JSON：借用 parse_json_field 的 first-char 启发式避免无谓尝试
  const parsed = parseJsonField(raw)
  if (parsed.kind === "json") return parsed.value

  // form-encoded 兜底
  const form = parseFormBody(trimmed)
  if (form) return form

  // 最后退化为原始字符串
  return raw
}

/**
 * 从 URL 提取 query 记录。重复键合并为 string[]。
 * URL 解析失败或无 query 返回空对象 — 调用方据此判定是否输出 QueryCode 块。
 */
export function extractRequestQuery(url: string | null | undefined): UnknownRecord {
  const query: UnknownRecord = {}
  if (!url) return query

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    try {
      parsed = new URL(url, "http://localhost")
    } catch {
      return query
    }
  }

  for (const [key, value] of parsed.searchParams) {
    appendValue(query, key, value)
  }
  return query
}

function parseResponseBodyForInference(raw: string | null | undefined): unknown {
  if (raw == null) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  const parsed = parseJsonField(raw)
  if (parsed.kind === "json") return parsed.value
  return raw
}

function hasContent(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === "string") return value.trim().length > 0
  return true
}

/**
 * 由 N 个 detail 装配 4 块 TS code。单样本同样安全。
 * 注意：响应体读取字段名为 `responseBody`（已修复 schema typo）。
 */
export function buildNetworkTypeBlocks(
  details: NetworkType.NetworkDetailResult[],
): NetworkTypeBlocks {
  const headers = details.map((d) => d.requestHeaders ?? {})
  const queries = details.map((d) => extractRequestQuery(d.url))
  const requestBodies = details
    .map((d) => parseRequestBodyForInference(d.requestBody))
    .filter(hasContent)
  const responseBodies = details
    .map((d) => parseResponseBodyForInference(d.responseBody))
    .filter(hasContent)

  const result: NetworkTypeBlocks = {
    headerCode: inferTypeAlias(headers, { name: "RequestHeaders" }),
    responseBodyCode: inferTypeAlias(responseBodies, { name: "ResponseBody" }),
    sampleCount: details.length,
  }

  if (queries.some((q) => Object.keys(q).length > 0)) {
    result.queryCode = inferTypeAlias(queries, { name: "RequestQuery" })
  }

  if (requestBodies.length > 0) {
    result.requestBodyCode = inferTypeAlias(requestBodies, { name: "RequestBody" })
  }

  return result
}

/**
 * 拼接 4 块 TS 代码为一段(用于写盘与 cache 字节对比),不含外层 fence。
 * 缺失的块直接跳过,块间单空行分隔。
 */
export function joinNetworkTypeBlocks(blocks: NetworkTypeBlocks): string {
  return [blocks.headerCode, blocks.queryCode, blocks.requestBodyCode, blocks.responseBodyCode]
    .filter((b): b is string => Boolean(b))
    .join("\n\n")
}

/**
 * 把 method + url 生成稳定的文件系统安全 slug。
 *
 * 例:
 *   POST https://api.example.com/users?p=1 → "POST-api.example.com-users"
 *   GET  https://x.io/a/b/c                → "GET-x.io-a-b-c"
 *   url 不合法 / null                       → "METHOD-unknown"
 *   method 缺失                              → "UNKNOWN-..."
 */
export function endpointSlug(method: string | null, url: string | null): string {
  const m = (method ?? "UNKNOWN").toUpperCase()

  let hostPath = "unknown"
  if (url) {
    try {
      const u = new URL(url)
      const host = u.host || "unknown"
      const path = u.pathname.replace(/^\/+|\/+$/g, "").replace(/\/+/g, "-")
      hostPath = path ? `${host}-${path}` : host
    } catch {
      // 保持 "unknown"
    }
  }

  // 白名单:仅 [A-Za-z0-9._-];其余替为 `-`,合并连续连字符,trim 边界
  return `${m}-${hostPath}`
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
}
