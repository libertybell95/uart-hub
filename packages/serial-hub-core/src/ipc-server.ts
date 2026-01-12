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
}

export class IpcServer {
  private server: net.Server | null = null;
  private clients: Map<string, ConnectedClient> = new Map();
  private handlers: Map<string, RequestHandler> = new Map();
  private endpointConfig: EndpointConfig;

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
        console.log(`IPC server listening on ${address}`);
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
    console.log(`Endpoint file written to ${endpointPath}`);
  }

  /**
   * Handle a new client connection
   */
  private handleConnection(socket: net.Socket): void {
    const clientId = randomUUID();
    const client: ConnectedClient = {
      id: clientId,
      socket,
      framer: new MessageFramer(),
    };

    this.clients.set(clientId, client);
    console.log(`Client connected: ${clientId}`);

    socket.on('data', (data) => {
      const messages = client.framer.addData(data.toString());
      for (const msg of messages) {
        this.handleMessage(client, msg);
      }
    });

    socket.on('close', () => {
      this.clients.delete(clientId);
      console.log(`Client disconnected: ${clientId}`);
    });

    socket.on('error', (err) => {
      console.error(`Client ${clientId} error:`, err.message);
      this.clients.delete(clientId);
    });
  }

  /**
   * Handle an incoming message
   */
  private async handleMessage(client: ConnectedClient, msg: IpcMessage): Promise<void> {
    if (msg.type !== 'request') {
      // We only handle requests from clients
      return;
    }

    const request = msg as IpcRequest;
    let response: IpcResponse;

    try {
      const handler = this.handlers.get(request.method);
      if (!handler) {
        response = createErrorResponse(
          request.id,
          ErrorCodes.UNKNOWN_METHOD,
          `Unknown method: ${request.method}`
        );
      } else {
        const result = await handler(request.params ?? {});
        response = createSuccessResponse(request.id, result);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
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
      client.socket.write(serializeMessage(msg));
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
          console.log('IPC server stopped');
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}
