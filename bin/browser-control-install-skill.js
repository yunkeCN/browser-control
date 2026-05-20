#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const skillSource = path.join(root, 'skills', 'browser-control');
const extensionPath = path.join(root, 'extension');

function parseArgs(argv) {
  const opts = { client: 'codex', mode: 'copy', dryRun: false, json: false, force: false, target: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--client') opts.client = argv[++i];
    else if (arg === '--mode') opts.mode = argv[++i];
    else if (arg === '--target') opts.target = argv[++i];
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--force') opts.force = true;
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!['codex', 'claude', 'all'].includes(opts.client)) throw new Error('--client must be codex, claude, or all');
  if (!['copy', 'symlink'].includes(opts.mode)) throw new Error('--mode must be copy or symlink');
  return opts;
}
function usage() {
  console.log(`Browser Control skill installer\n\nUsage: browser-control-install-skill [--client codex|claude|all] [--target DIR] [--mode copy|symlink] [--force] [--dry-run] [--json]\n\nExamples:\n  browser-control-install-skill --client codex --dry-run --json\n  browser-control-install-skill --client codex --target /tmp/skills --mode copy --force`);
}
function defaultTarget(client) {
  if (client === 'codex') return path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'skills');
  if (client === 'claude') return path.join(os.homedir(), '.claude', 'skills');
  throw new Error(`No default target for ${client}`);
}
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}
function validate(targetSkill) {
  const required = ['SKILL.md', path.join('scripts', 'browser-control.js')];
  const missing = required.filter(rel => !fs.existsSync(path.join(targetSkill, rel)));
  const cli = path.join(targetSkill, 'scripts', 'browser-control.js');
  let executable = false;
  try { executable = Boolean(fs.statSync(cli).mode & 0o111); } catch {}
  return { ok: missing.length === 0 && executable, missing, executable };
}
function installOne(client, opts) {
  const targetBase = path.resolve(opts.target || defaultTarget(client));
  const targetSkill = path.join(targetBase, 'browser-control');
  const plan = { client, mode: opts.mode, source: skillSource, targetBase, targetSkill, extensionPath, dryRun: opts.dryRun, force: opts.force };
  if (opts.dryRun) return { ...plan, ok: true, planned: true };
  if (!fs.existsSync(skillSource)) throw new Error(`Missing skill source: ${skillSource}`);
  if (fs.existsSync(targetSkill)) {
    if (!opts.force) throw new Error(`Target exists: ${targetSkill}. Use --force to overwrite.`);
    fs.rmSync(targetSkill, { recursive: true, force: true });
  }
  fs.mkdirSync(targetBase, { recursive: true });
  if (opts.mode === 'symlink') fs.symlinkSync(skillSource, targetSkill, 'dir');
  else copyDir(skillSource, targetSkill);
  for (const rel of ['scripts/browser-control.js', 'scripts/health-check.sh', 'scripts/screenshot.sh', 'scripts/session-cleanup.sh']) {
    const file = path.join(targetSkill, rel);
    if (fs.existsSync(file)) fs.chmodSync(file, fs.statSync(file).mode | 0o755);
  }
  return { ...plan, ok: true, validation: validate(targetSkill) };
}
function output(data, json) {
  if (json) console.log(JSON.stringify(data, null, 2));
  else {
    const results = Array.isArray(data.results) ? data.results : [data];
    for (const r of results) console.log(`${r.client}: ${r.dryRun ? 'would install' : 'installed'} ${r.source} -> ${r.targetSkill}`);
    console.log(`Load the Chrome extension from: ${extensionPath}`);
  }
}
try {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { usage(); process.exit(0); }
  const clients = opts.client === 'all' ? ['codex', 'claude'] : [opts.client];
  const results = clients.map(client => installOne(client, opts));
  output({ ok: true, results, extensionPath }, opts.json);
} catch (err) {
  const payload = { ok: false, error: err.message, extensionPath };
  if (process.argv.includes('--json')) console.log(JSON.stringify(payload, null, 2)); else { console.error(err.message); usage(); }
  process.exit(1);
}
