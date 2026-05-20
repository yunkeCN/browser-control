'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const cli = path.join(__dirname, '..', 'skills', 'browser-control', 'scripts', 'browser-control.js');

function spawnCli(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
}

test('cli exposes production commands in help, including doctor/diagnose/e2e', () => {
  const result = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /doctor/);
  assert.match(result.stdout, /diagnose/);
  assert.match(result.stdout, /command <name>/);
  assert.match(result.stdout, /e2e/);
});

test('status --json returns stable shape when daemon is stopped or unreachable', () => {
  const result = spawnSync(process.execPath, [cli, 'status', '--json'], { encoding: 'utf8', env: { ...process.env, BROWSER_CONTROL_PORT: '11999' } });
  assert.equal(result.status, 0);
  const parsed = JSON.parse(result.stdout);
  assert.equal(typeof parsed.running, 'boolean');
  assert.equal(parsed.host, '127.0.0.1');
  assert.equal(parsed.port, 11999);
});

test('doctor --json returns daemon/chrome/extension sections', () => {
  const result = spawnSync(process.execPath, [cli, 'doctor', '--json'], { encoding: 'utf8', env: { ...process.env, BROWSER_CONTROL_PORT: '11998' } });
  assert.equal(result.status, 0);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.daemon);
  assert.ok(parsed.chrome);
  assert.ok(parsed.extension);
  assert.equal(typeof parsed.ok, 'boolean');
});

test('command helper posts a typed envelope to /command', async (t) => {
  let received = null;
  const server = http.createServer((req, res) => {
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/command');
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      received = JSON.parse(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, id: received.id, command: received.command, session: received.session, args: received.args }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;

  const result = await spawnCli([
    'command',
    'snapshot',
    '--session',
    'cli-test',
    '--args',
    '{}',
    '--id',
    'test-id'
  ], { BROWSER_CONTROL_PORT: String(port) });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(received.id, 'test-id');
  assert.equal(received.version, '2026-05-19');
  assert.equal(received.command, 'snapshot');
  assert.equal(received.session, 'cli-test');
  assert.deepEqual(received.args, {});
  assert.equal(received.timeoutMs, 30000);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.command, 'snapshot');
});

test('command helper rejects invalid JSON args', () => {
  const result = spawnSync(process.execPath, [cli, 'command', 'snapshot', '--args', '{bad'], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--args must be valid JSON/);
});
