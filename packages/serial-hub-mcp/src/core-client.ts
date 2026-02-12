/**
 * IPC Client for MCP Server
 * 
 * Connects to UART Hub Core via Named Pipe / Unix Socket
 */

import * as net from 'node:net';
import { readFileSync, existsSync } from 'node:fs';
import { spawn, ChildProcess } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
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

// ESM compatibility for __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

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
  private coreProcess: ChildProcess | null = null;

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
   * Start the core service if not already running
   */
  async startCoreIfNeeded(): Promise<void> {
    // Try to connect multiple times before assuming core is not running
    const initialRetries = 3;
    const retryDelay = 1000; // 1 second between retries

    for (let i = 0; i < initialRetries; i++) {
      try {
        await this.connect();
        console.error('[MCP] Connected to existing core service');
        return;
      } catch (err) {
        if (i < initialRetries - 1) {
          console.error(`[MCP] Connection attempt ${i + 1}/${initialRetries} failed, retrying...`);
          await new Promise(resolve => setTimeout(resolve, retryDelay));
          this.disconnect();
        }
      }
    }

    // After retries, assume core is not running
    console.error('[MCP] Core not running after multiple connection attempts, attempting to start...');
    this.disconnect();

    // Find the core service - check multiple paths
    const possiblePaths = [
      // Production path (assuming MCP is installed globally or in node_modules)
      join(__dirname, '../../../serial-hub-core/dist/index.js'),
      // Alternative path
      join(__dirname, '../../serial-hub-core/dist/index.js'),
      // Development path from MCP package
      join(__dirname, '../../../serial-hub-core/dist/index.js'),
    ];

    let corePath: string | undefined;
    for (const p of possiblePaths) {
      if (existsSync(p)) {
        corePath = p;
        break;
      }
    }

    if (!corePath) {
      throw new Error(
        'Core service not found. Please ensure the core package is built and available.'
      );
    }

    console.error(`[MCP] Starting core from: ${corePath}`);
    this.coreProcess = spawn('node', [corePath], {
      stdio: 'ignore', // Don't inherit stdio - core logs would pollute MCP protocol
      detached: true,
      windowsHide: true,
    });

    // Detach so core can run independently
    this.coreProcess.unref();

    // Wait for core to start and create the named pipe
    const maxRetries = 10;
    const baseDelay = 500;

    for (let i = 0; i < maxRetries; i++) {
      await new Promise(resolve => setTimeout(resolve, baseDelay * (i + 1)));

      try {
        await this.connect();
        console.error('[MCP] Successfully connected to newly started core service');
        return;
      } catch (err) {
        console.error(`[MCP] Connection attempt ${i + 1}/${maxRetries} failed, retrying...`);
        this.disconnect();

        if (i === maxRetries - 1) {
          throw new Error(`Failed to connect to core service after ${maxRetries} attempts`);
        }
      }
    }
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
