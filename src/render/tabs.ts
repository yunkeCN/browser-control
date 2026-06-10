import type * as TabsType from "../schemas/actions/tabs"
import { renderError } from "./shared/error"
import { joinSections } from "./shared/format"
import { renderTabInfo, renderTabList } from "./shared/tab"
import type { RenderFn } from "./shared/types"

const METHOD = "tabs"

export const renderTabs: RenderFn<TabsType.TabsResult> = async (
  result,
  options,
) => {
  const { artifactBasePath } = options
  if (result instanceof Error) return renderError(result, METHOD, artifactBasePath)

  const heading = `## ${METHOD}`

  if ("tabs" in result) {
    const list = await renderTabList(result.tabs, artifactBasePath, METHOD)
    return joinSections(heading, `Session "${result.session}" — ${result.tabs.length} tab(s)`, list)
  }
  if ("closed" in result) {
    return joinSections(heading, `Session "${result.session}" — closed ${result.closed} tab(s).`)
  }
  // "tab" branch
  return joinSections(heading, `Session "${result.session}" — selected tab:`, renderTabInfo(result.tab))
}
