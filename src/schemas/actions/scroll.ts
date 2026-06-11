import type { BaseObservation } from "./common/index.js";

export type ScrollArgs = {
  deltaX?: number;
  deltaY?: number;
  /** 观察变化的秒数 */
  obsSeconds?: number;
  /** 鼠标位置 */
  mousePosition?: {
    /** 元素引用（@e 格式）*/
    in_target: string;
  } | {
    pointX: number;
    pointY: number;
  }
}

export type ScrollResult = {
  /** 按键是否成功执行 */
  scrolled: boolean;
  /** x 轴滚动距离 */
  scrollX: number;
  /** y 轴滚动距离 */
  scrollY: number;
  /** 观察结果 */
  Observation?: BaseObservation;
}