// Browser Control — Service Worker
// Maintains WebSocket connection to local daemon, routes commands to content scripts,
// handles tab/session management, and captures screenshots.

const DEFAULT_DAEMON_WS_URL = 'ws://127.0.0.1:10087/ws';
let DAEMON_WS_URL = DEFAULT_DAEMON_WS_URL;
const RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_DELAY_MS = 30000;
const KEEPALIVE_INTERVAL_MS = 20000; // Keep MV3 service worker + WebSocket alive.
const NETWORK_CAPTURE_LIMIT = 500;
const NETWORK_LIST_LIMIT = 100;
const NETWORK_STORAGE_PREFIX = 'agentBrowserNetworkCapture:';
const NETWORK_API_RESOURCE_TYPES = new Set(['fetch', 'xhr', 'xmlhttprequest']);

let ws = null;
let reconnectTimer = null;
let keepAliveTimer = null;
let reconnectDelay = RECONNECT_DELAY_MS;
let pendingRequests = new Map(); // requestId -> { resolve, reject, timer }
let sessionTabs = new Map();    // sessionName -> Set<tabId>
let activeSessions = new Map(); // sessionName -> { name, createdAt }
let requestCounter = 0;

const EXTENSION_BACKEND_NAME = 'extension';
const ARTIFACT_SCHEMA_VERSION = '2026-05-19';
const EXTENSION_CAPABILITIES = [
  'navigateFinalMetadata',
  'observe_capture',
  'observe_start',
  'observe_diff',
  'network',
  'cdpMouse',
  'cdpKeyboard',
  'domPointer'
];

let extensionRuntimeMetadata = null;

function nowIso() {
  return new Date().toISOString();
}

function sanitizeArtifactName(name, fallback) {
  return String(name || fallback || 'artifact')
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 120) || fallback || 'artifact';
}

function createArtifactHint(kind, options = {}) {
  const ext = String(options.ext || options.format || 'bin').replace(/^\./, '').toLowerCase();
  const baseName = sanitizeArtifactName(options.fileName || options.name, kind);
  const fileName = baseName.endsWith(`.${ext}`) ? baseName : `${baseName}.${ext}`;
  return {
    schemaVersion: ARTIFACT_SCHEMA_VERSION,
    backend: EXTENSION_BACKEND_NAME,
    kind,
    fileName,
    mimeType: options.mimeType || 'application/octet-stream',
    sizeBytes: options.sizeBytes || null,
    encoding: options.encoding || null,
    source: {
      session: options.session || null,
      tabId: options.tabId || null,
      url: options.url || null,
      title: options.title || null
    },
    createdAt: nowIso()
  };
}

async function getExtensionRuntimeMetadata() {
  if (extensionRuntimeMetadata !== null) return extensionRuntimeMetadata;
  let build = { channel: 'source', source: 'extension' };
  try {
    const response = await fetch(chrome.runtime.getURL('browser-control-build.json'));
    if (response.ok) {
      const parsed = await response.json();
      build = {
        channel: parsed.channel || 'dist',
        builtAt: parsed.builtAt || null,
        sourceCommit: parsed.sourceCommit || null,
        sourceDirty: parsed.sourceDirty === true
      };
    }
  } catch {
    // Source extension loads do not include generated dist build metadata.
  }
  const manifest = chrome.runtime.getManifest();
  extensionRuntimeMetadata = {
    layer: 'extension',
    name: manifest.name,
    version: manifest.version,
    manifestVersion: manifest.manifest_version,
    protocolVersion: ARTIFACT_SCHEMA_VERSION,
    artifactSchemaVersion: ARTIFACT_SCHEMA_VERSION,
    build,
    capabilities: EXTENSION_CAPABILITIES
  };
  return extensionRuntimeMetadata;
}

async function sendExtensionHello() {
  try {
    sendToDaemon({
      type: 'hello',
      data: await getExtensionRuntimeMetadata()
    });
  } catch {
    // Hello metadata is diagnostic-only; command transport remains best-effort.
  }
}

async function getTabMetadata(tabId) {
  if (!tabId) return {};
  try {
    const tab = await chrome.tabs.get(tabId);
    return { tabId: tab.id, windowId: tab.windowId, url: tab.url || null, title: tab.title || null };
  } catch {
    return { tabId };
  }
}

// ─── WebSocket lifecycle ────────────────────────────────────────────


function stopKeepAlive() {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

function startKeepAlive() {
  stopKeepAlive();
  keepAliveTimer = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      stopKeepAlive();
      return;
    }
    try {
      ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
    } catch {
      stopKeepAlive();
    }
  }, KEEPALIVE_INTERVAL_MS);
}

function connectWebSocket(options = {}) {
  const { silent = false } = options;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  if (!silent) {
    console.log('[AgentBridge] Connecting to daemon...');
  }
  ws = new WebSocket(DAEMON_WS_URL);

  ws.onopen = () => {
    console.log('[AgentBridge] Connected to daemon');
    reconnectDelay = RECONNECT_DELAY_MS;
    startKeepAlive();
    sendExtensionHello();
    broadcastStatus({ connected: true });
  };

  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      console.error('[AgentBridge] Invalid message from daemon:', event.data);
      return;
    }
    handleDaemonMessage(msg);
  };

  ws.onclose = (event) => {
    // 1006 = abnormal closure (connection refused) — expected during silent retries
    if (!silent || event.code !== 1006) {
      console.log(`[AgentBridge] Disconnected (code=${event.code})`);
    }
    ws = null;
    stopKeepAlive();
    broadcastStatus({ connected: false });
    scheduleReconnect({ silent: true });
  };

  ws.onerror = () => {
    // Connection refused during polling is expected — suppress noisy error
    if (silent) {
      console.warn('[AgentBridge] Daemon not reachable, will retry later');
    } else {
      console.error('[AgentBridge] WebSocket error');
    }
  };
}

function scheduleReconnect(options = {}) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWebSocket({ silent: true }); // Auto-retries are always silent
    reconnectDelay = Math.min(reconnectDelay * 1.5, MAX_RECONNECT_DELAY_MS);
  }, reconnectDelay);
}

function ensureConnected() {
  return new Promise((resolve) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    connectWebSocket();
    const check = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        clearInterval(check);
        resolve();
      }
    }, 100);
    // Timeout after 10s
    setTimeout(() => {
      clearInterval(check);
      resolve(); // resolve anyway, caller should handle errors
    }, 10000);
  });
}

// ─── Settings ────────────────────────────────────────────────────────

async function loadDaemonUrl() {
  try {
    const stored = await chrome.storage.sync.get({ daemonUrl: DEFAULT_DAEMON_WS_URL });
    DAEMON_WS_URL = stored.daemonUrl;
  } catch {
    DAEMON_WS_URL = DEFAULT_DAEMON_WS_URL;
  }
}

// ─── Message routing ─────────────────────────────────────────────────

function handleDaemonMessage(msg) {
  const { type, requestId, session, action, args } = msg;

  if (type === 'response' && requestId) {
    const pending = pendingRequests.get(requestId);
    if (pending) {
      clearTimeout(pending.timer);
      pendingRequests.delete(requestId);
      if (msg.error) {
        pending.reject(new Error(msg.error));
      } else {
        pending.resolve(msg.data);
      }
    }
    return;
  }

  // Incoming command from daemon
  if (type === 'command') {
    executeCommand(requestId, session, action, args).catch(err => {
      sendToDaemon({
        type: 'response',
        requestId,
        error: err.message || String(err)
      });
    });
  }
}

function sendToDaemon(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    console.error('[AgentBridge] Cannot send, not connected');
    return;
  }
  ws.send(JSON.stringify(msg));
}

