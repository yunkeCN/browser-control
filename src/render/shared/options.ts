/**
 * 渲染器统一配置。
 *
 * 所有阈值集中在此，每个 render 函数从 options 中按需取用。
 * 未传入的字段使用默认值。
 */

export interface RenderOptions {
  /** artifact 落盘目录的绝对路径（必填） */
  artifactBasePath: string

  // ---- evaluate / run_code_unsafe ----
  /** JSON 结果超过此字节数写 artifact（默认 500） */
  jsonArtifactThreshold?: number
  /** 纯文本结果超过此字节数写 artifact（默认 2000） */
  textArtifactThreshold?: number
  /** result 预览最大字符数（默认 800） */
  resultPreviewBytes?: number
  /** console 消息内联展示最大条数（默认 20） */
  consoleInlineLimit?: number
  /** console 消息总字节数超此值写 artifact（默认 2000） */
  consoleTextThreshold?: number
  /** console artifact 时预览行数（默认 10） */
  consolePreviewLines?: number

  // ---- network_list ----
  /** 网络请求列表内联展示最大行数（默认 15） */
  networkListPreviewRows?: number
  /** 网络请求列表序列化后超此字节数写 artifact（默认 4000） */
  networkListInlineBytes?: number

  // ---- network_detail ----
  /** HTTP 头值截断长度（默认 200） */
  headerTruncate?: number
  /** 请求体内联展示字节上限（默认 1000） */
  requestBodyInlineBytes?: number
  /** 请求体预览字节数（默认 400） */
  requestBodyPreviewBytes?: number
  /** 响应体内联展示字节上限（默认 2000） */
  responseBodyInlineBytes?: number
  /** 响应体预览字节数（默认 800） */
  responseBodyPreviewBytes?: number
  /** 类型推断时拉取同源同路径的兄弟请求上限（默认 30） */
  networkTypeSampleLimit?: number

  // ---- get_text ----
  /** 页面文本内联展示字节上限（默认 4000） */
  textInlineBytes?: number
  /** 页面文本预览字节数（默认 1500） */
  textPreviewBytes?: number

  // ---- get_cookies ----
  /** cookie 字符串内联展示字节上限（默认 1500） */
  cookiesInlineBytes?: number

  // ---- snapshot_tree ----
  /** 快照树节点数超此值写 artifact（默认 25） */
  snapshotNodeInlineThreshold?: number
  /** 快照树 YAML 超此字节数写 artifact（默认 2000） */
  snapshotYamlInlineBytes?: number

  // ---- dom_diff ----
  /** DOM mutation 内联展示最大条数（默认 20） */
  mutationInlineLimit?: number
}

/** 所有可选项的默认值 */
export const RENDER_DEFAULTS = {
  jsonArtifactThreshold: 500,
  textArtifactThreshold: 2000,
  resultPreviewBytes: 800,
  consoleInlineLimit: 20,
  consoleTextThreshold: 2000,
  consolePreviewLines: 10,
  networkListPreviewRows: 15,
  networkListInlineBytes: 4000,
  headerTruncate: 200,
  requestBodyInlineBytes: 1000,
  requestBodyPreviewBytes: 400,
  responseBodyInlineBytes: 2000,
  responseBodyPreviewBytes: 800,
  networkTypeSampleLimit: 30,
  textInlineBytes: 4000,
  textPreviewBytes: 1500,
  cookiesInlineBytes: 1500,
  snapshotNodeInlineThreshold: 25,
  snapshotYamlInlineBytes: 2000,
  mutationInlineLimit: 20,
} as const satisfies Omit<Required<RenderOptions>, "artifactBasePath">
