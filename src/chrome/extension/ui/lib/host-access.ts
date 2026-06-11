import {
  DEFAULT_HOST_ACCESS_PATTERNS,
  type HostAccessMode,
} from "./constants.js"

export function normalizePatternsText(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n")
}

export function parseHostPatterns(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => normalizeHostPattern(line))
    .filter((line) => line.length > 0)
}

export function currentHostAccess(
  url: string,
  mode: HostAccessMode,
  rawPatterns: string,
): { allowed: boolean; message: string } {
  const host = getHostnameFromUrl(url)
  if (!host) {
    return { allowed: false, message: "当前页面没有可匹配的 host，任务已暂停。" }
  }

  const patterns = parseHostPatterns(rawPatterns)
  const isMatch = patterns.some((pattern) => hostMatchesPattern(host, pattern))

  if (mode === "whitelist" && (patterns.length === 0 || !isMatch)) {
    return { allowed: false, message: `当前 host 未命中白名单：${host}` }
  }
  if (mode === "blacklist" && isMatch) {
    return { allowed: false, message: `当前 host 在黑名单内：${host}` }
  }
  return { allowed: true, message: "" }
}

export function isHostAccessPolicyOpenAll(mode: HostAccessMode, rawPatterns: string): boolean {
  const patterns = parseHostPatterns(rawPatterns || DEFAULT_HOST_ACCESS_PATTERNS)
  if (mode === "whitelist") {
    return patterns.some((pattern) => normalizeHostPattern(pattern) === "*")
  }
  return patterns.length === 0
}

function normalizeHostPattern(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ""
  const withoutScheme = trimmed.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
  return (withoutScheme.split("/")[0] ?? "").trim()
}

function getHostnameFromUrl(url: string | undefined): string {
  if (!url) return ""
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ""
  }
}

function hostMatchesPattern(host: string, rawPattern: string): boolean {
  const pattern = normalizeHostPattern(rawPattern)
  if (!pattern) return false
  if (pattern === "*") return true
  if (pattern.startsWith("*.") && pattern.length > 2) {
    const base = pattern.slice(2)
    return host === base || host.endsWith(`.${base}`)
  }
  if (pattern.includes("*")) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")
    return new RegExp(`^${escaped}$`).test(host)
  }
  return host === pattern
}