function sendCommandAndWait(session, action, args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const requestId = ++requestCounter;
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error(`Request ${requestId} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    pendingRequests.set(requestId, { resolve, reject, timer });

    sendToDaemon({
      type: 'command',
      requestId,
      session,
      action,
      args
    });
  });
}

// ─── Command execution ──────────────────────────────────────────────

async function executeCommand(requestId, session, action, args) {
  try {
    let result;
    switch (action) {
      case 'navigate':
        result = await handleNavigate(args, session);
        break;
      case 'snapshot':
        result = await handleSnapshot(args, session);
        break;
      case 'click':
        result = await handleClick(args, session);
        break;
      case 'fill':
        result = await handleFill(args, session);
        break;
      case 'press':
        result = await handlePress(args, session);
        break;
      case 'select_option':
        result = await handleSelectOption(args, session);
        break;
      case 'set_checked':
        result = await handleSetChecked(args, session);
        break;
      case 'wait_for':
        result = await handleWaitFor(args, session);
        break;
      case 'find_tab':
        result = await handleFindTab(args, session);
        break;
      case 'evaluate':
        result = await handleEvaluate(args, session);
        break;
      case 'screenshot':
        result = await handleScreenshot(args, session);
        break;
      case 'observe_capture':
        result = await handleObserveCapture(args, session);
        break;
      case 'network':
        result = await handleNetwork(args, session);
        break;
      case 'upload':
        result = await handleUpload(args, session);
        break;
      case 'download':
        result = await handleDownload(args, session);
        break;
      case 'save_as_pdf':
        result = await handleSaveAsPdf(args, session);
        break;
      case 'list_tabs':
        result = await handleListTabs(session);
        break;
      case 'close_tab':
        result = await handleCloseTab(args, session);
        break;
      case 'close_session':
        result = await handleCloseSession(session);
        break;
      default:
        throw new Error(`Unknown action: ${action}`);
    }

    sendToDaemon({
      type: 'response',
      requestId,
      data: result
    });
  } catch (err) {
    sendToDaemon({
      type: 'response',
      requestId,
      error: err.message || String(err)
    });
  }
}

// ─── Tab & Session management ────────────────────────────────────────

function getSessionTabs(session) {
  if (!sessionTabs.has(session)) {
    sessionTabs.set(session, new Set());
  }
  return sessionTabs.get(session);
}

function getActiveTabId(session) {
  const tabs = getSessionTabs(session);
  // Return the last tab in the set (most recently used)
  const arr = [...tabs];
  return arr.length > 0 ? arr[arr.length - 1] : null;
}

async function setActiveTab(session, tabId) {
  const tabs = getSessionTabs(session);
  tabs.add(tabId);

  // Group tabs for this session
  try {
    if (tabs.size > 1) {
      const existingGroup = await chrome.tabGroups.query({ title: `🤖 ${session}` });
      if (existingGroup.length === 0) {
        const groupId = await chrome.tabs.group({ tabIds: [...tabs] });
        await chrome.tabGroups.update(groupId, { title: `🤖 ${session}`, collapsed: false });
      }
    }
  } catch {
    // Tab grouping may not be available
  }
}

// ─── Action handlers ─────────────────────────────────────────────────

async function handleNavigate(args, session) {
  const { url, newTab = true } = args || {};
  if (!url) throw new Error('url is required for navigate');

  let tab;
  if (newTab) {
    // Create an about:blank tab first so network capture can attach before the
    // target page starts loading. Otherwise early document/API requests are
    // missed.
    tab = await chrome.tabs.create({ url: 'about:blank', active: true });
    await setActiveTab(session, tab.id);
    await ensureNetworkCapture(session, { tabId: tab.id, auto: true });
    tab = await updateTabAndWaitForLoad(tab.id, { url, active: true }, {
      expectedUrl: url,
      timeoutMs: args?.timeoutMs
    });
  } else {
    const tabId = getActiveTabId(session);
    if (tabId) {
      await setActiveTab(session, tabId);
      await ensureNetworkCapture(session, { tabId, auto: true });
      tab = await updateTabAndWaitForLoad(tabId, { url, active: true }, {
        expectedUrl: url,
        timeoutMs: args?.timeoutMs
      });
    } else {
      tab = await chrome.tabs.create({ url: 'about:blank', active: true });
      await setActiveTab(session, tab.id);
      await ensureNetworkCapture(session, { tabId: tab.id, auto: true });
      tab = await updateTabAndWaitForLoad(tab.id, { url, active: true }, {
        expectedUrl: url,
        timeoutMs: args?.timeoutMs
      });
    }
  }

  await setActiveTab(session, tab.id);

  const latestTab = tab.tab || tab;
  const warnings = [];
  if (!tab.complete) {
    warnings.push(`Navigation did not reach tab status "complete" within ${tab.timeoutMs}ms; returning latest available tab metadata.`);
  }

  return {
    tabId: latestTab.id,
    url: latestTab.url || url,
    title: latestTab.title || '',
    navigationComplete: tab.complete,
    warnings,
    session,
    network: {
      autoStarted: true,
      capture: 'enabled',
      query: ['network_list', 'network_detail', 'network_stop']
    }
  };
}

async function handleSnapshot(args, session) {
  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  // Execute content script to get accessibility tree
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: getAccessibilitySnapshot,
    world: 'MAIN'
  });

  return results[0]?.result || { elements: [], url: '' };
}

async function handleClick(args, session) {
  const { selector, tabId: argTabId } = args || {};
  if (!selector) throw new Error('selector is required for click');

  const tabId = argTabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');
  const strategy = args?.strategy || 'auto';

  if (strategy === 'auto' || strategy === 'cdp_mouse') {
    const cdpResult = await performCdpMouseClick(tabId, selector, args || {});
    if (!cdpResult.error || strategy === 'cdp_mouse') return cdpResult;
    args = {
      ...args,
      strategy: 'dom_pointer',
      warnings: [
        ...(args?.warnings || []),
        `cdp_mouse unavailable in auto mode; fell back to dom_pointer: ${cdpResult.error}`
      ]
    };
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performClick,
    args: [selector, {
      strategy: args?.strategy,
      force: args?.force,
      button: args?.button,
      clickCount: args?.clickCount,
      modifiers: args?.modifiers,
      warnings: args?.warnings
    }],
    world: 'MAIN'
  });

  const result = results[0]?.result;
  if (result?.error && result?.recoverable) return result;
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handleFill(args, session) {
  const { selector, value } = args || {};
  if (!selector) throw new Error('selector is required for fill');
  if (value === undefined) throw new Error('value is required for fill');

  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performFill,
    args: [selector, value, args || {}],
    world: 'MAIN'
  });

  const result = results[0]?.result;
  if (result == null) throw new Error('Fill script returned no result');
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handlePress(args, session) {
  const { key, selector } = args || {};
  if (!key) throw new Error('key is required for press');

  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');
  const strategy = args?.strategy || 'auto';

  if (strategy === 'auto' || strategy === 'cdp_keyboard') {
    const cdpResult = await performCdpKeyboardPress(tabId, key, args || {});
    if (!cdpResult.error || strategy === 'cdp_keyboard') return cdpResult;
    args = {
      ...args,
      strategy: 'dom_keyboard',
      warnings: [
        ...(args?.warnings || []),
        `cdp_keyboard unavailable in auto mode; fell back to dom_keyboard: ${cdpResult.error}`
      ]
    };
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performPress,
    args: [key, selector || null, args || {}],
    world: 'MAIN'
  });

  const result = results[0]?.result;
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handleSelectOption(args, session) {
  const { selector, value } = args || {};
  if (!selector) throw new Error('selector is required for select_option');
  if (value === undefined) throw new Error('value is required for select_option');

  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performSelectOption,
    args: [selector, value],
    world: 'MAIN'
  });

  const result = results[0]?.result;
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handleSetChecked(args, session) {
  const { selector, checked } = args || {};
  if (!selector) throw new Error('selector is required for set_checked');
  if (typeof checked !== 'boolean') throw new Error('checked is required for set_checked');

  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performSetChecked,
    args: [selector, checked],
    world: 'MAIN'
  });

  const result = results[0]?.result;
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handleWaitFor(args, session) {
  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');
  const { selector, text, state = 'visible', timeoutMs = 5000, expression } = args || {};

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performWaitFor,
    args: [{ selector, text, state, timeoutMs, expression }],
    world: 'MAIN'
  });

  const result = results[0]?.result;
  if (!result) throw new Error('Wait script returned no result');
  if (result?.error) throw new Error(result.error);
  return result;
}

async function handleFindTab(args, session) {
  const query = args || {};
  const tabs = await chrome.tabs.query({});
  const urlNeedle = query.urlIncludes;
  const titleNeedle = query.titleIncludes;
  const candidates = tabs.filter(tab => {
    if (query.tabId !== undefined && tab.id !== query.tabId) return false;
    if (urlNeedle && !(tab.url || '').includes(urlNeedle)) return false;
    if (titleNeedle && !(tab.title || '').includes(titleNeedle)) return false;
    if (query.active !== undefined && tab.active !== query.active) return false;
    return true;
  }).map(tab => ({ id: tab.id, title: tab.title, url: tab.url, active: tab.active, windowId: tab.windowId }));

  if (query.attach !== false && candidates[0]) {
    await setActiveTab(session, candidates[0].id);
  }

  return { session, tabs: candidates, tab: candidates[0] || null };
}

async function handleEvaluate(args, session) {
  const { code } = args || {};
  if (!code) throw new Error('code is required for evaluate');

  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performEvaluate,
    args: [code],
    world: 'MAIN'
  });

  return results[0]?.result;
}

async function handleScreenshot(args, session) {
  const { format = 'png', quality, fullPage = false, file_name, fileName } = args || {};
  const tabId = args?.tabId || getActiveTabId(session);
  const tabMeta = await getTabMetadata(tabId);
  const captureOptions = { format };
  if (quality !== undefined) captureOptions.quality = quality;

  // chrome.tabs.captureVisibleTab captures a window, not a tab. Resolve the tab's
  // window explicitly so protocol-level tab selection remains compatible with the daemon.
  const dataUrl = tabMeta.windowId
    ? await chrome.tabs.captureVisibleTab(tabMeta.windowId, captureOptions)
    : await chrome.tabs.captureVisibleTab(captureOptions);
  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const artifact = createArtifactHint('screenshot', {
    ext: format === 'jpeg' ? 'jpg' : 'png',
    fileName: file_name || fileName || `screenshot-${Date.now()}`,
    mimeType,
    sizeBytes: Math.floor(base64.length * 0.75),
    encoding: 'base64',
    session,
    ...tabMeta
  });

  return {
    format,
    mimeType,
    dataLength: base64.length,
    data: base64,
    artifact,
    artifacts: [artifact],
    tabId: tabMeta.tabId || tabId || null,
    url: tabMeta.url || null,
    title: tabMeta.title || null,
    fullPageSupported: false,
    fullPageRequested: Boolean(fullPage),
    note: fullPage ? 'Chrome extension backend currently captures the visible viewport; daemon persists returned base64 as an artifact.' : undefined
  };
}

async function handleObserveCapture(args, session) {
  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');
  const options = {
    mode: args?.mode || 'viewport_text',
    maxTextChars: Number.isFinite(args?.maxTextChars) ? args.maxTextChars : 12000,
    maxTextRuns: Number.isFinite(args?.maxTextRuns) ? args.maxTextRuns : 300
  };
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: captureViewportTextObservation,
    args: [options],
    world: 'MAIN'
  });
  const result = results[0]?.result || { visibleText: '', textRuns: [] };
  return {
    session,
    tabId,
    ...result
  };
}

async function handleNetwork(args, session) {
  const { cmd, filter, requestId, includeResources = false, sinceTimestampMs, limit } = args || {};

  switch (cmd) {
    case 'start':
      return startNetworkCapture(session, filter, includeResources);
    case 'stop':
      return stopNetworkCapture(session);
    case 'list':
      return listNetworkRequests(session, filter, { sinceTimestampMs, limit });
    case 'detail':
      return getNetworkRequestDetail(session, requestId);
    default:
      throw new Error(`Unknown network cmd: ${cmd}. Use: start, stop, list, detail`);
  }
}

// Network capture state
let networkCaptures = new Map(); // session -> { requests: [], filter, tabId, auto }
let debuggerListenerInstalled = false;
let networkPersistTimers = new Map();

function networkStorageKey(session) {
  return `${NETWORK_STORAGE_PREFIX}${session || 'default'}`;
}

function installWebRequestListeners() {
  if (!chrome.webRequest?.onBeforeRequest || !chrome.webRequest?.onCompleted) return false;
  if (!chrome.webRequest.onBeforeRequest.hasListener(networkListener)) {
    chrome.webRequest.onBeforeRequest.addListener(
      networkListener,
      { urls: ['<all_urls>'] },
      ['requestBody']
    );
    chrome.webRequest.onCompleted.addListener(
      networkCompletedListener,
      { urls: ['<all_urls>'] },
      ['responseHeaders']
    );
  }
  return true;
}

async function loadPersistedNetworkCapture(session) {
  try {
    const key = networkStorageKey(session);
    const stored = await chrome.storage.local.get(key);
    const value = stored?.[key];
    if (!value || !Array.isArray(value.requests)) return null;
    return {
      requests: value.requests.slice(-NETWORK_CAPTURE_LIMIT),
      filter: value.filter || null,
      tabId: value.tabId || null,
      auto: Boolean(value.auto),
      includeResources: Boolean(value.includeResources),
      persistedAt: value.persistedAt || null
    };
  } catch {
    return null;
  }
}

function persistNetworkCaptureSoon(session, capture) {
  if (!chrome.storage?.local || !capture) return;
  const existing = networkPersistTimers.get(session);
  if (existing) clearTimeout(existing);
  networkPersistTimers.set(session, setTimeout(async () => {
    networkPersistTimers.delete(session);
    try {
      const key = networkStorageKey(session);
      await chrome.storage.local.set({
        [key]: {
          session,
          filter: capture.filter || null,
          tabId: capture.tabId || null,
          auto: Boolean(capture.auto),
          includeResources: Boolean(capture.includeResources),
          persistedAt: nowIso(),
          requests: capture.requests.slice(-NETWORK_CAPTURE_LIMIT)
        }
      });
    } catch (err) {
      console.warn('[AgentBridge] Failed to persist network capture:', err?.message || err);
    }
  }, 250));
}

async function clearPersistedNetworkCapture(session) {
  try {
    await chrome.storage.local.remove(networkStorageKey(session));
  } catch {
    // Ignore storage cleanup failures.
  }
}

function shouldCaptureUrl(capture, url) {
  return !capture.filter || String(url || '').includes(capture.filter);
}

function isApiResourceType(type) {
  return NETWORK_API_RESOURCE_TYPES.has(String(type || '').toLowerCase());
}

function shouldCaptureRequest(capture, url, type) {
  if (!shouldCaptureUrl(capture, url)) return false;
  if (capture.includeResources) return true;
  return isApiResourceType(type);
}

function removeCapturedRequest(capture, requestId) {
  const index = capture.requests.findIndex(r => r.id === requestId || r.cdpRequestId === requestId || r.webRequestId === requestId);
  if (index >= 0) capture.requests.splice(index, 1);
}

function ensureDebuggerListener() {
  if (debuggerListenerInstalled || !chrome.debugger?.onEvent) return;
  chrome.debugger.onEvent.addListener((source, method, params) => {
    for (const [session, capture] of networkCaptures) {
      if (capture.tabId && source.tabId !== capture.tabId) continue;
      handleDebuggerNetworkEvent(session, capture, method, params, source).catch(() => {});
    }
  });
  debuggerListenerInstalled = true;
}

function upsertCapturedRequest(capture, patch) {
  const id = patch.id || patch.requestId;
  if (!id) return null;
  let req = capture.requests.find(r => r.id === id || r.cdpRequestId === id || r.webRequestId === id);
  if (!req) {
    req = { id, status: 'pending' };
    capture.requests.push(req);
  }
  Object.assign(req, patch);
  if (capture.requests.length > NETWORK_CAPTURE_LIMIT) capture.requests.splice(0, capture.requests.length - NETWORK_CAPTURE_LIMIT);
  return req;
}

async function handleDebuggerNetworkEvent(session, capture, method, params, source) {
  if (!params?.requestId) return;
  if (method === 'Network.requestWillBeSent') {
    const url = params.request?.url || params.documentURL || '';
    // Some Chrome versions omit params.type here. Keep the early event so we do
    // not lose request body, then drop non-API resources when responseReceived
    // reports the final resource type.
    if (!shouldCaptureUrl(capture, url)) return;
    upsertCapturedRequest(capture, {
      id: params.requestId,
      cdpRequestId: params.requestId,
      url,
      method: params.request?.method || null,
      requestHeaders: params.request?.headers || {},
      requestBody: params.request?.postData || null,
      timestamp: params.timestamp || Date.now(),
      wallTime: params.wallTime || null,
      type: params.type || null,
      source: 'debugger',
      tabId: source.tabId,
      status: 'pending'
    });
    persistNetworkCaptureSoon(session, capture);
  } else if (method === 'Network.responseReceived') {
    const url = params.response?.url || '';
    if (!shouldCaptureRequest(capture, url, params.type)) {
      removeCapturedRequest(capture, params.requestId);
      persistNetworkCaptureSoon(session, capture);
      return;
    }
    upsertCapturedRequest(capture, {
      id: params.requestId,
      cdpRequestId: params.requestId,
      url,
      method: capture.requests.find(r => r.cdpRequestId === params.requestId)?.method || null,
      type: params.type || null,
      status: 'response',
      statusCode: params.response?.status,
      statusText: params.response?.statusText || '',
      mimeType: params.response?.mimeType || null,
      responseHeaders: params.response?.headers || {},
      source: 'debugger',
      tabId: source.tabId
    });
    persistNetworkCaptureSoon(session, capture);
  } else if (method === 'Network.loadingFinished') {
    const req = capture.requests.find(r => r.cdpRequestId === params.requestId || r.id === params.requestId);
    if (!req) return;
    req.status = 'complete';
    req.encodedDataLength = params.encodedDataLength;
    try {
      const body = await chrome.debugger.sendCommand({ tabId: source.tabId }, 'Network.getResponseBody', { requestId: params.requestId });
      req.body = body.body;
      req.base64Encoded = body.base64Encoded;
      req.bodyLength = typeof body.body === 'string' ? body.body.length : 0;
      if (!body.base64Encoded && typeof body.body === 'string') {
        try { req.json = JSON.parse(body.body); } catch { /* not json */ }
      }
    } catch (err) {
      req.bodyError = err?.message || String(err);
    }
    persistNetworkCaptureSoon(session, capture);
  } else if (method === 'Network.loadingFailed') {
    const req = capture.requests.find(r => r.cdpRequestId === params.requestId || r.id === params.requestId);
    if (req) {
      req.status = 'failed';
      req.errorText = params.errorText || null;
      req.canceled = Boolean(params.canceled);
    }
    persistNetworkCaptureSoon(session, capture);
  }
}

async function attachDebuggerForCapture(capture, tabId) {
  if (!tabId || !chrome.debugger) return 'not_attached';
  if (capture.debuggerAttachedTabId === tabId) return 'attached';
  if (capture.debuggerAttachedTabId && capture.debuggerAttachedTabId !== tabId) {
    try {
      await chrome.debugger.detach({ tabId: capture.debuggerAttachedTabId });
    } catch {
      // Old tab may already be gone or detached.
    }
  }

  try {
    ensureDebuggerListener();
    await chrome.debugger.attach({ tabId }, '1.3');
    await chrome.debugger.sendCommand({ tabId }, 'Network.enable', { maxResourceBufferSize: 10_000_000, maxTotalBufferSize: 50_000_000 });
    capture.debuggerAttachedTabId = tabId;
    return 'attached';
  } catch (err) {
    return `unavailable:${err?.message || String(err)}`;
  }
}

async function ensureNetworkCapture(session, options = {}) {
  const tabId = options.tabId || getActiveTabId(session);
  const reset = Boolean(options.reset);
  let capture = reset ? null : networkCaptures.get(session);
  if (!capture && !reset) capture = await loadPersistedNetworkCapture(session);
  if (!capture) capture = { requests: [], filter: null, tabId: null, auto: false };

  capture.filter = options.filter !== undefined ? (options.filter || null) : (capture.filter || null);
  capture.includeResources = Boolean(options.includeResources || capture.includeResources);
  capture.tabId = tabId || capture.tabId || null;
  capture.auto = Boolean(capture.auto || options.auto);
  networkCaptures.set(session, capture);

  const webRequest = installWebRequestListeners();
  const debuggerStatus = await attachDebuggerForCapture(capture, capture.tabId);
  persistNetworkCaptureSoon(session, capture);

  return {
    status: 'capturing',
    session,
    tabId: capture.tabId || null,
    auto: Boolean(capture.auto),
    mode: capture.includeResources ? 'all' : 'api-only',
    stored: capture.requests.length,
    webRequest,
    debugger: debuggerStatus
  };
}

async function startNetworkCapture(session, filter, includeResources = false) {
  const existing = networkCaptures.get(session);
  if (existing?.debuggerAttachedTabId || existing?.tabId) {
    try {
      await chrome.debugger.detach({ tabId: existing.debuggerAttachedTabId || existing.tabId });
    } catch {
      // Ignore detach failures before resetting the capture buffer.
    }
  }
  await clearPersistedNetworkCapture(session);
  return ensureNetworkCapture(session, { filter, includeResources, reset: true });
}

async function stopNetworkCapture(session) {
  const capture = networkCaptures.get(session);
  networkCaptures.delete(session);
  await clearPersistedNetworkCapture(session);

  if (capture?.debuggerAttachedTabId || capture?.tabId) {
    try {
      await chrome.debugger.detach({ tabId: capture.debuggerAttachedTabId || capture.tabId });
    } catch {
      // Not attached or already detached.
    }
  }

  return { status: 'stopped', session };
}

function findNetworkDebuggerCapture(tabId) {
  for (const [session, capture] of networkCaptures) {
    if (capture?.debuggerAttachedTabId === tabId) return { session, capture };
  }
  return null;
}

async function acquireActionDebugger(tabId) {
  if (!chrome.debugger?.sendCommand) {
    return { error: 'chrome.debugger API is unavailable', recoverable: true };
  }

  const networkOwner = findNetworkDebuggerCapture(tabId);
  if (networkOwner) {
    return {
      debuggee: { tabId },
      temporary: false,
      owner: 'network_capture',
      warnings: [`Reusing debugger session owned by network capture for session ${networkOwner.session}; Browser Control will not detach it after the action.`]
    };
  }

  try {
    await chrome.debugger.attach({ tabId }, '1.3');
    return { debuggee: { tabId }, temporary: true, owner: 'action', warnings: [] };
  } catch (err) {
    return {
      error: `chrome.debugger attach failed: ${err?.message || String(err)}`,
      recoverable: true,
      warnings: ['Another debugger client may already be attached, or debugger permission may be unavailable.']
    };
  }
}

async function releaseActionDebugger(lease) {
  if (!lease?.temporary || !lease.debuggee) return null;
  try {
    await chrome.debugger.detach(lease.debuggee);
    return null;
  } catch (err) {
    return `Failed to detach temporary debugger session: ${err?.message || String(err)}`;
  }
}

async function performCdpMouseClick(tabId, selector, options = {}) {
  const geometryResults = await chrome.scripting.executeScript({
    target: { tabId },
    func: resolveClickTargetForCdp,
    args: [selector, options || {}],
    world: 'MAIN'
  });
  const geometry = geometryResults[0]?.result;
  if (geometry?.error) return geometry;

  const lease = await acquireActionDebugger(tabId);
  if (lease.error) {
    return {
      clicked: false,
      selector,
      strategyUsed: 'cdp_mouse',
      error: lease.error,
      recoverable: true,
      warnings: lease.warnings || []
    };
  }

  const warnings = [...(lease.warnings || [])];
  const button = options?.button === 'right' ? 'right' : options?.button === 'middle' ? 'middle' : 'left';
  const clickCount = Math.max(1, Number(options?.clickCount || 1));
  const modifiers = cdpModifierMask(options?.modifiers);

  try {
    await chrome.debugger.sendCommand(lease.debuggee, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: geometry.hitTest.clientX,
      y: geometry.hitTest.clientY,
      button: 'none',
      modifiers
    });
    await chrome.debugger.sendCommand(lease.debuggee, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: geometry.hitTest.clientX,
      y: geometry.hitTest.clientY,
      button,
      clickCount,
      modifiers
    });
    await chrome.debugger.sendCommand(lease.debuggee, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: geometry.hitTest.clientX,
      y: geometry.hitTest.clientY,
      button,
      clickCount,
      modifiers
    });
  } catch (err) {
    return {
      clicked: false,
      selector,
      strategyUsed: 'cdp_mouse',
      error: `CDP mouse dispatch failed: ${err?.message || String(err)}`,
      recoverable: true,
      target: geometry.target,
      hitTest: geometry.hitTest,
      warnings
    };
  } finally {
    const detachWarning = await releaseActionDebugger(lease);
    if (detachWarning) warnings.push(detachWarning);
  }

  return {
    clicked: true,
    selector,
    strategyUsed: 'cdp_mouse',
    synthetic: false,
    target: geometry.target,
    hitTest: geometry.hitTest,
    warnings
  };
}

async function performCdpKeyboardPress(tabId, key, options = {}) {
  const lease = await acquireActionDebugger(tabId);
  if (lease.error) {
    return {
      pressed: false,
      key,
      strategyUsed: 'cdp_keyboard',
      error: lease.error,
      recoverable: true,
      warnings: lease.warnings || []
    };
  }

  const warnings = [...(lease.warnings || [])];
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  const modifiers = cdpModifierMask(options?.modifiers);
  try {
    await chrome.debugger.sendCommand(lease.debuggee, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
      nativeVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
      modifiers
    });
    await chrome.debugger.sendCommand(lease.debuggee, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
      nativeVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
      modifiers
    });
  } catch (err) {
    return {
      pressed: false,
      key,
      strategyUsed: 'cdp_keyboard',
      error: `CDP keyboard dispatch failed: ${err?.message || String(err)}`,
      recoverable: true,
      warnings
    };
  } finally {
    const detachWarning = await releaseActionDebugger(lease);
    if (detachWarning) warnings.push(detachWarning);
  }

  return { pressed: true, key, code, strategyUsed: 'cdp_keyboard', synthetic: false, warnings };
}

function cdpModifierMask(modifiers) {
  const list = Array.isArray(modifiers) ? modifiers.map(String) : [];
  let mask = 0;
  if (list.some(m => /^alt$/i.test(m))) mask += 1;
  if (list.some(m => /^(ctrl|control)$/i.test(m))) mask += 2;
  if (list.some(m => /^(meta|cmd|command)$/i.test(m))) mask += 4;
  if (list.some(m => /^shift$/i.test(m))) mask += 8;
  return mask;
}

function extractRequestBody(details) {
  if (!details.requestBody) return null;
  if (details.requestBody.formData) return details.requestBody.formData;
  if (details.requestBody.raw?.length) {
    try {
      return details.requestBody.raw.map(part => {
        if (!part.bytes) return '';
        return new TextDecoder('utf-8').decode(part.bytes);
      }).join('');
    } catch {
      return '[unavailable raw request body]';
    }
  }
  return null;
}

function networkListener(details) {
  // Store request for all active sessions.
  for (const [session, capture] of networkCaptures) {
    if (capture.tabId && details.tabId !== -1 && details.tabId !== capture.tabId) continue;
    if (shouldCaptureRequest(capture, details.url, details.type)) {
      upsertCapturedRequest(capture, {
        id: details.requestId,
        webRequestId: details.requestId,
        url: details.url,
        method: details.method,
        requestBody: extractRequestBody(details),
        timestamp: details.timeStamp,
        type: details.type,
        source: 'webRequest',
        tabId: details.tabId,
        status: 'pending'
      });
      persistNetworkCaptureSoon(session, capture);
    }
  }
}

function networkCompletedListener(details) {
  for (const [session, capture] of networkCaptures) {
    if (capture.tabId && details.tabId !== -1 && details.tabId !== capture.tabId) continue;
    const req = capture.requests.find(r => r.webRequestId === details.requestId || r.id === details.requestId || r.url === details.url);
    if (req) {
      req.status = 'complete';
      req.statusCode = details.statusCode;
      req.responseHeaders = details.responseHeaders;
      persistNetworkCaptureSoon(session, capture);
    }
  }
}

function capturedRequestTimestampMs(r) {
  if (Number.isFinite(r.timestampMs)) return r.timestampMs;
  if (Number.isFinite(r.wallTime)) return Math.round(r.wallTime * 1000);
  if (Number.isFinite(r.timestamp)) return r.timestamp > 1e12 ? r.timestamp : Math.round(r.timestamp * 1000);
  return null;
}

async function listNetworkRequests(session, filter, options = {}) {
  let capture = networkCaptures.get(session);
  if (!capture) {
    capture = await loadPersistedNetworkCapture(session);
    if (capture) networkCaptures.set(session, capture);
  }
  if (!capture) return { requests: [] };

  let requests = capture.requests;
  if (filter) requests = requests.filter(r => String(r.url || '').includes(filter));
  if (Number.isFinite(options.sinceTimestampMs)) {
    requests = requests.filter(r => {
      const timestampMs = capturedRequestTimestampMs(r);
      return timestampMs === null || timestampMs >= options.sinceTimestampMs;
    });
  }
  const limit = Number.isFinite(options.limit) ? options.limit : NETWORK_LIST_LIMIT;
  return {
    session,
    tabId: capture.tabId || null,
    auto: Boolean(capture.auto),
    mode: capture.includeResources ? 'all' : 'api-only',
    stored: capture.requests.length,
    limit: NETWORK_CAPTURE_LIMIT,
    sinceTimestampMs: Number.isFinite(options.sinceTimestampMs) ? options.sinceTimestampMs : null,
    requests: requests.slice(-limit).map(r => ({
      id: r.id,
      webRequestId: r.webRequestId || null,
      cdpRequestId: r.cdpRequestId || null,
      url: r.url,
      method: r.method,
      timestamp: r.timestamp,
      timestampMs: capturedRequestTimestampMs(r),
      type: r.type,
      source: r.source,
      tabId: r.tabId,
      status: r.status,
      statusCode: r.statusCode,
      statusText: r.statusText,
      mimeType: r.mimeType,
      requestBody: r.requestBody,
      responseHeaders: r.responseHeaders,
      bodyLength: r.bodyLength || (typeof r.body === 'string' ? r.body.length : 0),
      hasBody: typeof r.body === 'string',
      bodyError: r.bodyError || null,
      json: r.json
    }))
  };
}

async function getNetworkRequestDetail(session, requestId) {
  let capture = networkCaptures.get(session);
  if (!capture) {
    capture = await loadPersistedNetworkCapture(session);
    if (capture) networkCaptures.set(session, capture);
  }
  if (!capture) throw new Error('No network capture for session');
  const known = capture.requests.find(r => r.id === requestId || r.webRequestId === requestId || r.cdpRequestId === requestId) || null;
  if (!known) return { requestId, body: null, error: 'Request not found in capture buffer' };

  const textLength = typeof known.body === 'string' ? known.body.length : 0;
  return {
    requestId,
    id: known.id,
    webRequestId: known.webRequestId || null,
    cdpRequestId: known.cdpRequestId || null,
    url: known.url || null,
    method: known.method || null,
    status: known.status || null,
    statusCode: known.statusCode || null,
    statusText: known.statusText || null,
    requestHeaders: known.requestHeaders || null,
    requestBody: known.requestBody || null,
    responseHeaders: known.responseHeaders || [],
    mimeType: known.mimeType || null,
    body: known.body || null,
    json: known.json || null,
    base64Encoded: Boolean(known.base64Encoded),
    bodyLength: textLength,
    bodyError: known.bodyError || null,
    artifactRecommended: textLength > 16 * 1024,
    artifact: textLength > 16 * 1024 ? createArtifactHint('network', {
      ext: known.base64Encoded ? 'bin' : (known.mimeType === 'application/json' ? 'json' : 'txt'),
      fileName: `network-${requestId}`,
      mimeType: known.base64Encoded ? 'application/octet-stream' : (known.mimeType || 'text/plain'),
      sizeBytes: known.base64Encoded ? Math.floor(textLength * 0.75) : textLength,
      encoding: known.base64Encoded ? 'base64' : 'utf8',
      session,
      tabId: known.tabId || capture.tabId || null,
      url: known.url || null
    }) : null
  };
}

async function handleUpload(args, session) {
  const { selector, files } = args || {};
  if (!selector) throw new Error('selector is required for upload');
  if (!files || !files.length) throw new Error('files array is required for upload');

  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: performUpload,
    args: [selector, files],
    world: 'MAIN'
  });

  // For file uploads, we also need to handle via debugger
  // The content script sets up the input but actual file chooser is native
  const result = results[0]?.result;
  return result || { status: 'attempted', selector, fileCount: files.length };
}

async function handleDownload(args, session) {
  const { url, filename, saveAs = false } = args || {};
  if (!url) throw new Error('url is required for download');
  const downloadId = await chrome.downloads.download({ url, filename, saveAs });
  const item = await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      chrome.downloads.onChanged.removeListener(listener);
      chrome.downloads.search({ id: downloadId }, items => resolve(items[0] || { id: downloadId, state: 'unknown' }));
    }, 30000);
    const listener = (delta) => {
      if (delta.id === downloadId && delta.state?.current) {
        chrome.downloads.search({ id: downloadId }, items => {
          if (delta.state.current === 'complete' || delta.state.current === 'interrupted') {
            clearTimeout(timeout);
            chrome.downloads.onChanged.removeListener(listener);
            resolve(items[0] || { id: downloadId, state: delta.state.current });
          }
        });
      }
    };
    chrome.downloads.onChanged.addListener(listener);
  });
  const fileName = item.filename ? item.filename.split(/[\\/]/).pop() : filename || null;
  const artifact = item.filename ? {
    schemaVersion: ARTIFACT_SCHEMA_VERSION,
    backend: EXTENSION_BACKEND_NAME,
    kind: 'download',
    path: item.filename,
    fileName,
    mimeType: item.mime || 'application/octet-stream',
    sizeBytes: item.fileSize || item.totalBytes || null,
    source: { session, tabId: getActiveTabId(session), url: item.url || url, title: null },
    createdAt: nowIso()
  } : null;
  return {
    id: downloadId,
    state: item.state,
    path: item.filename || null,
    fileName,
    url: item.url || url,
    mimeType: item.mime || null,
    sizeBytes: item.fileSize || item.totalBytes || null,
    artifact,
    artifacts: artifact ? [artifact] : [],
    session
  };
}

async function handleSaveAsPdf(args, session) {
  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No active tab in session');

  const { paper_format = 'A4', landscape = false, scale = 1, print_background = false, file_name } = args || {};

  // Use chrome.debugger Page.printToPDF if available
  let pdfData;
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
    const result = await chrome.debugger.sendCommand({ tabId }, 'Page.printToPDF', {
      paperWidth: paper_format === 'A4' ? 8.27 : 8.5,
      paperHeight: paper_format === 'A4' ? 11.69 : 11,
      landscape,
      scale,
      printBackground: print_background,
      preferCSSPageSize: false
    });
    pdfData = result.data;
    await chrome.debugger.detach({ tabId });
  } catch (err) {
    throw new Error(`PDF generation failed: ${err.message}`);
  }

  const tabMeta = await getTabMetadata(tabId);
  const artifact = createArtifactHint('pdf', {
    ext: 'pdf',
    fileName: file_name || `page-${Date.now()}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: Math.floor(pdfData.length * 0.75),
    encoding: 'base64',
    session,
    ...tabMeta
  });

  return {
    format: 'pdf',
    mimeType: 'application/pdf',
    dataLength: pdfData.length,
    data: pdfData,
    fileName: artifact.fileName,
    artifact,
    artifacts: [artifact],
    tabId,
    url: tabMeta.url || null,
    title: tabMeta.title || null
  };
}

