/**
 * SQLite Database for UART Hub
 * 
 * Stores sessions, ports, and log lines using sql.js (pure JS SQLite)
 */

import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  Session,
  LogLine,
  LogDirection,
  DEFAULT_BATCH_SIZE,
  DEFAULT_BATCH_INTERVAL_MS,
  DEFAULT_RETENTION_DAYS,
  RETENTION_CHECK_INTERVAL_MS,
  getAppDataDir,
} from '@uart-hub/shared';

export interface PortRecord {
  id: string;
  path: string;
  label: string | null;
}

export class UartHubDatabase {
  private db!: SqlJsDatabase;
  private dbPath: string;
  private pendingLines: Array<{
    session_id: string;
    port_id: string;
    ts_host: number;
    dir: LogDirection;
    text: string;
  }> = [];
  private batchTimer: NodeJS.Timeout | null = null;
  private retentionTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private globalRetentionDays: number = DEFAULT_RETENTION_DAYS;
  private initialized = false;
  private readonly DB_QUERY_TIMEOUT_MS = 5000; // 5 seconds

  constructor(dbPath?: string) {
    this.dbPath = dbPath || `${getAppDataDir()}/uarthub.db`;
  }

  /**
   * Wrap a synchronous database operation with timeout protection
   */
  private withTimeout<T>(operation: () => T, operationName: string): T {
    let timeoutId: NodeJS.Timeout;
    let completed = false;
    
    // Set a timeout that will log a warning (we can't actually interrupt sync operations)
    timeoutId = setTimeout(() => {
      if (!completed) {
        console.warn(`Database operation '${operationName}' is taking longer than ${this.DB_QUERY_TIMEOUT_MS}ms`);
      }
    }, this.DB_QUERY_TIMEOUT_MS);
    
    try {
      const result = operation();
      completed = true;
      clearTimeout(timeoutId);
      return result;
    } catch (err) {
      completed = true;
      clearTimeout(timeoutId);
      throw err;
    }
  }

  /**
   * Initialize the database (must be called before use)
   */
  async init(): Promise<void> {
    if (this.initialized) return;

    // Ensure directory exists
    const dir = dirname(this.dbPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const SQL = await initSqlJs();

    // Load existing database or create new
    if (existsSync(this.dbPath)) {
      try {
        const buffer = readFileSync(this.dbPath);
        this.db = new SQL.Database(buffer);
      } catch (err) {
        console.error('Failed to load database, creating new:', err);
        this.db = new SQL.Database();
      }
    } else {
      this.db = new SQL.Database();
    }

    this.initSchema();
    this.startBatchTimer();
    this.startRetentionWorker();
    this.startAutoSave();
    this.initialized = true;
  }

  private initSchema(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        ended_at INTEGER,
        retention_days INTEGER,
        pinned INTEGER DEFAULT 0,
        metadata_json TEXT
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS ports (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        label TEXT
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS log_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        port_id TEXT NOT NULL,
        ts_host INTEGER NOT NULL,
        dir TEXT NOT NULL CHECK(dir IN ('RX', 'TX')),
        text TEXT NOT NULL
      )
    `);

    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_log_lines_session_port_ts 
        ON log_lines(session_id, port_id, ts_host)
    `);

    this.db.run(`
      CREATE INDEX IF NOT EXISTS idx_log_lines_session_ts 
        ON log_lines(session_id, ts_host)
    `);
  }

