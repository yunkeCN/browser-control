export type RunCodeUnsafeArgs = {
  /**
   * JavaScript function source string, invoked with a single argument `page`.
   * 例如：`async (page) => { await page.getByRole('button', { name: 'Submit' }).click(); return await page.title(); }`
   * 与 `filename` 二选一；同时提供时 `code` 会被忽略（以 `filename` 为准）。
   */
  code?: string;
  /** 从磁盘文件加载脚本内容，优先级高于 `code`。 */
  filename?: string;
  /** 可选：观察 DOM/网络变化的窗口秒数（默认沿用 observer 默认值） */
  obsSeconds?: number;
}

export type RunCodeUnsafeResult = {
  /** 函数返回值的序列化数据（JSON.stringify 之后；不可序列化值返回 `undefined`） */
  result: string;
  /** 执行期间 page 上收集的控制台消息 */
  consoleMessages: string[];
}