async function handleListTabs(session) {
  const tabs = getSessionTabs(session);
  const tabInfos = [];

  for (const tabId of tabs) {
    try {
      const tab = await chrome.tabs.get(tabId);
      tabInfos.push({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        active: tab.active,
        windowId: tab.windowId
      });
    } catch {
      // Tab may have been closed
      tabs.delete(tabId);
    }
  }

  return { session, tabs: tabInfos };
}

async function handleCloseTab(args, session) {
  const tabId = args?.tabId || getActiveTabId(session);
  if (!tabId) throw new Error('No tab to close');

  await chrome.tabs.remove(tabId);
  const tabs = getSessionTabs(session);
  tabs.delete(tabId);

  return { closed: tabId, session };
}

async function handleCloseSession(session) {
  const tabs = getSessionTabs(session);

  // Close all session tabs
  for (const tabId of tabs) {
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      // Tab may already be closed
    }
  }

  sessionTabs.delete(session);
  activeSessions.delete(session);
  networkCaptures.delete(session);

  return { closed: session, tabCount: tabs.size };
}

// ─── Content script functions (serialized for executeScript) ─────────

function getAccessibilitySnapshot() {
  // Build a simplified accessibility tree
  function buildA11yTree(node, depth = 0, maxDepth = 20) {
    if (depth > maxDepth) return null;

    const elements = [];
    const walker = document.createTreeWalker(
      node,
      NodeFilter.SHOW_ELEMENT,
      {
        acceptNode: (el) => {
          // Only include visible, interactable elements
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return NodeFilter.FILTER_SKIP;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_SKIP;

          const tag = el.tagName.toLowerCase();
          const interactiveTags = ['a', 'button', 'input', 'select', 'textarea', 'form',
            'img', 'video', 'audio', 'iframe', 'details', 'summary', 'option', 'label'];
          const hasClickHandler = el.onclick || el.getAttribute('onclick');
          const isContent = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'div', 'li',
            'td', 'th', 'pre', 'code', 'blockquote'].includes(tag);

          if (interactiveTags.includes(tag) || hasClickHandler || isContent) {
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_SKIP;
        }
      }
    );

    let lastId = 0;
    const result = [];

    while (walker.nextNode()) {
      const el = walker.currentNode;
      const id = `@e${++lastId}`;

      // Tag element so @e references can be resolved later by findElement
      el.setAttribute('data-agent-id', id);

      const tag = el.tagName.toLowerCase();
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      const aria = {
        role: el.getAttribute('role') || el.getAttribute('aria-role') || inferRole(el),
        name: el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
              el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('placeholder') || '',
        description: el.getAttribute('aria-description') || ''
      };

      // Generate CSS selector
      let cssSelector = tag;
      if (el.id) cssSelector = `#${CSS.escape(el.id)}`;
      else if (el.className && typeof el.className === 'string') {
        const cls = el.className.trim().split(/\s+/).slice(0, 2).map(c => CSS.escape(c)).join('.');
        if (cls) cssSelector = `${tag}.${cls}`;
      }

      result.push({
        id,
        tag,
        role: aria.role,
        name: aria.name || getVisibleText(el)?.substring(0, 100) || '',
        description: aria.description,
        cssSelector,
        testId: el.getAttribute('data-testid') || el.getAttribute('data-test-id') || null,
        href: el.getAttribute('href') || null,
        visibleText: getVisibleText(el)?.substring(0, 200) || null,
        boundingBox: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        enabled: !el.disabled,
        visible: style.display !== 'none' && style.visibility !== 'hidden',
        attributes: {
          type: el.getAttribute('type') || null,
          value: el.tagName === 'INPUT' ? el.value?.substring(0, 100) : null,
          checked: el.checked || null,
          placeholder: el.getAttribute('placeholder') || null
        }
      });
    }

    return result;
  }

  function inferRole(el) {
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute('type');
    const roleMap = {
      a: 'link', button: 'button', input: type === 'checkbox' ? 'checkbox' :
        type === 'radio' ? 'radio' : type === 'submit' ? 'button' : 'textbox',
      select: 'combobox', textarea: 'textbox', img: 'img',
      h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
      nav: 'navigation', main: 'main', form: 'form',
      table: 'table', li: 'listitem', ul: 'list', ol: 'list',
      video: 'video', audio: 'audio'
    };
    return roleMap[tag] || 'generic';
  }

  function getVisibleText(el) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return el.value || el.placeholder || '';
    if (el.tagName === 'IMG') return el.alt || '';
    const text = el.textContent?.trim();
    if (text && text.length < 500) return text;
    return el.innerText?.trim()?.substring(0, 200) || '';
  }

  return {
    elements: buildA11yTree(document.body),
    url: window.location.href,
    title: document.title
  };
}

