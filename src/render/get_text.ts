import type * as SnapshotType from "../schemas/actions/snapshot.js"
import { artifactPointerBlock, writeTextArtifact } from "./shared/artifact.js"
import { renderError } from "./shared/error.js"
import { codeFence, joinSections, kv, truncate } from "./shared/format.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "get_text"

export const renderGetText: RenderFn<SnapshotType.GetTextResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    textInlineBytes = RENDER_DEFAULTS.textInlineBytes,
    textPreviewBytes = RENDER_DEFAULTS.textPreviewBytes,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const facts = kv([
    ["url", result.url],
    ["title", result.title],
    ["length", result.text.length],
  ])

  let body: string
  if (result.text.length <= textInlineBytes) {
    body = codeFence(result.text, "markdown")
  } else {
    const ref = await writeTextArtifact({
      basePath: artifactBasePath,
      method: METHOD,
      field: "text",
      text: result.text,
      ext: "md",
    })
    body = joinSections(
      "**Preview** (first 1500 chars):",
      codeFence(truncate(result.text, textPreviewBytes), "markdown"),
      artifactPointerBlock(ref, { schemaNote: "markdown text" }),
    )
  }

  return joinSections(heading, facts, "### Page text", body)
}
