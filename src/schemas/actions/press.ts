import type { ElementInfo, FullObservation } from "./common/index.js";

export type PressArgs = {
  /** 元素引用（@e 格式）*/
  target?: string;
  /** CSS 选择器 */
  element?: string;
  /** 键名：'Enter'、'Tab'、'Escape'、'Backspace'、'ArrowUp'、'a'、'A' 等 */
  key: string;
  /** 按住的修饰键：['Alt', 'Control', 'Meta', 'Shift'] */
  modifiers?: string[];
  /** 观察变化的秒数 */
  obsSeconds?: number;
}

export type PressResult = {
  pressed: boolean;
  /** 目标元素信息 */
  target?: ElementInfo;
  /** 点击前的焦点元素信息 */
  focusBefore?: ElementInfo;
  /** 点击后的焦点元素信息 */
  focusAfter?: ElementInfo;
  /** 观察结果 */
  Observation?: FullObservation;
}