export type EvaluateArgs = {
  /** 元素引用（@e 格式）*/
  target?: string;
  /** CSS 选择器 */
  element?: string;
  // () => { /* code */ } or (element) => { /* code */ } when element is provided
  function: string;
}

export type EvaluateResult = {
  /** 函数返回值的序列化数据 */
  result: string;
  /** 控制台消息 */
  consoleMessages: string[];
}