'use strict';

const PROTOCOL_VERSION = '2026-05-19';
const RUNTIME_SCHEMA_VERSION = '2026-05-20';

const CLI_CAPABILITIES = [
  'commandEnvelope',
  'doctorRuntimeDiagnostics',
  'staleDaemonShapeDiagnostics',
  'actionObservationRequest',
  'navigateFinalMetadata'
];

const DAEMON_CAPABILITIES = [
  'healthStatusRuntimeMetadata',
  'extensionHelloStorage',
  'actionObservation',
  'observe_start',
  'observe_diff',
  'artifactStore',
  'navigateFinalMetadataPassthrough'
];

const EXTENSION_CAPABILITY_HINTS = [
  'navigateFinalMetadata',
  'observe_capture',
  'observe_start',
  'observe_diff',
  'network',
  'cdpMouse',
  'cdpKeyboard',
  'domPointer'
];

const COMMANDS = {
  navigate: { required: ['url'] },
  find_tab: { required: [] },
  snapshot: { required: [] },
  click: {
    required: ['selector'],
    optional: ['tabId', 'strategy', 'force', 'button', 'clickCount', 'modifiers', 'expectChange', 'observe'],
    strategies: ['auto', 'cdp_mouse', 'dom_pointer', 'element_click']
  },
  fill: {
    required: ['selector', 'value'],
    optional: ['tabId', 'strategy', 'clear', 'commit', 'expectChange', 'observe'],
    strategies: ['native_setter', 'text_input', 'paste_like']
  },
  press: {
    required: ['key'],
    optional: ['tabId', 'selector', 'strategy', 'modifiers', 'expectChange', 'observe'],
    strategies: ['auto', 'cdp_keyboard', 'dom_keyboard']
  },
  select_option: { required: ['selector', 'value'] },
  set_checked: { required: ['selector', 'checked'] },
  wait_for: { required: [] },
  evaluate: { required: ['code'] },
  screenshot: { required: [] },
  save_as_pdf: { required: [] },
  observe_start: { required: [] },
  observe_diff: { required: ['baselineId'] },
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
      throw new ProtocolError('VALIDATION_ERROR', `${field} is required for command '${request.command}'`, validationDetails(request, spec, field));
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

function validationDetails(request, spec, field) {
  const details = {
    field,
    command: request.command,
    required: spec.required,
    provided: Object.keys(request.args || {})
  };
  if (request.command === 'fill' && field === 'value' && request.args && Object.prototype.hasOwnProperty.call(request.args, 'text')) {
    details.hint = 'Use args.value for fill. args.text is not part of the fill command protocol.';
    details.receivedAlias = 'text';
    details.expectedAlias = 'value';
  }
  return details;
}

function protocolErrorFrom(err, fallbackCode = 'BACKEND_ERROR') {
  if (err instanceof ProtocolError) return err;
  const message = err?.message || String(err);
  if (/observation baseline not found|baseline not found/i.test(message)) {
    return new ProtocolError('NOT_FOUND', message, {
      nextSteps: [
        'Run observe_start again for the active session tab.',
        'If navigation occurred, create a new baseline before retrying observe_diff.'
      ]
    }, true);
  }
  if (/element not found|no element/i.test(message)) {
    return new ProtocolError('NOT_FOUND', message, {
      nextSteps: [
        'Run snapshot again and use a fresh @e reference.',
        'If the page changed, wait_for the target text or selector before retrying.'
      ]
    }, true);
  }
  if (/no active tab/i.test(message)) {
    return new ProtocolError('BACKEND_UNAVAILABLE', message, {
      nextSteps: [
        'Run navigate to open a tab in this session, or find_tab with attach=true to reuse an existing tab.'
      ]
    }, true);
  }
  if (/extension.*not connected|not connected|disconnected/i.test(message)) {
    return new ProtocolError('BACKEND_UNAVAILABLE', message, {
      nextSteps: [
        'Run doctor --json to confirm daemon and extension readiness.',
        'Reload the Chrome extension if doctor reports extension_connected=false.'
      ]
    }, true);
  }
  const retryable = /timeout|temporarily/i.test(message);
  const code = /timeout/i.test(message) ? 'TIMEOUT' : retryable ? 'BACKEND_UNAVAILABLE' : fallbackCode;
  const details = retryable ? {
    nextSteps: ['Retry after wait_for or increase timeoutMs if the page is still loading.']
  } : undefined;
  return new ProtocolError(code, message, details, retryable);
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
  RUNTIME_SCHEMA_VERSION,
  CLI_CAPABILITIES,
  DAEMON_CAPABILITIES,
  EXTENSION_CAPABILITY_HINTS,
  COMMANDS,
  ProtocolError,
  normalizeCommand,
  normalizeRequest,
  validateRequest,
  protocolErrorFrom,
  createResultEnvelope,
  mapNetworkCommand
};
