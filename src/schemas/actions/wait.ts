import type { SnapshotNode } from "./common/index.js"

/** 等待条件参数（三选一：等待文本出现、文本消失、固定时间） */
export type WaitForArgs = {
  /** 等待页面中出现指定文本 */
  text?: string
  /** 等待页面中指定文本消失 */
  textGone?: string
  /** 等待指定秒数 */
  time?: number
  /** 超时时间（毫秒），默认 30000 */
  timeoutMs?: number
}

/** 等待结果 */
export type WaitForResult = {
  /** 等待的条件描述 */
  waited: string
  /** 等待耗时（毫秒） */
  elapsed: number
  /** 等待完成后的快照 */
  snapshot?: SnapshotNode[]
}
