import type * as NavigateType from "../schemas/actions/navigate.js"
import { renderError } from "./shared/error.js"
import { bullets, joinSections, kv } from "./shared/format.js"
import { renderSnapshotTree } from "./shared/snapshot_tree.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "navigate_back"

export const renderNavigateBack: RenderFn<NavigateType.NavigateBackResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} → ${result.url}`
  const facts = kv([
    ["title", result.title],
    ["session", result.session],
    ["navigationComplete", result.navigationComplete],
  ])

  const warnings = result.warnings && result.warnings.length > 0
    ? `### Warnings\n${bullets(result.warnings)}`
    : undefined

  const tree = await renderSnapshotTree(result.snapshot, artifactBasePath, {
    method: METHOD,
    field: "snapshot",
  })

  return joinSections(heading, facts, warnings, "### Snapshot", tree)
}
