#!/usr/bin/env node
// Browser Control Daemon — HTTP + WebSocket server
// Bridges AI agents (via HTTP) with Chrome Extension (via WebSocket)
// Listen only on localhost for security.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const { normalizeRequest, validateRequest, protocolErrorFrom, createResultEnvelope, mapNetworkCommand } = require('./protocol');
const { ArtifactStore, extractArtifacts } = require('./artifact-store');

function packageVersion() {
  try { return require('../../../package.json').version; } catch { return '0.0.0'; }
}

// ─── Configuration ───────────────────────────────────────────────────

const CONFIG = {
  host: process.env.BROWSER_CONTROL_HOST || '127.0.0.1',
  port: Number(process.env.BROWSER_CONTROL_PORT || 10087),
  logDir: path.join(require('node:os').homedir(), '.browser-control'),
  pidFile: path.join(require('node:os').homedir(), '.browser-control', 'daemon.pid'),
  logFile: path.join(require('node:os').homedir(), '.browser-control', 'daemon.log'),
  artifactDir: process.env.BROWSER_CONTROL_ARTIFACT_DIR || path.join(require('node:os').homedir(), '.browser-control', 'artifacts'),
  maxLogSize: 10 * 1024 * 1024, // 10MB
};

// ─── Logging ─────────────────────────────────────────────────────────

function ensureLogDir() {
  if (!fs.existsSync(CONFIG.logDir)) {
    fs.mkdirSync(CONFIG.logDir, { recursive: true });
  }
}

function log(level, message, data = null) {
  const timestamp = new Date().toISOString();
  const entry = { timestamp, level, message, ...(data ? { data } : {}) };
  const line = JSON.stringify(entry);

  // Console output
  const prefix = level === 'error' ? '[ERROR]' : level === 'warn' ? '[WARN]' : '[INFO]';
  console.error(`${prefix} ${message}`);

  // File output
  try {
    ensureLogDir();
    fs.appendFileSync(CONFIG.logFile, line + '\n');
  } catch {
    // Log file write failure is non-fatal
  }
}

// ─── Session Management ──────────────────────────────────────────────

const sessions = new Map(); // sessionName -> { createdAt, tabCount, lastActivity }
const artifactStore = new ArtifactStore(CONFIG.artifactDir);

function getOrCreateSession(name) {
  if (!name) name = 'default';
  if (!sessions.has(name)) {
    sessions.set(name, {
      name,
      createdAt: new Date().toISOString(),
      tabCount: 0,
      lastActivity: new Date().toISOString()
    });
  }
  return sessions.get(name);
}

function updateSessionActivity(name) {
  const session = sessions.get(name);
  if (session) {
    session.lastActivity = new Date().toISOString();
  }
}

// ─── Extension WebSocket Connection ──────────────────────────────────

let extensionWs = null;
let extensionConnected = false;
const pendingRequests = new Map(); // requestId -> { resolve, reject, timer, session }

function setExtensionConnection(ws) {
  extensionWs = ws;
  extensionConnected = true;

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      log('warn', 'Invalid message from extension');
      return;
    }
    handleExtensionMessage(msg);
  });

  ws.on('close', () => {
    extensionWs = null;
    extensionConnected = false;
    log('info', 'Extension disconnected');

    // Reject all pending requests
    for (const [id, pending] of pendingRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Extension disconnected'));
      pendingRequests.delete(id);
    }
  });

  ws.on('error', (err) => {
    log('error', 'Extension WebSocket error', { error: err.message });
  });

  log('info', 'Extension connected');
}

function handleExtensionMessage(msg) {
  const { type, requestId, data, error } = msg;

  if (type === 'response' && requestId !== undefined) {
    const pending = pendingRequests.get(requestId);
    if (pending) {
      clearTimeout(pending.timer);
      pendingRequests.delete(requestId);

      if (error) {
        pending.reject(new Error(error));
      } else {
        pending.resolve(data);
      }

      if (pending.session) {
        updateSessionActivity(pending.session);
      }
    }
  }
}

