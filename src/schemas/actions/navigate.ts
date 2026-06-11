import type { SnapshotNode } from "./common/index.js";

/** 导航参数 */
export type NavigateArgs = {
  /** 目标 URL（必须是完整 URL，含协议） */
  url: string;
  /** 是否在新标签页中打开（默认在当前活跃标签页导航） */
  newTab?: boolean;
  /** 导航超时时间（毫秒），默认 30000 */
  timeoutMs?: number;
}

/** 导航结果 */
export type NavigateResult = {
  /** 导航完成后的标签页 ID */
  tabId: number;
  /** 最终 URL（可能因重定向与入参不同） */
  url: string;
  /** 页面标题 */
  title: string;
  /** 导航是否成功完成 */
  navigationComplete: boolean;
  /** 当前会话名 */
  session: string;
  /** 导航过程中的警告信息（如重定向、SSL 警告） */
  warnings: string[];
  /** 快照信息 */
  snapshot: SnapshotNode[];
}

/** Goback */
export type NavigateBackArgs ={
  /** 标签页 ID */
  tabId: number|string;
}

/** Goback Result  */
export type NavigateBackResult = Omit<NavigateResult, 'tabId'>

