'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const installer = path.join(root, 'bin', 'browser-control-install-skill.js');

test('installer dry-run reports planned codex install as JSON', () => {
  const result = spawnSync(process.execPath, [installer, '--client', 'codex', '--dry-run', '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.results[0].planned, true);
  assert.match(parsed.results[0].targetSkill, /browser-control$/);
});

test('installer copies skill and refuses overwrite without force', () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-control-install-'));
  const first = spawnSync(process.execPath, [installer, '--client', 'codex', '--target', target, '--mode', 'copy', '--json'], { encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr || first.stdout);
  assert.ok(fs.existsSync(path.join(target, 'browser-control', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(target, 'browser-control', 'scripts', 'browser-control.js')));
  const second = spawnSync(process.execPath, [installer, '--client', 'codex', '--target', target, '--mode', 'copy', '--json'], { encoding: 'utf8' });
  assert.notEqual(second.status, 0);
  assert.match(second.stdout, /Target exists/);
});
