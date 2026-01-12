/**
 * Utility functions for IPC communication
 */

import { randomUUID } from 'node:crypto';
import { 
  IpcRequest, 
  IpcResponse, 
  IpcEvent, 
  IpcMessage,
  FRAME_DELIMITER 
} from './protocol.js';

/**
 * Generate a unique message ID
 */
export function generateMessageId(): string {
  return randomUUID();
}

/**
 * Create a request message
 */
export function createRequest(method: string, params?: Record<string, unknown>): IpcRequest {
  return {
    id: generateMessageId(),
    type: 'request',
    method,
    params,
  };
}

/**
 * Create a success response
 */
export function createSuccessResponse(id: string, result?: unknown): IpcResponse {
  return {
    id,
    type: 'response',
    ok: true,
    result,
  };
}

/**
 * Create an error response
 */
export function createErrorResponse(id: string, code: string, message: string): IpcResponse {
  return {
    id,
    type: 'response',
    ok: false,
    error: { code, message },
  };
}

/**
 * Create an event message
 */
export function createEvent(event: string, data: unknown): IpcEvent {
  return {
    id: generateMessageId(),
    type: 'event',
    event,
    data,
  };
}

/**
 * Serialize a message for transmission
 */
export function serializeMessage(msg: IpcMessage): string {
  return JSON.stringify(msg) + FRAME_DELIMITER;
}

/**
 * Message framer for handling incoming data streams
 */
export class MessageFramer {
  private buffer = '';

  /**
   * Add data to the buffer and extract complete messages
   */
  addData(data: string): IpcMessage[] {
    this.buffer += data;
    const messages: IpcMessage[] = [];
    
    let delimiterIndex: number;
    while ((delimiterIndex = this.buffer.indexOf(FRAME_DELIMITER)) !== -1) {
      const rawMessage = this.buffer.slice(0, delimiterIndex);
      this.buffer = this.buffer.slice(delimiterIndex + 1);
      
      if (rawMessage.trim()) {
        try {
          const parsed = JSON.parse(rawMessage) as IpcMessage;
          messages.push(parsed);
        } catch {
          // Invalid JSON, skip this message
          console.error('Invalid IPC message:', rawMessage);
        }
      }
    }
    
    return messages;
  }

  /**
   * Clear the buffer
   */
  clear(): void {
    this.buffer = '';
  }
}

/**
 * Error codes for IPC responses
 */
export const ErrorCodes = {
  INVALID_PARAMS: 'INVALID_PARAMS',
  NOT_FOUND: 'NOT_FOUND',
  PORT_ALREADY_OPEN: 'PORT_ALREADY_OPEN',
  PORT_NOT_OPEN: 'PORT_NOT_OPEN',
  PORT_ERROR: 'PORT_ERROR',
  SESSION_NOT_FOUND: 'SESSION_NOT_FOUND',
  SESSION_ALREADY_ENDED: 'SESSION_ALREADY_ENDED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  UNKNOWN_METHOD: 'UNKNOWN_METHOD',
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];
