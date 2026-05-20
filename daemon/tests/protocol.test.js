'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  COMMANDS,
  normalizeRequest,
  validateRequest,
  createResultEnvelope,
  mapNetworkCommand,
  ProtocolError
} = require('../protocol');
const { ArtifactStore, extractArtifacts } = require('../artifact-store');

test('valid command envelopes cover supported production commands', () => {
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

test('invalid command names and missing args are rejected with stable codes', () => {
  assert.throws(
    () => validateRequest(normalizeRequest({ command: 'bogus' })),
    err => err instanceof ProtocolError && err.code === 'UNKNOWN_COMMAND'
  );
  assert.throws(
    () => validateRequest(normalizeRequest({ command: 'navigate', args: {} })),
    err => err instanceof ProtocolError && err.code === 'VALIDATION_ERROR' && err.details.field === 'url'
  );
  assert.throws(
    () => validateRequest(normalizeRequest({ command: 'set_checked', args: { selector: '#x', checked: 'yes' } })),
    err => err instanceof ProtocolError && err.code === 'VALIDATION_ERROR'
  );
});

test('legacy action aliases and network subcommands normalize', () => {
  const req = validateRequest(normalizeRequest({ action: 'saveAsPdf' }));
  assert.equal(req.command, 'save_as_pdf');
  assert.deepEqual(mapNetworkCommand('network_detail', { requestId: '123' }), {
    command: 'network',
    args: { requestId: '123', cmd: 'detail' }
  });
});

test('result envelope includes timing, backend, session, artifacts, errors, diagnostics', () => {
  const req = validateRequest(normalizeRequest({ command: 'snapshot', session: 'abc' }));
  const envelope = createResultEnvelope(req, {
    ok: true,
    startedAt: '2026-05-19T00:00:00.000Z',
    endedAt: '2026-05-19T00:00:00.125Z',
    data: { totalElements: 1 },
    artifacts: [],
    diagnostics: { extensionConnected: true }
  });
  assert.equal(envelope.id, req.id);
  assert.equal(envelope.ok, true);
  assert.equal(envelope.command, 'snapshot');
  assert.equal(envelope.backend, 'extension');
  assert.equal(envelope.session, 'abc');
  assert.equal(envelope.durationMs, 125);
  assert.deepEqual(envelope.error, null);
  assert.deepEqual(envelope.artifacts, []);
});

test('artifact store writes screenshot/PDF artifacts and strips raw base64 by default', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-control-artifacts-'));
  const store = new ArtifactStore(dir);
  const encoded = Buffer.from('hello artifact').toString('base64');
  const { data, artifacts } = extractArtifacts('screenshot', { format: 'png', data: encoded, dataLength: encoded.length }, store);
  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].mimeType, 'image/png');
  assert.ok(fs.existsSync(artifacts[0].path));
  assert.equal(data.data, undefined);
  assert.equal(data.artifact.path, artifacts[0].path);
});
