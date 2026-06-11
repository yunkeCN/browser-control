import type * as FormType from "../schemas/actions/form.js"
import { renderError } from "./shared/error.js"
import { joinSections, table, truncate } from "./shared/format.js"
import { renderObservation } from "./shared/observation.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "fill_form"

export const renderFillForm: RenderFn<FormType.FillFormResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const summary = `- **filled**: ${result.filled.length}   **failed**: ${result.failed.length}`

  let filledSection: string | undefined
  if (result.filled.length > 0) {
    filledSection = `### Filled\n${table(
      ["name", "value"],
      result.filled.map((f) => [f.name, truncate(f.value, 80)]),
    )}`
  }

  let failedSection: string | undefined
  if (result.failed.length > 0) {
    failedSection = `### Failed\n${table(
      ["name", "reason"],
      result.failed.map((f) => [f.name, truncate(f.reason, 200)]),
    )}`
  }

  const obs = await renderObservation(result.Observation, artifactBasePath, { method: METHOD, mutationInlineLimit })

  return joinSections(heading, summary, filledSection, failedSection, obs)
}
