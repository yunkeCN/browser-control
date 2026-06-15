import type { SnapshotNode } from './common/index.js'

export type SnapshotArgs = {
  /** 目标标签页 ID（默认使用当前活跃标签页） */
  tabId?: number;
  /** 是Include each element's bounding box as [box=x,y,width,height] in the snapshot. Coordinates are viewport-relative, in CSS pixels (Element.getBoundingClientRect) */
  boxes?: boolean;
  /** 按 ARIA 角色过滤，如 ['button', 'link'] */
  roles?: string[];
  /** 按 HTML 标签过滤，如 ['a', 'button', 'input'] */
  tags?: string[];
  /** 仅返回文本包含指定子串的元素 */
  textIncludes?: string;
  /** 仅返回有可见文本的元素 */
  visibleTextOnly?: boolean;
  /** 是否仅获取视口内可见元素 */
  viewportOnly?: boolean;
}

export type SnapshotResult = {
  /** 快照ID  */
  snapshotId: string
  /** 当前页面 URL */
  url: string | null;
  /** 被过滤掉的节点数 */
  filtered: number;
  /** iframe 数量 */
  frames: number;
  /** 文本节点数量 */
  texts: number;
  /** 可访问数 */
  tree: SnapshotNode[];
}

export type GetTextArgs = {
  /** 元素引用（@e 格式）*/
  target?: string;
  /** CSS 选择器 */
  element?: string;
}

export type GetTextResult = {
  /** Markdown 格式的页面正文 */
  text: string;
  /** 当前页面 URL */
  url: string | null;
  /** 当前页面标题 */
  title: string;
}

