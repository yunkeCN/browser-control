import { ChromeExtensionProtocolClient } from "./transport.js"

export {
  ChromeExtensionBrowserController,
  createChromeExtensionBrowserController,
} from "./controller.js"
export {
  ChromeExtensionProtocolClient,
  type ChromeExtensionProtocolClientOptions,
} from "./transport.js"
export { CdpManager, type CdpSession } from "./cdp-transport.js"
export { CdpNetworkRecorder } from "./network-recorder.js"
export {
  cdpClick,
  cdpDrag,
  cdpInsertText,
  cdpMouseMove,
  cdpPressKey,
  cdpScroll,
  cdpTypeChars,
} from "./input.js"

// ---------------------------------------------------------------------------
// Service worker entry — WS client + side panel setup
// ---------------------------------------------------------------------------

const defaultEndpoint = "ws://127.0.0.1:5173"
const autoConnectStorageKey = "autoConnect"

// Ensure clientId is generated and persisted on install / startup
async function ensureClientId(): Promise<string> {
  const stored = await chrome.storage.local.get(["clientId"]) as Record<string, string>
  if (stored.clientId) return stored.clientId
  const newId = crypto.randomUUID()
  await chrome.storage.local.set({ clientId: newId })
  return newId
}

// baseUrl 形如 "ws://127.0.0.1:5173"，统一拼出 "/browser-control" 路径
function toWsEndpoint(baseUrl: string | undefined): string {
  const base = (baseUrl ?? defaultEndpoint).trim() || defaultEndpoint
  try {
    const url = new URL(base)
    if (!url.pathname || url.pathname === "/") url.pathname = "/browser-control"
    return url.toString()
  } catch {
    return `${defaultEndpoint}/browser-control`
  }
}

// 启动持久 WS 客户端：service worker 内常驻一个 ProtocolClient
// 维持到 debug app 的长连接，并响应 controller 调用。
let client: ChromeExtensionProtocolClient | undefined

async function shouldAutoConnect(): Promise<boolean> {
  const stored = await chrome.storage.local.get([autoConnectStorageKey]) as Record<string, unknown>
  return stored[autoConnectStorageKey] !== false
}

function stopProtocolClient(): void {
  client?.stop()
  client = undefined
}

async function startProtocolClient(options: { force?: boolean } = {}): Promise<void> {
  if (!options.force && !await shouldAutoConnect()) {
    stopProtocolClient()
    return
  }
  const stored = await chrome.storage.local.get(["endpoint"]) as { endpoint?: string }
  const endpoint = toWsEndpoint(stored.endpoint)
  stopProtocolClient()
  client = new ChromeExtensionProtocolClient({ endpoint })
  client.start()
}

// endpoint / autoConnect 变化时更新连接（authKey / clientId 由 ProtocolClient 内部监听）
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return
  if (changes[autoConnectStorageKey]) {
    const enabled = changes[autoConnectStorageKey].newValue !== false
    if (enabled) {
      startProtocolClient().catch((err) => console.error("Failed to start WS client:", err))
    } else {
      stopProtocolClient()
    }
    return
  }
  if (changes.endpoint) {
    startProtocolClient().catch((err) => console.error("Failed to restart WS client:", err))
  }
})

ensureClientId()
  .then(() => startProtocolClient())
  .catch((err) => console.error("Failed to init extension:", err))

// 兜底：service worker 重启时也要拉起连接
chrome.runtime.onStartup.addListener(() => {
  startProtocolClient().catch((err) => console.error("onStartup reconnect failed:", err))
})
chrome.runtime.onInstalled.addListener(() => {
  startProtocolClient().catch((err) => console.error("onInstalled reconnect failed:", err))
})

// Open the side panel when the extension icon is clicked
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined)

// ---------------------------------------------------------------------------
// Sidebar bridge: sidebar 通过 runtime message 查询 / 触发连接状态
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false
  const message = msg as { type?: string; action?: string; payload?: unknown }
  const type = message.type
  if (type === "bc.status") {
    shouldAutoConnect()
      .then((autoConnect) => sendResponse({ connected: !!client?.connected, autoConnect }))
      .catch((err) => sendResponse({ connected: !!client?.connected, autoConnect: true, error: String(err) }))
    return true
  }
  if (type === "bc.restart") {
    startProtocolClient({ force: true })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }))
    return true // async
  }
  if (type === "bc.task") {
    if (!client?.connected) {
      sendResponse({ ok: false, message: "WebSocket 未连接" })
      return false
    }
    if (!message.action) {
      sendResponse({ ok: false, message: "任务 action 不能为空" })
      return false
    }
    client.sendExtensionMessage(message.action, message.payload)
      .then((response) => sendResponse(response))
      .catch((err) => sendResponse({ ok: false, message: String(err) }))
    return true
  }
  return false
})
