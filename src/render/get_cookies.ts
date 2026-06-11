import type * as CookiesType from "../schemas/actions/cookies.js"
import { artifactPointerBlock, writeTextArtifact } from "./shared/artifact.js"
import { renderError } from "./shared/error.js"
import { joinSections, truncate } from "./shared/format.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "get_cookies"

/** cookie 字符串超长时，inline 行只保留前 N 个字符做预览 */
const COOKIE_INLINE_PREVIEW_CHARS = 200

/**
 * 极简渲染：
 *   host = [xxx]
 *   cookie = [cookie str]
 *   [artifact file path 如果 cookie str 超长]
 *
 * cookie 短时直接整行内联；超长时 cookie 行截断成预览，artifact 指针追加在下一段。
 */
export const renderGetCookies: RenderFn<CookiesType.GetCookiesResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    cookiesInlineBytes = RENDER_DEFAULTS.cookiesInlineBytes,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const host = result.host ?? ""
  const cookies = result.cookies ?? ""

  if (cookies.length <= cookiesInlineBytes) {
    return `host = ${host}\ncookie = ${cookies}`
  }

  const ref = await writeTextArtifact({
    basePath: artifactBasePath,
    method: METHOD,
    field: "cookies",
    text: cookies,
    ext: "txt",
  })
  return joinSections(
    `host = ${host}\ncookie = ${truncate(cookies, COOKIE_INLINE_PREVIEW_CHARS)}`,
    artifactPointerBlock(ref, { schemaNote: "key=value; key=value; ..." }),
  )
}
