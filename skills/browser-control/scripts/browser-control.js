#!/usr/bin/env node
// Browser Control Daemon — Lifecycle and diagnostics CLI

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const LOG_DIR = path.join(os.homedir(), '.browser-control');
const PID_FILE = path.join(LOG_DIR, 'daemon.pid');
const LOG_FILE = path.join(LOG_DIR, 'daemon.log');
const LOCK_FILE = path.join(LOG_DIR, 'daemon.lock');
const DAEMON_SCRIPT = path.join(__dirname, 'daemon.js');
const HOST = process.env.BROWSER_CONTROL_HOST || '127.0.0.1';
const PORT = Number(process.env.BROWSER_CONTROL_PORT || 10087);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const EXTENSION_SOURCE_DIR = path.join(REPO_ROOT, 'extension');
const EXTENSION_DIR = path.join(REPO_ROOT, 'dist', 'extension');

function wantsJson(args) { return args.includes('--json'); }
function printJson(data) { console.log(JSON.stringify(data, null, 2)); }

function readPid() {
  try { const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10); if (Number.isInteger(pid) && pid > 0) return pid; } catch {}
  return null;
}
function isProcessRunning(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
function httpRequest(urlPath, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://${HOST}:${PORT}${urlPath}`, { timeout }, (res) => {
      let body = ''; res.on('data', c => body += c); res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(body) }); }
        catch { resolve({ status: res.statusCode, data: body }); }
      });
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}
async function statusData() {
  const pid = readPid();
  const pidRunning = pid ? isProcessRunning(pid) : false;
  try {
    const response = await httpRequest('/status');
    return { ok: response.status === 200, reachable: true, host: HOST, port: PORT, pidFile: pid, pidRunning, ...response.data };
  } catch (err) {
    return { ok: false, reachable: false, host: HOST, port: PORT, pidFile: pid, pidRunning, error: err.message, running: pidRunning };
  }
}
function isBrowserControlResponse(data) {
  return Boolean(data && data.running === true && data.port && (data.version || Array.isArray(data.sessions) || data.artifactDir));
}
async function probeDaemon(timeout = 1000) {
  try {
    const status = await httpRequest('/status', timeout);
    if (status.status === 200 && isBrowserControlResponse(status.data)) return { reachable: true, browserControl: true, data: status.data };
    return { reachable: true, browserControl: false, data: status.data, status: status.status };
  } catch (statusError) {
    try {
      const health = await httpRequest('/health', timeout);
      if (health.status === 200 && isBrowserControlResponse(health.data)) return { reachable: true, browserControl: true, data: health.data };
      return { reachable: true, browserControl: false, data: health.data, status: health.status };
    } catch {
      return { reachable: false, browserControl: false, error: statusError.message };
    }
  }
}
function readLock() {
  try { return JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')); } catch { return null; }
}
function acquireStartLock() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  try {
    const fd = fs.openSync(LOCK_FILE, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
    return fd;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const lock = readLock();
    const ageMs = lock?.createdAt ? Date.now() - Date.parse(lock.createdAt) : Infinity;
    if (!lock?.pid || (!isProcessRunning(lock.pid) && ageMs > 30000) || ageMs > 120000) {
      try { fs.unlinkSync(LOCK_FILE); } catch {}
      return acquireStartLock();
    }
    return null;
  }
}
function releaseStartLock(fd) {
  if (fd !== null && fd !== undefined) { try { fs.closeSync(fd); } catch {} }
  try { fs.unlinkSync(LOCK_FILE); } catch {}
}
function startResultFromProbe(probe, extra = {}) {
  const data = probe.data || {};
  return { ok: true, alreadyRunning: true, pid: data.pid || readPid() || undefined, port: data.port || PORT, ...extra };
}
async function startDaemon(json = false) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const initialProbe = await probeDaemon(800);
  if (initialProbe.reachable) {
    if (initialProbe.browserControl) {
      const result = startResultFromProbe(initialProbe);
      if (json) printJson(result); else console.log(`Daemon is already running on ${HOST}:${PORT}${result.pid ? ` (PID: ${result.pid})` : ''}`);
      return true;
    }
    const result = { ok: false, code: 'PORT_IN_USE_BY_OTHER', port: PORT, message: `Port ${PORT} is reachable but is not Browser Control` };
    if (json) printJson(result); else console.error(result.message);
    return false;
  }

  const pid = readPid();
  if (pid && !isProcessRunning(pid)) { try { fs.unlinkSync(PID_FILE); } catch {} }

  const lockFd = acquireStartLock();
  if (lockFd === null) {
    for (let attempts = 0; attempts < 30; attempts++) {
      const probe = await probeDaemon(1000);
      if (probe.reachable && probe.browserControl) {
        const result = startResultFromProbe(probe, { startedByAnotherProcess: true });
        if (json) printJson(result); else console.log(`Daemon was started by another process on ${HOST}:${PORT}`);
        return true;
      }
      await new Promise(r => setTimeout(r, 500));
    }
    const result = { ok: false, code: 'START_LOCK_TIMEOUT', port: PORT, message: 'Another start command held the daemon lock but no daemon became healthy' };
    if (json) printJson(result); else console.error(result.message);
    return false;
  }

  try {
    const afterLockProbe = await probeDaemon(800);
    if (afterLockProbe.reachable) {
      if (afterLockProbe.browserControl) {
        const result = startResultFromProbe(afterLockProbe);
        if (json) printJson(result); else console.log(`Daemon is already running on ${HOST}:${PORT}`);
        return true;
      }
      const result = { ok: false, code: 'PORT_IN_USE_BY_OTHER', port: PORT, message: `Port ${PORT} is reachable but is not Browser Control` };
      if (json) printJson(result); else console.error(result.message);
      return false;
    }
    if (!json) console.log('Starting Browser Control Daemon...');
    const daemon = spawn(process.execPath, [DAEMON_SCRIPT], { detached: true, stdio: ['ignore', 'ignore', 'ignore'], env: { ...process.env } });
    daemon.unref();
    for (let attempts = 0; attempts < 30; attempts++) {
      const probe = await probeDaemon(1000);
      if (probe.reachable && probe.browserControl) {
        const result = { ok: true, started: true, pid: readPid() || probe.data.pid || daemon.pid, port: probe.data.port || PORT };
        if (json) printJson(result);
        return true;
      }
      if (probe.reachable && !probe.browserControl) {
        const result = { ok: false, code: 'PORT_IN_USE_BY_OTHER', port: PORT, message: `Port ${PORT} became occupied by another service` };
        if (json) printJson(result); else console.error(result.message);
        return false;
      }
      await new Promise(r => setTimeout(r, 500));
    }
    const result = { ok: false, code: 'START_TIMEOUT', port: PORT, message: 'Daemon failed to start within 15 seconds' };
    if (json) printJson(result); else console.error(result.message);
    return false;
  } finally {
    releaseStartLock(lockFd);
  }
}
async function stopDaemon(json = false) {
  const pid = readPid();
  if (!pid) { const data = await statusData(); if (json) printJson({ ok: !data.reachable, message: data.reachable ? 'running without pid file' : 'not running' }); else console.log(data.reachable ? 'Daemon is running but no PID file found.' : 'Daemon is not running.'); return !data.reachable; }
  if (!isProcessRunning(pid)) { try { fs.unlinkSync(PID_FILE); } catch {}; if (json) printJson({ ok: true, stalePid: pid }); else console.log(`Daemon is not running (stale PID: ${pid})`); return true; }
  if (!json) console.log(`Stopping daemon (PID: ${pid})...`);
  try { process.kill(pid, 'SIGTERM'); } catch (err) { if (json) printJson({ ok: false, error: err.message }); else console.error(`Failed to stop daemon: ${err.message}`); return false; }
  for (let i = 0; i < 20; i++) { if (!isProcessRunning(pid)) { try { fs.unlinkSync(PID_FILE); } catch {}; if (json) printJson({ ok: true, stopped: pid }); else console.log('Daemon stopped.'); return true; } await new Promise(r => setTimeout(r, 500)); }
  try { process.kill(pid, 'SIGKILL'); } catch {}; try { fs.unlinkSync(PID_FILE); } catch {}; if (json) printJson({ ok: true, killed: pid }); else console.error('Daemon did not stop gracefully. Sent SIGKILL.'); return true;
}
async function showStatus(json = false) {
  const data = await statusData();
  if (json) return printJson(data);
  if (!data.reachable) {
    console.log(data.pidRunning ? `Daemon process ${data.pidFile} is running but HTTP is not reachable.` : 'Daemon is not running.');
    return;
  }
  console.log('Browser Control Daemon Status');
  console.log('============================');
  console.log(`Version:         ${data.version}`);
  console.log(`Running:         ${data.running ? 'yes' : 'no'}`);
  console.log(`Port:            ${data.port}`);
  console.log(`PID:             ${data.pid}`);
  console.log(`Uptime:          ${Math.floor(data.uptime_seconds || 0)}s`);
  console.log(`Extension:       ${data.extension_connected ? 'connected' : 'disconnected'}`);
  console.log(`Active Sessions: ${data.sessions?.length || 0}`);
  console.log(`Artifact dir:    ${data.artifactDir || 'n/a'}`);
  console.log(`Log file:        ${data.logFile || LOG_FILE}`);
}

