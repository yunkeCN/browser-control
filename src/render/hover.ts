import type * as HoverType from "../schemas/actions/hover"
import { renderError } from "./shared/error"
import { joinSections } from "./shared/format"
import { renderObservation } from "./shared/observation"
import { RENDER_DEFAULTS } from "./shared/options"
import type { RenderFn } from "./shared/types"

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
