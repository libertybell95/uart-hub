/**
 * Type declarations for renderer
 */

import type { 
  PortInfo, 
  PortStatus, 
  Session, 
  LogLine, 
  LogLineEvent,
  PortStatusEvent,
  NewlineMode 
} from '@uart-hub/shared';

export interface UartHubApi {
  ports: {
    list: () => Promise<PortInfo[]>;
    open: (path: string, baud: number, sessionId: string) => Promise<{ port_id: string }>;
    close: (portId: string) => Promise<{ success: boolean }>;
    write: (portId: string, text: string, newlineMode: NewlineMode) => Promise<{ success: boolean }>;
    status: () => Promise<PortStatus[]>;
  };
  sessions: {
    create: (name: string, retentionDays?: number, pinned?: boolean) => Promise<Session>;
    end: (sessionId: string) => Promise<{ success: boolean }>;
    pin: (sessionId: string, pinned: boolean) => Promise<{ success: boolean }>;
    list: (limit?: number, includeOpen?: boolean) => Promise<Session[]>;
    delete: (sessionId: string) => Promise<{ success: boolean }>;
    rename: (sessionId: string, newName: string) => Promise<{ success: boolean }>;
    setRetention: (sessionId: string, retentionDays: number | null) => Promise<{ success: boolean }>;
  };
  logs: {
    tail: (sessionId: string, portId?: string, n?: number) => Promise<LogLine[]>;
    query: (sessionId: string, params: Record<string, unknown>) => Promise<LogLine[]>;
  };
  mcp: {
    start: () => Promise<{ success: boolean }>;
    stop: () => Promise<{ success: boolean }>;
    status: () => Promise<{ running: boolean }>;
  };
  events: {
    onLogLine: (callback: (data: LogLineEvent) => void) => () => void;
    onPortStatus: (callback: (data: PortStatusEvent) => void) => () => void;
    onCoreConnected: (callback: () => void) => () => void;
    onCoreDisconnected: (callback: () => void) => () => void;
  };
}

declare global {
  interface Window {
    uartHub: UartHubApi;
  }
}
