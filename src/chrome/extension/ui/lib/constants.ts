export type HostAccessMode = "whitelist" | "blacklist"

export interface TaskTypeConfig {
  id: string
  name: string
  prompt: string
  locked?: boolean
}

export const DEFAULT_ENDPOINT = "ws://127.0.0.1:5173"
export const DEFAULT_AUTO_CONNECT = true
export const DEFAULT_HOST_ACCESS_MODE: HostAccessMode = "whitelist"
export const DEFAULT_HOST_ACCESS_PATTERNS = "*"
export const HOST_ACCESS_DEFAULT_WARNING_DISMISSED_KEY = "hostAccessDefaultWarningDismissed"
export const TASK_TYPES_KEY = "taskTypes"
export const DEFAULT_TASK_TYPE: TaskTypeConfig = {
  id: "default",
  name: "默认",
  prompt: "",
  locked: true,
}

export interface ExtensionUiStorage {
  endpoint?: string
  authKey?: string
  clientId?: string
  autoConnect?: boolean
  hostAccessMode?: string
  hostAccessPatterns?: string
  hostAccessDefaultWarningDismissed?: boolean
  taskTypes?: unknown
}

export const STORAGE_KEYS = [
  "endpoint",
  "authKey",
  "clientId",
  "autoConnect",
  "hostAccessMode",
  "hostAccessPatterns",
  HOST_ACCESS_DEFAULT_WARNING_DISMISSED_KEY,
  TASK_TYPES_KEY,
] as const

export function normalizeEndpoint(value: string | undefined): string {
  return value?.trim() || DEFAULT_ENDPOINT
}

export function normalizeHostAccessMode(value: unknown): HostAccessMode {
  return value === "blacklist" ? "blacklist" : DEFAULT_HOST_ACCESS_MODE
}