function sendToExtension(msg) {
  return new Promise((resolve, reject) => {
    if (!extensionWs || extensionWs.readyState !== 1) { // 1 = OPEN
      reject(new Error('Extension not connected. Ensure Chrome is running and the Browser Control extension is installed and enabled.'));
      return;
    }
    extensionWs.send(JSON.stringify(msg), (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function sendCommandToExtension(session, action, args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error(`Command timeout: ${action} (${timeoutMs}ms)`));
    }, timeoutMs);

    pendingRequests.set(requestId, { resolve, reject, timer, session });

    sendToExtension({
      type: 'command',
      requestId,
      session,
      action,
      args
    }).catch(err => {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      reject(err);
    });
  });
}

// ─── HTTP API Handlers ───────────────────────────────────────────────

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': 'http://127.0.0.1:*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

function sendError(res, statusCode, message, details = null) {
  sendJson(res, statusCode, {
    ok: false,
    error: message,
    ...(details ? { details } : {})
  });
}

async function handleCommand(req, res) {
  const startedAt = new Date().toISOString();
  let request;
  try {
    const body = await parseJsonBody(req);
    request = validateRequest(normalizeRequest(body));
  } catch (err) {
    const error = protocolErrorFrom(err, 'VALIDATION_ERROR');
    const fallbackRequest = request || { id: 'invalid', command: 'unknown', session: 'default' };
    return sendJson(res, 400, createResultEnvelope(fallbackRequest, {
      ok: false,
      startedAt,
      error: { code: error.code, message: error.message, retryable: error.retryable, details: error.details }
    }));
  }

  getOrCreateSession(request.session);
  const mapped = mapNetworkCommand(request.command, request.args);

  try {
    log('info', `Command: ${request.command}`, { session: request.session, args: Object.keys(request.args) });
    const result = await sendCommandToExtension(request.session, mapped.command, mapped.args, request.timeoutMs);
    const { data, artifacts } = extractArtifacts(request.command, result, artifactStore);
    const tab = data && typeof data === 'object' ? (data.tab || data.tabId || null) : null;
    sendJson(res, 200, createResultEnvelope(request, {
      ok: true,
      startedAt,
      tab,
      data,
      artifacts,
      diagnostics: { extensionConnected, pendingRequests: pendingRequests.size }
    }));
  } catch (err) {
    const error = protocolErrorFrom(err);
    log('error', `Command failed: ${request.command}`, { code: error.code, error: error.message });
    sendJson(res, error.code === 'TIMEOUT' ? 504 : 502, createResultEnvelope(request, {
      ok: false,
      startedAt,
      error: { code: error.code, message: error.message, retryable: error.retryable, details: error.details },
      diagnostics: { extensionConnected, pendingRequests: pendingRequests.size }
    }));
  }
}

async function handleHealth(req, res) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    status: 'ok',
    running: true,
    port: CONFIG.port,
    version: packageVersion(),
    extensionConnected,
    extension_connected: extensionConnected,
    artifactDir: CONFIG.artifactDir,
    uptimeSeconds: Math.floor(process.uptime()),
    sessions: sessions.size,
    pendingRequests: pendingRequests.size,
    timestamp: new Date().toISOString()
  }));
}

async function handleStatus(req, res) {
  const result = {
    running: true,
    port: CONFIG.port,
    version: packageVersion(),
    extension_connected: extensionConnected,
    uptime_seconds: Math.floor(process.uptime()),
    sessions: [...sessions.entries()].map(([name, s]) => ({
      name,
      createdAt: s.createdAt,
      tabCount: s.tabCount,
      lastActivity: s.lastActivity
    })),
    logFile: CONFIG.logFile,
    artifactDir: CONFIG.artifactDir,
    pid: process.pid
  };
  sendJson(res, 200, result);
}

function handleCors(req, res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end();
}

// ─── HTTP Server ─────────────────────────────────────────────────────

