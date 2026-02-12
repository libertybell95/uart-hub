/**
 * IPC Protocol Types for UART Hub
 * 
 * Framed JSON message protocol over Named Pipes (Windows) or Unix Domain Sockets (macOS/Linux)
 */

// ============================================================================
// Transport Configuration
// ============================================================================

export interface EndpointConfig {
  transport: 'pipe' | 'unix';
  address: string;
}

export function getDefaultEndpointConfig(): EndpointConfig {
  if (process.platform === 'win32') {
    const user = process.env.USERNAME || 'default';
    return {
      transport: 'pipe',
      address: `\\\\.\\pipe\\uart-hub-${user}`,
    };
  } else {
    const home = process.env.HOME || '/tmp';
    return {
      transport: 'unix',
      address: `${home}/.uart-hub/uarthub.sock`,
    };
  }
}

export function getConfigDir(): string {
  if (process.platform === 'win32') {
    return process.env.APPDATA || 'C:\\Users\\Default\\AppData\\Roaming';
  } else if (process.platform === 'darwin') {
    return `${process.env.HOME}/Library/Application Support`;
  } else {
    return process.env.XDG_CONFIG_HOME || `${process.env.HOME}/.config`;
  }
}

export function getAppDataDir(): string {
  const configDir = getConfigDir();
  return `${configDir}/uart-hub`;
}

// ============================================================================
// Message Types
// ============================================================================

export type NewlineMode = 'LF' | 'CR' | 'CRLF' | 'NONE';
export type LogDirection = 'RX' | 'TX';
export type PortState = 'closed' | 'opening' | 'open' | 'error';

// Base request message
export interface IpcRequest {
  id: string;
  type: 'request';
  method: string;
  params?: Record<string, unknown>;
}

// Base response message
export interface IpcResponse {
  id: string;
  type: 'response';
  ok: boolean;
  result?: unknown;
  error?: {
    code: string;
    message: string;
  };
}

// Push event from core to clients
export interface IpcEvent {
  id: string;
  type: 'event';
  event: string;
  data: unknown;
}

export type IpcMessage = IpcRequest | IpcResponse | IpcEvent;

// ============================================================================
// Port Types
// ============================================================================

export interface PortInfo {
  port_id: string;
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
  pnpId?: string;
  locationId?: string;
  active_sessions?: Array<{
    session_id: string;
    session_name: string;
  }>;
}

export interface PortOpenOptions {
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: 1 | 1.5 | 2;
  parity?: 'none' | 'even' | 'odd' | 'mark' | 'space';
  rtscts?: boolean;
  xon?: boolean;
  xoff?: boolean;
}

export interface OpenPortParams {
  path: string;
  baud: number;
  session_id: string;
  options?: PortOpenOptions;
}

export interface ClosePortParams {
  port_id: string;
}

export interface WritePortParams {
  port_id: string;
  text: string;
  newline_mode?: NewlineMode;
}

export interface PortStatus {
  port_id: string;
  path: string;
  state: PortState;
  baud?: number;
  session_id?: string;
  error?: string;
}

// ============================================================================
// Session Types
// ============================================================================

export interface Session {
  id: string;
  name: string;
  created_at: number;
  ended_at: number | null;
  retention_days: number | null;
  pinned: boolean;
  metadata_json: string | null;
}

export interface CreateSessionParams {
  name: string;
  retention_days?: number;
  pinned?: boolean;
  metadata?: Record<string, unknown>;
}

export interface EndSessionParams {
  session_id: string;
}

export interface DeleteSessionParams {
  session_id: string;
}

export interface RenameSessionParams {
  session_id: string;
  new_name: string;
}

export interface SetRetentionParams {
  session_id: string;
  retention_days: number | null;
}

export interface PinSessionParams {
  session_id: string;
  pinned: boolean;
}

export interface ListSessionsParams {
  limit?: number;
  include_open?: boolean;
  pinned_only?: boolean;
}

// ============================================================================
// Log Types
// ============================================================================

export interface LogLine {
  id: number;
  session_id: string;
  port_id: string;
  ts_host: number;
  dir: LogDirection;
  text: string;
}

export interface TailParams {
  session_id: string;
  port_id?: string;
  n?: number;
  dir?: 'RX' | 'TX' | 'BOTH';
}

export interface QueryParams {
  session_id: string;
  since_ms?: number;
  until_ms?: number;
  port_id?: string;
  contains?: string;
  limit?: number;
}

// ============================================================================
// Events
// ============================================================================

export interface LogLineEvent {
  session_id: string;
  port_id: string;
  ts_host: number;
  dir: LogDirection;
  text: string;
}

export interface PortStatusEvent {
  port_id: string;
  path: string;
  state: PortState;
  error?: string;
}

export interface SessionEndedEvent {
  session_id: string;
}

export interface SessionCreatedEvent {
  session_id: string;
  name: string;
}

// ============================================================================
// Method Names
// ============================================================================

export const IPC_METHODS = {
  // Port methods
  PORTS_LIST: 'ports.list',
  PORTS_OPEN: 'ports.open',
  PORTS_CLOSE: 'ports.close',
  PORTS_WRITE: 'ports.write',
  PORTS_STATUS: 'ports.status',

  // Session methods
  SESSIONS_CREATE: 'sessions.create',
  SESSIONS_END: 'sessions.end',
  SESSIONS_LIST: 'sessions.list',
  SESSIONS_SET_RETENTION: 'sessions.set_retention',
  SESSIONS_PIN: 'sessions.pin',
  SESSIONS_GET: 'sessions.get',
  SESSIONS_DELETE: 'sessions.delete',
  SESSIONS_RENAME: 'sessions.rename',

  // Log methods
  LOGS_TAIL: 'logs.tail',
  LOGS_QUERY: 'logs.query',

  // System
  PING: 'ping',
  SHUTDOWN: 'shutdown',
  GUI_CONNECTED: 'gui.connected',
  GUI_DISCONNECTED: 'gui.disconnected',
  IS_GUI_CONNECTED: 'gui.is_connected',

  // MCP Server
  MCP_START: 'mcp.start',
  MCP_STOP: 'mcp.stop',
  MCP_STATUS: 'mcp.status',
} as const;

export const IPC_EVENTS = {
  LOG_LINE: 'event:log_line',
  PORT_STATUS: 'event:port_status',
  SESSION_ENDED: 'event:session_ended',
  SESSION_CREATED: 'event:session_created',
} as const;

// ============================================================================
// Constants
// ============================================================================

export const DEFAULT_BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600
] as const;

export const DEFAULT_MAX_LINE_BYTES = 8192;
export const DEFAULT_FLUSH_TIMEOUT_MS = 250;
export const DEFAULT_RETENTION_DAYS = 30;
export const DEFAULT_BATCH_SIZE = 100;
export const DEFAULT_BATCH_INTERVAL_MS = 1000;
export const RETENTION_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

// Frame delimiter for IPC messages (newline-delimited JSON)
export const FRAME_DELIMITER = '\n';