  /**
   * Save database to disk
   */
  private saveToDisk(): void {
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      writeFileSync(this.dbPath, buffer);
    } catch (err) {
      console.error('Failed to save database:', err);
    }
  }

  private startAutoSave(): void {
    // Save every 5 seconds if there are changes
    this.saveTimer = setInterval(() => {
      this.saveToDisk();
    }, 5000);
  }

  // =========================================================================
  // Session methods
  // =========================================================================

  createSession(
    id: string,
    name: string,
    retentionDays?: number,
    pinned: boolean = false,
    metadata?: Record<string, unknown>
  ): Session {
    const now = Date.now();
    const metadataJson = metadata ? JSON.stringify(metadata) : null;
    
    this.db.run(
      `INSERT INTO sessions (id, name, created_at, retention_days, pinned, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, name, now, retentionDays ?? null, pinned ? 1 : 0, metadataJson]
    );

    return {
      id,
      name,
      created_at: now,
      ended_at: null,
      retention_days: retentionDays ?? null,
      pinned,
      metadata_json: metadataJson,
    };
  }

  getSession(id: string): Session | null {
    return this.withTimeout(() => {
      const stmt = this.db.prepare('SELECT * FROM sessions WHERE id = ?');
      stmt.bind([id]);
      
      if (stmt.step()) {
        const row = stmt.getAsObject() as {
          id: string;
          name: string;
          created_at: number;
          ended_at: number | null;
          retention_days: number | null;
          pinned: number;
          metadata_json: string | null;
        };
        stmt.free();
        return {
          ...row,
          pinned: row.pinned === 1,
        };
      }
      
      stmt.free();
      return null;
    }, 'getSession');
  }

  endSession(id: string): boolean {
    this.db.run(
      `UPDATE sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL`,
      [Date.now(), id]
    );
    return this.db.getRowsModified() > 0;
  }

  setRetention(id: string, retentionDays: number | null): boolean {
    this.db.run(
      `UPDATE sessions SET retention_days = ? WHERE id = ?`,
      [retentionDays, id]
    );
    return this.db.getRowsModified() > 0;
  }

  pinSession(id: string, pinned: boolean): boolean {
    this.db.run(
      `UPDATE sessions SET pinned = ? WHERE id = ?`,
      [pinned ? 1 : 0, id]
    );
    return this.db.getRowsModified() > 0;
  }

  renameSession(id: string, newName: string): boolean {
    this.db.run(
      `UPDATE sessions SET name = ? WHERE id = ?`,
      [newName, id]
    );
    return this.db.getRowsModified() > 0;
  }

  deleteSession(id: string): boolean {
    // Delete logs first
    this.db.run('DELETE FROM log_lines WHERE session_id = ?', [id]);
    // Then delete session
    this.db.run('DELETE FROM sessions WHERE id = ?', [id]);
    return this.db.getRowsModified() > 0;
  }

  listSessions(
    limit: number = 100,
    includeOpen: boolean = true,
    pinnedOnly: boolean = false
  ): Session[] {
    let sql = 'SELECT * FROM sessions WHERE 1=1';
    const params: unknown[] = [];

    if (!includeOpen) {
      sql += ' AND ended_at IS NOT NULL';
    }
    if (pinnedOnly) {
      sql += ' AND pinned = 1';
    }

    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const results: Session[] = [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number | null)[]);
    
    while (stmt.step()) {
      const row = stmt.getAsObject() as {
        id: string;
        name: string;
        created_at: number;
        ended_at: number | null;
        retention_days: number | null;
        pinned: number;
        metadata_json: string | null;
      };
      results.push({
        ...row,
        pinned: row.pinned === 1,
      });
    }
    
    stmt.free();
    return results;
  }

  // =========================================================================
  // Port methods
  // =========================================================================

  upsertPort(id: string, path: string, label?: string): void {
    this.db.run(
      `INSERT OR REPLACE INTO ports (id, path, label) VALUES (?, ?, ?)`,
      [id, path, label ?? null]
    );
  }

  getPort(id: string): PortRecord | null {
    const stmt = this.db.prepare('SELECT * FROM ports WHERE id = ?');
    stmt.bind([id]);
    
    if (stmt.step()) {
      const row = stmt.getAsObject() as unknown as PortRecord;
      stmt.free();
      return row;
    }
    
    stmt.free();
    return null;
  }

  // =========================================================================
  // Log line methods
  // =========================================================================

  addLogLine(
    sessionId: string,
    portId: string,
    tsHost: number,
    dir: LogDirection,
    text: string
  ): void {
    this.pendingLines.push({
      session_id: sessionId,
      port_id: portId,
      ts_host: tsHost,
      dir,
      text,
    });

    if (this.pendingLines.length >= DEFAULT_BATCH_SIZE) {
      this.flushPendingLines();
    }
  }

  private flushPendingLines(): void {
    if (this.pendingLines.length === 0) return;

    const lines = this.pendingLines;
    this.pendingLines = [];

    for (const line of lines) {
      this.db.run(
        `INSERT INTO log_lines (session_id, port_id, ts_host, dir, text) VALUES (?, ?, ?, ?, ?)`,
        [line.session_id, line.port_id, line.ts_host, line.dir, line.text]
      );
    }
  }

  private startBatchTimer(): void {
    this.batchTimer = setInterval(() => {
      this.flushPendingLines();
    }, DEFAULT_BATCH_INTERVAL_MS);
  }

  tailLogs(
    sessionId: string,
    portId?: string,
    n: number = 100,
    dir: 'RX' | 'TX' | 'BOTH' = 'BOTH'
  ): LogLine[] {
    this.flushPendingLines();

    let sql = 'SELECT * FROM log_lines WHERE session_id = ?';
    const params: (string | number)[] = [sessionId];

    if (portId) {
      sql += ' AND port_id = ?';
      params.push(portId);
    }

    if (dir !== 'BOTH') {
      sql += ' AND dir = ?';
      params.push(dir);
    }

    sql += ' ORDER BY ts_host DESC, id DESC LIMIT ?';
    params.push(n);

    const results: LogLine[] = [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    
    while (stmt.step()) {
      results.push(stmt.getAsObject() as unknown as LogLine);
    }
    
    stmt.free();
    return results.reverse();
  }

  queryLogs(
    sessionId: string,
    sinceMs?: number,
    untilMs?: number,
    portId?: string,
    contains?: string,
    limit: number = 1000
  ): LogLine[] {
    this.flushPendingLines();

    let sql = 'SELECT * FROM log_lines WHERE session_id = ?';
    const params: (string | number)[] = [sessionId];

    if (portId) {
      sql += ' AND port_id = ?';
      params.push(portId);
    }

    if (sinceMs !== undefined) {
      sql += ' AND ts_host >= ?';
      params.push(sinceMs);
    }

    if (untilMs !== undefined) {
      sql += ' AND ts_host <= ?';
      params.push(untilMs);
    }

    if (contains) {
      sql += ' AND text LIKE ?';
      params.push(`%${contains}%`);
    }

    sql += ' ORDER BY ts_host ASC, id ASC LIMIT ?';
    params.push(limit);

    const results: LogLine[] = [];
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    
    while (stmt.step()) {
      results.push(stmt.getAsObject() as unknown as LogLine);
    }
    
    stmt.free();
    return results;
  }

  // =========================================================================
  // Retention worker
  // =========================================================================

  setGlobalRetentionDays(days: number): void {
    this.globalRetentionDays = days;
  }

  private startRetentionWorker(): void {
    this.retentionTimer = setInterval(() => {
      this.runRetentionSweep();
    }, RETENTION_CHECK_INTERVAL_MS);

    // Run once on startup after a short delay
    setTimeout(() => this.runRetentionSweep(), 5000);
  }

  private runRetentionSweep(): void {
    const now = Date.now();

    // Get all ended, non-pinned sessions
    const sessions: Array<{ id: string; ended_at: number; retention_days: number | null }> = [];
    const stmt = this.db.prepare(`
      SELECT id, ended_at, retention_days FROM sessions 
      WHERE pinned = 0 AND ended_at IS NOT NULL
    `);
    
    while (stmt.step()) {
      sessions.push(stmt.getAsObject() as { id: string; ended_at: number; retention_days: number | null });
    }
    stmt.free();

    const toDelete: string[] = [];

    for (const session of sessions) {
      const retentionDays = session.retention_days ?? this.globalRetentionDays;
      const thresholdMs = retentionDays * 24 * 60 * 60 * 1000;
      
      if (now - session.ended_at > thresholdMs) {
        toDelete.push(session.id);
      }
    }

    if (toDelete.length > 0) {
      for (const id of toDelete) {
        this.db.run('DELETE FROM log_lines WHERE session_id = ?', [id]);
        this.db.run('DELETE FROM sessions WHERE id = ?', [id]);
      }
      console.log(`Retention sweep: deleted ${toDelete.length} session(s)`);
      this.saveToDisk();
    }
  }

  // =========================================================================
  // Cleanup
  // =========================================================================

  close(): void {
    if (this.batchTimer) {
      clearInterval(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.retentionTimer) {
      clearInterval(this.retentionTimer);
      this.retentionTimer = null;
    }
    if (this.saveTimer) {
      clearInterval(this.saveTimer);
      this.saveTimer = null;
    }
    this.flushPendingLines();
    this.saveToDisk();
    this.db.close();
  }
}
