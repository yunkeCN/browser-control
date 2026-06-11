import type * as SessionType from "../schemas/actions/session.js"
import { renderError } from "./shared/error.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "create_session"

export const renderCreateSession: RenderFn<SessionType.CreateSessionResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  if (result.created) {
    return `## ${METHOD}\n\nSession created.`
  }
  return `## ${METHOD}\n\n- **created**: false\n\n_⚠️ Session creation reported \`created=false\`._`
}
