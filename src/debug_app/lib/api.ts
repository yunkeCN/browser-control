export type ControllerKind = "playwright" | "extension"

export interface InvokeResponse {
  ok: boolean
  result?: unknown
  error?: { name?: string; code?: string; message: string; field?: string }
  /** Markdown produced by src/render/{method}.ts — feedable to an LLM. */
  aiMarkdown?: string
  /** Absolute path of the per-invocation artifact directory on the server. */
  artifactDir?: string
  durationMs: number
}

/** Fetch a single artifact file (raw bytes) by absolute server path. */
export function artifactUrl(absPath: string): string {
  return `/api/artifact?path=${encodeURIComponent(absPath)}`
}

export interface StatusResponse {
  playwright: { ready: boolean }
  extension: {
    connected: boolean
    endpoint: string
    clients: Array<{
      clientId: string
      name?: string
      version?: string
      connectedAt: number
      lastSeenAt: number
      connected: boolean
    }>
  }
}

export async function invoke(
  controller: ControllerKind,
  method: string,
  args: Record<string, unknown>,
): Promise<InvokeResponse> {
  const res = await fetch("/api/invoke", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ controller, method, args }),
  })
  return (await res.json()) as InvokeResponse
}

export async function status(): Promise<StatusResponse> {
  const res = await fetch("/api/status")
  return (await res.json()) as StatusResponse
}
