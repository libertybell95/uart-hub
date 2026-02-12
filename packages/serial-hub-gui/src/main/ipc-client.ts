/**
 * IPC Client for connecting to UART Hub Core
 */

import * as net from 'node:net';
import { readFileSync, existsSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import {
  IpcMessage,
  IpcResponse,
  IpcEvent,
  EndpointConfig,
  MessageFramer,
  serializeMessage,
  createRequest,
  getAppDataDir,
  getDefaultEndpointConfig,
} from '@uart-hub/shared';

type ResponseCallback = (response: IpcResponse) => void;

export class IpcClient extends EventEmitter {
  private socket: net.Socket | null = null;
  private framer: MessageFramer = new MessageFramer();
  private pendingRequests: Map<string, ResponseCallback> = new Map();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private connected = false;

  /**
   * Connect to the core service
   */
  async connect(): Promise<void> {
    const endpoint = this.loadEndpoint();
    console.log(`[IPC Client] Attempting to connect to: ${endpoint.address}`);
    
    return new Promise((resolve, reject) => {
      this.socket = net.createConnection(endpoint.address);

      // Attach error handler first to prevent uncaught exceptions
      this.socket.on('error', (err) => {
        console.error('[IPC Client] Socket error:', err.message);
        if (!this.connected) {
          reject(err);
        }
      });

      this.socket.on('connect', () => {
        this.connected = true;
        console.log('[IPC Client] Connected to UART Hub Core');
        this.emit('connected');
        resolve();
      });

      this.socket.on('data', (data) => {
        console.log(`[IPC Client] Received data: ${data.length} bytes`);
        const messages = this.framer.addData(data.toString());
        console.log(`[IPC Client] Parsed ${messages.length} messages`);
        for (const msg of messages) {
          this.handleMessage(msg);
        }
      });

      this.socket.on('close', () => {
        this.connected = false;
        this.emit('disconnected');
        console.log('[IPC Client] Disconnected from UART Hub Core');
      });
    });
  }

  /**
   * Load endpoint configuration
   */
  private loadEndpoint(): EndpointConfig {
    const appDir = getAppDataDir();
    const endpointPath = `${appDir}/endpoint.json`;

    console.log(`[IPC Client] Loading endpoint from: ${endpointPath}`);
    if (existsSync(endpointPath)) {
      const content = readFileSync(endpointPath, 'utf-8');
      const endpoint = JSON.parse(content) as EndpointConfig;
      console.log(`[IPC Client] Endpoint loaded: ${endpoint.transport}://${endpoint.address}`);
      return endpoint;
    }

    console.log('[IPC Client] No endpoint file found, using default');
    return getDefaultEndpointConfig();
  }

  /**
   * Handle incoming message
   */
  private handleMessage(msg: IpcMessage): void {
    console.log(`[IPC Client] Handling message type: ${msg.type}`);
    if (msg.type === 'response') {
      const response = msg as IpcResponse;
      console.log(`[IPC Client] Response received (id: ${response.id}, ok: ${response.ok})`);
      const callback = this.pendingRequests.get(msg.id);
      if (callback) {
        this.pendingRequests.delete(msg.id);
        callback(response);
      } else {
        console.warn(`[IPC Client] No pending request found for response id: ${response.id}`);
      }
    } else if (msg.type === 'event') {
      const event = msg as IpcEvent;
      console.log(`[IPC Client] Event received: ${event.event}`);
      this.emit(event.event, event.data);
    }
  }

  /**
   * Send a request and wait for response
   */
  async request<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.socket || !this.connected) {
      throw new Error('Not connected to core');
    }

    const req = createRequest(method, params);
    console.log(`[IPC Client] Sending request: ${method} (id: ${req.id})`);

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(req.id);
        console.error(`[IPC Client] Request timeout: ${method} (id: ${req.id})`);
        reject(new Error(`Request timeout: ${method}`));
      }, 30000);

      this.pendingRequests.set(req.id, (response) => {
        clearTimeout(timeout);
        console.log(`[IPC Client] Request completed: ${method} (ok: ${response.ok})`);
        if (response.ok) {
          resolve(response.result as T);
        } else {
          console.error(`[IPC Client] Request error: ${method} - ${response.error?.message}`);
          reject(new Error(response.error?.message || 'Unknown error'));
        }
      });

      const serialized = serializeMessage(req);
      console.log(`[IPC Client] Writing ${serialized.length} bytes to socket`);
      this.socket!.write(serialized);
    });
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.connected;
  }

  /**
   * Disconnect from core
   */
  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }

    this.connected = false;
    this.framer.clear();
    this.pendingRequests.clear();
  }
}
