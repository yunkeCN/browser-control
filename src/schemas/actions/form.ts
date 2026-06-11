import type { BaseObservation } from "./common/index.js";

/** Fill multiple form fields */
export type FillFormArgs = {
  fields: Array<{
    /** Human-readable field name */
    name: string;
    /** Type of the field */
    type: 'textbox'| 'checkbox'|'radio'|'combobox'|'slider';
    /** Fields to fill in */
    value: string;
    /** 输入的目标元素 */
    inputTarget?: string;
    inputElement?: string;
  }>
}

export type FillFormResult = {
  /** Form fields that were successfully filled */
  filled: Array<{
    /** Field name */
    name: string;
    /** Field value */
    value: string;
  }>;
  failed: Array<{
    /** Field name */
    name: string;
    /** Failure reason */
    reason: string;
  }>;
  /** 观察结果 */
  Observation?: BaseObservation;
}

export type UploadFileArgs = {
  /** 输入的目标元素 */
  inputTarget?: string;
  inputElement?: string;
  /** 文件路径 */
  paths: string[];
}

export type UploadFileResult = {
  filled: boolean;
}