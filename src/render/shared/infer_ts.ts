/**
 * 运行时从任意 JS 值推导 TypeScript 类型定义字符串。
 *
 * 用于 responseBody / requestBody / evaluate.result / console 对象等
 * "编译期未知形态"的 artifact，附在 Markdown 里告诉 LLM artifact 内容的形状。
 *
 * 设计要点：
 * - `inferTsType(value, opts)`：单值推断，抽出"结构复杂"的子对象为命名 interface
 *   （key 数 > 4 或嵌套 > 1 层），数组多元素结构不一致时折叠为 union。
 *   evaluate / error renderer 使用此入口。
 * - `inferTypeAlias(samples, opts)`：多样本类型别名推断，跨样本合并键并标 `?`，
 *   primitive 类型 union，最终经 `ts.createPrinter` 规范化打印。
 *   network_detail 的 4 块类型推断使用此入口。
 * - 限深、限输出字节，防止天文数字 JSON 把推导结果撑爆。
 */

import * as ts from "typescript"

export interface InferTsOptions {
  /** 根类型名，默认 "T" */
  rootName?: string
  /** 递归深度上限，默认 6 */
  maxDepth?: number
  /** 数组抽样数量，默认 20 */
  maxArraySample?: number
  /** 输出总字节上限，默认 4096；超出截断 */
  maxOutputBytes?: number
}

interface InternalCtx {
  maxDepth: number
  maxArraySample: number
  /** 抽出的命名子接口；按生成顺序累积 */
  namedInterfaces: Map<string, string>
  /** 已经渲染过的子对象形状 -> 名称（防同构对象重复抽出） */
  shapeCache: Map<string, string>
  /** 单调计数器，命名子接口用 */
  nameCounter: { n: number }
}

export function inferTsType(value: unknown, opts: InferTsOptions = {}): string {
  const rootName = opts.rootName ?? "T"
  const maxOutputBytes = opts.maxOutputBytes ?? 4096

  const ctx: InternalCtx = {
    maxDepth: opts.maxDepth ?? 6,
    maxArraySample: opts.maxArraySample ?? 20,
    namedInterfaces: new Map(),
    shapeCache: new Map(),
    nameCounter: { n: 0 },
  }

  const rootType = inferNode(value, 0, ctx, rootName)

  // 组装最终输出：先所有命名 interface，然后 type Root = ...
  const lines: string[] = []
  for (const [name, body] of ctx.namedInterfaces) {
    lines.push(`interface ${name} ${body}`)
  }
  lines.push(`type ${rootName} = ${rootType}`)

  const full = lines.join("\n\n")
  if (full.length <= maxOutputBytes) return full
  return `${full.slice(0, maxOutputBytes)}\n// ...truncated for size`
}

function inferNode(value: unknown, depth: number, ctx: InternalCtx, hint: string): string {
  if (depth >= ctx.maxDepth) return "unknown"

  if (value === null) return "null"
  if (value === undefined) return "undefined"

  const t = typeof value
  if (t === "string") return "string"
  if (t === "number") return Number.isInteger(value) ? "number" : "number"
  if (t === "boolean") return "boolean"
  if (t === "bigint") return "bigint"
  if (t === "function") return "(...args: unknown[]) => unknown"
  if (t === "symbol") return "symbol"

  if (Array.isArray(value)) {
    return inferArray(value, depth, ctx, hint)
  }

  if (t === "object") {
    return inferObject(value as Record<string, unknown>, depth, ctx, hint)
  }

  return "unknown"
}

function inferArray(arr: unknown[], depth: number, ctx: InternalCtx, hint: string): string {
  if (arr.length === 0) return "unknown[]"

  const sampleSize = Math.min(arr.length, ctx.maxArraySample)
  const elementTypes = new Set<string>()
  for (let i = 0; i < sampleSize; i += 1) {
    elementTypes.add(inferNode(arr[i], depth + 1, ctx, `${hint}Item`))
  }
  const types = [...elementTypes]
  if (types.length === 1) return `${wrapForArray(types[0]!)}[]`
  return `Array<${types.join(" | ")}>`
}

/** 当元素自身是 union（含 ` | `）时，需要 `Array<...>` 形式，否则 `T[]` 更短。 */
function wrapForArray(t: string): string {
  if (t.includes(" | ") || t.includes("=> ")) return `(${t})`
  return t
}

