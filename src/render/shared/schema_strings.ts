/**
 * 静态嵌入的 TypeScript 类型字符串。
 *
 * 项目打包后源码路径在运行时不可见，因此 artifact 指针块里要 inline 出类型定义。
 * 这些字符串是从 src/schemas/actions/** 里**复制粘贴**过来的；
 * 无自动漂移检测，schema 变更需手动同步更新这里。
 *
 * 仅保留"artifact 内容 = 该 TS interface 的直接 JSON 序列化"的条目。
 * 渲染产物形态与 TS schema 脱节的（aria-yaml / dom-mutation-yaml 等）
 * 统一改走 renderArtifactFormatGuide()，不再在此登记。
 */
export const SCHEMA_STRINGS = {
  TabInfo: `interface TabInfo {
  /** 标签页 ID */
  id: number;
  /** 标签页标题 */
  title: string;
  /** 标签页当前 URL */
  url: string;
  /** 是否为当前活跃标签页 */
  active: boolean;
  /** 打开此标签页的父标签页 ID */
  openerTabId?: number;
}`,

  // 注意：NetworkListResult.requests 按时间倒序（最新在 index 0）
  NetworkListItem: `interface NetworkListItem {
  id: string;
  url: string;
  method: string | null;
  timestamp: number | null;
  timestampMs: number | null;
  timestampMissing: boolean;
  type: string | null;
  source: string;
  tabId: number | null;
  /** 'success' | 'error' | 'pending' */
  status: string;
  statusCode: number | null;
  statusText: string | null;
  mimeType: string | null;
  requestBody?: string;
  responseBodyTypeHint?: string;
  bodyLength: number;
  hasBody: boolean;
  bodyError: string | null;
}`,

  ObservationNetwork: `interface ObservationNetwork {
  id: string;
  url: string;
  responded: boolean;
}`,
} as const

export type SchemaName = keyof typeof SCHEMA_STRINGS
