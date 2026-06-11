import type BrowserController from "../../schemas/controller.js"
import type { RenderOptions } from "./options.js"

/**
 * 渲染函数签名：每个 BrowserController 方法对应一个 renderer，
 * 把方法的成功结果或抛出的 Error 渲染成 Markdown 字符串。
 *
 * - `result`：方法返回的成功结果，或捕获到的 Error。
 * - `options`：渲染配置，包含 artifactBasePath 及所有阈值（均可选，有默认值）。
 * - `browserController`：可选，预留扩展点（lookupRef / currentTab 等），
 *   day 1 所有 renderer 都忽略它。
 */
export type RenderFn<R> = (
  result: R | Error,
  options: RenderOptions,
  browserController?: BrowserController,
) => Promise<string>

/**
 * artifact 写入结果，由 shared/artifact.ts 产出。
 */
export interface ArtifactWriteResult {
  /** 落盘文件的绝对路径 */
  filePath: string;
  /** 相对 artifactBasePath 的文件名 */
  fileName: string;
  /** 文件字节数 */
  size: number;
  /** 内容格式：yaml / json / text / png / jpeg / webp / bin */
  format: ArtifactFormat;
  /** 可选：内容的 TypeScript 类型定义字符串（fenced 代码块的 body，不带 ```） */
  schemaTs?: string;
  /** schemaTs 对应的根类型名（仅用于 inline 提示） */
  schemaName?: string;
  /** 可选：额外的人类可读元信息（节点数等） */
  meta?: Record<string, string | number>;
}

export type ArtifactFormat =
  | "yaml"
  | "json"
  | "text"
  | "markdown"
  | "png"
  | "jpeg"
  | "webp"
  | "binary"
  | "typescript"
