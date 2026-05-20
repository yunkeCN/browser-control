'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const cli = path.join(__dirname, '..', 'skills', 'browser-control', 'scripts', 'browser-control.js');

test('cli exposes production commands in help, including doctor/diagnose/e2e', () => {
  const result = spawnSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /doctor/);
  assert.match(result.stdout, /diagnose/);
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
