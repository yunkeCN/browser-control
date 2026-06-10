/**
 * 页面截图参数
 */
export type ScreenshotArgs = {
  /** 目标标签页 ID（默认当前活跃标签页） */
  tabId?: number;
  /** 图片格式 */
  format?: "png" | "jpeg" | "webp";
  /** JPEG/WebP 质量 0-100，默认 80 */
  quality?: number;
  /** 截取指定区域（视口坐标系，CSS 像素） */
  clip?: {
    x: number;
    y: number;
    width: number;
    height: number;
    /** 设备像素比，默认 1 */
    scale?: number;
  };
  /** 是否截取完整页面（含滚动区域），默认仅视口 */
  fullPage?: boolean;
};

/**
 * 页面截图结果
 */
export type ScreenshotResult = {
  /** Base64 编码的图片数据 */
  data: string;
  /** 图片格式 */
  format: string;
  /** 图片宽度（像素） */
  width: number;
  /** 图片高度（像素） */
  height: number;
};
