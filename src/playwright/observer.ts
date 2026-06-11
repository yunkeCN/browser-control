import type { Page } from "playwright"

import type { FullObservation, TabInfo } from "../schemas/actions/common/index.js"
import { diffAriaTrees, isAriaTreeStable } from "../shared/aria-diff.js"
import type { NetworkRecorder } from "./network.js"
import { type SnapshotCapture, type SnapshotFilter, captureSnapshot } from "./snapshot.js"
import { parseObsSeconds } from "./validation.js"

/**
 * 稳定性轮询参数：在正式 after 快照之前，连续拍 N 次直到两次相同。
 * 抵御 React useEffect / 异步 fetch → render 触发的"snapshot 拍到一半"问题。
 */
const SETTLE_RETRY_INTERVAL_MS = 200
const SETTLE_MAX_RETRIES = 3

export type SnapshotIdFactory = () => string

export type ObserveOptions<T> = {
  page: Page
  network: NetworkRecorder
  listTabs: () => Promise<TabInfo[]>
  nextSnapshotId: SnapshotIdFactory
  obsSeconds?: number
  snapshotFilter?: SnapshotFilter
  action: () => Promise<T>
}

export type ObservedAction<T> = {
  result: T
  observation: FullObservation
  before: SnapshotCapture
  after: SnapshotCapture
}

/**
 * 交互动作统一经过 observe：
 *   1. 拍一次 before ARIA 快照
 *   2. 执行动作
 *   3. 等待页面稳定
 *   4. 拍一次 after ARIA 快照
 *   5. diff 两棵 ARIA 树，生成 DomMutation[]
 *
 * 不再注入 MutationObserver。ARIA 树的前后 diff 天然具有噪音过滤能力，
 * 且能覆盖 Shadow DOM、视觉布局变化等 MutationObserver 的盲区。
 */
export async function observeAction<T>(options: ObserveOptions<T>): Promise<ObservedAction<T>> {
  // 需要 box 信息用于视觉维度 diff
  const snapshotFilter: SnapshotFilter = { boxes: true, ...(options.snapshotFilter ?? {}) }

  const before = await captureSnapshot(options.page, options.nextSnapshotId(), snapshotFilter)
  const beforeUrl = options.page.url()
  const beforeTitle = await safeTitle(options.page)
  const beforeTabs = await options.listTabs()
  const beforeNetworkIndex = options.network.size()
  const startedAt = Date.now()

  let result: T
  try {
    result = await options.action()
  } finally {
    await waitForPageSettle(options.page, parseObsSeconds(options.obsSeconds))
  }

  const after = await captureStableAriaSnapshot(options.page, options.nextSnapshotId, snapshotFilter)
  const afterUrl = options.page.url()
  const afterTitle = await safeTitle(options.page)
  const afterTabs = await options.listTabs()
  const networks = options.network.recordsSince(beforeNetworkIndex)
    .map((record) => ({ id: record.id, url: record.url, responded: record.status !== "pending" }))

  // ARIA 树 diff
  const domMutations = diffAriaTrees(before.tree, after.tree)

  const observation: FullObservation = {
    beforeSnapshot: before.snapshotId,
    afterSnapshot: after.snapshotId,
    duration: `${Date.now() - startedAt}ms`,
    networks,
    domDiff: {
      settle: true,
      mutations: domMutations,
    },
  }

  const newTab = afterTabs.find((tab) => !beforeTabs.some((beforeTab) => beforeTab.id === tab.id))
  if (newTab) observation.newTab = newTab
  if (beforeUrl !== afterUrl) observation.newUrl = afterUrl
  if (beforeTitle !== afterTitle) observation.newTitle = true

  return { result: result!, observation, before, after }
}

// ---------------------------------------------------------------------------
// 页面等待 & 辅助
// ---------------------------------------------------------------------------

/**
 * 稳定性轮询：循环拍 ARIA snapshot，直到相邻两次 isAriaTreeStable === true。
 * 抵御 React useEffect / 异步 fetch → render 触发的"snapshot 拍到一半"问题。
 *
 * - 首次拍摄消耗一个 snapshotId 作为正式返回值；后续重拍消耗额外 id，丢弃。
 * - 稳定即返回；最多重试 SETTLE_MAX_RETRIES 次后无论是否稳定都返回最新一次。
 */
async function captureStableAriaSnapshot(
  page: Page,
  nextSnapshotId: SnapshotIdFactory,
  filter: SnapshotFilter,
): Promise<SnapshotCapture> {
  let last = await captureSnapshot(page, nextSnapshotId(), filter)
  for (let i = 0; i < SETTLE_MAX_RETRIES; i++) {
    await page.waitForTimeout(SETTLE_RETRY_INTERVAL_MS).catch(() => undefined)
    const next = await captureSnapshot(page, nextSnapshotId(), filter)
    if (isAriaTreeStable(last.tree, next.tree)) return next
    last = next
  }
  return last
}

async function waitForPageSettle(page: Page, seconds: number): Promise<void> {
  const timeoutMs = Math.round(seconds * 1000)
  if (timeoutMs <= 0) return

  await page.waitForTimeout(timeoutMs).catch(() => undefined)
  await page.waitForLoadState("domcontentloaded", { timeout: 1000 }).catch(() => undefined)
}

async function safeTitle(page: Page): Promise<string> {
  try {
    return await page.title()
  } catch {
    return ""
  }
}
