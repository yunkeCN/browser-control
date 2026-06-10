export type CreateSessionArgs = {
  name: string
}

export type CreateSessionResult = {
  created: boolean
}

export type CloseSessionArgs = {
  name?: string
}

export type CloseSessionResult = {
  /** 被关闭的会话名 */
  closed: string;
  /** 关闭的标签页数量 */
  tabCount: number;
}