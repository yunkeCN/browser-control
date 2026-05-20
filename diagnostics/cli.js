#!/usr/bin/env node
'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const cli = path.resolve(__dirname, '..', 'daemon', 'cli.js');
const args = process.argv.slice(2);
const cmd = args[0] || 'doctor';
const mapped = cmd === 'status' ? ['status', ...args.slice(1)] : cmd === 'diagnose' ? ['diagnose', ...args.slice(1)] : ['doctor', ...args.slice(1)];
const r = spawnSync(process.execPath, [cli, ...mapped], { stdio: 'inherit' });
process.exit(r.status || 0);