function captureViewportTextObservation(options = {}) {
  const maxTextChars = Number.isFinite(options.maxTextChars) ? options.maxTextChars : 12000;
  const maxTextRuns = Number.isFinite(options.maxTextRuns) ? options.maxTextRuns : 300;
  const viewport = {
    width: window.innerWidth,
    height: window.innerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY
  };
  const textRuns = [];
  const visibleParts = [];
  let visibleTextChars = 0;
  let truncated = false;
  let counter = Array.from(document.querySelectorAll('[data-agent-id^="@e"]')).reduce((max, el) => {
    const match = /^@e(\d+)$/.exec(el.getAttribute('data-agent-id') || '');
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

  function normalizeText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }

  function isSecretLike(text) {
    return /(?:bearer|token|secret|password|passwd|api[_-]?key|sk-[a-z0-9_-]{12,})/i.test(String(text || ''));
  }

  function redactText(text) {
    const normalized = normalizeText(text);
    if (!normalized) return '';
    return isSecretLike(normalized) ? '[redacted]' : normalized;
  }

  function rectToObject(rect) {
    return {
      x: Math.round(rect.x + window.scrollX),
      y: Math.round(rect.y + window.scrollY),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    };
  }

  function intersectsViewport(rect) {
    return rect.width > 0 && rect.height > 0 && rect.bottom >= 0 && rect.right >= 0 && rect.top <= window.innerHeight && rect.left <= window.innerWidth;
  }

  function visibleElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName.toLowerCase();
    if (['script', 'style', 'template', 'noscript', 'meta', 'link'].includes(tag)) return false;
    if (el.closest('[aria-hidden="true"],[hidden],template,script,style')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return intersectsViewport(rect) || ['input', 'textarea', 'select', 'option'].includes(tag);
  }

  function ensureAgentId(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
    let id = el.getAttribute('data-agent-id');
    if (!id) {
      id = `@e${++counter}`;
      try { el.setAttribute('data-agent-id', id); } catch { /* ignore */ }
    }
    return id;
  }

  function cssSelector(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
    const tag = el.tagName.toLowerCase();
    if (el.id) return `#${CSS.escape(el.id)}`;
    const testId = el.getAttribute('data-testid') || el.getAttribute('data-test-id');
    if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
    if (typeof el.className === 'string' && el.className.trim()) {
      const cls = el.className.trim().split(/\s+/).slice(0, 2).map(c => CSS.escape(c)).join('.');
      if (cls) return `${tag}.${cls}`;
    }
    return tag;
  }

  function roleFor(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'button') return 'button';
    if (tag === 'a') return 'link';
    if (tag === 'input') {
      const type = el.getAttribute('type') || 'text';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'submit' || type === 'button') return 'button';
      return 'textbox';
    }
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return 'combobox';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    return null;
  }

  function addRun(text, rect, el) {
    if (textRuns.length >= maxTextRuns) {
      truncated = true;
      return;
    }
    const normalizedText = redactText(text);
    if (!normalizedText) return;
    const safeText = normalizedText.slice(0, 500);
    const run = {
      id: `t${textRuns.length + 1}`,
      text: safeText,
      normalizedText: safeText,
      rect: rectToObject(rect),
      element: ensureAgentId(el),
      role: roleFor(el),
      selector: cssSelector(el)
    };
    textRuns.push(run);
    if (visibleTextChars < maxTextChars) {
      const separator = visibleParts.length ? '\n' : '';
      const remaining = maxTextChars - visibleTextChars - separator.length;
      if (remaining > 0) {
        visibleParts.push(separator + safeText.slice(0, remaining));
        visibleTextChars += separator.length + Math.min(safeText.length, remaining);
      }
      if (safeText.length > remaining) truncated = true;
    } else {
      truncated = true;
    }
  }

  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = normalizeText(node.nodeValue);
      if (!text) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!visibleElement(parent)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = Array.from(range.getClientRects()).filter(intersectsViewport);
    range.detach?.();
    for (const rect of rects) addRun(node.nodeValue, rect, parent);
    if (textRuns.length >= maxTextRuns) {
      truncated = true;
      break;
    }
  }

  const controls = Array.from(document.querySelectorAll('input, textarea, select, img, [aria-label], [placeholder]'));
  for (const el of controls) {
    if (textRuns.length >= maxTextRuns) {
      truncated = true;
      break;
    }
    if (!visibleElement(el)) continue;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'password' || type === 'hidden') continue;
    let text = '';
    if (tag === 'select') text = el.selectedOptions?.[0]?.text || el.getAttribute('aria-label') || '';
    else if (tag === 'img') text = el.getAttribute('alt') || el.getAttribute('aria-label') || '';
    else text = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.value || '';
    if (!text) continue;
    const rect = el.getBoundingClientRect();
    if (intersectsViewport(rect)) addRun(text, rect, el);
  }

  return {
    url: window.location.href,
    title: document.title,
    viewport,
    visibleText: visibleParts.join(''),
    textRuns,
    truncated,
    caps: {
      maxTextChars,
      maxTextRuns,
      textRunCount: textRuns.length,
      visibleTextChars
    }
  };
}

