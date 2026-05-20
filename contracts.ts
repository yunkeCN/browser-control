export const PROTOCOL_VERSION = '2026-05-19' as const;

export type BackendName = 'extension';
export type ArtifactKind = 'screenshot' | 'pdf' | 'download' | 'network';
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNKNOWN_COMMAND'
  | 'TIMEOUT'
  | 'BACKEND_UNAVAILABLE'
  | 'BACKEND_ERROR'
  | 'UNSUPPORTED'
  | 'NOT_FOUND';

export interface ArtifactRef {
  id: string;
  kind: ArtifactKind;
  path: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
  sha256?: string;
}

export interface ProtocolErrorShape {
  code: ErrorCode;
  message: string;
  retryable?: boolean;
  details?: unknown;
}

export interface CommandArgs {
  navigate: { url: string; newTab?: boolean; tabId?: number };
  find_tab: { urlIncludes?: string; titleIncludes?: string; active?: boolean };
  snapshot: { tabId?: number; maxDepth?: number };
  click: { selector: string; tabId?: number };
  fill: { selector: string; value: string; tabId?: number };
  press: { key: string; selector?: string; tabId?: number };
  select_option: { selector: string; value: string; tabId?: number };
  set_checked: { selector: string; checked: boolean; tabId?: number };
  wait_for: { selector?: string; text?: string; timeoutMs?: number; tabId?: number };
  evaluate: { code: string; tabId?: number };
  screenshot: { tabId?: number; format?: 'png' | 'jpeg'; quality?: number; fullPage?: boolean };
  save_as_pdf: { tabId?: number; paper_format?: 'A4' | 'Letter'; landscape?: boolean; scale?: number; print_background?: boolean; file_name?: string };
  network_start: { filter?: string; includeResources?: boolean };
  network_list: { filter?: string };
  network_detail: { requestId: string };
  network_stop: Record<string, never>;
  network: { cmd: 'start' | 'list' | 'detail' | 'stop'; filter?: string; requestId?: string; includeResources?: boolean };
  upload: { selector: string; files: string[]; tabId?: number };
  download: { url?: string; filename?: string; timeoutMs?: number };
  list_tabs: Record<string, never>;
  close_tab: { tabId?: number };
  close_session: Record<string, never>;
}

export type CommandName = keyof CommandArgs;

export interface CommandEnvelope<C extends CommandName = CommandName> {
  id: string;
  version: typeof PROTOCOL_VERSION | string;
  session: string;
  command: C;
  args: CommandArgs[C];
  timeoutMs: number;
}

export interface ResultEnvelope<TData = unknown> {
  id: string;
  ok: boolean;
  command: CommandName | string;
  backend: BackendName;
  session: string;
  tab: number | null;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  data: TData | null;
  artifacts: ArtifactRef[];
  error: ProtocolErrorShape | null;
  diagnostics: Record<string, unknown> | null;
}


export const COMMAND_NAMES: readonly CommandName[] = [
  'navigate', 'find_tab', 'snapshot', 'click', 'fill', 'press', 'select_option', 'set_checked', 'wait_for',
  'evaluate', 'screenshot', 'save_as_pdf', 'network', 'network_start', 'network_list', 'network_detail',
  'network_stop', 'upload', 'download', 'list_tabs', 'close_tab', 'close_session'
] as const;
