import type * as ScreenshotType from "../schemas/actions/screenshot.js"
import { artifactPointerBlock, writeBlobArtifact } from "./shared/artifact.js"
import { renderError } from "./shared/error.js"
import { bytes, joinSections, kv } from "./shared/format.js"
import type { ArtifactFormat, RenderFn } from "./shared/types.js"

const METHOD = "screenshot"

export const renderScreenshot: RenderFn<ScreenshotType.ScreenshotResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`
  const buffer = Buffer.from(result.data, "base64")
  const format = normalizeFormat(result.format)
  const ext = format === "binary" ? "bin" : format

  const ref = await writeBlobArtifact({
    basePath: artifactBasePath,
    method: METHOD,
    field: "image",
    buffer,
    ext,
    format,
    meta: { width: result.width, height: result.height },
  })

  const facts = kv([
    ["format", result.format],
    ["width", result.width],
    ["height", result.height],
    ["bytes", `${buffer.byteLength} (${bytes(buffer.byteLength)})`],
    ["file", ref.filePath],
  ])

  const pointer = artifactPointerBlock(ref, { schemaNote: "image" })
  const hint = `Open the artifact in an image viewer (or attach to a vision-capable model) to inspect.`

  return joinSections(heading, facts, pointer, hint)
}

function normalizeFormat(format: string): ArtifactFormat {
  if (format === "png" || format === "jpeg" || format === "webp") return format
  if (format === "jpg") return "jpeg"
  return "binary"
}
