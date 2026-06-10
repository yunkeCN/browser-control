import type * as TypeType from "../schemas/actions/type"
import { renderElementInfo, renderFocusChange } from "./shared/element"
import { renderError } from "./shared/error"
import { joinSections } from "./shared/format"
import { renderObservation } from "./shared/observation"
import { RENDER_DEFAULTS } from "./shared/options"
import type { RenderFn } from "./shared/types"

const METHOD = "type"

export const renderType: RenderFn<TypeType.TypeResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} — ${result.typed ? "ok" : "failed"}`
  const target = renderElementInfo(result.target, "target")
  const focus = renderFocusChange(result.focusBefore, result.focusAfter)
  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, target, focus, obs)
}
