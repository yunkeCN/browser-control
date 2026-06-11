import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import { bytes } from "./format.js"
import { artifactFilename } from "./paths.js"
import { SCHEMA_STRINGS } from "./schema_strings.js"
import type { SchemaName } from "./schema_strings.js"
import type { ArtifactFormat, ArtifactWriteResult } from "./types.js"

/**
 * 唯一 import `node:fs/promises` 的模块。
 * 所有 artifact 落盘行为都收敛在这里。
 */

interface WriteCommon {
  basePath: string
  method: string
  field: string
  schemaName?: SchemaName
  /** 动态推导的 TS 类型字符串（与 schemaName 二选一） */
  schemaTs?: string
  /** 显示用的根类型名，仅在用 schemaTs 时使用 */
  schemaRootName?: string
  meta?: Record<string, string | number>
}

export async function writeJsonArtifact(
  args: WriteCommon & { value: unknown },
): Promise<ArtifactWriteResult> {
  const content = JSON.stringify(args.value, null, 2)
  return writeRaw({ ...args, content: Buffer.from(content, "utf8"), ext: "json", format: "json" })
}

export async function writeYamlArtifact(
  args: WriteCommon & { yaml: string },
): Promise<ArtifactWriteResult> {
  return writeRaw({
    ...args,
    content: Buffer.from(args.yaml, "utf8"),
    ext: "yaml",
    format: "yaml",
  })
}

export async function writeTextArtifact(
  args: WriteCommon & { text: string; ext?: "txt" | "md" },
): Promise<ArtifactWriteResult> {
  const ext = args.ext ?? "txt"
  return writeRaw({
    ...args,
    content: Buffer.from(args.text, "utf8"),
    ext,
    format: ext === "md" ? "markdown" : "text",
  })
}

export async function writeBlobArtifact(
  args: WriteCommon & { buffer: Buffer; ext: string; format?: ArtifactFormat },
): Promise<ArtifactWriteResult> {
  return writeRaw({
    ...args,
    content: args.buffer,
    ext: args.ext,
    format: args.format ?? "binary",
  })
}

async function writeRaw(args: WriteCommon & {
  content: Buffer
  ext: string
  format: ArtifactFormat
}): Promise<ArtifactWriteResult> {
  await mkdir(args.basePath, { recursive: true })
  const fileName = artifactFilename(args.method, args.field, args.ext)
  const filePath = path.join(args.basePath, fileName)
  await writeFile(filePath, args.content)

  const schemaTs = resolveSchemaTs(args.schemaName, args.schemaTs)
  const schemaName = args.schemaName
    ?? (args.schemaRootName ? args.schemaRootName : undefined)

  return {
    filePath,
    fileName,
    size: args.content.byteLength,
    format: args.format,
    schemaTs,
    schemaName,
    meta: args.meta,
  }
}

function resolveSchemaTs(name: SchemaName | undefined, fallback: string | undefined): string | undefined {
  if (name && SCHEMA_STRINGS[name]) return SCHEMA_STRINGS[name]
  return fallback
}

/**
 * 稳定文件名写入结果。`cacheHit=true` 表示文件已存在且内容字节相等,跳过了 writeFile。
 */
export interface StableArtifactResult extends ArtifactWriteResult {
  cacheHit: boolean
}

/**
 * 按调用方给定的**稳定**文件名写入(不走 `artifactFilename` 的 seq+rand)。
 * 文件已存在且内容字节相等 → 不重写,返回 `cacheHit=true`。
 *
 * 用途:类型推断等"按接口幂等"的产物,通过 cache hit 避免重复占用 LLM 上下文。
 * 调用方负责保证 fileName stem 在文件系统上安全(slug 化后传入)。
 */
export async function writeStableArtifact(args: {
  basePath: string
  fileName: string
  ext: string
  format: ArtifactFormat
  content: string
  meta?: Record<string, string | number>
}): Promise<StableArtifactResult> {
  await mkdir(args.basePath, { recursive: true })
  const cleanExt = args.ext.startsWith(".") ? args.ext.slice(1) : args.ext
  const fileName = `${args.fileName}.${cleanExt}`
  const filePath = path.join(args.basePath, fileName)

  let existing: string | null = null
  try {
    existing = await readFile(filePath, "utf8")
  } catch {
    // 文件不存在或不可读 → 当作首次写入
  }

  let cacheHit = false
  if (existing === args.content) {
    cacheHit = true
  } else {
    await writeFile(filePath, args.content, "utf8")
  }

  return {
    filePath,
    fileName,
    size: Buffer.byteLength(args.content, "utf8"),
    format: args.format,
    meta: args.meta,
    cacheHit,
  }
}

/**
 * artifact 指针块 —— inline 提示 LLM 这个 artifact 的位置、格式、类型形状。
 *
 * 两种说明形态二选一：
 *   - `formatLegend`：紧凑文本描述（适合渲染产物与原始 schema 形态不一致的场景，
 *     例如 aria-yaml — 我们渲染的是扁平头部行，不是 SnapshotNode JSON 结构）。
 *   - 默认：根据 ref.schemaTs / ref.schemaName 输出 TS interface fence。
 *
 * 示例：
 *
 *   [full data → ./tabs-0001-9f3a2c.yaml, 1.2 KB, count=12]
 *   format: yaml
 *   schema (TabInfo[]):
 *   ```ts
 *   interface TabInfo { ... }
 *   ```
 *
 * 或：
 *
 *   [full data → ./snapshot-tree-0001-9f3a2c.yaml, 84.0 KB, nodes=412]
 *   format: yaml
 *   legend (aria-yaml):
 *     - one node per line: <role> [<tag>] ["name"] [ref=… state… box=x,y,wxh]
 *     - children indented by 2 spaces
 */
export function artifactPointerBlock(
  ref: ArtifactWriteResult,
  opts: { schemaNote?: string; formatLegend?: string } = {},
): string {
  const metaParts: string[] = [bytes(ref.size)]
  if (ref.meta) {
    for (const [k, v] of Object.entries(ref.meta)) metaParts.push(`${k}=${v}`)
  }

  const pointer = `[full data → ${ref.filePath}, ${metaParts.join(", ")}]`
  const formatLine = `format: ${ref.format}`

  const lines = [pointer, formatLine]
  if (opts.formatLegend) {
    lines.push(opts.formatLegend)
  } else if (ref.schemaTs) {
    const note = opts.schemaNote
      ? `schema (${opts.schemaNote}):`
      : ref.schemaName
        ? `schema (${ref.schemaName}):`
        : "schema:"
    lines.push(note)
    lines.push(fenceTs(ref.schemaTs))
  }
  return lines.join("\n")
}

function fenceTs(content: string): string {
  let fence = "```"
  while (content.includes(fence)) fence += "`"
  return `${fence}ts\n${content}\n${fence}`
}
