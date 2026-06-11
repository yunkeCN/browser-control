import type * as WaitType from "../schemas/actions/wait.js"
import { renderError } from "./shared/error.js"
import { joinSections, kv, ms } from "./shared/format.js"
import { renderSnapshotTree } from "./shared/snapshot_tree.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "wait_for"

export const renderWaitFor: RenderFn<WaitType.WaitForResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const facts = kv([
    ["waited", result.waited],
    ["elapsed", ms(result.elapsed)],
  ])

  let snapshotSection: string | undefined
  if (result.snapshot && result.snapshot.length > 0) {
    const tree = await renderSnapshotTree(result.snapshot, artifactBasePath, {
      method: METHOD,
      field: "snapshot",
    })
    snapshotSection = `### Snapshot\n${tree}`
  }

  return joinSections(heading, facts, snapshotSection)
}
