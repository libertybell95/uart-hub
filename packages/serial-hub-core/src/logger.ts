/**
 * File Logger for Core Service
 * 
 * Features:
 * - Daily rotating log files (core-YYYY-MM-DD.log)
 * - Automatic cleanup of logs older than 7 days
 * - Runs cleanup on startup and daily at midnight
 */

import { existsSync, mkdirSync, appendFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { getAppDataDir } from '@uart-hub/shared';

const LOG_RETENTION_DAYS = 7;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

class FileLogger {
  private logDir: string;
  private logFile: string;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.logDir = join(getAppDataDir(), 'logs');
    this.logFile = join(this.logDir, `core-${this.getDateString()}.log`);
    this.ensureLogDir();
    this.cleanupOldLogs();
    this.startCleanupTimer();
  }

  private ensureLogDir(): void {
    if (!existsSync(this.logDir)) {
      mkdirSync(this.logDir, { recursive: true });
    }
  }

  /**
   * Delete log files older than LOG_RETENTION_DAYS
   */
  private cleanupOldLogs(): void {
    try {
      const now = Date.now();
      const maxAge = LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
      
      const files = readdirSync(this.logDir);
      let deletedCount = 0;

      for (const file of files) {
        if (file.startsWith('core-') && file.endsWith('.log')) {
          const filePath = join(this.logDir, file);
          const stats = statSync(filePath);
          const age = now - stats.mtimeMs;

          if (age > maxAge) {
            unlinkSync(filePath);
            deletedCount++;
            console.log(`[Logger] Deleted old log file: ${file}`);
          }
        }
      }

      if (deletedCount > 0) {
        console.log(`[Logger] Cleaned up ${deletedCount} old log file(s)`);
      }
    } catch (err) {
      console.error('[Logger] Failed to cleanup old logs:', err);
    }
  }

  /**
   * Start daily cleanup timer
   */
  private startCleanupTimer(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanupOldLogs();
    }, CLEANUP_INTERVAL_MS);
  }

  /**
   * Stop the cleanup timer (for shutdown)
   */
  stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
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
