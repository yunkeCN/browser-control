import type { BaseObservation, ElementInfo } from "./common/index.js";

export type DragArgs = {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
} | {
  startTarget: string;
  endTarget: string;
} | {
  startTarget: string;
  endX: number;
  endY: number;
}


export type DragResult = {
  dragged: boolean;
  /** 目标元素信息 */
  target?: ElementInfo;
  /** 观察结果 */
  Observation?: BaseObservation
}