function performClick(selector, options = {}) {
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }

  function localDescribeElement(el) {
    if (!el || !el.tagName) return null;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      className: typeof el.className === 'string' ? el.className || null : null,
      role: el.getAttribute?.('role') || null,
      text: (el.textContent || '').trim().slice(0, 100),
      rect: rect ? { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) } : null
    };
  }

  function localMouseButton(button) {
    if (button === 'middle') return 1;
    if (button === 'right') return 2;
    return 0;
  }

  function localModifiers(modifiers) {
    const list = Array.isArray(modifiers) ? modifiers.map(String) : [];
    return {
      altKey: list.some(m => /^alt$/i.test(m)),
      ctrlKey: list.some(m => /^(ctrl|control)$/i.test(m)),
      metaKey: list.some(m => /^(meta|cmd|command)$/i.test(m)),
      shiftKey: list.some(m => /^shift$/i.test(m))
    };
  }

  function localElementClick() {
    const el = localFindElement(selector);
    if (!el) return { error: `Element not found: ${selector}` };
    if (typeof el.click !== 'function') return { error: `Element cannot be clicked directly: ${selector}` };
    const focusBefore = localDescribeElement(document.activeElement);
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    el.click();
    return {
      clicked: true,
      selector,
      strategyUsed: 'element_click',
      synthetic: true,
      target: localDescribeElement(el),
      focusBefore,
      focusAfter: localDescribeElement(document.activeElement),
      warnings: ['element_click calls el.click() directly and may bypass pointer/mouse semantics and overlay hit-testing.']
    };
  }

  function localDomPointerClick() {
    const el = localFindElement(selector);
    if (!el) return { error: `Element not found: ${selector}` };
    const warnings = [...(Array.isArray(options?.warnings) ? options.warnings : [])];
    const focusBefore = localDescribeElement(document.activeElement);
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { error: `Element is not clickable because it has no visible box: ${selector}` };
    const clientX = Math.round(rect.left + rect.width / 2);
    const clientY = Math.round(rect.top + rect.height / 2);
    const hit = document.elementFromPoint?.(clientX, clientY) || el;
    const hitWithinTarget = hit === el || Boolean(el.contains?.(hit));
    const hitTest = { clientX, clientY, hitWithinTarget, hit: localDescribeElement(hit), coveredBy: hitWithinTarget ? null : localDescribeElement(hit) };
    if (!hitWithinTarget && options?.force !== true) {
      return {
        error: `Element is covered at click point: ${selector}`,
        code: 'COVERED_TARGET',
        recoverable: true,
        selector,
        strategyUsed: options?.strategyUsed || 'dom_pointer',
        target: localDescribeElement(el),
        hitTest,
        warnings: ['Target center is covered. Use a fresh snapshot, close the overlay, choose a visible child target, or retry with force:true only after confirming intent.']
      };
    }
    if (!hitWithinTarget) warnings.push('force:true bypassed covered-element hit-test; dispatched events to the requested element.');
    const dispatchTarget = hitWithinTarget ? hit : el;
    const button = localMouseButton(options?.button);
    const clickCount = Math.max(1, Number(options?.clickCount || 1));
    const base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX,
      clientY,
      screenX: Math.round((window.screenX || 0) + clientX),
      screenY: Math.round((window.screenY || 0) + clientY),
      button,
      buttons: button === 0 ? 1 : button === 1 ? 4 : button === 2 ? 2 : 1,
      detail: clickCount,
      ...localModifiers(options?.modifiers)
    };
    const pointerBase = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1, pressure: 0.5 };
    const PointerCtor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    for (const [type, Ctor, init] of [
      ['pointerover', PointerCtor, pointerBase],
      ['pointerenter', PointerCtor, { ...pointerBase, bubbles: false }],
      ['mouseover', MouseEvent, base],
      ['mouseenter', MouseEvent, { ...base, bubbles: false }],
      ['pointermove', PointerCtor, pointerBase],
      ['mousemove', MouseEvent, base],
      ['pointerdown', PointerCtor, pointerBase],
      ['mousedown', MouseEvent, base],
      ['pointerup', PointerCtor, { ...pointerBase, buttons: 0, pressure: 0 }],
      ['mouseup', MouseEvent, { ...base, buttons: 0 }],
      ['click', MouseEvent, { ...base, buttons: 0 }]
    ]) {
      if (type === 'pointerup' && typeof el.focus === 'function') el.focus({ preventScroll: true });
      dispatchTarget.dispatchEvent(new Ctor(type, init));
    }
    return {
      clicked: true,
      selector,
      strategyUsed: options?.strategyUsed || 'dom_pointer',
      synthetic: true,
      target: localDescribeElement(el),
      dispatchedTo: localDescribeElement(dispatchTarget),
      hitTest,
      focusBefore,
      focusAfter: localDescribeElement(document.activeElement),
      warnings
    };
  }

  const strategy = options?.strategy || 'dom_pointer';
  if (strategy === 'auto' || strategy === 'dom_pointer') {
    return localDomPointerClick();
  }
  if (strategy === 'element_click') {
    return localElementClick();
  }
  return { error: `Unsupported click strategy in page context: ${strategy}` };
}

