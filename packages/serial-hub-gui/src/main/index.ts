/**
 * Electron Main Process
 */

import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import { join, dirname } from 'node:path';
import { spawn, ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { IpcClient } from './ipc-client.js';
import {
  IPC_METHODS,
  IPC_EVENTS,
  PortInfo,
  PortStatus,
  Session,
  LogLine,
  LogLineEvent,
  PortStatusEvent,
  NewlineMode,
} from '@uart-hub/shared';

// ESM compatibility for __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let ipcClient: IpcClient | null = null;
let coreProcess: ChildProcess | null = null;

/**
 * Create the main window
 */
function createWindow(): void {
  const preloadPath = join(__dirname, '../preload/index.js');
  console.log('Preload script path:', preloadPath);
  console.log('Preload exists:', existsSync(preloadPath));
  
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    icon: join(__dirname, '../../assets/icon.png'),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
  });

  // Load the renderer
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Open external links in browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

/**
 * Start the core service if not running
 */
async function startCoreService(): Promise<void> {
  // Check if core is already running by trying to connect
  ipcClient = new IpcClient();
  
  try {
    await ipcClient.connect();
    console.log('Connected to existing core service');
    return;
  } catch (err) {
    console.log('Core not running, starting...');
    // Disconnect and clean up failed client
    ipcClient.disconnect();
    ipcClient = null;
  }

  // Find the core service - check multiple paths
  const possiblePaths = [
    // Production bundled path (electron-builder extraResources)
    join(process.resourcesPath || '', 'core', 'index.js'),
    // Development path from GUI package
    join(__dirname, '../../../serial-hub-core/dist/index.js'),
    // Alternative development path
    join(__dirname, '../../serial-hub-core/dist/index.js'),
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
      'Core service not found. Please build the core package first:\n' +
      '  cd packages/serial-hub-core && pnpm build'
    );
  }

  console.log(`Starting core from: ${corePath}`);
  coreProcess = spawn('node', [corePath], {
    stdio: ['ignore', 'inherit', 'inherit'],
    detached: false,
    windowsHide: true,
  });

  // Wait for core to start and create the named pipe
  // Retry connection with exponential backoff
  const maxRetries = 10;
  const baseDelay = 500;
  
  for (let i = 0; i < maxRetries; i++) {
    await new Promise(resolve => setTimeout(resolve, baseDelay * (i + 1)));
    
    ipcClient = new IpcClient();
    
    try {
      await ipcClient.connect();
      console.log('Successfully connected to core service');
      return;
    } catch (err) {
      console.log(`Connection attempt ${i + 1}/${maxRetries} failed, retrying...`);
      ipcClient.disconnect();
      ipcClient = null;
      
      if (i === maxRetries - 1) {
        throw new Error(`Failed to connect to core service after ${maxRetries} attempts`);
      }
    }
  }
}

/**
 * Setup IPC handlers for renderer
 */
