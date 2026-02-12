/**
 * IPC Server for UART Hub Core
 * 
 * Handles communication with GUI and MCP clients over Named Pipes (Windows)
 * or Unix Domain Sockets (macOS/Linux).
 */

import * as net from 'node:net';
import { mkdirSync, existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { logger } from './logger.js';
import {
  IpcMessage,
  IpcRequest,
  IpcResponse,
  IpcEvent,
  EndpointConfig,
  MessageFramer,
  serializeMessage,
  createSuccessResponse,
  createErrorResponse,
  createEvent,
  ErrorCodes,
  getDefaultEndpointConfig,
  getAppDataDir,
} from '@uart-hub/shared';

type RequestHandler = (params: Record<string, unknown>) => Promise<unknown> | unknown;

interface ConnectedClient {
  id: string;
  socket: net.Socket;
  framer: MessageFramer;
  clientType?: 'gui' | 'mcp' | 'unknown';
}

export class IpcServer {
  private server: net.Server | null = null;
  private clients: Map<string, ConnectedClient> = new Map();
  private handlers: Map<string, RequestHandler> = new Map();
  private endpointConfig: EndpointConfig;
  private connectionAttempts: Map<string, number[]> = new Map();
  private readonly MAX_CONNECTIONS_PER_MINUTE = 20;

  constructor(endpointConfig?: EndpointConfig) {
    this.endpointConfig = endpointConfig ?? getDefaultEndpointConfig();
  }

  /**
   * Register a method handler
   */
  registerHandler(method: string, handler: RequestHandler): void {
    this.handlers.set(method, handler);
  }

  /**
   * Start the IPC server
   */
  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => {
        this.handleConnection(socket);
      });

      this.server.on('error', (err) => {
        reject(err);
      });

      const { transport, address } = this.endpointConfig;

      if (transport === 'unix') {
        // Ensure directory exists and remove old socket
        const dir = dirname(address);
        if (!existsSync(dir)) {
          mkdirSync(dir, { recursive: true });
        }
        if (existsSync(address)) {
          unlinkSync(address);
        }
      }

      this.server.listen(address, () => {
        logger.log(`IPC server listening on ${address}`);
        this.writeEndpointFile();
        resolve();
      });
    });
  }

  /**
   * Write endpoint discovery file
   */
  private writeEndpointFile(): void {
    const appDir = getAppDataDir();
    if (!existsSync(appDir)) {
      mkdirSync(appDir, { recursive: true });
    }

    const endpointPath = `${appDir}/endpoint.json`;
    writeFileSync(endpointPath, JSON.stringify(this.endpointConfig, null, 2));
    logger.log(`Endpoint file written to ${endpointPath}`);
  }

  /**
   * Check if a client should be rate limited
   */
  private isRateLimited(clientId: string): boolean {
    const now = Date.now();
    const attempts = this.connectionAttempts.get(clientId) || [];
    const recentAttempts = attempts.filter(t => now - t < 60000); // Last minute
    
    if (recentAttempts.length >= this.MAX_CONNECTIONS_PER_MINUTE) {
      return true;
    }
    
    recentAttempts.push(now);
    this.connectionAttempts.set(clientId, recentAttempts);
    return false;
  }

  /**
   * Handle a new client connection
   */
  private handleConnection(socket: net.Socket): void {
    const clientId = randomUUID();
    
    // Rate limit check (using remote address if available)
    const remoteKey = socket.remoteAddress || clientId;
    if (this.isRateLimited(remoteKey)) {
      logger.warn(`[IPC Server] Rate limit exceeded for ${remoteKey}, closing connection`);
      socket.destroy();
      return;
    }
    
    const client: ConnectedClient = {
      id: clientId,
      socket,
      framer: new MessageFramer(),
    };

    this.clients.set(clientId, client);
    logger.log(`[IPC Server] Client connected: ${clientId} (total clients: ${this.clients.size})`);

    socket.on('data', (data) => {
      logger.log(`[IPC Server] Received data from client ${clientId}: ${data.length} bytes`);
      const messages = client.framer.addData(data.toString());
      logger.log(`[IPC Server] Parsed ${messages.length} messages from client ${clientId}`);
      for (const msg of messages) {
        this.handleMessage(client, msg);
      }
    });

    socket.on('close', () => {
      this.clients.delete(clientId);
      logger.log(`Client disconnected: ${clientId} (type: ${client.clientType || 'unknown'})`);
    });

    socket.on('error', (err) => {
      logger.error(`Client ${clientId} error:`, err.message);
      this.clients.delete(clientId);
    });
  }

  /**
   * Handle an incoming message
   */
  private async handleMessage(client: ConnectedClient, msg: IpcMessage): Promise<void> {
    if (msg.type !== 'request') {
      // We only handle requests from clients
      logger.log(`[IPC Server] Received non-request message type: ${msg.type}`);
      return;
    }

    const request = msg as IpcRequest;
    logger.log(`[IPC Server] Received request: ${request.method} (id: ${request.id}, client: ${client.id})`);
    let response: IpcResponse;

    try {
      const handler = this.handlers.get(request.method);
      if (!handler) {
        logger.warn(`[IPC Server] No handler for method: ${request.method}`);
        response = createErrorResponse(
          request.id,
          ErrorCodes.UNKNOWN_METHOD,
          `Unknown method: ${request.method}`
        );
      } else {
        // Pass client_id in params for handlers that need it
        const paramsWithClient = { 
          ...request.params, 
          __client_id: client.id 
        };
        
        // Add timeout to prevent handlers from blocking indefinitely
        const HANDLER_TIMEOUT_MS = 30000; // 30 seconds
        const result = await Promise.race([
          handler(paramsWithClient),
          new Promise<never>((_, reject) => 
            setTimeout(() => reject(new Error(`Handler timeout: ${request.method} took longer than ${HANDLER_TIMEOUT_MS}ms`)), HANDLER_TIMEOUT_MS)
          )
        ]);
        
        logger.log(`[IPC Server] Handler completed for ${request.method}`);
        response = createSuccessResponse(request.id, result);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.error(`[IPC Server] Handler error for ${request.method}:`, error);
      response = createErrorResponse(
        request.id,
        ErrorCodes.INTERNAL_ERROR,
        error.message
      );
    }

    this.sendToClient(client, response);
  }

  /**
   * Send a message to a specific client
   */
  private sendToClient(client: ConnectedClient, msg: IpcMessage): void {
    if (client.socket.writable) {
      const serialized = serializeMessage(msg);
      logger.log(`[IPC Server] Sending response to client ${client.id}: ${msg.type} (${serialized.length} bytes)`);
      client.socket.write(serialized);
    } else {
      logger.warn(`[IPC Server] Cannot send to client ${client.id}: socket not writable`);
    }
  }

  /**
   * Broadcast an event to all connected clients
   */
  broadcast(event: string, data: unknown): void {
    const eventMsg: IpcEvent = createEvent(event, data);
    const serialized = serializeMessage(eventMsg);

    for (const client of this.clients.values()) {
      if (client.socket.writable) {
        client.socket.write(serialized);
      }
    }
  }

  /**
   * Get the number of connected clients
   */
  getClientCount(): number {
    return this.clients.size;
  }

  /**
   * Check if a GUI client is connected
   */
  isGuiConnected(): boolean {
    for (const client of this.clients.values()) {
      if (client.clientType === 'gui') {
        return true;
      }
    }
    return false;
  }

  /**
   * Mark a client as GUI
   */
  markClientAsGui(clientId: string): void {
    const client = this.clients.get(clientId);
    if (client) {
      client.clientType = 'gui';
      logger.log(`Client ${clientId} marked as GUI`);
    }
  }

  /**
   * Mark a client as MCP
   */
  markClientAsMcp(clientId: string): void {
    const client = this.clients.get(clientId);
    if (client) {
      client.clientType = 'mcp';
      logger.log(`Client ${clientId} marked as MCP`);
    }
  }

  /**
   * Stop the server
   */
  async stop(): Promise<void> {
    return new Promise((resolve) => {
      // Close all client connections
      for (const client of this.clients.values()) {
        client.socket.destroy();
      }
      this.clients.clear();

      if (this.server) {
        this.server.close(() => {
          this.server = null;
          logger.log('IPC server stopped');
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}
