'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
<<<<<<< HEAD
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
=======
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
>>>>>>> 2b768e2 (omx(team): auto-checkpoint worker-3 [unknown])

const root = path.resolve(__dirname, '..');
const installer = path.join(root, 'bin', 'browser-control-install-skill.js');

<<<<<<< HEAD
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
=======
function makeSkillFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-control-skill-src-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: browser-control\ndescription: test\n---\n');
  fs.writeFileSync(path.join(dir, 'scripts', 'browser-control.js'), '#!/usr/bin/env node\nconsole.log("ok")\n');
  fs.chmodSync(path.join(dir, 'scripts', 'browser-control.js'), 0o755);
  return dir;
}

function run(args) {
  return spawnSync(process.execPath, [installer, ...args], { encoding: 'utf8' });
}

test('installer dry-run JSON reports codex target and extension path', () => {
  const result = run(['--client', 'codex', '--dry-run', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.results[0].client, 'codex');
  assert.match(payload.results[0].target, /browser-control$/);
  assert.match(payload.results[0].extensionPath, /extension$/);
});

test('installer copies skill into target/browser-control and refuses overwrite without force', (t) => {
  const source = makeSkillFixture(t);
  const targetParent = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-control-skill-target-'));
  t.after(() => fs.rmSync(targetParent, { recursive: true, force: true }));

  const first = run(['--client', 'codex', '--target', targetParent, '--source', source, '--mode', 'copy', '--json']);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(fs.existsSync(path.join(targetParent, 'browser-control', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(targetParent, 'browser-control', 'scripts', 'browser-control.js')), true);

  const second = run(['--client', 'codex', '--target', targetParent, '--source', source, '--mode', 'copy', '--json']);
  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /TARGET_EXISTS/);
});

test('installer force replaces existing skill and symlink mode creates a link', (t) => {
  const source = makeSkillFixture(t);
  const targetParent = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-control-skill-target-'));
  t.after(() => fs.rmSync(targetParent, { recursive: true, force: true }));

  const result = run(['--client', 'codex', '--target', targetParent, '--source', source, '--mode', 'symlink', '--force', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const link = path.join(targetParent, 'browser-control');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(path.resolve(fs.readlinkSync(link)), source);
>>>>>>> 2b768e2 (omx(team): auto-checkpoint worker-3 [unknown])
});
