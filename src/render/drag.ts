import type * as DragType from "../schemas/actions/drag"
import { renderElementInfo } from "./shared/element"
import { renderError } from "./shared/error"
import { joinSections } from "./shared/format"
import { renderObservation } from "./shared/observation"
import { RENDER_DEFAULTS } from "./shared/options"
import type { RenderFn } from "./shared/types"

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
