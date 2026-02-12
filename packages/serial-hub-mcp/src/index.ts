#!/usr/bin/env node
/**
 * UART Hub MCP Server
 * 
 * Exposes UART Hub functionality to LLMs/agents via the Model Context Protocol
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { CoreClient } from './core-client.js';
import {
  IPC_METHODS,
  Session,
  LogLine,
  PortInfo,
  getAppDataDir,
} from '@uart-hub/shared';

let coreClient: CoreClient;
const LOCK_FILE = join(getAppDataDir(), 'mcp.lock');

/**
 * Acquire a lock file to prevent multiple MCP instances
 */
function acquireLock(): boolean {
  try {
    if (existsSync(LOCK_FILE)) {
      const lockData = readFileSync(LOCK_FILE, 'utf-8');
      const pid = parseInt(lockData);
      
      // Check if process is still running
      try {
        process.kill(pid, 0); // Signal 0 checks existence without killing
        console.error(`[MCP] Another MCP instance is already running (PID: ${pid})`);
        return false;
      } catch {
        // Process is dead, remove stale lock
        console.error('[MCP] Removing stale lock file');
        unlinkSync(LOCK_FILE);
      }
    }
    
    writeFileSync(LOCK_FILE, process.pid.toString());
    
    // Clean up lock file on exit
    const cleanup = () => {
      try {
        if (existsSync(LOCK_FILE)) {
          const currentPid = readFileSync(LOCK_FILE, 'utf-8');
          if (currentPid === process.pid.toString()) {
            unlinkSync(LOCK_FILE);
          }
        }
      } catch (err) {
        // Ignore cleanup errors
      }
    };
    
    process.on('exit', cleanup);
    process.on('SIGINT', () => {
      cleanup();
      process.exit(0);
    });
    process.on('SIGTERM', () => {
      cleanup();
      process.exit(0);
    });
    
    return true;
  } catch (err) {
    console.error('[MCP] Failed to acquire lock:', err);
    return false;
  }
}

/**
 * Format session for LLM output
 */
function formatSession(session: Session): string {
  const status = session.ended_at ? 'ended' : 'active';
  const pinned = session.pinned ? ' [PINNED]' : '';
  const retention = session.retention_days ? ` (${session.retention_days}d retention)` : '';
  const created = new Date(session.created_at).toISOString();
  
  return `${session.name}${pinned}\n  ID: ${session.id}\n  Status: ${status}\n  Created: ${created}${retention}`;
}

/**
 * Format log lines for LLM output
 */
function formatLogLines(lines: LogLine[]): string {
  if (lines.length === 0) {
    return 'No log lines found.';
  }

  return lines.map(line => {
    const ts = new Date(line.ts_host).toISOString();
    const dir = line.dir === 'TX' ? '→' : '←';
    return `[${ts}] ${dir} ${line.text}`;
  }).join('\n');
}

/**
 * Format port info for LLM output
 */
function formatPort(port: PortInfo): string {
  let info = port.path;
  if (port.manufacturer) info += ` (${port.manufacturer})`;
  if (port.serialNumber) info += ` S/N: ${port.serialNumber}`;
  if (port.active_sessions && port.active_sessions.length > 0) {
    if (port.active_sessions.length === 1) {
      const session = port.active_sessions[0];
      info += ` [Active session: "${session.session_name}" (${session.session_id})]`;
    } else {
      info += ` [Active sessions: ${port.active_sessions.map(s => `"${s.session_name}" (${s.session_id})`).join(', ')}]`;
    }
  }
  return info;
}

/**
 * Create and configure the MCP server
 */
