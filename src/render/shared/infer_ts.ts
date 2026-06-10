/**
 * 运行时从任意 JS 值推导 TypeScript 类型定义字符串。
 *
 * 用于 responseBdoy / requestBody / evaluate.result / console 对象等
 * "编译期未知形态"的 artifact，附在 Markdown 里告诉 LLM artifact 内容的形状。
 *
 * 设计要点：
 * - 纯函数，无 fs / 无第三方依赖。
 * - 抽出"结构复杂"的子对象为命名 interface（key 数 > 4 或嵌套 > 1 层）。
 * - 数组多元素结构不一致时折叠为 union。
 * - 限深、限输出字节，防止天文数字 JSON 把推导结果撑爆。
 */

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
