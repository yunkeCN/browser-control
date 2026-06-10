/**
 * 部分 BrowserController 返回的字段是 JSON 字符串（typo: responseBdoy），
 * 这里安全解析，失败回退为纯文本。
 */
export type ParsedField =
  | { kind: "json"; value: unknown; raw: string }
  | { kind: "text"; raw: string; parseError?: string }
  | { kind: "empty" }

export function parseJsonField(raw: string | null | undefined): ParsedField {
  if (raw == null) return { kind: "empty" }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { kind: "empty" }

  // 启发式：JSON 必须以 `{`、`[`、`"`、`t`、`f`、`n` 或数字开头。
  // 排除明显是 HTML / 二进制摘要的内容，省一次解析尝试。
  const firstChar = trimmed[0]
  if (!firstChar || !/[\{\[\"\dtfn-]/.test(firstChar)) {
    return { kind: "text", raw }
  }

  try {
    const value = JSON.parse(raw) as unknown
    return { kind: "json", value, raw }
  } catch (err) {
    return {
      kind: "text",
      raw,
      parseError: err instanceof Error ? err.message : String(err),
    }
  }
}
