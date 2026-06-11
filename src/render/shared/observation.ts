import type { BaseObservation, FullObservation } from "../../schemas/actions/common/index.js"
import { renderDomDiff } from "./dom_diff.js"
import { joinSections, kv } from "./format.js"
import { renderNetworkBullets } from "./network_summary.js"
import { renderTabInfo } from "./tab.js"

/**
 * 渲染 BaseObservation / FullObservation。
 *
 * - undefined ⇒ 空串（调用方可无脑模板插值）。
 * - FullObservation 的 newTab / newUrl / newTitle 在末尾追加。
 */
export async function renderObservation(
  obs: BaseObservation | FullObservation | undefined,
  basePath: string,
  opts: { heading?: string; method: string; mutationInlineLimit?: number },
): Promise<string> {
  if (!obs) return ""

  const heading = opts.heading ?? "### Observation"
  const meta = kv([
    ["beforeSnapshot", obs.beforeSnapshot],
    ["afterSnapshot", obs.afterSnapshot],
    ["duration", obs.duration],
  ])

  const networks = await renderNetworkBullets(obs.networks, basePath, opts.method)
  const networksSection = networks ? `**Networks** (${obs.networks?.length}):\n${networks}` : ""

  const diff = await renderDomDiff(obs.domDiff, basePath, opts.method, opts.mutationInlineLimit)
  const diffSection = diff ? `**DOM diff:**\n${diff}` : ""

  // FullObservation 扩展
  const full = obs as FullObservation
  const extras: string[] = []
  if (full.newTab) extras.push("**New tab:**", renderTabInfo(full.newTab))
  if (full.newUrl) extras.push(`- **newUrl**: ${full.newUrl}`)
  if (full.newTitle !== undefined) extras.push(`- **newTitle**: ${full.newTitle}`)
  const extrasSection = extras.length > 0 ? extras.join("\n") : ""

  return joinSections(heading, meta, networksSection, diffSection, extrasSection)
}
