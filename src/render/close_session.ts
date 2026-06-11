import type * as SessionType from "../schemas/actions/session.js"
import { renderError } from "./shared/error.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "close_session"

export const renderCloseSession: RenderFn<SessionType.CloseSessionResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  return `## ${METHOD}\n\nSession "${result.closed}" closed, ${result.tabCount} tab(s) terminated.`
}
