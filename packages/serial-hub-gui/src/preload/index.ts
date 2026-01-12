/**
 * Preload script - exposes APIs to renderer
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { 
  PortInfo, 
  PortStatus, 
  Session, 
  LogLine, 
  LogLineEvent,
  PortStatusEvent,
  NewlineMode 
} from '@uart-hub/shared';

// Port API
const portsApi = {
  list: (): Promise<PortInfo[]> => ipcRenderer.invoke('ports:list'),
  open: (path: string, baud: number, sessionId: string): Promise<{ port_id: string }> =>
    ipcRenderer.invoke('ports:open', path, baud, sessionId),
  close: (portId: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('ports:close', portId),
  write: (portId: string, text: string, newlineMode: NewlineMode): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('ports:write', portId, text, newlineMode),
  status: (): Promise<PortStatus[]> => ipcRenderer.invoke('ports:status'),
};

// Session API
const sessionsApi = {
  create: (name: string, retentionDays?: number, pinned?: boolean): Promise<Session> =>
    ipcRenderer.invoke('sessions:create', name, retentionDays, pinned),
  end: (sessionId: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('sessions:end', sessionId),
  pin: (sessionId: string, pinned: boolean): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('sessions:pin', sessionId, pinned),
  list: (limit?: number, includeOpen?: boolean): Promise<Session[]> =>
    ipcRenderer.invoke('sessions:list', limit, includeOpen),
  delete: (sessionId: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('sessions:delete', sessionId),
  rename: (sessionId: string, newName: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('sessions:rename', sessionId, newName),
  setRetention: (sessionId: string, retentionDays: number | null): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('sessions:setRetention', sessionId, retentionDays),
};

// Log API
const logsApi = {
  tail: (sessionId: string, portId?: string, n?: number): Promise<LogLine[]> =>
    ipcRenderer.invoke('logs:tail', sessionId, portId, n),
  query: (sessionId: string, params: Record<string, unknown>): Promise<LogLine[]> =>
    ipcRenderer.invoke('logs:query', sessionId, params),
};

// Event subscriptions
const eventsApi = {
  onLogLine: (callback: (data: LogLineEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: LogLineEvent) => callback(data);
    ipcRenderer.on('log-line', handler);
    return () => ipcRenderer.removeListener('log-line', handler);
  },
  onPortStatus: (callback: (data: PortStatusEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: PortStatusEvent) => callback(data);
    ipcRenderer.on('port-status', handler);
    return () => ipcRenderer.removeListener('port-status', handler);
  },
  onCoreConnected: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('core-connected', handler);
    return () => ipcRenderer.removeListener('core-connected', handler);
  },
  onCoreDisconnected: (callback: () => void): (() => void) => {
    const handler = () => callback();
    ipcRenderer.on('core-disconnected', handler);
    return () => ipcRenderer.removeListener('core-disconnected', handler);
  },
  onSessionEnded: (callback: (data: { session_id: string }) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { session_id: string }) => callback(data);
    ipcRenderer.on('session-ended', handler);
    return () => ipcRenderer.removeListener('session-ended', handler);
  },
  onSessionCreated: (callback: (data: { session_id: string; name: string }) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { session_id: string; name: string }) => callback(data);
    ipcRenderer.on('session-created', handler);
    return () => ipcRenderer.removeListener('session-created', handler);
  },
};

// Expose APIs to renderer
try {
  console.log('[Preload] Exposing uartHub API to main world');
  contextBridge.exposeInMainWorld('uartHub', {
    ports: portsApi,
    sessions: sessionsApi,
    logs: logsApi,
    events: eventsApi,
  });
  console.log('[Preload] Successfully exposed uartHub API');
} catch (err) {
  console.error('[Preload] Failed to expose API:', err);
}

// Type definitions for renderer
export type UartHubApi = {
  ports: typeof portsApi;
  sessions: typeof sessionsApi;
  logs: typeof logsApi;
  events: typeof eventsApi;
};
