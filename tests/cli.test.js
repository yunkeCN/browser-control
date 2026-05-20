'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { cliScript } = require('./helpers/browser-control-paths');

test('skill CLI exposes production commands in help, including doctor/diagnose/e2e', () => {
  const result = spawnSync(process.execPath, [cliScript, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /doctor/);
  assert.match(result.stdout, /diagnose/);
  assert.match(result.stdout, /e2e/);
});

test('skill CLI status --json returns stable shape when daemon is stopped or unreachable', () => {
  const result = spawnSync(process.execPath, [cliScript, 'status', '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout);
  assert.equal(typeof parsed.running, 'boolean');
  assert.equal(parsed.host, '127.0.0.1');
  assert.equal(parsed.port, 10087);
});

test('skill CLI doctor --json returns daemon/chrome/extension sections', () => {
  const result = spawnSync(process.execPath, [cliScript, 'doctor', '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.daemon);
  assert.ok(parsed.chrome);
  assert.ok(parsed.extension);
  assert.equal(typeof parsed.ok, 'boolean');
});
