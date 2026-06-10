/** 获取 Cookies 参数 */
export type GetCookiesArgs = {
  /** 标签页 ID（可选，不传则获取所有标签页的 cookies） */
  tabId?: number;
}

/** 获取 Cookies 结果 */
export type GetCookiesResult = {
  /** 当前页面的 host（来自 page.url() 的 URL.host）；无法解析时为空串 */
  host: string;
  /** Cookie 字符串，格式为 "key1=value1; key2=value2; " */
  cookies: string;
}
