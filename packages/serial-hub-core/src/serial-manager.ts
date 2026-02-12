/**
 * Serial Port Manager
 * 
 * Handles opening, closing, and communicating with serial ports.
 * Implements RX line framing and TX writing.
 */

import { SerialPort } from 'serialport';
import { EventEmitter } from 'node:events';
import {
  PortInfo,
  PortOpenOptions,
  PortStatus,
  PortState,
  LogDirection,
  NewlineMode,
  DEFAULT_MAX_LINE_BYTES,
  DEFAULT_FLUSH_TIMEOUT_MS,
} from '@uart-hub/shared';

interface ManagedPort {
  port: SerialPort;
  portId: string;
  path: string;
  baud: number;
  sessionId: string;
  state: PortState;
  lineBuffer: Buffer;
  flushTimer: NodeJS.Timeout | null;
}

export interface LineEvent {
  portId: string;
  sessionId: string;
  timestamp: number;
  dir: LogDirection;
  text: string;
}

export interface StatusEvent {
  portId: string;
  path: string;
  state: PortState;
  error?: string;
}

export class SerialManager extends EventEmitter {
  private ports: Map<string, ManagedPort> = new Map();
  private maxLineBytes: number;
  private flushTimeoutMs: number;
  private cachedPorts: PortInfo[] = [];

  constructor(
    maxLineBytes: number = DEFAULT_MAX_LINE_BYTES,
    flushTimeoutMs: number = DEFAULT_FLUSH_TIMEOUT_MS
  ) {
    super();
    this.maxLineBytes = maxLineBytes;
    this.flushTimeoutMs = flushTimeoutMs;
  }

  /**
   * List available serial ports
   */
  async listPorts(): Promise<PortInfo[]> {
    const LIST_TIMEOUT_MS = 10000; // 10 seconds
    
    try {
      const ports = await Promise.race([
        SerialPort.list(),
        new Promise<never>((_, reject) => 
          setTimeout(() => reject(new Error('SerialPort.list() timeout - device enumeration took too long')), LIST_TIMEOUT_MS)
        )
      ]);
      
      const portList = ports.map(p => ({
        port_id: this.generatePortId(p.path),
        path: p.path,
        manufacturer: p.manufacturer,
        serialNumber: p.serialNumber,
        vendorId: p.vendorId,
        productId: p.productId,
        pnpId: p.pnpId,
        locationId: p.locationId,
      }));
      
      // Cache successful results for graceful degradation
      this.cachedPorts = portList;
      return portList;
    } catch (err) {
      console.error('Failed to list serial ports, returning cached results:', err);
      // Return cached results if available, otherwise rethrow
      if (this.cachedPorts.length > 0) {
        console.log(`Returning ${this.cachedPorts.length} cached ports`);
        return this.cachedPorts;
      }
      throw err;
    }
  }

  /**
   * Generate a stable port ID from the path
   */
  private generatePortId(path: string): string {
    // Create a simple hash-like ID from the path
    return path.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
  }

  /**
   * Open a serial port
   */
  async openPort(
    path: string,
    baud: number,
    sessionId: string,
    options?: PortOpenOptions
  ): Promise<string> {
    const portId = this.generatePortId(path);

    if (this.ports.has(portId)) {
      throw new Error(`Port ${path} is already open`);
    }

    return new Promise((resolve, reject) => {
      const port = new SerialPort({
        path,
        baudRate: baud,
        dataBits: options?.dataBits ?? 8,
        stopBits: options?.stopBits ?? 1,
        parity: options?.parity ?? 'none',
        rtscts: options?.rtscts ?? false,
        xon: options?.xon ?? false,
        xoff: options?.xoff ?? false,
        autoOpen: false,
      });

      const managedPort: ManagedPort = {
        port,
        portId,
        path,
        baud,
        sessionId,
        state: 'opening',
        lineBuffer: Buffer.alloc(0),
        flushTimer: null,
      };

      this.ports.set(portId, managedPort);
      this.emitStatus(managedPort);

      port.open((err) => {
        if (err) {
          this.ports.delete(portId);
          managedPort.state = 'error';
          this.emitStatus(managedPort, err.message);
          reject(err);
          return;
        }

        managedPort.state = 'open';
        this.emitStatus(managedPort);
        this.setupPortHandlers(managedPort);
        resolve(portId);
      });
    });
  }