async function createMcpServer(): Promise<McpServer> {
  const server = new McpServer({
    name: 'uart-hub',
    version: '1.0.0',
  });

  // Tool: List sessions
  server.tool(
    'uarthub_list_sessions',
    'List UART Hub logging sessions. Each session has an associated serial port that is automatically opened when the session is created and closed when the session ends.',
    {
      limit: z.number().optional().describe('Maximum number of sessions to return (default 50)'),
      include_open: z.boolean().optional().describe('Include sessions that are still active (default true)'),
    },
    async ({ limit, include_open }) => {
      const sessions = await coreClient.request<Session[]>(IPC_METHODS.SESSIONS_LIST, {
        limit: limit ?? 50,
        include_open: include_open ?? true,
      });

      if (sessions.length === 0) {
        return { content: [{ type: 'text', text: 'No sessions found.' }] };
      }

      const text = sessions.map(formatSession).join('\n\n');
      return { content: [{ type: 'text', text }] };
    }
  );

  // Tool: Create session (always opens a port - port management is session-driven)
  server.tool(
    'uarthub_create_session',
    'Create a new UART Hub logging session and open a serial port. The port will be automatically closed when the session ends.',
    {
      name: z.string().describe('Name for the session'),
      port: z.string().describe('Serial port to open (e.g., COM1, /dev/ttyUSB0)'),
      baud: z.number().describe('Baud rate for the serial port (e.g., 9600, 115200)'),
      retention_days: z.number().optional().describe('Number of days to retain logs (default 30)'),
      pinned: z.boolean().optional().describe('Whether to pin the session (pinned sessions are not auto-deleted)'),
      metadata: z.record(z.unknown()).optional().describe('Optional metadata to attach to the session'),
    },
    async ({ name, port, baud, retention_days, pinned, metadata }) => {
      // Create the session
      const session = await coreClient.request<Session>(IPC_METHODS.SESSIONS_CREATE, {
        name,
        retention_days,
        pinned,
        metadata,
      });

      // Open the port for this session
      try {
        const result = await coreClient.request<{ port_id: string }>(IPC_METHODS.PORTS_OPEN, {
          path: port,
          baud,
          session_id: session.id,
        });

        return {
          content: [{
            type: 'text',
            text: `Session created and port opened:\n${formatSession(session)}\nPort: ${port} at ${baud} baud (port_id: ${result.port_id})`,
          }],
        };
      } catch (err) {
        // If port open fails, end the session to clean up
        try {
          await coreClient.request(IPC_METHODS.SESSIONS_END, { session_id: session.id });
        } catch { /* ignore cleanup errors */ }
        
        throw new Error(`Failed to open port ${port}: ${err}`);
      }
    }
  );

  // Tool: End session
  server.tool(
    'uarthub_end_session',
    'End (close) a UART Hub logging session. This will also automatically close any serial ports associated with the session.',
    {
      session_id: z.string().describe('ID of the session to end'),
    },
    async ({ session_id }) => {
      const result = await coreClient.request<{ success: boolean }>(IPC_METHODS.SESSIONS_END, {
        session_id,
      });

      return {
        content: [{
          type: 'text',
          text: result.success ? 'Session ended successfully. All associated ports have been closed.' : 'Failed to end session.',
        }],
      };
    }
  );

  // Tool: Pin session
  server.tool(
    'uarthub_pin_session',
    'Pin or unpin a session (pinned sessions are not auto-deleted by retention policy)',
    {
      session_id: z.string().describe('ID of the session'),
      pinned: z.boolean().describe('Whether to pin (true) or unpin (false) the session'),
    },
    async ({ session_id, pinned }) => {
      const result = await coreClient.request<{ success: boolean }>(IPC_METHODS.SESSIONS_PIN, {
        session_id,
        pinned,
      });

      return {
        content: [{
          type: 'text',
          text: result.success
            ? `Session ${pinned ? 'pinned' : 'unpinned'} successfully.`
            : 'Failed to update session.',
        }],
      };
    }
  );

  // Tool: List ports
  server.tool(
    'uarthub_list_ports',
    'List available serial ports on the system. Shows active sessions attached to each port if any. Use this to discover which ports can be used when creating a new session.',
    {},
    async () => {
      const ports = await coreClient.request<PortInfo[]>(IPC_METHODS.PORTS_LIST);

      if (ports.length === 0) {
        return { content: [{ type: 'text', text: 'No serial ports found.' }] };
      }

      const text = ports.map(formatPort).join('\n');
      return { content: [{ type: 'text', text: `Available serial ports:\n${text}` }] };
    }
  );

  // Tool: Tail logs
  server.tool(
    'uarthub_tail',
    'Get the most recent log lines from a session',
    {
      session_id: z.string().describe('ID of the session'),
      port_id: z.string().optional().describe('Filter by port ID'),
      n: z.number().optional().describe('Number of lines to return (default 100)'),
      dir: z.enum(['RX', 'TX', 'BOTH']).optional().describe('Filter by direction: RX (received), TX (transmitted), or BOTH'),
    },
    async ({ session_id, port_id, n, dir }) => {
      const lines = await coreClient.request<LogLine[]>(IPC_METHODS.LOGS_TAIL, {
        session_id,
        port_id,
        n: n ?? 100,
        dir: dir ?? 'BOTH',
      });

      return { content: [{ type: 'text', text: formatLogLines(lines) }] };
    }
  );

  // Tool: Query logs
  server.tool(
    'uarthub_query',
    'Query log lines from a session with filters',
    {
      session_id: z.string().describe('ID of the session'),
      since_ms: z.number().optional().describe('Only return lines after this timestamp (ms since epoch)'),
      until_ms: z.number().optional().describe('Only return lines before this timestamp (ms since epoch)'),
      port_id: z.string().optional().describe('Filter by port ID'),
      contains: z.string().optional().describe('Filter lines containing this text'),
      limit: z.number().optional().describe('Maximum number of lines to return (default 1000)'),
    },
    async ({ session_id, since_ms, until_ms, port_id, contains, limit }) => {
      const lines = await coreClient.request<LogLine[]>(IPC_METHODS.LOGS_QUERY, {
        session_id,
        since_ms,
        until_ms,
        port_id,
        contains,
        limit: limit ?? 1000,
      });

      return { content: [{ type: 'text', text: formatLogLines(lines) }] };
    }
  );

  // Note: No open_port or close_port tools - ports are automatically managed by sessions
  // Creating a session opens the port, ending a session closes the port

  // Tool: Write to port
  server.tool(
    'uarthub_write',
    'Write data to a serial port. The port must belong to an active session (created via uarthub_create_session and not yet ended). Optionally tail the response after writing by specifying tail_response=true and delay_ms for how long to wait before tailing.',
    {
      port_id: z.string().describe('ID of the port to write to'),
      text: z.string().describe('Text to write'),
      newline_mode: z.enum(['LF', 'CR', 'CRLF', 'NONE']).optional().describe('Newline mode (default: LF)'),
      tail_response: z.boolean().optional().describe('If true, automatically tail the response after writing. Useful for seeing the device response to your command.'),
      delay_ms: z.number().optional().describe('Milliseconds to wait before tailing the response (default: 500ms). Allows time for device to respond.'),
      tail_lines: z.number().optional().describe('Number of lines to tail if tail_response is true (default: 20)'),
      session_id: z.string().optional().describe('Session ID - required if tail_response is true'),
    },
    async ({ port_id, text, newline_mode, tail_response, delay_ms, tail_lines, session_id }) => {
      const result = await coreClient.request<{ success: boolean }>(IPC_METHODS.PORTS_WRITE, {
        port_id,
        text,
        newline_mode: newline_mode ?? 'LF',
      });

      if (!result.success) {
        return {
          content: [{
            type: 'text',
            text: 'Failed to write to port.',
          }],
        };
      }

      // If tail_response is requested, wait and then tail
      if (tail_response && session_id) {
        const waitTime = delay_ms ?? 500;
        await new Promise(resolve => setTimeout(resolve, waitTime));
        
        try {
          const lines = await coreClient.request<LogLine[]>(IPC_METHODS.LOGS_TAIL, {
            session_id,
            n: tail_lines ?? 20,
            dir: 'BOTH',
          });

          return {
            content: [{
              type: 'text',
              text: `Successfully wrote to port ${port_id}\n\nResponse (waited ${waitTime}ms):\n${formatLogLines(lines)}`,
            }],
          };
        } catch (err) {
          return {
            content: [{
              type: 'text',
              text: `Successfully wrote to port ${port_id}, but failed to tail response: ${err}`,
            }],
          };
        }
      }

      return {
        content: [{
          type: 'text',
          text: `Successfully wrote to port ${port_id}`,
        }],
      };
    }
  );

  // Tool: Shutdown core
  server.tool(
    'uarthub_shutdown_core',
    'Shutdown the UART Hub core service. This can only be done if the GUI is not currently connected. Use this when you are done with all UART Hub operations and want to clean up the background service.',
    {},
    async () => {
      try {
        const result = await coreClient.request<{ success: boolean; error?: string }>(
          IPC_METHODS.SHUTDOWN,
          { requesting_client: 'mcp' }
        );

        if (!result.success) {
          return {
            content: [{
              type: 'text',
              text: `Cannot shutdown core: ${result.error || 'Unknown error'}`,
            }],
          };
        }

        return {
          content: [{
            type: 'text',
            text: 'Core service shutdown initiated successfully.',
          }],
        };
      } catch (err) {
        return {
          content: [{
            type: 'text',
            text: `Failed to shutdown core: ${err}`,
          }],
        };
      }
    }
  );

  return server;
}

/**
 * Main entry point
 */
async function main(): Promise<void> {
  // Check for singleton lock to prevent multiple MCP instances
  if (!acquireLock()) {
    console.error('[MCP] Another instance is already running. Exiting.');
    process.exit(1);
  }
  
  // Connect to core service first, starting it if needed
  coreClient = new CoreClient();
  
  try {
    await coreClient.startCoreIfNeeded();
  } catch (err) {
    console.error('Failed to connect to or start UART Hub Core:', err);
    console.error('Please ensure the core service is available or can be started.');
    process.exit(1);
  }

  // Create and start MCP server
  const server = await createMcpServer();
  const transport = new StdioServerTransport();
  
  await server.connect(transport);

  console.error('[MCP] UART Hub MCP server started');

  // Handle shutdown
  process.on('SIGINT', () => {
    coreClient.disconnect();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    coreClient.disconnect();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
