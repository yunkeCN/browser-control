import { writeJsonArtifact, artifactPointerBlock } from "./artifact.js"
import { truncate } from "./format.js"

const DEFAULT_INLINE_LIMIT = 10
const DEFAULT_PREVIEW_LIMIT = 8

interface NetworkBullet {
  id: string
  url: string
  responded: boolean
}

/**
 * 渲染 Observation.networks（{id, url, responded}[]）。
 * length > 10 时 artifact + 预览。
 */
export async function renderNetworkBullets(
  networks: NetworkBullet[] | undefined,
  basePath: string,
  method: string,
  inlineLimit?: number,
  previewLimit?: number,
): Promise<string> {
  if (!networks || networks.length === 0) return ""

  const il = inlineLimit ?? DEFAULT_INLINE_LIMIT
  const pl = previewLimit ?? DEFAULT_PREVIEW_LIMIT

  const fmt = (n: NetworkBullet): string =>
    `- [${n.responded ? "responded" : "pending"}] ${truncate(n.url, 90)} (id=${n.id})`

  if (networks.length <= il) {
    return networks.map(fmt).join("\n")
  }

  const preview = networks.slice(0, pl).map(fmt).join("\n")
  const ref = await writeJsonArtifact({
    basePath,
    method,
    field: "networks",
    value: networks,
    schemaName: "ObservationNetwork",
    meta: { count: networks.length },
  })
  return `${preview}\n\n_…and ${networks.length - pl} more_\n${artifactPointerBlock(ref, { schemaNote: "ObservationNetwork[]" })}`
}
