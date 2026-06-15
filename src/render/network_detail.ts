import type { BrowserController } from "../schemas/index.js"
import type * as NetworkType from "../schemas/actions/network.js"
import {
  artifactPointerBlock,
  writeJsonArtifact,
  writeStableArtifact,
  writeTextArtifact,
  type StableArtifactResult,
} from "./shared/artifact.js"
import { renderError } from "./shared/error.js"
import { bytes, codeFence, joinSections, kv, table, truncate } from "./shared/format.js"
import { inferTsType } from "./shared/infer_ts.js"
import { buildNetworkTypeBlocks, endpointSlug, joinNetworkTypeBlocks } from "./shared/network_types.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import { parseJsonField } from "./shared/parse_json_field.js"
import type { RenderFn } from "./shared/types.js"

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
  const typesSection = await renderInferredTypes(samples, result.url, result.method, artifactBasePath)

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
    raw: result.responseBody,
    rootName: "ResponseBody",
    inlineBytes: responseBodyInlineBytes,
    previewBytes: responseBodyPreviewBytes,
    basePath: artifactBasePath,
    typeHint: result.responseBodyTypeHint,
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
 * 渲染 `### Inferred Types` 段。
 *
 * 推断结果按接口（method + host + pathname）写入稳定文件名 artifact：
 * - **cache hit**（文件存在且内容字节相等）：只贴文件指针 + 样本数 note，
 *   完全省略 4 块 TS 代码 — 节约 LLM 上下文，需要细节让 LLM 自行 Read。
 * - **cache miss**（首次/类型变了）：写盘 + 完整 fenced TS 代码渲染。
 * - **写盘失败**：静默回退到 inline TS code，不让缓存层拖垮主路径。
 */
async function renderInferredTypes(
  samples: NetworkType.NetworkDetailResult[],
  refUrl: string | null,
  refMethod: string | null,
  basePath: string,
): Promise<string> {
  const blocks = buildNetworkTypeBlocks(samples)
  const content = joinNetworkTypeBlocks(blocks)

  const filter = urlFilterOf(refUrl) ?? "(none)"
  const filterLabel = refMethod ? `${refMethod} ${filter}` : filter
  const note = `_From ${samples.length} request(s). Filter: ${filterLabel}_`

  let ref: StableArtifactResult | null = null
  try {
    ref = await writeStableArtifact({
      basePath,
      fileName: `${METHOD}-types-${endpointSlug(refMethod, refUrl)}`,
      ext: "ts",
      format: "typescript",
      content,
      meta: { samples: samples.length },
    })
  } catch {
    // 写盘失败 → 退回 inline 渲染
  }

  if (ref?.cacheHit) {
    const pointer = `[cached → ${ref.filePath}, ${bytes(ref.size)}, samples=${samples.length}]\nformat: typescript`
    return joinSections("### Inferred Types", note, pointer)
  }

  return joinSections("### Inferred Types", note, codeFence(content, "ts"))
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
    // 小体全量内联：不写 artifact，直接展示完整 JSON + 类型推导
    if (raw.length <= inlineBytes) {
      const typeCode = inferTsType(parsed.value, { rootName })
      return joinSections(
        heading,
        codeFence(raw, "json"),
        `_inferred type_: \`${rootName}\``,
        codeFence(typeCode, "ts"),
      )
    }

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
