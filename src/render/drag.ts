import type * as DragType from "../schemas/actions/drag.js"
import { renderElementInfo } from "./shared/element.js"
import { renderError } from "./shared/error.js"
import { joinSections } from "./shared/format.js"
import { renderObservation } from "./shared/observation.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "drag"

export const renderDrag: RenderFn<DragType.DragResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD} — ${result.dragged ? "ok" : "failed"}`
  const target = renderElementInfo(result.target, "target")
  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, target, obs)
}
