import { randomBytes } from "node:crypto"

/**
 * 进程内单调计数器，用于生成稳定的 artifact 文件名前缀。
 */
let seq = 0

/**
 * 生成 artifact 文件名：`{method}-{field}-{seq04}-{rand6}.{ext}`
 *
 * - method/field 经 slug 化（小写、非 [a-z0-9_-] 替成 `_`）。
 * - seq 是进程内单调计数器，padStart(4, "0")。
 * - rand 是 6 个 hex 字符，避免并行进程碰撞。
 * - ext 已带或不带前导 `.` 都接受。
 */
export function artifactFilename(method: string, field: string, ext: string): string {
  const safeMethod = slug(method)
  const safeField = slug(field)
  seq += 1
  const seqStr = String(seq).padStart(4, "0")
  const rand = randomBytes(3).toString("hex")
  const cleanExt = ext.startsWith(".") ? ext.slice(1) : ext
  return `${safeMethod}-${safeField}-${seqStr}-${rand}.${cleanExt}`
}

/** 测试钩子：重置计数器，便于 snapshot 断言。 */
export function _resetSeqForTests(): void {
  seq = 0
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
}
