import type * as FormType from "../schemas/actions/form.js"
import { renderError } from "./shared/error.js"
import { joinSections } from "./shared/format.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "upload_file"

export const renderUploadFile: RenderFn<FormType.UploadFileResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const status = `- **filled**: ${result.filled}`
  return joinSections(heading, status)
}
