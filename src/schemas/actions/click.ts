import type { ElementInfo, FullObservation } from "./common/index.js";

/**
 * 网络请求拦截选项
 */
export interface InterceptRequestsOptions {
  /** URL 过滤模式（子串匹配），仅拦截匹配的请求 */
  filter?: string;
  /** 第几个请求开启拦截 */
  startIndex?: number;
  /** 最大拦截请求数量 */
  maxRequests?: number;
}

/**
 * 基础的 Click 参数
 */
export type BaseClickArgs = {
  /** 观察变化的秒数 */
  obsSeconds?: number;
  /** 是否强制点击（跳过元素可见性检查） */
  force?: boolean;
  /** 点击次数：1 单击、2 双击 */
  clickCount?: number;
  /** 按住的修饰键：['Alt', 'Control', 'Meta', 'Shift'] */
  modifiers?: string[];
  /** 鼠标按钮：'left'（默认）| 'right' | 'middle' */
  button?: string;
  /** 网络请求拦截选项（点击时同步捕获触发的 API 请求） */
  interceptRequests?: InterceptRequestsOptions;
}

/**
 * 普通点击参数
 */
export type ClickArgs = {
  /** 元素引用（@e 格式）*/
  target?: string;
  /** CSS 选择器 */
  element?: string;
  /** 先滚动到可见 */
  scrollToViewFirst?: boolean;
} & BaseClickArgs;

/**
 * 同步文本 + 坐标点击
 */
export type ClickTextByXyArgs = {
  /** 期望匹配的文本内容（必填，用于校验坐标处元素文本是否一致） */
  text: string;
  /** 点击的视口 X 坐标（绝对像素） */
  x: number;
  /** 点击的视口 Y 坐标（绝对像素） */
  y: number;
  /** 按 ARIA 角色过滤文本匹配候选 */
  roles?: string[];
} & BaseClickArgs;

/**
 * 点击结果
 */
export type ClickResult = {
  /** 点击是否成功执行 */
  clicked: boolean;
  /** 被点击的元素信息 */
  target?: ElementInfo;
  /** 点击前的焦点元素信息 */
  focusBefore?: ElementInfo;
  /** 点击后的焦点元素信息 */
  focusAfter?: ElementInfo;
  /** 观察结果 */
  Observation: FullObservation
}

export type ClickTextByXyResult = ClickResult
