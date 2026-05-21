#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const SKILL_NAME = 'browser-control';

function usage() {
  return `Usage: browser-control-install-skill --client codex|claude|all [options]\n\nOptions:\n  --client <name>       Client to install for: codex, claude, or all.\n  --target <dir>        Install parent directory. The skill is placed at <dir>/browser-control.\n  --mode <mode>         copy or symlink (default: copy).\n  --force               Overwrite an existing target.\n  --dry-run             Print the planned operation without changing files.\n  --json                Emit JSON output.\n  --source <dir>        Override source skill directory (primarily for tests).\n  -h, --help            Show this help.\n`;
}

function parseArgs(argv) {
  const args = {
    client: undefined,
    mode: 'copy',
    target: undefined,
    force: false,
    dryRun: false,
    json: false,
    source: path.join(root, 'skills', SKILL_NAME),
    help: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const readValue = (name) => {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
      i += 1;
      return value;
    };
    if (arg === '--client') args.client = readValue(arg);
    else if (arg === '--target') args.target = readValue(arg);
    else if (arg === '--mode') args.mode = readValue(arg);
    else if (arg === '--source') args.source = path.resolve(readValue(arg));
    else if (arg === '--force') args.force = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '-h' || arg === '--help') args.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!args.help) {
    if (!args.client) throw new Error('--client is required');
    if (!['codex', 'claude', 'all'].includes(args.client)) throw new Error('--client must be codex, claude, or all');
    if (!['copy', 'symlink'].includes(args.mode)) throw new Error('--mode must be copy or symlink');
  }
  return args;
}

function defaultParentForClient(client) {
  if (client === 'codex') return path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'skills');
  if (client === 'claude') return path.join(os.homedir(), '.claude', 'skills');
  throw new Error(`Unsupported client: ${client}`);
}

function resolvePlans(args) {
  const clients = args.client === 'all' ? ['codex', 'claude'] : [args.client];
  return clients.map((client) => {
    const parent = path.resolve(args.target || defaultParentForClient(client));
    return {
      client,
      mode: args.mode,
      source: args.source,
      parent,
      target: path.join(parent, SKILL_NAME),
      extensionPath: path.join(parent, SKILL_NAME, 'extension')
    };
  });
}

function pathExists(p) {
  try { fs.lstatSync(p); return true; } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function validateSource(source) {
  const required = [
    path.join(source, 'SKILL.md'),
    path.join(source, 'scripts', 'browser-control.js'),
    path.join(source, 'references', 'api.md'),
    path.join(source, 'references', 'troubleshooting.md'),
    path.join(source, 'references', 'recipes.md'),
    path.join(source, 'references', 'decision-guide.md'),
    path.join(source, 'extension', 'manifest.json'),
    path.join(source, 'scripts', 'vendor', 'ws', 'index.js')
  ];
  const missing = required.filter((p) => !pathExists(p));
  return { ok: missing.length === 0, missing };
}

function rmIfForce(target, force) {
  if (!pathExists(target)) return;
  if (!force) {
    const error = new Error(`Target already exists: ${target}. Use --force to overwrite.`);
    error.code = 'TARGET_EXISTS';
    throw error;
  }
  fs.rmSync(target, { recursive: true, force: true });
}

function copyDir(src, dest) {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) {
    fs.symlinkSync(fs.readlinkSync(src), dest);
    return;
  }
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) copyDir(path.join(src, entry), path.join(dest, entry));
    return;
  }
  fs.copyFileSync(src, dest);
  fs.chmodSync(dest, st.mode & 0o777);
}

function installPlan(plan, args) {
  const sourceValidation = validateSource(plan.source);
  const targetExists = pathExists(plan.target);
  const result = {
    ...plan,
    dryRun: args.dryRun,
    force: args.force,
    sourceValid: sourceValidation.ok,
    missingSourceFiles: sourceValidation.missing,
    targetExists,
    installed: false,
    validation: null
  };
  if (args.dryRun) return result;
  if (!sourceValidation.ok) {
    const error = new Error(`Source skill is incomplete: ${sourceValidation.missing.join(', ')}`);
    error.code = 'SOURCE_INCOMPLETE';
    throw error;
  }
  rmIfForce(plan.target, args.force);
  fs.mkdirSync(plan.parent, { recursive: true });
  if (plan.mode === 'symlink') fs.symlinkSync(plan.source, plan.target, 'dir');
  else copyDir(plan.source, plan.target);
  const cliPath = path.join(plan.target, 'scripts', 'browser-control.js');
  if (pathExists(cliPath) && !fs.lstatSync(cliPath).isSymbolicLink()) fs.chmodSync(cliPath, fs.statSync(cliPath).mode | 0o755);
  result.installed = true;
  result.validation = validateInstall(plan.target);
  if (!result.validation.ok) {
    const error = new Error(`Installed skill failed validation: ${result.validation.missing.join(', ')}`);
    error.code = 'INSTALL_VALIDATION_FAILED';
    error.result = result;
    throw error;
  }
  return result;
}

function validateInstall(target) {
  const required = [
    path.join(target, 'SKILL.md'),
    path.join(target, 'scripts', 'browser-control.js'),
    path.join(target, 'references', 'api.md'),
    path.join(target, 'references', 'troubleshooting.md'),
    path.join(target, 'references', 'recipes.md'),
    path.join(target, 'references', 'decision-guide.md'),
    path.join(target, 'extension', 'manifest.json'),
    path.join(target, 'scripts', 'vendor', 'ws', 'index.js')
  ];
  const missing = required.filter((p) => !pathExists(p));
  const executable = missing.length === 0 && (fs.statSync(path.join(target, 'scripts', 'browser-control.js')).mode & 0o111) !== 0;
  return { ok: missing.length === 0 && executable, missing, executable };
}

function printHuman(results) {
  for (const result of results) {
    const action = result.dryRun ? 'Would install' : (result.installed ? 'Installed' : 'Planned');
    console.log(`${action} ${SKILL_NAME} for ${result.client}: ${result.source} -> ${result.target} (${result.mode})`);
    if (!result.sourceValid) console.log(`Source incomplete: ${result.missingSourceFiles.join(', ')}`);
    console.log(`Chrome extension path: ${result.extensionPath}`);
  }
}

function main() {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      process.stdout.write(usage());
      return;
    }
    const plans = resolvePlans(args);
    const results = plans.map((plan) => installPlan(plan, args));
    if (args.json) console.log(JSON.stringify({ ok: true, results }, null, 2));
    else printHuman(results);
  } catch (error) {
    const payload = { ok: false, code: error.code || 'ERROR', message: error.message };
    if (error.result) payload.result = error.result;
    if (process.argv.includes('--json')) console.error(JSON.stringify(payload, null, 2));
    else console.error(`browser-control-install-skill: ${error.message}\n\n${usage()}`);
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = { parseArgs, resolvePlans, validateSource, validateInstall };
