/// <reference types="chrome" />

import {
  DEFAULT_AUTO_CONNECT,
  DEFAULT_HOST_ACCESS_PATTERNS,
  DEFAULT_HOST_ACCESS_MODE,
  DEFAULT_TASK_TYPE,
  HOST_ACCESS_DEFAULT_WARNING_DISMISSED_KEY,
  STORAGE_KEYS,
  type ExtensionUiStorage,
  type HostAccessMode,
  type TaskTypeConfig,
  normalizeEndpoint,
  normalizeHostAccessMode,
} from "./constants.js"
import { normalizePatternsText } from "./host-access.js"

export interface UiSettings {
  endpoint: string
  authKey: string
  clientId: string
  autoConnect: boolean
  hostAccessMode: HostAccessMode
  hostAccessPatterns: string
  hostAccessDefaultWarningDismissed: boolean
  taskTypes: TaskTypeConfig[]
}

export async function loadUiSettings(): Promise<UiSettings> {
  const stored = await chrome.storage.local.get([...STORAGE_KEYS]) as ExtensionUiStorage
  return {
    endpoint: normalizeEndpoint(stored.endpoint),
    authKey: stored.authKey?.trim() ?? "",
    clientId: stored.clientId ?? "",
    autoConnect: stored.autoConnect ?? DEFAULT_AUTO_CONNECT,
    hostAccessMode: normalizeHostAccessMode(stored.hostAccessMode),
    hostAccessPatterns: typeof stored.hostAccessPatterns === "string"
      ? normalizePatternsText(stored.hostAccessPatterns)
      : DEFAULT_HOST_ACCESS_PATTERNS,
    hostAccessDefaultWarningDismissed: stored.hostAccessDefaultWarningDismissed === true,
    taskTypes: normalizeTaskTypes(stored.taskTypes),
  }
}

export function applyStorageChange(settings: UiSettings, changes: Record<string, chrome.storage.StorageChange>): UiSettings {
  const next = { ...settings }

  const endpoint = changes.endpoint?.newValue
  if (typeof endpoint === "string") next.endpoint = normalizeEndpoint(endpoint)

  const authKey = changes.authKey?.newValue
  if (typeof authKey === "string") next.authKey = authKey.trim()

  const clientId = changes.clientId?.newValue
  if (typeof clientId === "string") next.clientId = clientId

  const autoConnect = changes.autoConnect?.newValue
  if (typeof autoConnect === "boolean") next.autoConnect = autoConnect

  const hostAccessMode = changes.hostAccessMode?.newValue
  if (hostAccessMode === "whitelist" || hostAccessMode === "blacklist") {
    next.hostAccessMode = hostAccessMode
  }

  const hostAccessPatterns = changes.hostAccessPatterns?.newValue
  if (typeof hostAccessPatterns === "string") {
    next.hostAccessPatterns = normalizePatternsText(hostAccessPatterns)
  }

  const dismissed = changes[HOST_ACCESS_DEFAULT_WARNING_DISMISSED_KEY]?.newValue
  if (typeof dismissed === "boolean") {
    next.hostAccessDefaultWarningDismissed = dismissed
  }

  if (changes.taskTypes) {
    next.taskTypes = normalizeTaskTypes(changes.taskTypes.newValue)
  }

  return next
}

export async function saveUiOptions(options: {
  endpoint: string
  authKey: string
  hostAccessMode: HostAccessMode
  hostAccessPatterns: string
}): Promise<UiSettings> {
  const endpoint = normalizeEndpoint(options.endpoint)
  const authKey = options.authKey.trim()
  const hostAccessMode = options.hostAccessMode || DEFAULT_HOST_ACCESS_MODE
  const hostAccessPatterns = normalizePatternsText(options.hostAccessPatterns)

  await chrome.storage.local.set({
    endpoint,
    authKey,
    hostAccessMode,
    hostAccessPatterns,
  })

  const current = await loadUiSettings()
  return {
    ...current,
    endpoint,
    authKey,
    hostAccessMode,
    hostAccessPatterns,
  }
}

export async function saveTaskTypes(taskTypes: TaskTypeConfig[]): Promise<TaskTypeConfig[]> {
  const normalized = normalizeTaskTypes(taskTypes)
  await chrome.storage.local.set({ taskTypes: normalized })
  return normalized
}

export function normalizeTaskTypes(value: unknown): TaskTypeConfig[] {
  const source = Array.isArray(value) ? value : []
  const byName = new Set<string>()
  const custom: TaskTypeConfig[] = []
  const storedDefault = source.find((item) => isPlainObject(item) && item.id === DEFAULT_TASK_TYPE.id)
  const defaultPrompt = isPlainObject(storedDefault) && typeof storedDefault.prompt === "string"
    ? storedDefault.prompt
    : DEFAULT_TASK_TYPE.prompt

  byName.add(DEFAULT_TASK_TYPE.name)

  for (const [index, item] of source.entries()) {
    if (!isPlainObject(item) || item.id === DEFAULT_TASK_TYPE.id) continue
    const name = typeof item.name === "string" ? item.name.trim() : ""
    if (!name || byName.has(name)) continue
    const id = typeof item.id === "string" && item.id.trim()
      ? item.id.trim()
      : createTaskTypeId(name, index)
    const prompt = typeof item.prompt === "string" ? item.prompt : ""
    byName.add(name)
    custom.push({ id, name, prompt })
  }

  return [
    { ...DEFAULT_TASK_TYPE, prompt: defaultPrompt },
    ...custom,
  ]
}

export function validateTaskTypes(taskTypes: TaskTypeConfig[]): string | undefined {
  const names = new Set<string>()
  for (const item of taskTypes) {
    const name = item.locked ? DEFAULT_TASK_TYPE.name : item.name.trim()
    if (!name) return "任务类型名称不能为空"
    if (names.has(name)) return `任务类型名称重复：${name}`
    names.add(name)
  }
  return undefined
}

export function createTaskType(name = "", prompt = ""): TaskTypeConfig {
  return {
    id: crypto.randomUUID(),
    name,
    prompt,
  }
}

function createTaskTypeId(name: string, index: number): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/gi, "-")
    .replace(/^-+|-+$/g, "")
  return `task-type-${slug || index}`
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}