function setupIpcHandlers(): void {
  if (!ipcClient) return;

  // Forward events to renderer
  ipcClient.on(IPC_EVENTS.LOG_LINE, (data: LogLineEvent) => {
    mainWindow?.webContents.send('log-line', data);
  });

  ipcClient.on(IPC_EVENTS.PORT_STATUS, (data: PortStatusEvent) => {
    mainWindow?.webContents.send('port-status', data);
  });

  ipcClient.on(IPC_EVENTS.SESSION_ENDED, (data: { session_id: string }) => {
    mainWindow?.webContents.send('session-ended', data);
  });

  ipcClient.on(IPC_EVENTS.SESSION_CREATED, (data: { session_id: string; name: string }) => {
    mainWindow?.webContents.send('session-created', data);
  });

  ipcClient.on('disconnected', () => {
    mainWindow?.webContents.send('core-disconnected');
  });

  ipcClient.on('connected', () => {
    mainWindow?.webContents.send('core-connected');
  });

  // Port handlers
  ipcMain.handle('ports:list', async () => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request<PortInfo[]>(IPC_METHODS.PORTS_LIST);
    } catch (err) {
      console.error('ports:list error:', err);
      throw err;
    }
  });

  ipcMain.handle('ports:open', async (_, path: string, baud: number, sessionId: string) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.PORTS_OPEN, {
        path,
        baud,
        session_id: sessionId,
      });
    } catch (err) {
      console.error('ports:open error:', err);
      throw err;
    }
  });

  ipcMain.handle('ports:close', async (_, portId: string) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.PORTS_CLOSE, { port_id: portId });
    } catch (err) {
      console.error('ports:close error:', err);
      throw err;
    }
  });

  ipcMain.handle('ports:write', async (_, portId: string, text: string, newlineMode: NewlineMode) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.PORTS_WRITE, {
        port_id: portId,
        text,
        newline_mode: newlineMode,
      });
    } catch (err) {
      console.error('ports:write error:', err);
      throw err;
    }
  });

  ipcMain.handle('ports:status', async () => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request<PortStatus[]>(IPC_METHODS.PORTS_STATUS);
    } catch (err) {
      console.error('ports:status error:', err);
      throw err;
    }
  });

  // Session handlers
  ipcMain.handle('sessions:create', async (_, name: string, retentionDays?: number, pinned?: boolean) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request<Session>(IPC_METHODS.SESSIONS_CREATE, {
        name,
        retention_days: retentionDays,
        pinned,
      });
    } catch (err) {
      console.error('sessions:create error:', err);
      throw err;
    }
  });

  ipcMain.handle('sessions:end', async (_, sessionId: string) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.SESSIONS_END, { session_id: sessionId });
    } catch (err) {
      console.error('sessions:end error:', err);
      throw err;
    }
  });

  ipcMain.handle('sessions:pin', async (_, sessionId: string, pinned: boolean) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.SESSIONS_PIN, { session_id: sessionId, pinned });
    } catch (err) {
      console.error('sessions:pin error:', err);
      throw err;
    }
  });

  ipcMain.handle('sessions:list', async (_, limit?: number, includeOpen?: boolean) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request<Session[]>(IPC_METHODS.SESSIONS_LIST, {
        limit,
        include_open: includeOpen,
      });
    } catch (err) {
      console.error('sessions:list error:', err);
      throw err;
    }
  });

  ipcMain.handle('sessions:delete', async (_, sessionId: string) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.SESSIONS_DELETE, { session_id: sessionId });
    } catch (err) {
      console.error('sessions:delete error:', err);
      throw err;
    }
  });

  ipcMain.handle('sessions:rename', async (_, sessionId: string, newName: string) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.SESSIONS_RENAME, { 
        session_id: sessionId, 
        new_name: newName 
      });
    } catch (err) {
      console.error('sessions:rename error:', err);
      throw err;
    }
  });

  ipcMain.handle('sessions:setRetention', async (_, sessionId: string, retentionDays: number | null) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request(IPC_METHODS.SESSIONS_SET_RETENTION, { 
        session_id: sessionId, 
        retention_days: retentionDays 
      });
    } catch (err) {
      console.error('sessions:setRetention error:', err);
      throw err;
    }
  });

  // Log handlers
  ipcMain.handle('logs:tail', async (_, sessionId: string, portId?: string, n?: number) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request<LogLine[]>(IPC_METHODS.LOGS_TAIL, {
        session_id: sessionId,
        port_id: portId,
        n,
      });
    } catch (err) {
      console.error('logs:tail error:', err);
      throw err;
    }
  });

  ipcMain.handle('logs:query', async (_, sessionId: string, params: Record<string, unknown>) => {
    try {
      if (!ipcClient) throw new Error('Core not connected');
      return await ipcClient.request<LogLine[]>(IPC_METHODS.LOGS_QUERY, {
        session_id: sessionId,
        ...params,
      });
    } catch (err) {
      console.error('logs:query error:', err);
      throw err;
    }
  });
}

/**
 * App initialization
 */
app.whenReady().then(async () => {
  try {
    await startCoreService();
    setupIpcHandlers();
    createWindow();
  } catch (err) {
    console.error('Failed to initialize:', err);
    await dialog.showErrorBox(
      'UART Hub Startup Error',
      `Failed to initialize application:\n\n${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

app.on('before-quit', () => {
  ipcClient?.disconnect();
  
  if (coreProcess) {
    // Don't kill the core process - let it run independently
    coreProcess.unref();
  }
});
