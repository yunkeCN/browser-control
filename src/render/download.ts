import type * as DownloadType from "../schemas/actions/download.js"
import { renderError } from "./shared/error.js"
import { bytes, joinSections, kv } from "./shared/format.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "download"

export const renderDownload: RenderFn<DownloadType.DownloadResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const facts = kv([
    ["id", result.id],
    ["state", result.state],
    ["fileName", result.fileName],
    ["path", result.path],
    ["url", result.url],
    ["mimeType", result.mimeType],
    ["sizeBytes", result.sizeBytes !== null ? `${result.sizeBytes} (${bytes(result.sizeBytes)})` : null],
  ])

  let warning: string | undefined
  if (result.state !== "complete") {
    warning = `_⚠️ Download is not complete (state=${result.state})._`
  }

  let pathHint: string | undefined
  if (result.path) {
    pathHint = `Downloaded file is at \`${result.path}\` — read it directly from disk if needed.`
  }

  return joinSections(heading, facts, warning, pathHint)
}
