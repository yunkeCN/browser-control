import type * as ScrollType from "../schemas/actions/scroll.js"
import { renderError } from "./shared/error.js"
import { joinSections, kv } from "./shared/format.js"
import { renderObservation } from "./shared/observation.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "scroll"

export const renderScroll: RenderFn<ScrollType.ScrollResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const facts = kv([
    ["scrolled", result.scrolled],
    ["scrollX", result.scrollX],
    ["scrollY", result.scrollY],
  ])
  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, facts, obs)
}