const server = http.createServer((req, res) => {
  const { method, url } = req;
  const parsedUrl = new URL(url, `http://${req.headers.host || 'localhost'}`);

  // CORS preflight
  if (method === 'OPTIONS') {
    return handleCors(req, res);
  }

  // Route: POST /command
  if (method === 'POST' && parsedUrl.pathname === '/command') {
    return handleCommand(req, res);
  }

  // Route: GET /health
  if (method === 'GET' && parsedUrl.pathname === '/health') {
    return handleHealth(req, res);
  }

  // Route: GET /status (detailed status)
  if (method === 'GET' && parsedUrl.pathname === '/status') {
    return handleStatus(req, res);
  }

  // Route: GET / (simple info page)
  if (method === 'GET' && parsedUrl.pathname === '/') {
    return sendJson(res, 200, {
      name: 'Browser Control Daemon',
      version: packageVersion(),
      endpoints: {
        'POST /command': 'Execute a browser command',
        'GET /health': 'Health check',
        'GET /status': 'Detailed status',
        'GET /': 'This page'
      },
      docs: 'https://github.com/example/browser-control'
    });
  }

  // 404
  sendError(res, 404, 'Not found');
});

// ─── WebSocket Server (for Chrome Extension) ─────────────────────────

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const clientIp = req.socket.remoteAddress;

  // Only accept local connections
  if (clientIp !== '127.0.0.1' && clientIp !== '::1' && clientIp !== '::ffff:127.0.0.1') {
    log('warn', 'Rejected non-local WebSocket connection', { ip: clientIp });
    ws.close(4001, 'Only localhost connections allowed');
    return;
  }

  // Only one extension connection at a time
  if (extensionWs) {
    log('warn', 'Replacing existing extension connection');
    extensionWs.close(4002, 'New connection established');
  }

  log('info', 'WebSocket client connected', { ip: clientIp });
  setExtensionConnection(ws);
});

wss.on('error', (err) => {
  log('error', 'WebSocket server error', { error: err.message });
});

// ─── Startup ─────────────────────────────────────────────────────────

function writePidFile() {
  ensureLogDir();
  fs.writeFileSync(CONFIG.pidFile, String(process.pid));
}

function removePidFile() {
  try {
    if (fs.existsSync(CONFIG.pidFile)) {
      fs.unlinkSync(CONFIG.pidFile);
    }
  } catch {
    // Best effort
  }
}

// Handle graceful shutdown
function shutdown() {
  log('info', 'Shutting down...');

  if (extensionWs) {
    extensionWs.close(1000, 'Daemon shutting down');
  }

  wss.close(() => {
    server.close(() => {
      removePidFile();
      log('info', 'Daemon stopped');
      process.exit(0);
    });
  });

  // Force exit after 5s
  setTimeout(() => {
    log('error', 'Forced shutdown after timeout');
    removePidFile();
    process.exit(1);
  }, 5000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (err) => {
  log('error', 'Uncaught exception', { error: err.message, stack: err.stack });
  shutdown();
});
process.on('unhandledRejection', (reason) => {
  log('error', 'Unhandled rejection', { error: reason?.message || String(reason) });
});

// Start server
server.on('error', (err) => {
  const code = err && err.code ? err.code : 'LISTEN_ERROR';
  const message = code === 'EADDRINUSE'
    ? `Port ${CONFIG.port} is already in use`
    : code === 'EACCES'
      ? `Permission denied listening on ${CONFIG.host}:${CONFIG.port}`
      : `Daemon listen failed: ${err.message}`;
  log('error', message, { code, host: CONFIG.host, port: CONFIG.port });
  try { removePidFile(); } catch {}
  process.exit(code === 'EADDRINUSE' ? 98 : 1);
});

server.listen(CONFIG.port, CONFIG.host, () => {
  writePidFile();
  log('info', `Daemon listening on http://${CONFIG.host}:${CONFIG.port}`);
  log('info', `WebSocket available at ws://${CONFIG.host}:${CONFIG.port}/ws`);
  log('info', `Log file: ${CONFIG.logFile}`);
  log('info', `PID: ${process.pid}`);
});

// Export for programmatic use
module.exports = { server, wss, CONFIG };
