/// <reference types="chrome" />

export interface PageStorageSnapshot {
  cookies: Record<string, string>
  localStorage: Record<string, string>
}

export interface RunTaskPayload {
  task_id: string
  url: string
  task_type: string
  task_name?: string
  description?: string
  background: boolean
}

export interface SyncCookiesPayload {
  task_id: string
  url: string
  host: string
  limit?: string
  cookies: Record<string, string>
  local_storage: Record<string, string>
}

export interface TaskApiResponse {
  ok: boolean
  message: string
}

export async function readTaskApiResponse(response: Response): Promise<TaskApiResponse> {
  const text = await response.text().catch(() => "")
  const parsed = parseJsonObject(text)
  if (typeof parsed?.ok === "boolean") {
    return {
      ok: parsed.ok,
      message: typeof parsed.message === "string" ? parsed.message : "",
    }
  }
  if (!response.ok) {
    return {
      ok: false,
      message: text.trim() || `${response.status} ${response.statusText}`.trim(),
    }
  }
  return { ok: true, message: "" }
}

export function generateTaskId(): string {
  const t = Date.now().toString(36)
  const r = Math.random().toString(36).slice(2, 10)
  return `task-${t}-${r}`
}

export function createRunTaskPayload(
  url: string,
  taskType: string,
  taskName: string,
  description: string,
  background: boolean,
): RunTaskPayload {
  return {
    task_id: generateTaskId(),
    url,
    task_type: taskType.trim() || "默认",
    task_name: taskName.trim() || undefined,
    description: description.trim() || undefined,
    background,
  }
}

export function createSyncCookiesPayload(
  url: string,
  limit: string,
  storage: PageStorageSnapshot,
): SyncCookiesPayload {
  return {
    task_id: generateTaskId(),
    url,
    host: getUrlHost(url),
    limit: limit.trim() || undefined,
    cookies: storage.cookies,
    local_storage: storage.localStorage,
  }
}

export function httpOrigin(endpoint: string): string {
  let url = endpoint.trim()
  if (url.startsWith("ws://")) url = `http://${url.slice(5)}`
  else if (url.startsWith("wss://")) url = `https://${url.slice(6)}`
  const parsed = new URL(url)
  return `${parsed.protocol}//${parsed.host}`
}

export function authHeaders(authKey: string, clientId: string): Record<string, string> {
  const headers: Record<string, string> = {}
  if (authKey) headers.Authorization = `Bearer ${authKey}`
  if (clientId) headers["X-Client-Id"] = clientId
  return headers
}

export function getUrlHost(url: string | undefined): string {
  if (!url) return ""
  try {
    return new URL(url).host
  } catch {
    return ""
  }
}

export async function readPageStorage(tabId: number, url: string): Promise<PageStorageSnapshot> {
  const cookies = await chrome.cookies.getAll({ url })
  const cookiesMap: Record<string, string> = {}
  for (const c of cookies) cookiesMap[c.name] = c.value

  let localStorageMap: Record<string, string> = {}
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const map: Record<string, string> = {}
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (key) map[key] = localStorage.getItem(key) ?? ""
          }
        } catch {
          // Cross-origin or restricted pages can reject access.
        }
        return map
      },
      world: "MAIN",
    })
    if (results?.[0]?.result) localStorageMap = results[0].result as Record<string, string>
  } catch (err) {
    console.warn("Failed to read localStorage:", err)
  }

  return { cookies: cookiesMap, localStorage: localStorageMap }
}

function parseJsonObject(text: string): Record<string, unknown> | undefined {
  if (!text.trim()) return undefined
  try {
    const value = JSON.parse(text) as unknown
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
    return value as Record<string, unknown>
  } catch {
    return undefined
  }
}
