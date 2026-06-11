import type { BaseObservation } from "./common/index.js";

export type HoverArgs = {
  /** 元素引用（@e 格式）*/
  target?: string;
  /** CSS 选择器 */
  element?: string;
}

export type HoverResult = {
  hovered: boolean;
   /** 观察结果 */
  Observation: BaseObservation;
}