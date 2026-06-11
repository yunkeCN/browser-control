import type { Command, Field } from "./commands.js"

export type FormState = Record<string, string | boolean>

/** Seed a form state object from a command's field defaults. */
export function seedForm(command: Command): FormState {
  const state: FormState = {}
  for (const field of command.fields) {
    if (field.type === "boolean") {
      state[field.name] = field.default === true
    } else if (field.default !== undefined) {
      state[field.name] =
        typeof field.default === "string" ? field.default : String(field.default)
    } else {
      state[field.name] = ""
    }
  }
  return state
}

export class BuildArgsError extends Error {
  constructor(public field: string, message: string) {
    super(message)
  }
}

function coerce(field: Field, raw: string | boolean): unknown {
  switch (field.type) {
    case "boolean":
      return raw as boolean
    case "number": {
      const n = Number(raw)
      if (Number.isNaN(n)) throw new BuildArgsError(field.name, `${field.label} 不是合法数字`)
      return n
    }
    case "stringArray":
      return String(raw)
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean)
    case "json":
      try {
        return JSON.parse(String(raw))
      } catch (e) {
        throw new BuildArgsError(field.name, `${field.label} JSON 解析失败: ${(e as Error).message}`)
      }
    default:
      return String(raw)
  }
}

function isEmpty(field: Field, raw: string | boolean): boolean {
  if (field.type === "boolean") return false
  if (field.type === "stringArray") {
    return String(raw).split(/[\n,]/).map((s) => s.trim()).filter(Boolean).length === 0
  }
  return String(raw).trim() === ""
}

/** Build the controller args object from form state, validating required fields. */
export function buildArgs(command: Command, state: FormState): Record<string, unknown> {
  // `__raw` escape hatch → the whole args object is the parsed JSON.
  const rawField = command.fields.find((f) => f.name === "__raw")
  if (rawField) {
    const value = coerce(rawField, state[rawField.name] ?? "")
    if (value === null || typeof value !== "object") {
      throw new BuildArgsError(rawField.name, "参数必须是 JSON 对象")
    }
    return value as Record<string, unknown>
  }

  const args: Record<string, unknown> = {}
  for (const field of command.fields) {
    const raw = state[field.name]
    const empty = isEmpty(field, raw ?? "")
    if (empty) {
      if (field.required) throw new BuildArgsError(field.name, `${field.label} 为必填项`)
      continue
    }
    args[field.name] = coerce(field, raw ?? "")
  }
  return args
}
