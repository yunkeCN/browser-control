import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { chromium } from "playwright"

import index from "./index.html"
import type BrowserController from "../schemas/controller.js"
import { PlaywrightBrowserController } from "../playwright/index.js"
import { ChromeClientManager } from "../chrome/index.js"
import { renderers } from "../render/index.js"

type SocketData = {
  clientId: number
}

const defaultPath = "/browser-control"
const defaultHostname = "127.0.0.1"
const PORT = Number(process.env.DEBUG_APP_PORT ?? 5173)
const endpoint = `ws://${defaultHostname}:${PORT}${defaultPath}`
let clientSeq = 1
const chromeClients = new ChromeClientManager({
  onExtensionMessage: (message, context) => {
    context.reply({
      ok: false,
      message: `调试台未实现任务消息: ${message.action ?? "unknown"}`,
    })
  },
})

// ============================================================
// Debug App Server
// ============================================================

type ControllerKind = "playwright" | "extension"

// 所有 artifact 落在一个会话目录下，per-invocation 子目录避免文件名冲突 + 方便清理。
const SESSION_ID = `debug-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const ARTIFACTS_ROOT = path.join(os.tmpdir(), "browser-control-debug", SESSION_ID)
let invokeSeq = 0

function nextArtifactDir(method: string): string {
  invokeSeq += 1
  const slug = method.replace(/[^a-z0-9_]+/gi, "_")
  return path.join(ARTIFACTS_ROOT, `${String(invokeSeq).padStart(4, "0")}-${slug}`)
}

// Lazily construct Playwright; Chrome extension clients connect eagerly through chromeClients.
let playwright: BrowserController | undefined

async function getPlaywright(): Promise<BrowserController> {
  if (!playwright) {
    const browser = await chromium.launch({ headless: false })
    const storageStatePath = path.join(process.cwd(), "storage-state.json")
    if (!await Bun.file(storageStatePath).exists()) {
      // 先创建一个空的 storage-state.json，Playwright 需要这个文件存在才能正确 load/save。
      await Bun.write(storageStatePath, JSON.stringify({ cookies: [], origins: [] }))
    }
    const context = await browser.newContext({ storageState: path.join(process.cwd(), "storage-state.json") })
    playwright = new PlaywrightBrowserController(context)
  }
  return playwright
}

async function controllerFor(kind: ControllerKind): Promise<BrowserController> {
  return kind === "extension" ? chromeClients.getDefaultController() : await getPlaywright()
}

function serializeError(error: unknown) {
  if (error && typeof error === "object") {
    const e = error as { name?: string; code?: string; message?: string; field?: string }
    return {
      name: e.name,
      code: e.code,
      message: e.message ?? String(error),
      field: e.field,
    }
  }
  return { message: String(error) }
}

const server = Bun.serve<SocketData>({
  port: PORT,
  development: true,
  // Bun 内置 HTML 路由：自动解析 <script type="module"> / <link rel="stylesheet">,
  // 处理裸模块 (react/react-dom)、JSX runtime、CSS（含 tailwind 插件）和 HMR。
  routes: {
    "/": index,
  },
  websocket: {
    open: (socket) => {
      chromeClients.attach(socket, { clientId: String(socket.data.clientId) })
    },
    message: (socket, message) => chromeClients.handleMessage(socket, message),
    close: (socket) => chromeClients.detach(socket),
  },
  async fetch(req, srv) {
    const url = new URL(req.url)

    // 1. WebSocket upgrade at /browser-control
    if (url.pathname === defaultPath) {
      const upgraded = srv.upgrade(req, {
        data: { clientId: clientSeq++ },
      })
      if (upgraded) return undefined
      return new Response("Expected WebSocket upgrade", { status: 426 })
    }

    const method = req.method

    // 2. API routes
    if (url.pathname === "/api/status") {
      const clients = chromeClients.listClients()
      return Response.json({
        playwright: { ready: !!playwright },
        extension: {
          connected: clients.length > 0,
          endpoint,
          clients,
        },
      })
    }

    if (url.pathname === "/api/invoke" && method === "POST") {
      const started = performance.now()
      let body: { controller: ControllerKind; method: string; args: Record<string, unknown> }
      try {
        body = await req.json()
      } catch {
        return Response.json(
          { ok: false, error: { message: "请求体不是合法 JSON" }, durationMs: 0 },
          { status: 400 },
        )
      }

      const { controller, method: invokeMethod, args } = body
      const target = await controllerFor(controller) as unknown as Record<string, (a: unknown) => Promise<unknown>>
      const fn = target[invokeMethod]
      if (typeof fn !== "function") {
        return Response.json(
          { ok: false, error: { message: `未知方法: ${invokeMethod}` }, durationMs: 0 },
          { status: 400 },
        )
      }

      const artifactDir = nextArtifactDir(invokeMethod)
      try {
        const result = await fn.call(target, args ?? {})
        const aiMarkdown = await renderResult(invokeMethod, result, artifactDir)
        return Response.json({ ok: true, result, aiMarkdown, artifactDir, durationMs: Math.round(performance.now() - started) })
      } catch (error) {
        const aiMarkdown = await renderResult(invokeMethod, error instanceof Error ? error : new Error(String(error)), artifactDir)
        return Response.json({ ok: false, error: serializeError(error), aiMarkdown, artifactDir, durationMs: Math.round(performance.now() - started) })
      }
    }

    if (url.pathname === "/api/artifact") {
      const requested = url.searchParams.get("path")
      if (!requested) return new Response("missing path", { status: 400 })
      const resolved = path.resolve(requested)
      const root = path.resolve(ARTIFACTS_ROOT)
      if (!resolved.startsWith(root + path.sep) && resolved !== root) {
        return new Response("forbidden", { status: 403 })
      }
      try {
        const data = await readFile(resolved)
        const ext = path.extname(resolved).slice(1).toLowerCase()
        return new Response(new Uint8Array(data), { headers: { "content-type": mimeForExt(ext) } })
      } catch {
        return new Response("not found", { status: 404 })
      }
    }

    // 前端静态资源 (client.tsx / styles.css / components/*) 由 Bun 的 HTML
    // 路由自动 bundle 并以哈希文件名挂载，这里不再手动转译。
    return new Response("Not Found", { status: 404 })
  },
})

async function renderResult(method: string, result: unknown, artifactDir: string): Promise<string | undefined> {
  const r = (renderers as Record<string, ((res: unknown, opts: { artifactBasePath: string }) => Promise<string>) | undefined>)[method]
  if (!r) return undefined
  try {
    return await r(result, { artifactBasePath: artifactDir })
  } catch (e) {
    return `_(renderer threw: ${e instanceof Error ? e.message : String(e)})_`
  }
}

function mimeForExt(ext: string): string {
  switch (ext) {
    case "json": return "application/json; charset=utf-8"
    case "yaml": case "yml": return "text/yaml; charset=utf-8"
    case "md": return "text/markdown; charset=utf-8"
    case "txt": return "text/plain; charset=utf-8"
    case "png": return "image/png"
    case "jpeg": case "jpg": return "image/jpeg"
    case "webp": return "image/webp"
    default: return "application/octet-stream"
  }
}


console.log(`\n  browser-control 调试台  →  http://localhost:${server.port}`)
console.log(`  WebSocket endpoint     →  ${endpoint}\n`)