function resolveClickTargetForCdp(selector, options = {}) {
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }

  function localDescribeElement(el) {
    if (!el || !el.tagName) return null;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      className: typeof el.className === 'string' ? el.className || null : null,
      role: el.getAttribute?.('role') || null,
      text: (el.textContent || '').trim().slice(0, 100),
      rect: rect ? {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      } : null
    };
  }

  const el = localFindElement(selector);
  if (!el) return { error: `Element not found: ${selector}`, recoverable: true, strategyUsed: 'cdp_mouse' };

  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const rect = el.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    return { error: `Element is not clickable because it has no visible box: ${selector}`, recoverable: true, strategyUsed: 'cdp_mouse' };
  }

  const clientX = Math.round(rect.left + rect.width / 2);
  const clientY = Math.round(rect.top + rect.height / 2);
  const hit = document.elementFromPoint?.(clientX, clientY) || el;
  const hitWithinTarget = hit === el || Boolean(el.contains?.(hit));
  const hitTest = {
    clientX,
    clientY,
    hitWithinTarget,
    hit: localDescribeElement(hit),
    coveredBy: hitWithinTarget ? null : localDescribeElement(hit)
  };
  if (!hitWithinTarget && options?.force !== true) {
    return {
      error: `Element is covered at click point: ${selector}`,
      code: 'COVERED_TARGET',
      recoverable: true,
      selector,
      strategyUsed: 'cdp_mouse',
      target: localDescribeElement(el),
      hitTest,
      warnings: ['Target center is covered. Use force:true only after confirming the overlay should be bypassed.']
    };
  }

  return {
    selector,
    strategyUsed: 'cdp_mouse',
    target: localDescribeElement(el),
    hitTest,
    warnings: hitWithinTarget ? [] : ['force:true bypassed covered-element hit-test for cdp_mouse.']
  };
}

