#!/usr/bin/env node
/**
 * UART Hub Core Service
 * 
 * The main entry point that orchestrates:
 * - Serial port management
 * - SQLite database
 * - IPC server for GUI/MCP clients
 */

import { randomUUID } from 'node:crypto';
import {
  IPC_METHODS,
  IPC_EVENTS,
  OpenPortParams,
  ClosePortParams,
  WritePortParams,
  CreateSessionParams,
  EndSessionParams,
  DeleteSessionParams,
  RenameSessionParams,
  SetRetentionParams,
  PinSessionParams,
  ListSessionsParams,
  TailParams,
  QueryParams,
  LogLineEvent,
  PortStatusEvent,
} from '@uart-hub/shared';

import { UartHubDatabase } from './database.js';
import { SerialManager, LineEvent, StatusEvent } from './serial-manager.js';
import { IpcServer } from './ipc-server.js';

class UartHubCore {
  private db: UartHubDatabase;
  private serialManager: SerialManager;
  private ipcServer: IpcServer;
  private isShuttingDown = false;

  constructor() {
    this.db = new UartHubDatabase();
    this.serialManager = new SerialManager();
    this.ipcServer = new IpcServer();
  }

  /**
   * Start the core service
   */
  async start(): Promise<void> {
    console.log('Starting UART Hub Core...');
    await this.db.init();
    this.setupSerialEvents();
    this.registerHandlers();
    this.setupShutdownHandlers();
    await this.ipcServer.start();
    console.log('UART Hub Core is running');
  }

  /**
   * Setup serial port event forwarding
   */
  private setupSerialEvents(): void {
    this.serialManager.on('line', (event: LineEvent) => {
      // Store in database
      this.db.addLogLine(
        event.sessionId,
        event.portId,
        event.timestamp,
        event.dir,
        event.text
      );

      // Broadcast to clients
      const logEvent: LogLineEvent = {
        session_id: event.sessionId,
        port_id: event.portId,
        ts_host: event.timestamp,
        dir: event.dir,
        text: event.text,
      };
      this.ipcServer.broadcast(IPC_EVENTS.LOG_LINE, logEvent);
    });

    this.serialManager.on('status', (event: StatusEvent) => {
      const statusEvent: PortStatusEvent = {
        port_id: event.portId,
        path: event.path,
        state: event.state,
        error: event.error,
      };
      this.ipcServer.broadcast(IPC_EVENTS.PORT_STATUS, statusEvent);
    });
  }

