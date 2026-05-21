// Shared Browser Control extension type boundaries.
// These types intentionally model the loose daemon/extension protocol without
// changing runtime behavior during the mechanical JS -> TS migration.

export type SessionName = string;
export type CommandAction =
  | 'navigate'
  | 'snapshot'
  | 'click'
  | 'fill'
  | 'press'
  | 'select_option'
  | 'set_checked'
  | 'wait_for'
  | 'find_tab'
  | 'evaluate'
  | 'screenshot'
  | 'observe_capture'
  | 'network'
  | 'upload'
  | 'download'
  | 'save_as_pdf'
  | 'list_tabs'
  | 'close_tab'
  | 'close_session';

export interface DaemonCommandMessage {
  type: 'command';
  requestId: number | string;
  session: SessionName;
  action: CommandAction;
  args?: Record<string, unknown>;
}

export interface DaemonResponseMessage {
  type: 'response';
  requestId: number | string;
  data?: unknown;
  error?: string;
}

export interface ArtifactHint {
  schemaVersion: string;
  backend: 'extension';
  kind: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
  encoding: string | null;
  source: {
    session: SessionName | null;
    tabId: number | null;
    url: string | null;
    title: string | null;
  };
  createdAt: string;
}

export interface PendingRequest {
  resolve(value: unknown): void;
  reject(reason?: unknown): void;
  timer: ReturnType<typeof setTimeout>;
}
