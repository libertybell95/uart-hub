/**
 * File Logger for GUI Process
 */

import { existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAppDataDir } from '@uart-hub/shared';

class FileLogger {
  private logDir: string;
  private logFile: string;

  constructor() {
    this.logDir = join(getAppDataDir(), 'logs');
    this.logFile = join(this.logDir, `gui-${this.getDateString()}.log`);
    this.ensureLogDir();
    this.log('GUI logger initialized', { logFile: this.logFile });
  }

  private ensureLogDir(): void {
    if (!existsSync(this.logDir)) {
      mkdirSync(this.logDir, { recursive: true });
    }
  }

  private getDateString(): string {
    const now = new Date();
    return now.toISOString().split('T')[0]; // YYYY-MM-DD
  }

  private getTimestamp(): string {
    return new Date().toISOString();
  }

  private writeLog(level: string, message: string, ...args: unknown[]): void {
    const timestamp = this.getTimestamp();
    const formattedArgs = args.map(arg => 
      typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
    ).join(' ');
    const logMessage = `[${timestamp}] [${level}] ${message} ${formattedArgs}\n`;
    
    // Write to file
    try {
      appendFileSync(this.logFile, logMessage, 'utf-8');
    } catch (err) {
      // Fallback to console if file write fails
      console.error('Failed to write to log file:', err);
    }
    
    // Also write to console
    const consoleMessage = `[${level}] ${message}`;
    if (level === 'ERROR') {
      console.error(consoleMessage, ...args);
    } else {
      console.log(consoleMessage, ...args);
    }
  }

  log(message: string, ...args: unknown[]): void {
    this.writeLog('INFO', message, ...args);
  }

  error(message: string, ...args: unknown[]): void {
    this.writeLog('ERROR', message, ...args);
  }

  warn(message: string, ...args: unknown[]): void {
    this.writeLog('WARN', message, ...args);
  }

  debug(message: string, ...args: unknown[]): void {
    this.writeLog('DEBUG', message, ...args);
  }

  getLogFilePath(): string {
    return this.logFile;
  }
}

export const logger = new FileLogger();