  /**
   * Register IPC method handlers
   */
  private registerHandlers(): void {
    // Port methods
    this.ipcServer.registerHandler(IPC_METHODS.PORTS_LIST, async () => {
      return this.serialManager.listPorts();
    });

    this.ipcServer.registerHandler(IPC_METHODS.PORTS_OPEN, async (params) => {
      const p = params as unknown as OpenPortParams;
      if (!p.path || !p.baud || !p.session_id) {
        throw new Error('Missing required parameters: path, baud, session_id');
      }
      const portId = await this.serialManager.openPort(p.path, p.baud, p.session_id, p.options);
      this.db.upsertPort(portId, p.path);
      return { port_id: portId };
    });

    this.ipcServer.registerHandler(IPC_METHODS.PORTS_CLOSE, async (params) => {
      const p = params as unknown as ClosePortParams;
      if (!p.port_id) {
        throw new Error('Missing required parameter: port_id');
      }
      await this.serialManager.closePort(p.port_id);
      return { success: true };
    });

    this.ipcServer.registerHandler(IPC_METHODS.PORTS_WRITE, async (params) => {
      const p = params as unknown as WritePortParams;
      if (!p.port_id || p.text === undefined || !p.newline_mode) {
        throw new Error('Missing required parameters: port_id, text, newline_mode');
      }

      // Get the port's session and validate it's active
      const portStatus = this.serialManager.getAllPortStatus();
      const port = portStatus.find(ps => ps.port_id === p.port_id);
      if (!port) {
        throw new Error(`Port ${p.port_id} not found`);
      }

      if (!port.session_id) {
        throw new Error(`Port ${p.port_id} has no associated session`);
      }

      const session = this.db.getSession(port.session_id);
      if (!session) {
        throw new Error(`Session ${port.session_id} not found`);
      }

      if (session.ended_at) {
        throw new Error(`Cannot write to port ${p.port_id}: session "${session.name}" (${session.id}) is inactive. Please use an active session.`);
      }

      await this.serialManager.write(p.port_id, p.text, p.newline_mode);
      return { success: true };
    });

    this.ipcServer.registerHandler(IPC_METHODS.PORTS_STATUS, async () => {
      return this.serialManager.getAllPortStatus();
    });

    // Session methods
    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_CREATE, async (params) => {
      const p = params as unknown as CreateSessionParams;
      if (!p.name) {
        throw new Error('Missing required parameter: name');
      }
      const id = randomUUID();
      const session = this.db.createSession(id, p.name, p.retention_days, p.pinned, p.metadata);
      
      // Broadcast session created event to all clients
      this.ipcServer.broadcast(IPC_EVENTS.SESSION_CREATED, { 
        session_id: session.id,
        name: session.name 
      });
      
      return session;
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_END, async (params) => {
      const p = params as unknown as EndSessionParams;
      if (!p.session_id) {
        throw new Error('Missing required parameter: session_id');
      }
      
      // Close all ports associated with this session before ending it
      const portStatus = this.serialManager.getAllPortStatus();
      const portsToClose = portStatus.filter(ps => ps.session_id === p.session_id);
      for (const port of portsToClose) {
        try {
          await this.serialManager.closePort(port.port_id);
          console.log(`Closed port ${port.path} (${port.port_id}) associated with session ${p.session_id}`);
        } catch (err) {
          console.error(`Failed to close port ${port.port_id} for session ${p.session_id}:`, err);
        }
      }
      
      const success = this.db.endSession(p.session_id);
      
      // Broadcast session ended event to all clients
      if (success) {
        this.ipcServer.broadcast(IPC_EVENTS.SESSION_ENDED, { session_id: p.session_id });
      }
      
      return { success };
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_SET_RETENTION, async (params) => {
      const p = params as unknown as SetRetentionParams;
      if (!p.session_id) {
        throw new Error('Missing required parameter: session_id');
      }
      const success = this.db.setRetention(p.session_id, p.retention_days);
      return { success };
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_PIN, async (params) => {
      const p = params as unknown as PinSessionParams;
      if (!p.session_id || p.pinned === undefined) {
        throw new Error('Missing required parameters: session_id, pinned');
      }
      const success = this.db.pinSession(p.session_id, p.pinned);
      return { success };
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_LIST, async (params) => {
      const p = params as ListSessionsParams;
      return this.db.listSessions(p.limit, p.include_open, p.pinned_only);
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_GET, async (params) => {
      const p = params as { session_id: string };
      if (!p.session_id) {
        throw new Error('Missing required parameter: session_id');
      }
      return this.db.getSession(p.session_id);
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_DELETE, async (params) => {
      const p = params as unknown as DeleteSessionParams;
      if (!p.session_id) {
        throw new Error('Missing required parameter: session_id');
      }
      const success = this.db.deleteSession(p.session_id);
      return { success };
    });

    this.ipcServer.registerHandler(IPC_METHODS.SESSIONS_RENAME, async (params) => {
      const p = params as unknown as RenameSessionParams;
      if (!p.session_id || !p.new_name) {
        throw new Error('Missing required parameters: session_id, new_name');
      }
      const success = this.db.renameSession(p.session_id, p.new_name);
      return { success };
    });

    // Log methods
    this.ipcServer.registerHandler(IPC_METHODS.LOGS_TAIL, async (params) => {
      const p = params as unknown as TailParams;
      if (!p.session_id) {
        throw new Error('Missing required parameter: session_id');
      }
      return this.db.tailLogs(p.session_id, p.port_id, p.n, p.dir);
    });

    this.ipcServer.registerHandler(IPC_METHODS.LOGS_QUERY, async (params) => {
      const p = params as unknown as QueryParams;
      if (!p.session_id) {
        throw new Error('Missing required parameter: session_id');
      }
      return this.db.queryLogs(
        p.session_id,
        p.since_ms,
        p.until_ms,
        p.port_id,
        p.contains,
        p.limit
      );
    });

    // System methods
    this.ipcServer.registerHandler(IPC_METHODS.PING, () => {
      return { pong: true, timestamp: Date.now() };
    });

    this.ipcServer.registerHandler(IPC_METHODS.SHUTDOWN, async () => {
      console.log('Shutdown requested via IPC');
      // Schedule shutdown after responding
      setTimeout(() => this.shutdown(), 100);
      return { success: true };
    });
  }

  /**
   * Setup process shutdown handlers
   */
  private setupShutdownHandlers(): void {
    const shutdown = () => {
      if (!this.isShuttingDown) {
        this.shutdown();
      }
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    process.on('uncaughtException', (err) => {
      console.error('Uncaught exception:', err);
      shutdown();
    });
  }

  /**
   * Graceful shutdown
   */
  async shutdown(): Promise<void> {
    if (this.isShuttingDown) return;
    this.isShuttingDown = true;

    console.log('Shutting down UART Hub Core...');

    try {
      await this.serialManager.closeAll();
      await this.ipcServer.stop();
      this.db.close();
      console.log('UART Hub Core stopped');
    } catch (err) {
      console.error('Error during shutdown:', err);
    }

    process.exit(0);
  }
}

// Main entry point
async function main(): Promise<void> {
  const core = new UartHubCore();
  await core.start();
}

main().catch((err) => {
  console.error('Failed to start UART Hub Core:', err);
  process.exit(1);
});