  /**
   * Close a serial port
   */
  async closePort(portId: string): Promise<void> {
    const managed = this.ports.get(portId);
    if (!managed) {
      throw new Error(`Port ${portId} is not open`);
    }

    return new Promise((resolve, reject) => {
      // Flush any remaining data
      this.flushLineBuffer(managed);

      if (managed.flushTimer) {
        clearTimeout(managed.flushTimer);
        managed.flushTimer = null;
      }

      managed.port.close((err) => {
        this.ports.delete(portId);
        managed.state = 'closed';
        this.emitStatus(managed);

        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  /**
   * Write data to a port
   */
  async write(portId: string, text: string, newlineMode: NewlineMode): Promise<void> {
    const managed = this.ports.get(portId);
    if (!managed) {
      throw new Error(`Port ${portId} is not open`);
    }

    if (managed.state !== 'open') {
      throw new Error(`Port ${portId} is not ready (state: ${managed.state})`);
    }

    let data = text;
    switch (newlineMode) {
      case 'LF':
        data += '\n';
        break;
      case 'CR':
        data += '\r';
        break;
      case 'CRLF':
        data += '\r\n';
        break;
      case 'NONE':
        // No newline added
        break;
    }

    return new Promise((resolve, reject) => {
      managed.port.write(data, (err) => {
        if (err) {
          reject(err);
          return;
        }

        // Emit TX log event
        this.emit('line', {
          portId: managed.portId,
          sessionId: managed.sessionId,
          timestamp: Date.now(),
          dir: 'TX',
          text: data,
        } satisfies LineEvent);

        resolve();
      });
    });
  }

  /**
   * Get status of a specific port
   */
  getPortStatus(portId: string): PortStatus | null {
    const managed = this.ports.get(portId);
    if (!managed) return null;

    return {
      port_id: managed.portId,
      path: managed.path,
      state: managed.state,
      baud: managed.baud,
      session_id: managed.sessionId,
    };
  }

  /**
   * Get status of all open ports
   */
  getAllPortStatus(): PortStatus[] {
    return Array.from(this.ports.values()).map(m => ({
      port_id: m.portId,
      path: m.path,
      state: m.state,
      baud: m.baud,
      session_id: m.sessionId,
    }));
  }

  /**
   * Setup event handlers for a port
   */
  private setupPortHandlers(managed: ManagedPort): void {
    managed.port.on('data', (data: Buffer) => {
      this.handleData(managed, data);
    });

    managed.port.on('error', (err) => {
      console.error(`Port ${managed.path} error:`, err.message);
      managed.state = 'error';
      this.emitStatus(managed, err.message);
    });

    managed.port.on('close', () => {
      if (managed.flushTimer) {
        clearTimeout(managed.flushTimer);
        managed.flushTimer = null;
      }
      this.flushLineBuffer(managed);
      this.ports.delete(managed.portId);
      managed.state = 'closed';
      this.emitStatus(managed);
    });
  }

  /**
   * Handle incoming data and frame into lines
   */
  private handleData(managed: ManagedPort, data: Buffer): void {
    managed.lineBuffer = Buffer.concat([managed.lineBuffer, data]);

    // Reset flush timer
    if (managed.flushTimer) {
      clearTimeout(managed.flushTimer);
    }
    managed.flushTimer = setTimeout(() => {
      this.flushLineBuffer(managed);
    }, this.flushTimeoutMs);

    // Process complete lines
    this.processLineBuffer(managed);
  }

  /**
   * Process the line buffer, extracting complete lines
   */
  private processLineBuffer(managed: ManagedPort): void {
    let searchStart = 0;

    while (searchStart < managed.lineBuffer.length) {
      // Check for max line size overflow
      if (managed.lineBuffer.length >= this.maxLineBytes) {
        const line = managed.lineBuffer.subarray(0, this.maxLineBytes).toString('utf8');
        managed.lineBuffer = managed.lineBuffer.subarray(this.maxLineBytes);
        this.emitLine(managed, line);
        searchStart = 0;
        continue;
      }

      // Find newline characters
      let newlineIndex = -1;
      let newlineLength = 1;

      for (let i = searchStart; i < managed.lineBuffer.length; i++) {
        const byte = managed.lineBuffer[i];
        
        // Check for \r\n
        if (byte === 0x0D && i + 1 < managed.lineBuffer.length && managed.lineBuffer[i + 1] === 0x0A) {
          newlineIndex = i;
          newlineLength = 2;
          break;
        }
        
        // Check for \n or \r
        if (byte === 0x0A || byte === 0x0D) {
          newlineIndex = i;
          newlineLength = 1;
          break;
        }
      }

      if (newlineIndex === -1) {
        break; // No complete line found
      }

      // Extract the line (including trailing whitespace but not the newline itself)
      const line = managed.lineBuffer.subarray(0, newlineIndex).toString('utf8');
      managed.lineBuffer = managed.lineBuffer.subarray(newlineIndex + newlineLength);
      this.emitLine(managed, line);
      searchStart = 0;
    }
  }

  /**
   * Flush any remaining data in the buffer as a line
   */
  private flushLineBuffer(managed: ManagedPort): void {
    if (managed.flushTimer) {
      clearTimeout(managed.flushTimer);
      managed.flushTimer = null;
    }

    if (managed.lineBuffer.length > 0) {
      const line = managed.lineBuffer.toString('utf8');
      managed.lineBuffer = Buffer.alloc(0);
      this.emitLine(managed, line);
    }
  }

  /**
   * Emit a line event
   */
  private emitLine(managed: ManagedPort, text: string): void {
    this.emit('line', {
      portId: managed.portId,
      sessionId: managed.sessionId,
      timestamp: Date.now(),
      dir: 'RX',
      text,
    } satisfies LineEvent);
  }

  /**
   * Emit a status event
   */
  private emitStatus(managed: ManagedPort, error?: string): void {
    this.emit('status', {
      portId: managed.portId,
      path: managed.path,
      state: managed.state,
      error,
    } satisfies StatusEvent);
  }

  /**
   * Close all ports
   */
  async closeAll(): Promise<void> {
    const closePromises = Array.from(this.ports.keys()).map(portId => 
      this.closePort(portId).catch(err => {
        console.error(`Error closing port ${portId}:`, err.message);
      })
    );
    await Promise.all(closePromises);
  }
}
