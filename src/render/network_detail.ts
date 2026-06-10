import type * as NetworkType from "../schemas/actions/network"
import { artifactPointerBlock, writeJsonArtifact, writeTextArtifact } from "./shared/artifact"
import { renderError } from "./shared/error"
import { codeFence, joinSections, kv, table, truncate } from "./shared/format"
import { inferTsType } from "./shared/infer_ts"
import { RENDER_DEFAULTS } from "./shared/options"
import { parseJsonField } from "./shared/parse_json_field"
import type { RenderFn } from "./shared/types"

const METHOD = "network_detail"

export const renderNetworkDetail: RenderFn<NetworkType.NetworkDetailResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    headerTruncate = RENDER_DEFAULTS.headerTruncate,
    requestBodyInlineBytes = RENDER_DEFAULTS.requestBodyInlineBytes,
    requestBodyPreviewBytes = RENDER_DEFAULTS.requestBodyPreviewBytes,
    responseBodyInlineBytes = RENDER_DEFAULTS.responseBodyInlineBytes,
    responseBodyPreviewBytes = RENDER_DEFAULTS.responseBodyPreviewBytes,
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

  return joinSections(heading, facts, reqHeaders, respHeaders, reqBody, respBody)
}

function renderHeaders(label: string, headers: Record<string, string> | undefined, maxLen: number): string | undefined {
  if (!headers) return undefined
  const entries = Object.entries(headers)
  if (entries.length === 0) return `### ${label}\n_(empty)_`
  const rows = entries.map(([k, v]) => [k, truncate(v, maxLen)])
  return joinSections(`### ${label}`, table(["name", "value"], rows))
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
