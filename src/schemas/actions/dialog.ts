import type { DomDiffObservation, TabInfo } from "./common/index.js";

export type HandleDialogArgs = {
  accept: boolean;
  promptText?: string;
}

export type HandleDialogResult = {
  networks?: Array<{ id: string; url: string; responded: boolean }>;
  /** dom 结构变化 */
  domDiff?: DomDiffObservation;
  /** 新标签信息 */
  newTab?: TabInfo;
  /** 新的URL */
  newUrl?: string;
  /** 新的页面标题 */
  newTitle?: boolean;
}
