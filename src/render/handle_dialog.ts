import type * as DialogType from "../schemas/actions/dialog.js"
import { renderDomDiff } from "./shared/dom_diff.js"
import { renderError } from "./shared/error.js"
import { joinSections, kv } from "./shared/format.js"
import { renderNetworkBullets } from "./shared/network_summary.js"
import { RENDER_DEFAULTS } from "./shared/options.js"
import { renderTabInfo } from "./shared/tab.js"
import type { RenderFn } from "./shared/types.js"

const METHOD = "handle_dialog"

/**
 * HandleDialogResult 形态等价于 FullObservation 去掉 snapshotId/duration——所以这里
 * 直接 inline 复用 dom_diff / network_summary / tab，不走 renderObservation。
 */
export const renderHandleDialog: RenderFn<DialogType.HandleDialogResult> = async (
  result,
  options,
) => {
  const {
    artifactBasePath,
    mutationInlineLimit = RENDER_DEFAULTS.mutationInlineLimit,
  } = options

  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`

  const extras = kv([
    ["newUrl", result.newUrl],
    ["newTitle", result.newTitle],
  ])

  const newTabSection = result.newTab
    ? `**New tab:**\n${renderTabInfo(result.newTab)}`
    : undefined

  const networks = await renderNetworkBullets(result.networks, artifactBasePath, METHOD)
  const networksSection = networks
    ? `**Networks** (${result.networks?.length}):\n${networks}`
    : undefined

  const diff = await renderDomDiff(result.domDiff, artifactBasePath, METHOD, mutationInlineLimit)
  const diffSection = diff ? `**DOM diff:**\n${diff}` : undefined

  return joinSections(heading, extras, newTabSection, networksSection, diffSection)
}
