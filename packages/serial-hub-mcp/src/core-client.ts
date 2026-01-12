/**
 * IPC Client for MCP Server
 * 
 * Connects to UART Hub Core via Named Pipe / Unix Socket
 */

import * as net from 'node:net';
import { readFileSync, existsSync } from 'node:fs';
import {
  IpcMessage,
  IpcResponse,
  EndpointConfig,
  MessageFramer,
  serializeMessage,
  createRequest,
  getAppDataDir,
  getDefaultEndpointConfig,
} from '@uart-hub/shared';

type ResponseCallback = (response: IpcResponse) => void;

export class CoreClient {
  private socket: net.Socket | null = null;
  private framer: MessageFramer = new MessageFramer();
  private pendingRequests: Map<string, ResponseCallback> = new Map();
  private connected = false;
  private reconnecting = false;
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 20;
  private readonly reconnectDelay = 500; // 500ms

  /**
   * Connect to the core service
   */
  async connect(): Promise<void> {
    const endpoint = this.loadEndpoint();

    return new Promise((resolve, reject) => {
      this.socket = net.createConnection(endpoint.address, () => {
        this.connected = true;
        this.reconnectAttempts = 0;
        console.error('[MCP] Connected to UART Hub Core');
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
        console.error('[MCP] Disconnected from UART Hub Core');
        // Only attempt reconnection if not already reconnecting
        if (!this.reconnecting) {
          this.attemptReconnect();
        }
      });

      this.socket.on('error', (err) => {
        console.error('[MCP] Core connection error:', err.message);
        if (!this.connected) {
          reject(new Error(`Failed to connect to UART Hub Core: ${err.message}`));
        }
      });
    });
  }

  /**
   * Attempt to reconnect to the core service
   */
  private async attemptReconnect(): Promise<void> {
    if (this.reconnecting || this.reconnectAttempts >= this.maxReconnectAttempts) {
      return;
    }

    this.reconnecting = true;
    this.reconnectAttempts++;

    console.error(`[MCP] Attempting to reconnect... (${this.reconnectAttempts}/${this.maxReconnectAttempts})`);

    await new Promise(resolve => setTimeout(resolve, this.reconnectDelay));

    try {
      await this.connect();
      console.error('[MCP] Reconnected successfully');
      this.reconnecting = false;
    } catch (err) {
      this.reconnecting = false;
      if (this.reconnectAttempts < this.maxReconnectAttempts) {
        this.attemptReconnect();
      } else {
        console.error('[MCP] Max reconnection attempts reached. Core may be unavailable.');
      }
    }
  }

  /**
   * Load endpoint configuration
   */
  private loadEndpoint(): EndpointConfig {
    const appDir = getAppDataDir();
    const endpointPath = `${appDir}/endpoint.json`;

    if (existsSync(endpointPath)) {
      try {
        const content = readFileSync(endpointPath, 'utf-8');
        return JSON.parse(content) as EndpointConfig;
      } catch {
        console.error('[MCP] Failed to read endpoint file, using defaults');
      }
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
    }
    // Events are ignored in MCP server (we don't need real-time updates)
  }

  /**
   * Send a request and wait for response
   */
  async request<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.socket || !this.connected) {
      throw new Error('Not connected to UART Hub Core. Is the core service running?');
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
    this.reconnectAttempts = this.maxReconnectAttempts; // Prevent reconnection attempts
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
    this.connected = false;
    this.framer.clear();
    this.pendingRequests.clear();
  }
}
