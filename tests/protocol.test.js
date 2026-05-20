'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { protocolModule, artifactStoreModule } = require('./helpers/browser-control-paths');
const {
  COMMANDS,
  normalizeRequest,
  validateRequest,
  createResultEnvelope,
  mapNetworkCommand,
  protocolErrorFrom,
  ProtocolError
} = require('../skills/browser-control/scripts/protocol');
const { ArtifactStore, extractArtifacts } = require('../skills/browser-control/scripts/artifact-store');

test('protocol validates all supported command envelopes', () => {
  for (const command of Object.keys(COMMANDS)) {
    const args = {};
    for (const field of COMMANDS[command].required) {
      args[field] = field === 'files' ? ['fixture.txt'] : field === 'checked' ? true : `${field}-value`;
    }
    const req = validateRequest(normalizeRequest({ command, args, session: 's1' }));
    assert.equal(req.command, command);
    assert.equal(req.session, 's1');
  }
});

test('protocol keeps action strategy diagnostics args backward compatible', () => {
  const click = validateRequest(normalizeRequest({
    command: 'click',
    args: {
      selector: '@e1',
      strategy: 'dom_pointer',
      force: false,
      button: 'left',
      clickCount: 1,
      modifiers: ['Shift'],
      expectChange: true,
      observe: { includeNetwork: true }
    }
  }));
  assert.equal(click.args.strategy, 'dom_pointer');
  assert.equal(click.args.expectChange, true);
  assert.deepEqual(COMMANDS.click.strategies, ['auto', 'cdp_mouse', 'dom_pointer', 'element_click']);

  const fill = validateRequest(normalizeRequest({
    command: 'fill',
    args: { selector: '@e2', value: 'draft', strategy: 'native_setter', clear: true, commit: 'change', expectChange: false }
  }));
  assert.equal(fill.args.strategy, 'native_setter');
  assert.equal(fill.args.commit, 'change');

  const press = validateRequest(normalizeRequest({
    command: 'press',
    args: { key: 'Enter', strategy: 'dom_keyboard', modifiers: ['Control'], expectChange: true }
  }));
  assert.equal(press.args.strategy, 'dom_keyboard');
  assert.deepEqual(COMMANDS.press.strategies, ['auto', 'cdp_keyboard', 'dom_keyboard']);
});

test('protocol docs and TypeScript contracts expose action observe options and navigate result shape', () => {
  const root = path.resolve(__dirname, '..');
  const contracts = fs.readFileSync(path.join(root, 'contracts.ts'), 'utf8');
  const api = fs.readFileSync(path.join(root, 'skills', 'browser-control', 'references', 'api.md'), 'utf8');

  for (const option of ['strategy', 'force', 'button', 'clickCount', 'modifiers', 'expectChange', 'observe']) {
    assert.match(contracts, new RegExp(`click: \\{[^}]*${option}`, 's'));
  }
  for (const option of ['strategy', 'clear', 'commit', 'expectChange', 'observe']) {
    assert.match(contracts, new RegExp(`fill: \\{[^}]*${option}`, 's'));
  }
  for (const option of ['strategy', 'modifiers', 'expectChange', 'observe']) {
    assert.match(contracts, new RegExp(`press: \\{[^}]*${option}`, 's'));
  }
  assert.match(contracts, /export interface ObserveOptions/);
  assert.match(contracts, /export interface NavigateResult/);
  assert.match(contracts, /navigationComplete:\s*boolean/);
  assert.match(api, /Stable response fields:/);
  assert.doesNotMatch(contracts, /urlContains|titleContains/);
  assert.doesNotMatch(api, /urlContains|titleContains/);
  assert.match(api, /intentionally loose/);
});

test('protocol rejects invalid commands and missing required args with stable error codes', () => {
  assert.throws(() => validateRequest(normalizeRequest({ command: 'bogus' })), err => err instanceof ProtocolError && err.code === 'UNKNOWN_COMMAND');
  assert.throws(() => validateRequest(normalizeRequest({ command: 'navigate', args: {} })), err => err instanceof ProtocolError && err.code === 'VALIDATION_ERROR');
});

test('fill validation points agents from text to value', () => {
  assert.throws(
    () => validateRequest(normalizeRequest({ command: 'fill', args: { selector: '@e1', text: 'hello' } })),
    err => err instanceof ProtocolError &&
      err.code === 'VALIDATION_ERROR' &&
      err.details?.field === 'value' &&
      err.details?.receivedAlias === 'text' &&
      /args\.value/.test(err.details?.hint || '')
  );
});

test('wait_for accepts text args as documented', () => {
  const req = validateRequest(normalizeRequest({ command: 'wait_for', args: { text: 'Ready', timeoutMs: 1000 } }));
  assert.equal(req.command, 'wait_for');
  assert.equal(req.args.text, 'Ready');
  assert.equal(req.args.timeoutMs, 1000);
});

test('backend errors include recoverable next steps for common agent failures', () => {
  const notFound = protocolErrorFrom(new Error('Element not found: @e99'));
  assert.equal(notFound.code, 'NOT_FOUND');
  assert.equal(notFound.retryable, true);
  assert.ok(notFound.details?.nextSteps?.length);

  const noTab = protocolErrorFrom(new Error('No active tab in session'));
  assert.equal(noTab.code, 'BACKEND_UNAVAILABLE');
  assert.equal(noTab.retryable, true);
  assert.match(noTab.details.nextSteps[0], /navigate|find_tab/);
});

test('result envelope contains stable agent-facing metadata', () => {
  const req = validateRequest(normalizeRequest({ action: 'saveAsPdf', session: 's2' }));
  const envelope = createResultEnvelope(req, {
    ok: true,
    startedAt: '2026-05-19T00:00:00.000Z',
    endedAt: '2026-05-19T00:00:01.000Z',
    data: { artifact: { path: '/tmp/page.pdf' } },
    artifacts: [{ kind: 'pdf', path: '/tmp/page.pdf' }],
    diagnostics: { extensionConnected: true }
  });
  assert.equal(envelope.command, 'save_as_pdf');
  assert.equal(envelope.backend, 'extension');
  assert.equal(envelope.durationMs, 1000);
  assert.equal(envelope.artifacts[0].kind, 'pdf');
  assert.equal(envelope.error, null);
});

test('network aliases map to extension network command shape', () => {
  assert.deepEqual(mapNetworkCommand('network_start', { filter: '/api' }), { command: 'network', args: { filter: '/api', cmd: 'start' } });
  assert.deepEqual(mapNetworkCommand('network_stop', {}), { command: 'network', args: { cmd: 'stop' } });
});

test('artifact store persists raw outputs and returns metadata without base64 payload', () => {
  const store = new ArtifactStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ab-artifacts-')));
  const encoded = Buffer.from('pdf-body').toString('base64');
  const { data, artifacts } = extractArtifacts('save_as_pdf', { format: 'pdf', data: encoded, fileName: 'fixture.pdf' }, store);
  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].mimeType, 'application/pdf');
  assert.ok(fs.existsSync(artifacts[0].path));
  assert.equal(data.data, undefined);
});
