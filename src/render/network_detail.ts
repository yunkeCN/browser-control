import type { BrowserController } from "../schemas"
import type * as NetworkType from "../schemas/actions/network"
import { artifactPointerBlock, writeJsonArtifact, writeTextArtifact } from "./shared/artifact"
import { renderError } from "./shared/error"
import { codeFence, joinSections, kv, table, truncate } from "./shared/format"
import { inferTsType } from "./shared/infer_ts"
import { buildNetworkTypeBlocks } from "./shared/network_types"
import { RENDER_DEFAULTS } from "./shared/options"
import { parseJsonField } from "./shared/parse_json_field"
import type { RenderFn } from "./shared/types"

const METHOD = "network_detail"

export const renderNetworkDetail: RenderFn<NetworkType.NetworkDetailResult> = async (
  result,
  options,
  browserController?: BrowserController,
) => {
  const {
    artifactBasePath,
    headerTruncate = RENDER_DEFAULTS.headerTruncate,
    requestBodyInlineBytes = RENDER_DEFAULTS.requestBodyInlineBytes,
    requestBodyPreviewBytes = RENDER_DEFAULTS.requestBodyPreviewBytes,
    responseBodyInlineBytes = RENDER_DEFAULTS.responseBodyInlineBytes,
    responseBodyPreviewBytes = RENDER_DEFAULTS.responseBodyPreviewBytes,
    networkTypeSampleLimit = RENDER_DEFAULTS.networkTypeSampleLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} ${result.id}`
  const facts = kv([
    ["method", result.method],
    ["url", result.url],
    ["status", result.status],
    ["statusCode", result.statusCode],
    ["statusText", result.statusText],
    ["tabId", result.tabId],
    ["responseBodyLength", result.responseBodyLength],
    ["responseBodyError", result.responseBodyError],
  ])

  const reqHeaders = renderHeaders("Request headers", result.requestHeaders, headerTruncate)
  const respHeaders = renderHeaders("Response headers", result.responseHeaders, headerTruncate)

  const samples = await collectSamples(result, browserController, networkTypeSampleLimit)
  const typesSection = renderInferredTypes(samples, result.url, result.method)

  const reqBody = await renderBody({
    label: "Request body",
    field: "request_body",
    raw: result.requestBody,
    rootName: "RequestBody",
    inlineBytes: requestBodyInlineBytes,
    previewBytes: requestBodyPreviewBytes,
    basePath: artifactBasePath,
  })

  const respBody = await renderBody({
    label: "Response body",
    field: "response_body",
    raw: result.responseBdoy, // schema typo, preserved
    rootName: "ResponseBody",
    inlineBytes: responseBodyInlineBytes,
    previewBytes: responseBodyPreviewBytes,
    basePath: artifactBasePath,
    typeHint: result.responseBdoyTypeHint,
  })

  return joinSections(heading, facts, reqHeaders, respHeaders, typesSection, reqBody, respBody)
}

function renderHeaders(label: string, headers: Record<string, string> | undefined, maxLen: number): string | undefined {
  if (!headers) return undefined
  const entries = Object.entries(headers)
  if (entries.length === 0) return `### ${label}\n_(empty)_`
  const rows = entries.map(([k, v]) => [k, truncate(v, maxLen)])
  return joinSections(`### ${label}`, table(["name", "value"], rows))
}

/**
 * 提取 `origin + pathname` 作为同接口过滤器；URL 不合法时回退为原 URL。
 */
function urlFilterOf(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url)
    return u.origin + u.pathname
  } catch {
    return url
  }
}

/**
 * 多样本采集：拉取同 origin+pathname、同 method、同 tabId 的兄弟请求。
 * 任何一步失败都退回到单样本，绝不抛错。
 */
async function collectSamples(
  reference: NetworkType.NetworkDetailResult,
  controller: BrowserController | undefined,
  limit: number,
): Promise<NetworkType.NetworkDetailResult[]> {
  const samples = [reference]
  if (!controller) return samples
  if (!reference.url) return samples

  try {
    const urlFilter = urlFilterOf(reference.url)
    const listResult = await controller.network_list({
      urlFilter,
      method: reference.method ?? undefined,
      tabId: reference.tabId ?? undefined,
      limit,
    })

    const seen = new Set<string>([reference.id])
    for (const item of listResult.requests) {
      if (seen.has(item.id)) continue
      try {
        const detail = await controller.network_detail({ requestId: item.id })
        if (!seen.has(detail.id)) {
          seen.add(detail.id)
          samples.push(detail)
        }
      } catch {
        // 单条 detail 失败跳过
      }
    }
  } catch {
    // list 失败 → 单样本
  }

  return samples
}

/**
 * 渲染 `### Inferred Types` 段：4 块 TS code 拼到一个 ts fence 内，前缀样本量与过滤器。
 */
function renderInferredTypes(
  samples: NetworkType.NetworkDetailResult[],
  refUrl: string | null,
  refMethod: string | null,
): string {
  const blocks = buildNetworkTypeBlocks(samples)

  const filter = urlFilterOf(refUrl) ?? "(none)"
  const filterLabel = refMethod ? `${refMethod} ${filter}` : filter
  const note = `_From ${samples.length} request(s). Filter: ${filterLabel}_`

  const tsBody = [blocks.headerCode, blocks.queryCode, blocks.requestBodyCode, blocks.responseBodyCode]
    .filter((b): b is string => Boolean(b))
    .join("\n\n")

  return joinSections("### Inferred Types", note, codeFence(tsBody, "ts"))
}

interface RenderBodyArgs {
  label: string
  field: string
  raw: string
  rootName: string
  inlineBytes: number
  previewBytes: number
  basePath: string
  typeHint?: string
}

async function renderBody(args: RenderBodyArgs): Promise<string> {
  const { label, field, raw, rootName, inlineBytes, previewBytes, basePath, typeHint } = args
  const heading = `### ${label}`

  if (!raw) return joinSections(heading, "_(empty)_")

  const parsed = parseJsonField(raw)

  if (parsed.kind === "json") {
    // 解析成功：始终走 JSON artifact + 推导类型块 + inline 预览
    const ref = await writeJsonArtifact({
      basePath,
      method: METHOD,
      field,
      value: parsed.value,
      schemaTs: inferTsType(parsed.value, { rootName }),
      schemaRootName: rootName,
    })
    return joinSections(
      heading,
      "**Preview**:",
      codeFence(truncate(raw, previewBytes), "json"),
      artifactPointerBlock(ref),
    )
  }

  if (parsed.kind === "text") {
    const parseWarning = typeHint?.toLowerCase().includes("json")
      ? `_⚠️ Type hint suggested JSON (${typeHint}) but parsing failed_`
      : undefined

    if (raw.length <= inlineBytes) {
      return joinSections(heading, parseWarning, codeFence(raw))
    }

    const ref = await writeTextArtifact({
      basePath,
      method: METHOD,
      field,
      text: raw,
      ext: "txt",
    })
    return joinSections(
      heading,
      parseWarning,
      "_(not valid JSON; stored as text)_",
      codeFence(truncate(raw, previewBytes)),
      artifactPointerBlock(ref),
    )
  }

  // empty
  return joinSections(heading, "_(empty)_")
}
