'use strict';

const PROTOCOL_VERSION = '2026-05-19';

const COMMANDS = {
  navigate: { required: ['url'] },
  find_tab: { required: [] },
  snapshot: { required: [] },
  click: { required: ['selector'] },
  fill: { required: ['selector', 'value'] },
  press: { required: ['key'] },
  select_option: { required: ['selector', 'value'] },
  set_checked: { required: ['selector', 'checked'] },
  wait_for: { required: [] },
  evaluate: { required: ['code'] },
  screenshot: { required: [] },
  save_as_pdf: { required: [] },
  network: { required: ['cmd'] },
  network_start: { required: [] },
  network_list: { required: [] },
  network_detail: { required: ['requestId'] },
  network_stop: { required: [] },
  upload: { required: ['selector', 'files'] },
  download: { required: ['url'] },
  list_tabs: { required: [] },
  close_tab: { required: [] },
  close_session: { required: [] }
};

const LEGACY_ACTION_ALIASES = {
  saveAsPdf: 'save_as_pdf',
  selectOption: 'select_option',
  setChecked: 'set_checked',
  waitFor: 'wait_for',
  findTab: 'find_tab',
  networkStart: 'network_start',
  networkList: 'network_list',
  networkDetail: 'network_detail',
  networkStop: 'network_stop'
};

class ProtocolError extends Error {
  constructor(code, message, details = undefined, retryable = false) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

function normalizeCommand(command) {
  return LEGACY_ACTION_ALIASES[command] || command;
}

function normalizeRequest(body = {}) {
  const command = normalizeCommand(body.command || body.action);
  const args = body.args && typeof body.args === 'object' ? body.args : {};
  return {
    id: body.id || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    version: body.version || PROTOCOL_VERSION,
    session: body.session || 'default',
    command,
    action: command,
    args,
    timeoutMs: Number.isFinite(body.timeoutMs) ? body.timeoutMs : 30000
  };
}

function validateRequest(request) {
  if (!request.command) {
    throw new ProtocolError('VALIDATION_ERROR', 'command/action is required', { field: 'command' });
  }
  const spec = COMMANDS[request.command];
  if (!spec) {
    throw new ProtocolError('UNKNOWN_COMMAND', `Unknown command: ${request.command}`, {
      command: request.command,
      validCommands: Object.keys(COMMANDS)
    });
  }
  for (const field of spec.required) {
    if (request.args[field] === undefined || request.args[field] === null || request.args[field] === '') {
      throw new ProtocolError('VALIDATION_ERROR', `${field} is required for command '${request.command}'`, { field, command: request.command });
    }
  }
  if (request.command === 'set_checked' && typeof request.args.checked !== 'boolean') {
    throw new ProtocolError('VALIDATION_ERROR', 'checked must be a boolean for command \'set_checked\'', { field: 'checked' });
  }
  if (request.command === 'upload' && !Array.isArray(request.args.files)) {
    throw new ProtocolError('VALIDATION_ERROR', 'files must be an array for command \'upload\'', { field: 'files' });
  }
  return request;
}

function protocolErrorFrom(err, fallbackCode = 'BACKEND_ERROR') {
  if (err instanceof ProtocolError) return err;
  const message = err?.message || String(err);
  const retryable = /timeout|disconnected|not connected|temporarily/i.test(message);
  const code = /timeout/i.test(message) ? 'TIMEOUT' : retryable ? 'BACKEND_UNAVAILABLE' : fallbackCode;
  return new ProtocolError(code, message, undefined, retryable);
}

function createResultEnvelope(request, { ok, backend = 'extension', tab = null, data = null, artifacts = [], error = null, diagnostics = null, startedAt, endedAt = new Date().toISOString() }) {
  const started = startedAt || endedAt;
  return {
    id: request.id,
    ok,
    command: request.command,
    backend,
    session: request.session,
    tab,
    startedAt: started,
    endedAt,
    durationMs: Math.max(0, new Date(endedAt).getTime() - new Date(started).getTime()),
    data,
    artifacts,
    error,
    diagnostics
  };
}

function mapNetworkCommand(command, args) {
  switch (command) {
    case 'network_start': return { command: 'network', args: { ...args, cmd: 'start' } };
    case 'network_list': return { command: 'network', args: { ...args, cmd: 'list' } };
    case 'network_detail': return { command: 'network', args: { ...args, cmd: 'detail' } };
    case 'network_stop': return { command: 'network', args: { ...args, cmd: 'stop' } };
    default: return { command, args };
  }
}

module.exports = {
  PROTOCOL_VERSION,
  COMMANDS,
  ProtocolError,
  normalizeCommand,
  normalizeRequest,
  validateRequest,
  protocolErrorFrom,
  createResultEnvelope,
  mapNetworkCommand
};