function showE2eHelp() {
  console.log('Browser Control E2E');
  console.log('=================');
  console.log('Automated fixture smoke: npm run e2e:fixture');
  console.log('Live Chrome extension E2E: npm run e2e:live');
  console.log('Precondition for live E2E: load extension/ in chrome://extensions, then ensure daemon status shows connected.');
}

async function showLogs(lines = 100, follow = false) {
  if (!fs.existsSync(LOG_FILE)) { console.log('No log file found.'); return; }
  if (follow) { const tail = spawn('tail', ['-n', String(lines), '-f', LOG_FILE], { stdio: 'inherit' }); return new Promise(() => tail); }
  const logLines = fs.readFileSync(LOG_FILE, 'utf8').trim().split('\n').filter(Boolean).slice(-lines);
  for (const line of logLines) { try { const e = JSON.parse(line); console.log(`${(e.timestamp || '?').replace('T',' ').slice(0,19)} [${(e.level || '?').padEnd(5)}] ${e.message}`); } catch { console.log(line); } }
}
function findChrome() {
  const platform = process.platform;
  const candidates = platform === 'darwin'
    ? ['/Applications/Google Chrome.app', path.join(os.homedir(), 'Applications/Google Chrome.app')]
    : platform === 'win32'
      ? [path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe'), path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google/Chrome/Application/chrome.exe')]
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/snap/bin/chromium'];
  return candidates.find(fs.existsSync) || null;
}
async function diagnose(kind, json = false) {
  const daemon = await statusData();
  const chromePath = findChrome();
  const extensionSource = fs.existsSync(path.join(EXTENSION_SOURCE_DIR, 'manifest.json')) ? EXTENSION_SOURCE_DIR : null;
  const data = { ok: Boolean(daemon.reachable && daemon.extension_connected), platform: process.platform, daemon, chrome: { installed: !!chromePath, path: chromePath }, extension: { sourcePath: extensionSource, builtPath: fs.existsSync(EXTENSION_DIR) ? EXTENSION_DIR : null, connected: !!daemon.extension_connected }, nextSteps: [] };
  if (!daemon.reachable) data.nextSteps.push('Run: browser-control start');
  if (!chromePath) data.nextSteps.push('Install Google Chrome or Chromium');
  if (!daemon.extension_connected) data.nextSteps.push(`Load extension from ${data.extension.builtPath || extensionSource || '<repo>/extension'} in chrome://extensions`);
  if (kind && kind !== 'all') {
    const subset = kind === 'daemon' ? { daemon: data.daemon } : kind === 'chrome' ? { chrome: data.chrome } : kind === 'extension' ? { extension: data.extension, nextSteps: data.nextSteps } : data;
    if (json) return printJson(subset);
    console.log(JSON.stringify(subset, null, 2)); return;
  }
  if (json) return printJson(data);
  console.log(JSON.stringify(data, null, 2));
}
function usage() {
  console.log(`Browser Control CLI\n\nUsage: browser-control <command> [options]\n\nCommands:\n  status [--json]           Show daemon status\n  doctor [--json]           Run cross-platform daemon/chrome/extension diagnostics\n  diagnose <target> [--json] Diagnose daemon, chrome, or extension\n  start [--json]            Start the daemon\n  stop [--json]             Stop the daemon\n  restart                   Restart the daemon\n  logs [-n N] [-f]          Show recent logs\n  e2e --help                Show live E2E handoff instructions\n\nDaemon URL: http://${HOST}:${PORT}\nWebSocket:  ws://${HOST}:${PORT}/ws\nLog dir:    ${LOG_DIR}`);
}
async function main() {
  const args = process.argv.slice(2); if (args.length === 0 || args.includes('-h') || args.includes('--help') && args[0] !== 'e2e') { usage(); return; }
  const command = args[0].toLowerCase(); const json = wantsJson(args);
  switch (command) {
    case 'status': return showStatus(json);
    case 'doctor': return diagnose('all', json);
    case 'diagnose': return diagnose((args[1] || 'all').toLowerCase(), json);
    case 'start': process.exit(await startDaemon(json) ? 0 : 1); break;
    case 'stop': process.exit(await stopDaemon(json) ? 0 : 1); break;
    case 'restart': await stopDaemon(false); await new Promise(r => setTimeout(r, 1000)); process.exit(await startDaemon(false) ? 0 : 1); break;
    case 'logs': { let n = 100, follow = false; for (let i=1;i<args.length;i++){ if(args[i]==='-n') n=parseInt(args[++i],10)||100; if(args[i]==='-f') follow=true; } return showLogs(n, follow); }
    case 'e2e': console.log(`Live E2E: build first, run browser-control start, load extension from ${fs.existsSync(EXTENSION_DIR) ? EXTENSION_DIR : EXTENSION_SOURCE_DIR} in chrome://extensions, then run npm run e2e:live.`); return;
    default: console.error(`Unknown command: ${command}`); usage(); process.exit(2);
  }
}
main().catch(err => { console.error(err.message); process.exit(1); });
