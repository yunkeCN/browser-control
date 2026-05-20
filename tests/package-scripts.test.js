'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('root package exposes required verification scripts', () => {
  const pkg = require(path.join(root, 'package.json'));
  for (const script of ['typecheck', 'test', 'build', 'lint', 'e2e:fixture', 'e2e:live']) {
    assert.equal(typeof pkg.scripts[script], 'string', `${script} script is required`);
  }
  assert.equal(pkg.bin['browser-control-install-skill'], './bin/browser-control-install-skill.js');
  assert.equal(pkg.bin['browser-control'], './skills/browser-control/scripts/browser-control.js');
});

test('fixture E2E script exists and is runnable without Chrome extension', () => {
  const result = spawnSync(process.execPath, [path.join(root, 'tests', 'fixture-e2e.test.js')], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /fixture e2e ok/);
});


test('root package points public browser-control bin and tests at the skill layout', () => {
  const pkg = require(path.join(root, 'package.json'));
  assert.equal(pkg.bin['browser-control'], './skills/browser-control/scripts/browser-control.js');
  assert.doesNotMatch(pkg.scripts.test, /daemon\/tests|daemon\\tests/);
});

test('skill-local script package points at browser-control.js', () => {
  const pkg = require(path.join(root, 'skills', 'browser-control', 'scripts', 'package.json'));
  assert.equal(pkg.bin['browser-control'], './browser-control.js');
  assert.equal(pkg.scripts.cli, 'node browser-control.js');
  assert.doesNotMatch(JSON.stringify(pkg), /cli\\.js/);
});

test('screenshot helper is syntactically valid and handles artifact-backed responses', () => {
  const script = path.join(root, 'skills', 'browser-control', 'scripts', 'screenshot.sh');
  const syntax = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr || syntax.stdout);

  const source = fs.readFileSync(script, 'utf8');
  assert.match(source, /command: \$command/);
  assert.match(source, /data\.artifact\.path/);
  assert.match(source, /artifacts\[0\]\.path/);
  assert.match(source, /cp "\$ARTIFACT_PATH" "\$OUTPUT_PATH"/);
});

test('build script emits sanitized extension build metadata', () => {
  const source = fs.readFileSync(path.join(root, 'skills', 'browser-control', 'scripts', 'build.js'), 'utf8');
  assert.match(source, /browser-control-build\.json/);
  assert.match(source, /sourceCommit/);
  assert.match(source, /sourceDirty/);
  assert.doesNotMatch(source, /process\.cwd\(\).*browser-control-build/);
});
