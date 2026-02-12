/**
 * Electron Main Process
 */

import { app, BrowserWindow, ipcMain, shell, dialog } from 'electron';
import { join, dirname } from 'node:path';
import { spawn, ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { IpcClient } from './ipc-client.js';
import { logger } from './logger.js';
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
let isInitializing = true; // Flag to prevent premature quit during startup

/**
 * Create the main window
 */
function createWindow(): void {
  const preloadPath = join(__dirname, '../preload/index.js');
  logger.log('Preload script path:', preloadPath);
  logger.log('Preload exists:', existsSync(preloadPath));
  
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
    show: false, // Wait for ready-to-show event
  });

  // Load the renderer
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    const htmlPath = join(__dirname, '../renderer/index.html');
    logger.log('Loading renderer from:', htmlPath);
    logger.log('Renderer HTML exists:', existsSync(htmlPath));
    mainWindow.loadFile(htmlPath);
  }

  mainWindow.on('ready-to-show', () => {
    logger.log('Window ready to show');
    mainWindow?.show();
    isInitializing = false; // Initialization complete when window is shown
    logger.log('Initialization complete');
  });
  
  mainWindow.webContents.on('did-finish-load', () => {
    logger.log('Renderer finished loading');
  });
  
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    logger.error('Failed to load renderer:', errorCode, errorDescription);
  });
  
  mainWindow.webContents.on('crashed', () => {
    logger.error('Renderer process crashed');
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
  logger.log('[GUI] Checking for existing core service...');
  // Check if core is already running by trying to connect
  ipcClient = new IpcClient();
  
  try {
    await ipcClient.connect();
    logger.log('[GUI] Connected to existing core service');
    // Notify core that GUI is connected (non-blocking)
    ipcClient.request(IPC_METHODS.GUI_CONNECTED).catch((err) => {
      logger.warn('[GUI] Failed to notify core of GUI connection:', err);
    });
    return;
  } catch (err) {
    logger.log('[GUI] Core not running, starting new instance...');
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

  logger.log(`[GUI] Starting core from: ${corePath}`);
  coreProcess = spawn('node', [corePath], {
    stdio: ['ignore', 'pipe', 'pipe'], // Capture stdout and stderr
    detached: true,
    windowsHide: true,
  });
  
  logger.log(`[GUI] Core process spawned with PID: ${coreProcess.pid}`);
  
  // Forward core logs to console
  if (coreProcess.stdout) {
    coreProcess.stdout.on('data', (data) => {
      logger.log(`[Core Output] ${data.toString().trim()}`);
    });
  }
  
  if (coreProcess.stderr) {
    coreProcess.stderr.on('data', (data) => {
      logger.error(`[Core Error] ${data.toString().trim()}`);
    });
  }
  
  coreProcess.on('error', (err) => {
    logger.error(`[GUI] Core process error:`, err);
  });
  
  coreProcess.on('exit', (code, signal) => {
    logger.log(`[GUI] Core process exited with code ${code}, signal ${signal}`);
    coreProcess = null;
  });
  
  // Detach immediately so core can run independently
  coreProcess.unref();

  // Wait for core to start and create the named pipe
  // Retry connection with exponential backoff
  const maxRetries = 10;
  const baseDelay = 500;
  
  logger.log(`[GUI] Waiting for core to start, will retry up to ${maxRetries} times...`);
  for (let i = 0; i < maxRetries; i++) {
    const delay = baseDelay * (i + 1);
    logger.log(`[GUI] Waiting ${delay}ms before connection attempt ${i + 1}/${maxRetries}...`);
    await new Promise(resolve => setTimeout(resolve, delay));
    
    ipcClient = new IpcClient();
    
    try {
      await ipcClient.connect();
      logger.log('[GUI] Successfully connected to core service');
      // Notify core that GUI is connected (non-blocking)
      ipcClient.request(IPC_METHODS.GUI_CONNECTED).catch((err) => {
        logger.warn('[GUI] Failed to notify core of GUI connection:', err);
      });
      return;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.log(`[GUI] Connection attempt ${i + 1}/${maxRetries} failed: ${error.message}`);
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
  logger.log('[GUI] Setting up IPC handlers...');
  if (!ipcClient) {
    logger.warn('[GUI] Cannot setup IPC handlers: ipcClient is null');
    return;
  }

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
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

app.on('quit', () => {
  console.log('App quit event');
});

app.whenReady().then(async () => {
  logger.log('='.repeat(80));
  logger.log('App ready, initializing...');
  logger.log('GUI Log file:', logger.getLogFilePath());
  logger.log('='.repeat(80));
  try {
    logger.log('Starting core service...');
    await startCoreService();
    logger.log('Setting up IPC handlers...');
    setupIpcHandlers();
    logger.log('Creating window...');
    createWindow();
    logger.log('Window created successfully');
    // Don't set isInitializing = false here - wait for window to be ready
  } catch (err) {
    logger.error('Failed to initialize:', err);
    isInitializing = false;
    await dialog.showErrorBox(
      'UART Hub Startup Error',
      `Failed to initialize application:\n\n${err instanceof Error ? err.message : String(err)}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  // Don't quit during initialization
  if (isInitializing) {
    console.log('Windows closed during initialization, ignoring');
    return;
  }
  // Always quit when all windows are closed (even on macOS for this app)
  // This will trigger the before-quit handler where we show the dialog
  app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

let isQuitting = false;

app.on('before-quit', async (event) => {
  // Only handle once
  if (isQuitting) {
    return;
  }
  
  event.preventDefault();
  isQuitting = true;
  
  if (ipcClient) {
    const result = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Keep Core Running', 'Shutdown Core'],
      defaultId: 0,
      title: 'Shutdown Core Service?',
      message: 'Do you want to shutdown the UART Hub core service?',
      detail: 'If you keep the core running, the MCP server can continue to use it. Otherwise, the core will be shutdown.',
    });

    const shutdownCore = result.response === 1;

    // Notify core that GUI is disconnecting
    try {
      await ipcClient.request(IPC_METHODS.GUI_DISCONNECTED);
    } catch (err) {
      console.warn('Failed to notify core of GUI disconnection:', err);
    }

    // Disconnect the IPC client
    ipcClient.disconnect();
    ipcClient = null;

    if (shutdownCore) {
      // Request core shutdown via IPC (it should accept since GUI is disconnected)
      try {
        const tempClient = new IpcClient();
        await tempClient.connect();
        await tempClient.request(IPC_METHODS.SHUTDOWN, { requesting_client: 'gui' });
        tempClient.disconnect();
      } catch (err) {
        console.warn('Failed to request core shutdown:', err);
        // Force kill if IPC fails
        if (coreProcess && !coreProcess.killed) {
          coreProcess.kill();
        }
      }
    }
    // If not shutting down core, it's already detached and will continue running
  }
  
  // Now really quit
  app.quit();
});