function performFill(selector, value, options = {}) {
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }
  function localDescribeElement(el) {
    if (!el || !el.tagName) return null;
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      name: el.getAttribute?.('name') || null,
      type: el.getAttribute?.('type') || null
    };
  }
  function isSensitiveElement(el) {
    const haystack = [el.getAttribute?.('type'), el.getAttribute?.('name'), el.id, el.getAttribute?.('autocomplete'), el.getAttribute?.('aria-label'), el.getAttribute?.('placeholder')]
      .filter(Boolean).join(' ').toLowerCase();
    return /\b(password|passwd|token|secret|api[-_ ]?key|access[-_ ]?key|credential)\b/.test(haystack);
  }
  function valueSummary(el, rawValue) {
    return {
      length: String(rawValue ?? '').length,
      redacted: isSensitiveElement(el) ? true : undefined,
      value: isSensitiveElement(el) ? undefined : String(rawValue ?? '').slice(0, 100)
    };
  }
  function dispatchInput(el, inputType, data) {
    const InputCtor = typeof InputEvent === 'function' ? InputEvent : Event;
    try {
      el.dispatchEvent(new InputCtor('beforeinput', { bubbles: true, cancelable: true, inputType, data }));
      el.dispatchEvent(new InputCtor('input', { bubbles: true, cancelable: true, inputType, data }));
    } catch {
      el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    }
  }
  function commitFill(el, commit) {
    if (commit === 'none') return;
    if (commit === 'blur') {
      el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
      el.blur?.();
      return;
    }
    if (commit === 'enter') {
      const init = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true };
      el.dispatchEvent(new KeyboardEvent('keydown', init));
      el.dispatchEvent(new KeyboardEvent('keyup', init));
      return;
    }
    el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  }

  const el = localFindElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };

  const tag = el.tagName.toLowerCase();
  const isContentEditable = el.isContentEditable || el.getAttribute('contenteditable') === 'true';
  const clear = options?.clear !== false;
  const commit = options?.commit || 'change';
  const focusBefore = localDescribeElement(document.activeElement);
  const beforeLength = String(el.value ?? el.textContent ?? '').length;
  const warnings = [];

  // Scroll into view and focus
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  el.focus();

  if (isContentEditable) {
    // For rich text editors (ProseMirror, TipTap, Lexical, etc.)
    const selection = window.getSelection?.();
    if (selection && document.createRange) {
      const range = document.createRange();
      range.selectNodeContents(el);
      if (!clear) range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    } else if (clear) {
      el.select?.();
    }
    // Clear existing content then insert
    if (document.execCommand) {
      if (clear) document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, value);
    } else {
      el.textContent = clear ? value : `${el.textContent || ''}${value}`;
    }
    dispatchInput(el, 'insertText', isSensitiveElement(el) ? null : String(value));
    commitFill(el, commit);
    return { filled: true, mode: 'contenteditable', strategyUsed: options?.strategy || 'native_setter', selector, target: localDescribeElement(el), clear, commit, focusBefore, focusAfter: localDescribeElement(document.activeElement), before: { length: beforeLength }, after: valueSummary(el, el.textContent || ''), warnings: warnings.length ? warnings : undefined };
  }

  if (tag === 'input' || tag === 'textarea') {
    // Use the element's own native setter to trigger React/Vue bindings.
    // Input and textarea value setters are not interchangeable in all browsers.
    const proto = tag === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;

    const nextValue = clear ? value : `${el.value || ''}${value}`;
    try {
      if (nativeSetter) {
        if (clear) nativeSetter.call(el, '');
        nativeSetter.call(el, nextValue);
      } else {
        if (clear) el.value = '';
        el.value = nextValue;
        warnings.push('Native value setter was unavailable; used direct assignment.');
      }
    } catch (err) {
      if (clear) el.value = '';
      el.value = nextValue;
      warnings.push(`Native value setter failed; used direct assignment (${err?.name || 'Error'}).`);
    }

    if (String(el.value ?? '') !== String(nextValue ?? '')) {
      return {
        error: `Fill verification failed: expected value length ${String(nextValue ?? '').length}, got ${String(el.value ?? '').length}`,
        selector,
        target: localDescribeElement(el),
        strategyUsed: options?.strategy || 'native_setter',
        clear,
        commit,
        focusBefore,
        focusAfter: localDescribeElement(document.activeElement),
        before: { length: beforeLength },
        after: valueSummary(el, el.value),
        warnings: warnings.length ? warnings : undefined
      };
    }

    dispatchInput(el, 'insertText', isSensitiveElement(el) ? null : String(value));
    commitFill(el, commit);
    return { filled: true, mode: 'value', strategyUsed: options?.strategy || 'native_setter', selector, target: localDescribeElement(el), clear, commit, focusBefore, focusAfter: localDescribeElement(document.activeElement), before: { length: beforeLength }, after: valueSummary(el, el.value), warnings: warnings.length ? warnings : undefined };
  }

  // For select elements
  if (tag === 'select') {
    el.value = value;
    commitFill(el, commit);
    return { filled: true, mode: 'select', strategyUsed: options?.strategy || 'native_setter', selector, target: localDescribeElement(el), clear, commit, focusBefore, focusAfter: localDescribeElement(document.activeElement), before: { length: beforeLength }, after: valueSummary(el, el.value), warnings: warnings.length ? warnings : undefined };
  }

  // Fallback for other elements
  if (el.value !== undefined) {
    if (clear) el.value = '';
    el.value = clear ? value : `${el.value || ''}${value}`;
    dispatchInput(el, 'insertText', isSensitiveElement(el) ? null : String(value));
    commitFill(el, commit);
    return { filled: true, mode: 'value', strategyUsed: options?.strategy || 'native_setter', selector, target: localDescribeElement(el), clear, commit, focusBefore, focusAfter: localDescribeElement(document.activeElement), before: { length: beforeLength }, after: valueSummary(el, el.value), warnings: warnings.length ? warnings : undefined };
  }

  return { error: `Cannot fill element type: ${tag}` };
}

function performPress(key, selector, options = {}) {
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }
  function localDescribeElement(el) {
    if (!el || !el.tagName) return null;
    return { tag: el.tagName.toLowerCase(), id: el.id || null, role: el.getAttribute?.('role') || null };
  }
  function localModifiers(modifiers) {
    const list = Array.isArray(modifiers) ? modifiers.map(String) : [];
    return {
      altKey: list.some(m => /^alt$/i.test(m)),
      ctrlKey: list.some(m => /^(ctrl|control)$/i.test(m)),
      metaKey: list.some(m => /^(meta|cmd|command)$/i.test(m)),
      shiftKey: list.some(m => /^shift$/i.test(m))
    };
  }
  const target = selector ? localFindElement(selector) : document.activeElement || document.body;
  if (!target) return { error: selector ? `Element not found: ${selector}` : 'No focused element' };
  const focusBefore = localDescribeElement(document.activeElement);
  target.focus?.();
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  const modifiers = localModifiers(options?.modifiers);
  for (const eventType of ['keydown', 'keypress', 'keyup']) {
    target.dispatchEvent(new KeyboardEvent(eventType, {
      key,
      code,
      bubbles: true,
      cancelable: true,
      ...modifiers
    }));
  }
  return {
    pressed: true,
    key,
    code,
    selector: selector || null,
    strategyUsed: options?.strategy || 'dom_keyboard',
    synthetic: true,
    modifiers,
    target: localDescribeElement(target),
    focusBefore,
    focusAfter: localDescribeElement(document.activeElement),
    warnings: Array.isArray(options?.warnings) ? options.warnings : []
  };
}

function performSelectOption(selector, value) {
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }
  const el = localFindElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  if (el.tagName.toLowerCase() !== 'select') return { error: `Element is not a select: ${selector}` };
  const values = Array.isArray(value) ? value.map(String) : [String(value)];
  let matched = 0;
  for (const option of el.options) {
    const selected = values.includes(option.value) || values.includes(option.text);
    option.selected = el.multiple ? selected : selected && matched === 0;
    if (selected) matched += 1;
  }
  if (matched === 0) return { error: `No option matched: ${values.join(', ')}` };
  el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  return { selected: true, selector, value: Array.from(el.selectedOptions).map(o => o.value) };
}

function performSetChecked(selector, checked) {
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }
  const el = localFindElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  if (!['checkbox', 'radio'].includes((el.type || '').toLowerCase())) return { error: `Element is not checkable: ${selector}` };
  if (el.checked !== checked) {
    el.click();
    if (el.checked !== checked) el.checked = checked;
  }
  el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  return { checked: el.checked, selector };
}

