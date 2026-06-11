import type { BaseObservation, ElementInfo } from "./common/index.js";

export type TypeArgs = {
  /** 元素引用（@e 格式）*/
  target?: string;
  /** CSS 选择器 */
  element?: string;
  /** 要输入的文本 */
  text: string;
  /** 提交 */
  submit?: boolean
  /** 一个字符一个字符地输入, 默认 false */
  slowly?: boolean;
  /** 观察变化的秒数 */
  obsSeconds?: number;
}

export type TypeResult = {
  /** 输入是否成功执行 */
  typed: boolean;
  /** 目标元素信息 */
  target?: ElementInfo;
  /** 点击前的焦点元素信息 */
  focusBefore?: ElementInfo;
  /** 点击后的焦点元素信息 */
  focusAfter?: ElementInfo;
  /** 观察结果 */
  Observation: BaseObservation;
}