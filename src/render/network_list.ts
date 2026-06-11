import type * as NetworkType from "../schemas/actions/network.js"
import { artifactPointerBlock, writeJsonArtifact } from "./shared/artifact.js"
import { renderError } from "./shared/error.js"
import { bytes, joinSections, table, truncate } from "./shared/format.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "network_list"

export const renderNetworkList: RenderFn<NetworkType.NetworkListResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    networkListPreviewRows = RENDER_DEFAULTS.networkListPreviewRows,
    networkListInlineBytes = RENDER_DEFAULTS.networkListInlineBytes,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} (${result.returned}/${result.matched})`

  const buildTable = (items: NetworkType.NetworkListItem[]): string =>
    table(
      ["id", "method", "status", "type", "bytes", "url"],
      items.map((it) => [
        it.id,
        it.method ?? "?",
        it.statusCode !== null ? String(it.statusCode) : it.status,
        it.type ?? "?",
        it.bodyLength ? bytes(it.bodyLength) : "?",
        truncate(it.url, 80),
      ]),
    )

  const overflow =
    result.requests.length > networkListPreviewRows
    || JSON.stringify(result.requests).length > networkListInlineBytes

  if (!overflow) {
    return joinSections(heading, "_Order: newest first._", buildTable(result.requests))
  }

  const ref = await writeJsonArtifact({
    basePath: artifactBasePath,
    method: METHOD,
    field: "requests",
    value: result.requests,
    schemaName: "NetworkListItem",
    meta: { count: result.requests.length, order: "newest-first" },
  })

  return joinSections(
    heading,
    `**Latest ${networkListPreviewRows} requests** (of ${result.requests.length}, newest first):`,
    buildTable(result.requests.slice(0, networkListPreviewRows)),
    artifactPointerBlock(ref, { schemaNote: "NetworkListItem[]  (newest first)" }),
  )
}