function performWaitFor(options) {
  const { selector, text, state = 'visible', timeoutMs = 5000, expression } = options || {};
  const textNeedle = normalizeText(text);
  const hasText = text !== undefined && text !== null && textNeedle !== '';
  function localFindElement(sel) {
    if (!sel) return null;
    try {
      if (String(sel).startsWith('@e')) return document.querySelector(`[data-agent-id="${sel}"]`);
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }
  const started = Date.now();
  function normalizeText(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }
  function truncateText(value, max = 80) {
    const normalized = normalizeText(value);
    return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
  }
  function getAttr(el, name) {
    return el?.getAttribute?.(name) ?? null;
  }
  function hasAttr(el, name) {
    return Boolean(el?.hasAttribute?.(name));
  }
  function tagName(el) {
    return String(el?.tagName || '').toLowerCase();
  }
  function intersectsViewport(rect) {
    if (!rect) return false;
    const width = rect.width ?? Math.max(0, (rect.right ?? 0) - (rect.left ?? 0));
    const height = rect.height ?? Math.max(0, (rect.bottom ?? 0) - (rect.top ?? 0));
    const viewportWidth = window.innerWidth || document.documentElement?.clientWidth || 0;
    const viewportHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
    return width > 0 && height > 0 &&
      (rect.bottom ?? 0) >= 0 && (rect.right ?? 0) >= 0 &&
      (rect.top ?? 0) <= viewportHeight && (rect.left ?? 0) <= viewportWidth;
  }
  function excludedFromVisibleText(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return true;
    for (let current = el; current && current.nodeType === Node.ELEMENT_NODE; current = current.parentElement) {
      const tag = tagName(current);
      if (['script', 'style', 'template', 'noscript', 'meta', 'link'].includes(tag)) return true;
      const type = String(getAttr(current, 'type') || '').toLowerCase();
      if (tag === 'input' && (type === 'password' || type === 'hidden')) return true;
      if (getAttr(current, 'aria-hidden') === 'true' || hasAttr(current, 'hidden')) return true;
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return true;
    }
    return false;
  }
  function appendAndMatch(accumulator, value) {
    const normalized = normalizeText(value);
    if (!normalized) return accumulator;
    const next = normalizeText(`${accumulator} ${normalized}`).slice(-120000);
    return next;
  }
  function pageHasVisibleText(needle) {
    const root = document.body || document.documentElement;
    if (!root) return false;
    let visibleText = '';
    let scannedNodes = 0;
    const maxScannedNodes = 10000;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const normalized = normalizeText(node.nodeValue);
        if (!normalized) return NodeFilter.FILTER_REJECT;
        if (excludedFromVisibleText(node.parentElement)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    while (walker.nextNode()) {
      scannedNodes += 1;
      if (scannedNodes > maxScannedNodes) break;
      const node = walker.currentNode;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter(intersectsViewport);
      range.detach?.();
      if (!rects.length) continue;
      visibleText = appendAndMatch(visibleText, node.nodeValue);
      if (visibleText.includes(needle)) return true;
    }

    const controls = Array.from(document.querySelectorAll('input, textarea, select, img, [aria-label], [placeholder]'));
    for (const el of controls) {
      if (excludedFromVisibleText(el)) continue;
      const rect = el.getBoundingClientRect();
      if (!intersectsViewport(rect)) continue;
      const tag = tagName(el);
      let value = '';
      if (tag === 'select') value = el.selectedOptions?.[0]?.text || getAttr(el, 'aria-label') || '';
      else if (tag === 'img') value = getAttr(el, 'alt') || getAttr(el, 'aria-label') || '';
      else value = el.value || getAttr(el, 'placeholder') || getAttr(el, 'aria-label') || '';
      visibleText = appendAndMatch(visibleText, value);
      if (visibleText.includes(needle)) return true;
    }
    return false;
  }
  function visible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  }
  function condition() {
    if (expression) {
      return Boolean(new Function(`return (${expression});`)());
    }
    if (hasText) return pageHasVisibleText(textNeedle);
    const el = selector ? localFindElement(selector) : null;
    if (state === 'attached') return Boolean(el);
    if (state === 'hidden' || state === 'detached') return !visible(el);
    return visible(el);
  }
  return new Promise((resolve) => {
    const tick = () => {
      try {
        if (condition()) {
          const result = { waited: true, selector: selector || null, state, durationMs: Date.now() - started };
          if (hasText) result.text = truncateText(text);
          return resolve(result);
        }
      } catch (err) {
        return resolve({ error: err.message });
      }
      if (Date.now() - started >= timeoutMs) {
        const target = hasText ? `text: "${truncateText(text)}"` : selector || expression || state;
        return resolve({ error: `Timed out waiting for ${target}` });
      }
      setTimeout(tick, 100);
    };
    tick();
  });
}


function performEvaluate(code) {
  function runEvaluationSource(source) {
    const hasExplicitReturn = /\breturn\b/.test(source);
    if (!hasExplicitReturn) {
      try {
        // Expression-first mode preserves snippets such as document.title
        // or (() => ({ ok: true }))().
        return eval('(async () => (' + source + '))()');
      } catch (expressionError) {
        // Fall back to function-body mode for multi-statement snippets.
      }
    }
    return eval('(async () => { ' + source + ' })()');
  }

  function serializeEvaluationError(error) {
    return {
      error: error?.message || String(error),
      errorDetails: {
        name: error?.name || 'Error',
        message: error?.message || String(error),
        stack: typeof error?.stack === 'string' ? error.stack.split('\n').slice(0, 8).join('\n') : undefined
      }
    };
  }

  function serializeEvaluationPayload(value) {
    const state = { warnings: [], truncated: false, seen: typeof WeakSet !== 'undefined' ? new WeakSet() : null };
    const result = serializeEvaluationValue(value, state, 0);
    const payload = { result };
    if (value === undefined) {
      payload.result = null;
      payload.serialization = { undefinedResult: true, warnings: ['Evaluation returned undefined; use return ... or a single expression to return data.'] };
      return payload;
    }
    if (state.warnings.length || state.truncated) {
      payload.serialization = { truncated: state.truncated, warnings: state.warnings };
    }
    return payload;
  }

  function serializeEvaluationValue(value, state, depth) {
    if (value === null) return null;
    const type = typeof value;
    if (type === 'string' || type === 'number' || type === 'boolean') return value;
    if (type === 'undefined') return null;
    if (type === 'bigint') {
      state.warnings.push('Converted bigint to string.');
      return value.toString();
    }
    if (type === 'symbol' || type === 'function') {
      state.warnings.push('Converted ' + type + ' to string.');
      return String(value);
    }
    if (depth >= 6) {
      state.truncated = true;
      return '[MaxDepth]';
    }
    if (state.seen && typeof value === 'object') {
      if (state.seen.has(value)) {
        state.warnings.push('Replaced circular reference.');
        return '[Circular]';
      }
      state.seen.add(value);
    }
    if (typeof Element !== 'undefined' && value instanceof Element) {
      const rect = value.getBoundingClientRect();
      return {
        nodeType: 'element',
        tagName: value.tagName.toLowerCase(),
        id: value.id || null,
        className: typeof value.className === 'string' ? value.className : null,
        textContent: (value.innerText || value.textContent || '').slice(0, 500),
        boundingBox: {
          x: Math.round(rect.x + window.scrollX),
          y: Math.round(rect.y + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        }
      };
    }
    if (typeof Node !== 'undefined' && value instanceof Node) {
      return { nodeType: value.nodeType, nodeName: value.nodeName, textContent: (value.textContent || '').slice(0, 500) };
    }
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: typeof value.stack === 'string' ? value.stack.split('\n').slice(0, 8).join('\n') : undefined };
    }
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) {
      if (value.length > 100) state.truncated = true;
      return value.slice(0, 100).map(item => serializeEvaluationValue(item, state, depth + 1));
    }
    const output = {};
    const keys = Object.keys(value);
    if (keys.length > 100) state.truncated = true;
    for (const key of keys.slice(0, 100)) {
      try {
        output[key] = serializeEvaluationValue(value[key], state, depth + 1);
      } catch (err) {
        output[key] = '[Unserializable: ' + (err?.message || err) + ']';
        state.warnings.push('Could not serialize property ' + key + '.');
      }
    }
    return output;
  }

  const source = String(code ?? '');
  try {
    const result = runEvaluationSource(source);
    return Promise.resolve(result)
      .then(r => serializeEvaluationPayload(r))
      .catch(e => serializeEvaluationError(e));
  } catch (e) {
    return serializeEvaluationError(e);
  }
}

function performUpload(selector, files) {
  const el = findElement(selector);
  if (!el) return { error: `Element not found: ${selector}` };
  if (el.tagName.toLowerCase() !== 'input' || el.type !== 'file') {
    return { error: 'Element is not a file input' };
  }

  // File upload requires native file picker which content scripts can't do.
  // We signal the service worker to handle this.
  return {
    status: 'needs_native_picker',
    selector,
    accept: el.accept || null,
    multiple: el.multiple || false,
    files
  };
}

function findElement(selector) {
  // Support @e references (accessibility tree IDs)
  if (selector.startsWith('@e')) {
    // @e references point to elements by their position in the snapshot
    // We need to rebuild the tree to find them — for now use a marker approach
    // This is handled by tagging elements during snapshot
    // Fallback: try to find by data-agent-id
    return document.querySelector(`[data-agent-id="${selector}"]`);
  }

  // CSS selector
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────

function getNavigationTimeoutMs(timeoutMs) {
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 60000) : 15000;
}

function isNavigationCompletionCandidate(tab, options = {}) {
  const { expectedUrl = null, previousUrl = null, sawLoading = false } = options;
  const currentUrl = tab?.url || '';
  if (!tab || tab.status !== 'complete') return false;
  if (!currentUrl || currentUrl === 'about:blank') return false;
  if (sawLoading) return true;
  if (!expectedUrl) return true;
  if (currentUrl !== previousUrl) return true;
  return false;
}

async function updateTabAndWaitForLoad(tabId, updateProperties, options = {}) {
  const timeoutMs = getNavigationTimeoutMs(options.timeoutMs);
  const expectedUrl = options.expectedUrl || updateProperties?.url || null;
  const previousTab = await chrome.tabs.get(tabId).catch(() => null);
  const previousUrl = previousTab?.url || null;
  let latestTab = previousTab || { id: tabId };
  let sawLoading = false;
  let settled = false;
  let timeout = null;
  let listener = null;
  let settleLoad = null;

  const finish = (result) => {
    if (settled) return;
    settled = true;
    if (timeout) clearTimeout(timeout);
    if (listener) chrome.tabs.onUpdated.removeListener(listener);
    settleLoad(result);
  };

  const loadPromise = new Promise((resolve) => {
    settleLoad = resolve;
    listener = (updatedTabId, changeInfo, updatedTab) => {
      if (updatedTabId !== tabId) return;
      if (updatedTab) latestTab = updatedTab;
      if (changeInfo.status === 'loading') sawLoading = true;
      if (changeInfo.status === 'complete' && isNavigationCompletionCandidate(latestTab, {
        expectedUrl,
        previousUrl,
        sawLoading
      })) {
        finish({ complete: true, timedOut: false, timeoutMs });
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    timeout = setTimeout(() => {
      finish({ complete: false, timedOut: true, timeoutMs });
    }, timeoutMs);
  });

  try {
    latestTab = await chrome.tabs.update(tabId, updateProperties);
    if (isNavigationCompletionCandidate(latestTab, { expectedUrl, previousUrl, sawLoading })) {
      finish({ complete: true, timedOut: false, timeoutMs });
    }
  } catch (error) {
    finish({ complete: false, timedOut: false, timeoutMs });
    throw error;
  }

  const load = await loadPromise;
  latestTab = await chrome.tabs.get(tabId).catch(() => latestTab);
  return {
    ...load,
    id: latestTab?.id || tabId,
    tab: latestTab || { id: tabId },
    previousUrl
  };
}

function broadcastStatus(status) {
  // Notify all connected popups
  chrome.runtime.sendMessage({ type: 'status', ...status }).catch(() => {
    // Popup may not be open
  });
}

// ─── Message listeners ───────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'getStatus') {
    sendResponse({
      connected: !!(ws && ws.readyState === WebSocket.OPEN),
      sessionCount: sessionTabs.size,
      activeSessions: [...activeSessions.keys()],
      tabCount: [...sessionTabs.values()].reduce((sum, s) => sum + s.size, 0)
    });
  } else if (msg.type === 'connect') {
    connectWebSocket();
    sendResponse({ ok: true });
  } else if (msg.type === 'disconnect') {
    stopKeepAlive();
    if (ws) ws.close();
    sendResponse({ ok: true });
  }
  return true;
});

// ─── Startup ─────────────────────────────────────────────────────────

// Listen for daemon URL changes in settings
chrome.storage.onChanged.addListener((changes) => {
  if (changes.daemonUrl) {
    DAEMON_WS_URL = changes.daemonUrl.newValue || DEFAULT_DAEMON_WS_URL;
    // Reconnect with new URL
    stopKeepAlive();
    if (ws) ws.close();
    reconnectDelay = RECONNECT_DELAY_MS;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    connectWebSocket({ silent: true });
  }
});

// Delay initial connection — daemon may not be running yet
loadDaemonUrl().then(() => {
  setTimeout(() => {
    connectWebSocket({ silent: true });
  }, 5000);
});
console.log('[AgentBridge] Service worker started, will attempt connection in 5s');