function inferObject(
  value: Record<string, unknown>,
  depth: number,
  ctx: InternalCtx,
  hint: string,
): string {
  const keys = Object.keys(value)
  if (keys.length === 0) return "Record<string, never>"

  const entries: Array<{ key: string; type: string; optional: boolean }> = []
  for (const key of keys) {
    const v = value[key]
    const childHint = pascalize(`${hint}_${key}`)
    const type = inferNode(v, depth + 1, ctx, childHint)
    entries.push({ key, type, optional: v === undefined })
  }

  const inlineBody = renderObjectBody(entries)

  // 复杂度判定：key 数 > 4 或有嵌套对象/数组 ⇒ 抽出为命名 interface
  const nested = entries.some((e) => /[\{\[]/.test(e.type))
  if (depth > 0 && (entries.length > 4 || nested)) {
    const shapeKey = inlineBody
    const cached = ctx.shapeCache.get(shapeKey)
    if (cached) return cached

    ctx.nameCounter.n += 1
    const name = makeInterfaceName(hint, ctx.nameCounter.n, ctx.namedInterfaces)
    ctx.namedInterfaces.set(name, inlineBody)
    ctx.shapeCache.set(shapeKey, name)
    return name
  }

  return inlineBody
}

function renderObjectBody(entries: Array<{ key: string; type: string; optional: boolean }>): string {
  const lines: string[] = ["{"]
  for (const { key, type, optional } of entries) {
    const safeKey = isValidIdentifier(key) ? key : JSON.stringify(key)
    lines.push(`  ${safeKey}${optional ? "?" : ""}: ${indentType(type)};`)
  }
  lines.push("}")
  return lines.join("\n")
}

function indentType(t: string): string {
  if (!t.includes("\n")) return t
  // 内嵌的对象类型需要再缩进一层
  return t.split("\n").map((line, i) => (i === 0 ? line : `  ${line}`)).join("\n")
}

function isValidIdentifier(key: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)
}

function pascalize(input: string): string {
  return input
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .join("")
}

function makeInterfaceName(hint: string, n: number, existing: Map<string, string>): string {
  let base = pascalize(hint)
  if (!base) base = `Item${n}`
  let name = base
  let suffix = 1
  while (existing.has(name)) {
    suffix += 1
    name = `${base}${suffix}`
  }
  return name
}

// ────────────────────────────────────────────────────────────────────────────
// 多样本类型别名推断（对齐 mt-cli src/utils/code.ts 的算法）
// ────────────────────────────────────────────────────────────────────────────

export interface InferTsAliasOptions {
  /** 根类型名，无默认值 */
  name: string
  /** 输出总字节上限，默认 4096；超出截断 */
  maxOutputBytes?: number
}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function propertyNameFor(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)
}

function primitiveTypeOf(value: unknown): string {
  if (value === null) return "null"
  if (value === undefined) return "undefined"
  switch (typeof value) {
    case "string":
      return "string"
    case "number":
      return "number"
    case "boolean":
      return "boolean"
    case "bigint":
      return "bigint"
    default:
      return "unknown"
  }
}

function indentMultiline(value: string, level: number): string {
  if (!value.includes("\n")) return value
  const pad = "  ".repeat(level)
  return value
    .split("\n")
    .map((line, index) => (index === 0 ? line : `${pad}${line}`))
    .join("\n")
}

function inferAliasObjectType(records: UnknownRecord[], level: number): string {
  const keys = [...new Set(records.flatMap((record) => Object.keys(record)))].sort()
  if (keys.length === 0) return "Record<string, never>"

  const pad = "  ".repeat(level)
  const childPad = "  ".repeat(level + 1)
  const lines = keys.map((key) => {
    const values = records
      .filter((record) => Object.prototype.hasOwnProperty.call(record, key))
      .map((record) => record[key])
    const optional = values.length < records.length ? "?" : ""
    const typeCode = indentMultiline(inferAliasType(values, level + 1), level + 1)
    return `${childPad}${propertyNameFor(key)}${optional}: ${typeCode};`
  })

  return `{\n${lines.join("\n")}\n${pad}}`
}

function inferAliasArrayType(arrays: unknown[][], level: number): string {
  const itemType = inferAliasType(arrays.flat(), level)
  return itemType.includes("\n") ? `Array<${itemType}>` : `${itemType}[]`
}

function inferAliasType(values: unknown[], level = 0): string {
  if (values.length === 0) return "unknown"

  const records = values.filter(isRecord)
  const arrays = values.filter(Array.isArray)
  const types = [
    records.length > 0 ? inferAliasObjectType(records, level) : null,
    arrays.length > 0 ? inferAliasArrayType(arrays, level) : null,
    ...values
      .filter((value) => !isRecord(value) && !Array.isArray(value))
      .map(primitiveTypeOf),
  ].filter((t): t is string => t !== null)

  const uniqueTypes = [...new Set(types)]
  if (uniqueTypes.length === 0 || uniqueTypes.includes("unknown")) return "unknown"
  return uniqueTypes.length === 1 ? uniqueTypes[0]! : uniqueTypes.join(" | ")
}

function formatTsCode(code: string): string {
  const sourceFile = ts.createSourceFile(
    "inferred-types.ts",
    code,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  )
  return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(sourceFile).trim()
}

/**
 * 多样本类型别名推断。
 *
 * 跨样本合并 object key（缺席记录的字段标 `?`），primitive 类型 union。
 * 数组全量 `flat()` 后递归（不抽样）。返回 `type Name = ...;`，经
 * ts.createPrinter 规范化打印。
 */
export function inferTypeAlias(samples: unknown[], opts: InferTsAliasOptions): string {
  const maxOutputBytes = opts.maxOutputBytes ?? 4096
  const body = inferAliasType(samples)
  const formatted = formatTsCode(`type ${opts.name} = ${body};`)
  if (formatted.length <= maxOutputBytes) return formatted
  return `${formatted.slice(0, maxOutputBytes)}\n// ...truncated for size`
}
