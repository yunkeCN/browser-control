#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
function copyDir(src, dest, filter = () => true) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (!filter(from, entry)) continue;
    if (entry.isDirectory()) copyDir(from, to, filter);
    else fs.copyFileSync(from, to);
  }
}
copyDir(path.join(root, 'daemon'), path.join(dist, 'daemon'), (p) => !p.includes('node_modules'));
copyDir(path.join(root, 'extension'), path.join(dist, 'extension'), (p) => !p.includes(`${path.sep}dist${path.sep}`));
copyDir(path.join(root, 'docs'), path.join(dist, 'docs'));
fs.copyFileSync(path.join(root, 'package.json'), path.join(dist, 'package.json'));
console.log(JSON.stringify({ ok: true, dist, daemon: path.join(dist, 'daemon', 'daemon.js'), extension: path.join(dist, 'extension', 'manifest.json') }, null, 2));
