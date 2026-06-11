import type * as HoverType from "../schemas/actions/hover.js"
import { renderError } from "./shared/error.js"
import { joinSections } from "./shared/format.js"
import { renderObservation } from "./shared/observation.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "hover"

export const renderHover: RenderFn<HoverType.HoverResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const status = `- **hovered**: ${result.hovered}`
  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, status, obs)
}
