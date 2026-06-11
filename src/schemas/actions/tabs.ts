import type { TabInfo } from "./common/index.js";

export type TabsArgs = {
  /** 操作类型  */
  action: "list"|"close"|"select"
  /** 标签ID */
  tabId?: string
  /** 匹配过滤 */
  match?: string; 
}

export type TabsResult = {
  session: string;
  tabs: TabInfo[]
} | {
  session: string;
  closed: number;
} | {
  session: string;
  tab: TabInfo;
}