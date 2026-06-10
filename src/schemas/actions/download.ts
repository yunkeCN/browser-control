export type DownloadArgs = {
  /** 要下载的文件 URL */
  url: string;
  /** 自定义保存文件名 */
  filename?: string;
  /** 是否显示"另存为"对话框 */
  saveAs?: boolean;
}

export type DownloadResult = {
  id: number;
  /**
   * 下载状态：
   *   - 'in_progress'：下载中
   *   - 'complete'：已完成
   *   - 'interrupted'：被中断
   *   - 'unknown'：状态未知
   */
  state: 'in_progress' | 'complete' | 'interrupted' | 'unknown';
  /** 下载文件的本地路径（完成后可用） */
  path: string | null;
  /** 下载文件名 */
  fileName: string | null;
  /** 下载的 URL */
  url: string;
  /** 文件 MIME 类型 */
  mimeType: string | null;
  /** 文件字节大小 */
  sizeBytes: number | null;
}