import type { TabInfo } from "../../schemas/actions/common/index.js"
import { writeJsonArtifact, artifactPointerBlock } from "./artifact.js"
import { truncate } from "./format.js"

const DEFAULT_INLINE_LIMIT = 15
const DEFAULT_PREVIEW_LIMIT = 10

/** 单 tab 一行：`- [42, active] "Page title" — https://example.com` */
export function renderTabInfo(tab: TabInfo): string {
  const flags: string[] = [String(tab.id)]
  if (tab.active) flags.push("active")
  if (tab.openerTabId !== undefined) flags.push(`opener=${tab.openerTabId}`)
  return `- [${flags.join(", ")}] "${truncate(tab.title, 60)}" — ${truncate(tab.url, 100)}`
}

/**
 * 渲染 tab 列表。长度 > 15 时 artifact + 预览。
 */
export async function renderTabList(
  tabs: TabInfo[],
  basePath: string,
  method: string,
  inlineLimit?: number,
  previewLimit?: number,
): Promise<string> {
  if (tabs.length === 0) return "_(no tabs)_"

  const il = inlineLimit ?? DEFAULT_INLINE_LIMIT
  const pl = previewLimit ?? DEFAULT_PREVIEW_LIMIT

  if (tabs.length <= il) {
    return tabs.map(renderTabInfo).join("\n")
  }

  const preview = tabs.slice(0, pl).map(renderTabInfo).join("\n")
  const ref = await writeJsonArtifact({
    basePath,
    method,
    field: "tabs",
    value: tabs,
    schemaName: "TabInfo",
    meta: { count: tabs.length },
  })
  return `${preview}\n\n_…and ${tabs.length - pl} more_\n${artifactPointerBlock(ref, { schemaNote: "TabInfo[]" })}`
}
