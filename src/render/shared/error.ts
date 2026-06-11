import { writeJsonArtifact, writeTextArtifact, artifactPointerBlock } from "./artifact.js"
import { codeFence, joinSections, kv, truncate } from "./format.js"
import { inferTsType } from "./infer_ts.js"
import { BrowserControllerError } from "../../schemas/errors.js"

/**
 * 渲染 BrowserController 抛出的错误，统一格式。
 * - method：调用方传入，用作 H2 标题。
 * - basePath：超长 stack / 复杂 cause 落盘到这里。
 */
export async function renderError(
  err: Error,
  method: string,
  basePath: string,
): Promise<string> {
  if (err instanceof BrowserControllerError) {
    return renderBrowserControllerError(err, method, basePath)
  }
  return renderGenericError(err, method, basePath)
}

async function renderBrowserControllerError(
  err: BrowserControllerError,
  method: string,
  basePath: string,
): Promise<string> {
  const heading = `## ${method} — ERROR`
  const facts = kv([
    ["code", err.code],
    ["method", err.method],
    ["field", err.field],
    ["message", err.message],
  ])

  const causeSection = await renderCause(err.cause, method, basePath)

  return joinSections(heading, facts, causeSection)
}

async function renderGenericError(
  err: Error,
  method: string,
  basePath: string,
): Promise<string> {
  const heading = `## ${method} — ERROR`
  const facts = kv([
    ["name", err.name],
    ["message", err.message],
  ])

  let stackSection: string | undefined
  if (err.stack) {
    if (err.stack.length > 2000) {
      const ref = await writeTextArtifact({
        basePath,
        method,
        field: "error_stack",
        text: err.stack,
        ext: "txt",
      })
      stackSection = `### Stack\n${artifactPointerBlock(ref)}`
    } else {
      stackSection = `### Stack\n${codeFence(err.stack)}`
    }
  }

  return joinSections(heading, facts, stackSection)
}

async function renderCause(
  cause: unknown,
  method: string,
  basePath: string,
): Promise<string | undefined> {
  if (cause === undefined || cause === null) return undefined

  if (cause instanceof Error) {
    return joinSections(
      "### Cause",
      kv([
        ["name", cause.name],
        ["message", truncate(cause.message, 400)],
      ]),
    )
  }

  // 尝试序列化
  try {
    const serialized = JSON.stringify(cause)
    if (serialized === undefined) {
      return joinSections("### Cause", `_(non-serializable cause)_`, codeFence(String(cause)))
    }
    if (serialized.length <= 400) {
      return joinSections("### Cause", codeFence(serialized, "json"))
    }
    const ref = await writeJsonArtifact({
      basePath,
      method,
      field: "error_cause",
      value: cause,
      schemaTs: inferTsType(cause, { rootName: "Cause" }),
      schemaRootName: "Cause",
    })
    return joinSections("### Cause", artifactPointerBlock(ref))
  } catch {
    const ref = await writeTextArtifact({
      basePath,
      method,
      field: "error_cause",
      text: String(cause),
      ext: "txt",
    })
    return joinSections("### Cause", artifactPointerBlock(ref))
  }
}
