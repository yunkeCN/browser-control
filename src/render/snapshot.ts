import type * as SnapshotType from "../schemas/actions/snapshot.js"
import { renderError } from "./shared/error.js"
import { joinSections, kv } from "./shared/format.js"
import { renderSnapshotTree, summarizeTree } from "./shared/snapshot_tree.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "snapshot"

export const renderSnapshot: RenderFn<SnapshotType.SnapshotResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} ${result.snapshotId}`
  const summary = summarizeTree(result.tree)
  const facts = kv([
    ["snapshotId", result.snapshotId],
    ["url", result.url],
    ["filtered", result.filtered],
    ["frames", result.frames],
    ["texts", result.texts],
    ["nodes", summary.nodes],
  ])

  const tree = await renderSnapshotTree(result.tree, artifactBasePath, {
    method: METHOD,
    field: "tree",
  })

  return joinSections(heading, facts, "### Tree", tree)
}
