import type * as ClickType from "../schemas/actions/click"
import { renderElementInfo, renderFocusChange } from "./shared/element"
import { renderError } from "./shared/error"
import { joinSections } from "./shared/format"
import { renderObservation } from "./shared/observation"
import { RENDER_DEFAULTS } from "./shared/options"
import type { RenderFn } from "./shared/types"

const METHOD = "click_text_by_xy"

export const renderClickTextByXy: RenderFn<ClickType.ClickResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} — ${result.clicked ? "ok" : "failed"}`
  const target = renderElementInfo(result.target, "target")
  const focus = renderFocusChange(result.focusBefore, result.focusAfter)
  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, target, focus, obs)
}
