import type * as RunCodeUnsafeType from "../schemas/actions/run_code_unsafe"
import { createEvalLikeRenderer } from "./evaluate"
import type { RenderFn } from "./shared/types"

// `run_code_unsafe` 的 result 形状与 `evaluate` 完全一致
// （`{ result: string; consoleMessages: string[] }`），直接复用渲染逻辑。
export const renderRunCodeUnsafe: RenderFn<RunCodeUnsafeType.RunCodeUnsafeResult> =
  createEvalLikeRenderer("run_code_unsafe")
