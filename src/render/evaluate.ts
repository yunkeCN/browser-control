import type * as EvaluateType from "../schemas/actions/evaluate.js"
import { artifactPointerBlock, writeJsonArtifact, writeTextArtifact } from "./shared/artifact.js"
import { renderError } from "./shared/error.js"
import { codeFence, joinSections, truncate } from "./shared/format.js"
import { inferTsType } from "./shared/infer_ts.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import { parseJsonField } from "./shared/parse_json_field.js"
import type { RenderFn } from "./shared/types.js"

/**
 * `{ result: string; consoleMessages: string[] }` 形状的 result 共享渲染逻辑。
 * 目前 `evaluate` 与 `run_code_unsafe` 复用。
 */
export type EvalLikeResult = EvaluateType.EvaluateResult

export function createEvalLikeRenderer(method: string): RenderFn<EvalLikeResult> {
  return async (result, options) => {
    const {
      artifactBasePath,
      jsonArtifactThreshold = RENDER_DEFAULTS.jsonArtifactThreshold,
      textArtifactThreshold = RENDER_DEFAULTS.textArtifactThreshold,
      resultPreviewBytes = RENDER_DEFAULTS.resultPreviewBytes,
      consoleInlineLimit = RENDER_DEFAULTS.consoleInlineLimit,
      consoleTextThreshold = RENDER_DEFAULTS.consoleTextThreshold,
      consolePreviewLines = RENDER_DEFAULTS.consolePreviewLines,
    } = options

    if (result instanceof Error) return renderError(result, method, artifactBasePath)

    const heading = `## ${method}`
    const resultSection = await renderResult(method, result.result, artifactBasePath, {
      jsonArtifactThreshold,
      textArtifactThreshold,
      resultPreviewBytes,
    })
    const consoleSection = await renderConsole(method, result.consoleMessages, artifactBasePath, {
      consoleInlineLimit,
      consoleTextThreshold,
      consolePreviewLines,
    })

    return joinSections(heading, resultSection, consoleSection)
  }
}

export const renderEvaluate: RenderFn<EvaluateType.EvaluateResult> = createEvalLikeRenderer("evaluate")

async function renderResult(
  method: string,
  raw: string,
  basePath: string,
  limits: {
    jsonArtifactThreshold: number
    textArtifactThreshold: number
    resultPreviewBytes: number
  },
): Promise<string> {
  const heading = "### Result"
  if (!raw) return joinSections(heading, "_(empty)_")

  const parsed = parseJsonField(raw)

  if (parsed.kind === "empty") return joinSections(heading, "_(empty)_")

  if (parsed.kind === "json" && raw.length > limits.jsonArtifactThreshold) {
    const ref = await writeJsonArtifact({
      basePath,
      method,
      field: "result",
      value: parsed.value,
      schemaTs: inferTsType(parsed.value, { rootName: "EvalResult" }),
      schemaRootName: "EvalResult",
    })
    return joinSections(
      heading,
      "**Preview** (first 800 chars):",
      codeFence(truncate(raw, limits.resultPreviewBytes), "json"),
      artifactPointerBlock(ref),
    )
  }

  if (parsed.kind === "text" && raw.length > limits.textArtifactThreshold) {
    const ref = await writeTextArtifact({
      basePath,
      method,
      field: "result",
      text: raw,
      ext: "txt",
    })
    return joinSections(
      heading,
      "_(not valid JSON; stored as text)_",
      codeFence(truncate(raw, limits.resultPreviewBytes)),
      artifactPointerBlock(ref),
    )
  }

  // 短结果：直接 inline
  const lang = parsed.kind === "json" ? "json" : "text"
  return joinSections(heading, codeFence(raw, lang))
}

async function renderConsole(
  method: string,
  messages: string[],
  basePath: string,
  limits: {
    consoleInlineLimit: number
    consoleTextThreshold: number
    consolePreviewLines: number
  },
): Promise<string> {
  const heading = "### Console"
  if (!messages || messages.length === 0) return joinSections(heading, "_(empty)_")

  const totalBytes = messages.reduce((acc, m) => acc + m.length + 1, 0)
  const overflow = messages.length > limits.consoleInlineLimit || totalBytes > limits.consoleTextThreshold

  const annotateLine = (line: string): string => {
    const parsed = parseJsonField(line)
    return parsed.kind === "json" ? `[json] ${truncate(line, 200)}` : truncate(line, 200)
  }

  if (!overflow) {
    return joinSections(
      heading,
      codeFence(messages.map(annotateLine).join("\n")),
    )
  }

  const ref = await writeTextArtifact({
    basePath,
    method,
    field: "console",
    text: messages.join("\n"),
    ext: "txt",
  })
  const preview = messages.slice(0, limits.consolePreviewLines).map(annotateLine).join("\n")
  return joinSections(
    heading,
    `**First ${limits.consolePreviewLines} lines** (of ${messages.length}):`,
    codeFence(preview),
    artifactPointerBlock(ref),
  )
}
