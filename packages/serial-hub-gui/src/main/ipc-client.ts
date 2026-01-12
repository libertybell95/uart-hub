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
    
    return new Promise((resolve, reject) => {
      this.socket = net.createConnection(endpoint.address);

      // Attach error handler first to prevent uncaught exceptions
      this.socket.on('error', (err) => {
        if (!this.connected) {
          reject(err);
        }
      });

      this.socket.on('connect', () => {
        this.connected = true;
        console.log('Connected to UART Hub Core');
        this.emit('connected');
        resolve();
      });

      this.socket.on('data', (data) => {
        const messages = this.framer.addData(data.toString());
        for (const msg of messages) {
          this.handleMessage(msg);
        }
      });

      this.socket.on('close', () => {
        this.connected = false;
        this.emit('disconnected');
        console.log('Disconnected from UART Hub Core');
      });
    });
  }

  /**
   * Load endpoint configuration
   */
  private loadEndpoint(): EndpointConfig {
    const appDir = getAppDataDir();
    const endpointPath = `${appDir}/endpoint.json`;

    if (existsSync(endpointPath)) {
      const content = readFileSync(endpointPath, 'utf-8');
      return JSON.parse(content) as EndpointConfig;
    }

    return getDefaultEndpointConfig();
  }

  /**
   * Handle incoming message
   */
  private handleMessage(msg: IpcMessage): void {
    if (msg.type === 'response') {
      const callback = this.pendingRequests.get(msg.id);
      if (callback) {
        this.pendingRequests.delete(msg.id);
        callback(msg as IpcResponse);
      }
    } else if (msg.type === 'event') {
      const event = msg as IpcEvent;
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

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(req.id);
        reject(new Error(`Request timeout: ${method}`));
      }, 30000);

      this.pendingRequests.set(req.id, (response) => {
        clearTimeout(timeout);
        if (response.ok) {
          resolve(response.result as T);
        } else {
          reject(new Error(response.error?.message || 'Unknown error'));
        }
      });

      this.socket!.write(serializeMessage(req));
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
