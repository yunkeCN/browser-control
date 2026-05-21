#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outputs = [
  'extension/manifest.json',
  'extension/service-worker.js',
  'extension/content.js',
  'extension/popup.html',
  'extension/popup.js',
  'extension/options.html',
  'extension/options.js',
  'extension/icons/icon16.png',
  'extension/icons/icon48.png',
  'extension/icons/icon128.png'
];

function read(relativePath) {
  const full = path.join(root, relativePath);
  return fs.existsSync(full) ? fs.readFileSync(full) : null;
}

const before = new Map(outputs.map(file => [file, read(file)]));
const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'build-extension.mjs')], {
  cwd: root,
  encoding: 'utf8'
});
if (result.status !== 0) {
  process.stderr.write(result.stderr || result.stdout);
  process.exit(result.status || 1);
}

const changed = [];
for (const file of outputs) {
  const prev = before.get(file);
  const next = read(file);
  if (!prev || !next || !Buffer.from(prev).equals(Buffer.from(next))) changed.push(file);
}

if (changed.length) {
  console.error(`extension build drift detected: ${changed.join(', ')}`);
  console.error('Run npm run build:extension and commit the generated extension/ output.');
  process.exit(1);
}

console.log('extension build drift check ok');
