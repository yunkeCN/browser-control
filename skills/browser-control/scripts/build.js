#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..', '..', '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}
function copyDir(src, dest, filter = () => true) {
  if (!exists(src)) return false;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (!filter(from, entry)) continue;
    if (entry.isDirectory()) copyDir(from, to, filter);
    else fs.copyFileSync(from, to);
  }
  return true;
}
const copied = {
  extension: copyDir(path.join(root, 'extension'), path.join(dist, 'extension'), (p) => !p.includes(`${path.sep}dist${path.sep}`)),
  skill: copyDir(path.join(root, 'skills', 'browser-control'), path.join(dist, 'skills', 'browser-control'), (p) => !p.includes('node_modules')),
  docs: copyDir(path.join(root, 'docs'), path.join(dist, 'docs')),
  bin: copyDir(path.join(root, 'bin'), path.join(dist, 'bin'))
};
fs.copyFileSync(path.join(root, 'package.json'), path.join(dist, 'package.json'));
const required = [
  path.join(dist, 'extension', 'manifest.json'),
  path.join(dist, 'skills', 'browser-control', 'SKILL.md'),
  path.join(dist, 'bin', 'browser-control-install-skill.js')
];
const missing = required.filter((p) => !exists(p));
if (missing.length) {
  console.error(JSON.stringify({ ok: false, dist, copied, missing }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ ok: true, dist, copied, extension: required[0], skill: required[1], installer: required[2] }, null, 2));
