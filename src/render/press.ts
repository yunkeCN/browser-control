import type * as PressType from "../schemas/actions/press.js"
import { renderElementInfo, renderFocusChange } from "./shared/element.js"
import { renderError } from "./shared/error.js"
import { joinSections } from "./shared/format.js"
import { renderObservation } from "./shared/observation.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "press"

export const renderPress: RenderFn<PressType.PressResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} — ${result.pressed ? "ok" : "failed"}`
  const target = renderElementInfo(result.target, "target")
  const focus = renderFocusChange(result.focusBefore, result.focusAfter)
  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, target, focus, obs)
}
