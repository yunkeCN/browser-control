/**
 * 纯字符串工具。零依赖，不触 fs。
 */

/** 截断字符串到 max 字符，末尾添加省略号 + 剩余长度提示。 */
export function truncate(value: string, max: number): string {
  if (value.length <= max) return value
  const head = value.slice(0, max)
  const dropped = value.length - max
  return `${head}…(+${dropped} chars)`
}

/** 字节数转人类可读字符串。 */
export function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`
}

/** 毫秒数转人类可读字符串。 */
export function ms(n: number): string {
  if (n < 1000) return `${n} ms`
  if (n < 60_000) return `${(n / 1000).toFixed(2)} s`
  const seconds = Math.floor(n / 1000)
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}m ${s}s`
}

/** 转义 Markdown 里会被解释的字符（用于行内 inline 值）。 */
export function escapeMd(value: string): string {
  return value.replace(/([\\`*_{}\[\]()#+\-.!|])/g, "\\$1")
}

/** 包成 fenced code block，自动选无冲突的 fence 长度。 */
export function codeFence(content: string, lang = ""): string {
  let fence = "```"
  while (content.includes(fence)) fence += "`"
  return `${fence}${lang}\n${content}\n${fence}`
}

/**
 * KV 块渲染：
 *   - **foo**: bar
 *   - **baz**: qux
 * 缺失/undefined 的 entry 自动跳过。空 entry list 返回空串。
 */
export function kv(entries: Array<[string, string | number | boolean | undefined | null]>): string {
  const lines: string[] = []
  for (const [key, value] of entries) {
    if (value === undefined || value === null) continue
    lines.push(`- **${key}**: ${typeof value === "string" ? value : String(value)}`)
  }
  return lines.join("\n")
}

/**
 * 简单的 GFM 表格：
 *   header[] 是列头；rows 是行；每个单元格已是字符串。
 *   单元格里的 `|` / `\n` 会被替换为 `\|` / ` `。
 */
export function table(headers: string[], rows: string[][]): string {
  if (headers.length === 0) return ""
  const sanitize = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ")
  const head = `| ${headers.map(sanitize).join(" | ")} |`
  const sep = `| ${headers.map(() => "---").join(" | ")} |`
  const body = rows
    .map((row) => `| ${row.map(sanitize).join(" | ")} |`)
    .join("\n")
  return `${head}\n${sep}\n${body}`
}

/** 简单的 bullet list。空 list 返回空串。 */
export function bullets(items: string[]): string {
  if (items.length === 0) return ""
  return items.map((item) => `- ${item}`).join("\n")
}

/** 合并多个 markdown 段落（用 \n\n 隔开），自动跳过空串。 */
export function joinSections(...sections: Array<string | undefined | null>): string {
  return sections.filter((s): s is string => !!s && s.length > 0).join("\n\n")
}

export interface HeadMidTailSample<T> {
  head: T[]
  mid: T[]
  tail: T[]
  /** 头部和中段之间被丢弃的元素数 */
  dropAfterHead: number
  /** 中段和尾部之间被丢弃的元素数 */
  dropAfterMid: number
  /** 是否有元素被丢弃（即"采样"了） */
  sampled: boolean
  /** 原始总数 */
  total: number
}

/**
 * 头/中/尾三段采样：当列表长度 > budget.head + budget.mid + budget.tail 时，
 * 头部取前 budget.head 个、尾部取后 budget.tail 个、中段从几何中点切 budget.mid 个，
 * 段间记录被省略的数量，便于渲染 `[…省略 N 条…]` 占位符。
 *
 * 总数 ≤ budget 时返回 `sampled=false`，全部塞进 head 段。
 *
 * 边界保证：mid 段不会与 head/tail 重叠（即使 budget 偏激）。
 */
export function sampleHeadMidTail<T>(
  items: T[],
  budget: { head: number; mid: number; tail: number },
): HeadMidTailSample<T> {
  const total = items.length
  const sum = budget.head + budget.mid + budget.tail

  if (total <= sum) {
    return {
      head: items.slice(),
      mid: [],
      tail: [],
      dropAfterHead: 0,
      dropAfterMid: 0,
      sampled: false,
      total,
    }
  }

  const head = items.slice(0, budget.head)
  const tail = items.slice(total - budget.tail)
  // 中段几何居中；保证不与 head/tail 段重叠
  const midStart = Math.max(budget.head, Math.floor((total - budget.mid) / 2))
  const midEnd = Math.min(midStart + budget.mid, total - budget.tail)
  const mid = items.slice(midStart, Math.max(midStart, midEnd))

  const dropAfterHead = Math.max(0, midStart - budget.head)
  const dropAfterMid = Math.max(0, total - budget.tail - midEnd)

  return { head, mid, tail, dropAfterHead, dropAfterMid, sampled: true, total }
}
