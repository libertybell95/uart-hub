/**
 * UART Hub GUI - Main Renderer Entry Point
 */

import { Terminal } from './terminal';
import './types';
import { formatLogLine } from './colorizer';
import type { PortInfo, Session, LogLineEvent, NewlineMode } from '@uart-hub/shared';

// State
let terminal: Terminal;
let currentSession: Session | null = null;
let currentPortId: string | null = null;
let availablePorts: PortInfo[] = [];
let isConnected = false;
let showTimestamps = false;
let localEcho = false;
let lineWrap = true;
let logHistory: Array<{ text: string; dir: 'RX' | 'TX'; ts: number; formatted: string }> = [];

// DOM Elements
const portSelect = document.getElementById('port-select') as HTMLSelectElement;
const baudSelect = document.getElementById('baud-select') as HTMLSelectElement;
const refreshPortsBtn = document.getElementById('refresh-ports') as HTMLButtonElement;
const connectBtn = document.getElementById('connect-btn') as HTMLButtonElement;
const sessionRetentionInput = document.getElementById('session-retention') as HTMLInputElement;
const endSessionBtn = document.getElementById('end-session-btn') as HTMLButtonElement;
const activeSessionDiv = document.getElementById('active-session') as HTMLElement;
const togglePinBtn = document.getElementById('toggle-pin-btn') as HTMLButtonElement;
const sessionActiveControls = document.getElementById('session-active-controls') as HTMLDivElement;
const showTimestampsInput = document.getElementById('show-timestamps') as HTMLInputElement;
const localEchoInput = document.getElementById('local-echo') as HTMLInputElement;
const lineWrapInput = document.getElementById('line-wrap') as HTMLInputElement;
const clearConsoleBtn = document.getElementById('clear-console') as HTMLButtonElement;
const commandInput = document.getElementById('command-input') as HTMLInputElement;
const newlineModeSelect = document.getElementById('newline-mode') as HTMLSelectElement;
const sendBtn = document.getElementById('send-btn') as HTMLButtonElement;
const connectionStatus = document.getElementById('connection-status') as HTMLDivElement;
const statusDot = connectionStatus.querySelector('.status-dot') as HTMLSpanElement;
const statusText = connectionStatus.querySelector('.status-text') as HTMLSpanElement;

// View switching
const tabTerminal = document.getElementById('tab-terminal') as HTMLButtonElement;
const tabSessions = document.getElementById('tab-sessions') as HTMLButtonElement;
const viewTerminal = document.getElementById('view-terminal') as HTMLDivElement;
const viewSessions = document.getElementById('view-sessions') as HTMLDivElement;

// Sessions view
const sessionsList = document.getElementById('sessions-list') as HTMLDivElement;
const sessionSearch = document.getElementById('session-search') as HTMLInputElement;
const showActiveOnly = document.getElementById('show-active-only') as HTMLInputElement;
const refreshSessions = document.getElementById('refresh-sessions') as HTMLButtonElement;

/**
 * Initialize the terminal
 */
function initTerminal(): void {
  const terminalContainer = document.getElementById('terminal');
  if (!terminalContainer) return;

  terminal = new Terminal(terminalContainer);

  terminal.writeln('\x1b[90m--- UART Hub Terminal ---\x1b[0m');
  terminal.writeln('\x1b[90mCreate a session and connect to a port to begin.\x1b[0m');
  terminal.writeln('');

  // Handle clipboard copy with Ctrl+C
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'c' && !e.shiftKey && !e.altKey) {
      const selection = terminal.getSelection();
      if (selection) {
        e.preventDefault();
        e.stopPropagation();
        navigator.clipboard.writeText(selection).catch(err => {
          console.error('Failed to copy to clipboard:', err);
        });
      }
    }
  }, true);
}

/**
 * Update connection status display
 */
function updateConnectionStatus(connected: boolean, text: string): void {
  statusDot.className = `status-dot ${connected ? 'connected' : 'disconnected'}`;
  statusText.textContent = text;
}

/**
 * Update scroll indicator
 */
function updateScrollIndicator(paused: boolean): void {
  const indicator = document.getElementById('scroll-indicator');
  if (indicator) {
    if (paused) {
      indicator.style.display = 'block';
    } else {
      indicator.style.display = 'none';
    }
  }
}

/**
 * Check if terminal is at bottom
 */
function isTerminalAtBottom(): boolean {
  return terminal.isScrolledToBottom();
}

/**
 * Write a line to the terminal
 */
function writeln(text: string): void {
  terminal.writeln(text);
}

/**
 * Scroll terminal to bottom
 */
function scrollToBottom(): void {
  terminal.scrollToBottom();
}

/**
 * Clear terminal content
 */
function clearEditor(): void {
  terminal.clear();
}

/**
 * Update session UI state
 */
function updateSessionUI(): void {
  if (currentSession) {
    activeSessionDiv.textContent = currentSession.name;
    activeSessionDiv.parentElement?.classList.add('active');
    togglePinBtn.style.display = 'inline-block';
    togglePinBtn.textContent = currentSession.pinned ? '📌' : '📍';
    togglePinBtn.title = currentSession.pinned ? 'Unpin session' : 'Pin session';
    sessionActiveControls.style.display = 'block';
  } else {
    activeSessionDiv.textContent = 'No active session';
    activeSessionDiv.parentElement?.classList.remove('active');
    togglePinBtn.style.display = 'none';
    sessionActiveControls.style.display = 'none';
  }
}

/**
 * Refresh available ports
 */
async function refreshPorts(): Promise<void> {
  try {
    // Check if API is available
    if (!window.uartHub || !window.uartHub.ports) {
      writeln('\x1b[91mError: UART Hub API not available. Preload script may have failed.\x1b[0m');
      console.error('window.uartHub:', window.uartHub);
      return;
    }

    availablePorts = await window.uartHub.ports.list();
    
    // Update select options
    portSelect.innerHTML = '<option value="">Select port...</option>';
    for (const port of availablePorts) {
      const option = document.createElement('option');
      option.value = port.path;
      option.textContent = port.manufacturer 
        ? `${port.path} (${port.manufacturer})`
        : port.path;
      portSelect.appendChild(option);
    }
  } catch (err) {
    console.error('Failed to list ports:', err);
    writeln(`\x1b[91mError listing ports: ${err}\x1b[0m`);
  }
}

/**
 * Connect to/disconnect from port
 */
async function toggleConnection(): Promise<void> {
  if (isConnected && currentPortId) {
    // Disconnect
    try {
      await window.uartHub.ports.close(currentPortId);
      isConnected = false;
      currentPortId = null;
      connectBtn.textContent = 'Connect';
      commandInput.disabled = true;
      sendBtn.disabled = true;
      writeln('\x1b[93m--- Disconnected ---\x1b[0m');
      
      // End session on disconnect
      if (currentSession) {
        try {
          await window.uartHub.sessions.end(currentSession.id);
          writeln(`\x1b[93m--- Session ended: ${currentSession.name} ---\x1b[0m`);
          currentSession = null;
          updateSessionUI();
        } catch (err) {
          console.error('Failed to end session:', err);
          writeln(`\x1b[91mError ending session: ${err}\x1b[0m`);
        }
      }
    } catch (err) {
      console.error('Failed to disconnect:', err);
      writeln(`\x1b[91mError disconnecting: ${err}\x1b[0m`);
    }
  } else {
    // Connect
    const path = portSelect.value;
    if (!path) {
      writeln('\x1b[91mPlease select a port.\x1b[0m');
      return;
    }

    // Auto-create session if none exists
    if (!currentSession) {
      try {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
        const sessionName = `Session-${timestamp}`;
        const retentionDays = parseInt(sessionRetentionInput.value, 10) || 30;
        const pinned = false;
        
        currentSession = await window.uartHub.sessions.create(sessionName, retentionDays, pinned);
        updateSessionUI();
        writeln(`\x1b[92m✓ Auto-created session: ${currentSession.name}\x1b[0m`);
      } catch (err) {
        console.error('Failed to auto-create session:', err);
        writeln(`\x1b[91mError creating session: ${err}\x1b[0m`);
        return;
      }
    }

    const baud = parseInt(baudSelect.value, 10);

    try {
      const result = await window.uartHub.ports.open(path, baud, currentSession.id);
      currentPortId = result.port_id;
      isConnected = true;
      connectBtn.textContent = 'Disconnect';
      commandInput.disabled = false;
      sendBtn.disabled = false;
      writeln(`\x1b[92m--- Connected to ${path} @ ${baud} baud ---\x1b[0m`);
    } catch (err) {
      console.error('Failed to connect:', err);
      writeln(`\x1b[91mError connecting: ${err}\x1b[0m`);
    }
  }
}

/**
 * Toggle pin status for active session
 */
async function togglePin(): Promise<void> {
  if (!currentSession) return;

  try {
    await window.uartHub.sessions.pin(currentSession.id, !currentSession.pinned);
    currentSession.pinned = !currentSession.pinned;
    updateSessionUI();
    writeln(`\x1b[92m✓ Session ${currentSession.pinned ? 'pinned' : 'unpinned'}\x1b[0m`);
  } catch (err) {
    console.error('Failed to toggle pin:', err);
    writeln(`\x1b[91mError toggling pin: ${err}\x1b[0m`);
  }
}

/**
 * End current session
 */
async function endSession(): Promise<void> {
  if (!currentSession) return;

  // Disconnect first if connected (which will also end the session)
  if (isConnected && currentPortId) {
    await toggleConnection();
    return;
  }

  // If not connected, just end the session
  try {
    await window.uartHub.sessions.end(currentSession.id);
    writeln(`\x1b[93m--- Session ended: ${currentSession.name} ---\x1b[0m`);
    currentSession = null;
    updateSessionUI();
  } catch (err) {
    console.error('Failed to end session:', err);
    writeln(`\x1b[91mError ending session: ${err}\x1b[0m`);
  }
}

/**
 * Update session display (kept for compatibility)
 */
function updateSessionDisplay(): void {
  updateSessionUI();
  if (currentSession) {
    activeSessionDiv.title = `ID: ${currentSession.id}`;
  } else {
    activeSessionDiv.title = '';
  }
}

/**
 * Send command to port
 */
async function sendCommand(): Promise<void> {
  if (!isConnected || !currentPortId) return;

  const text = commandInput.value;
  if (!text) return;

  const newlineMode = newlineModeSelect.value as NewlineMode;

  try {
    await window.uartHub.ports.write(currentPortId, text, newlineMode);
    
    // Local echo if enabled
    if (localEcho) {
      const formatted = formatLogLine(text, 'TX', Date.now(), showTimestamps);
      writeln(formatted);
      if (isTerminalAtBottom()) {
        scrollToBottom();
      }
    }
    
    commandInput.value = '';
  } catch (err) {
    console.error('Failed to send:', err);
    writeln(`\x1b[91mError sending: ${err}\x1b[0m`);
  }
}

/**
 * Handle incoming log line
 */
function handleLogLine(event: LogLineEvent): void {
  // Only show lines for current session
  if (currentSession && event.session_id !== currentSession.id) return;

  // Skip TX lines if local echo is on (we already displayed it)
  if (event.dir === 'TX' && localEcho) return;

  // Store in history (keep last 10k lines) - store raw data, not formatted
  logHistory.push({
    text: event.text,
    dir: event.dir,
    ts: event.ts_host,
    formatted: event.text // Store raw text, format on demand
  });
  if (logHistory.length > 10000) {
    logHistory.shift();
  }

  const formatted = formatLogLine(event.text, event.dir, event.ts_host, showTimestamps);
  writeln(formatted);

  if (isTerminalAtBottom()) {
    scrollToBottom();
  }
}

/**
 * Redraw terminal with current timestamp setting
 */
function redrawTerminal(): void {
  const wasAtBottom = isTerminalAtBottom();
  clearEditor();
  for (const log of logHistory) {
    const formatted = formatLogLine(log.text, log.dir, log.ts, showTimestamps);
    writeln(formatted);
  }
  if (wasAtBottom) {
    scrollToBottom();
  }
}

/**
 * Load and display sessions in the sessions view
 */
async function loadAndDisplaySessions(): Promise<void> {
  try {
    const includeActive = showActiveOnly.checked;
    const searchTerm = sessionSearch.value.toLowerCase();
    const sessions = await window.uartHub.sessions.list(100, includeActive);
    
    const filtered = sessions.filter(s => 
      s.name.toLowerCase().includes(searchTerm) || 
      s.id.toLowerCase().includes(searchTerm)
    );

    if (filtered.length === 0) {
      sessionsList.innerHTML = '<p class="empty">No sessions found</p>';
      return;
    }

    sessionsList.innerHTML = '';
    for (const session of filtered) {
      const card = document.createElement('div');
      card.className = 'session-card';
      
      const isActive = !session.ended_at;
      const startTime = new Date(session.created_at).toLocaleString();
      const endTime = session.ended_at ? new Date(session.ended_at).toLocaleString() : 'Active';
      
      card.innerHTML = `
        <div class="session-card-header">
          <div class="session-card-title">${session.name}</div>
          <div style="display: flex; gap: 4px;">
            ${isActive ? '<span class="session-card-badge active">Active</span>' : ''}
            ${session.pinned ? '<span class="session-card-badge pinned">📌 Pinned</span>' : ''}
          </div>
        </div>
        <div class="session-card-meta">
          <span>Started: ${startTime}</span>
          <span>Ended: ${endTime}</span>
        </div>
        <div class="session-card-stats">
          <span>Retention: ${session.retention_days} days</span>
          <span>ID: ${session.id.substring(0, 8)}...</span>
        </div>
      `;
      
      card.addEventListener('click', () => viewSessionLogs(session.id, session.name));
      sessionsList.appendChild(card);
    }
  } catch (err) {
    console.error('Failed to load sessions:', err);
    sessionsList.innerHTML = '<p class="empty">Error loading sessions</p>';
  }
}

/**
 * View logs for a specific session
 */
async function viewSessionLogs(sessionId: string, sessionName: string): Promise<void> {
  // Switch to terminal view
  switchView('terminal');
  
  try {
    const logs = await window.uartHub.logs.tail(sessionId, undefined, 1000);
    clearEditor();
    writeln(`\\x1b[90m--- Viewing logs for: ${sessionName} (${logs.length} lines) ---\\x1b[0m`);
    
    for (const log of logs) {
      const formatted = formatLogLine(log.text, log.dir, log.ts_host, true);
      writeln(formatted);
    }
    
    writeln(`\\x1b[90m--- End of logs ---\\x1b[0m`);
  } catch (err) {
    console.error('Failed to load session logs:', err);
    writeln(`\\x1b[91mError loading session: ${err}\\x1b[0m`);
  }
}

/**
 * Switch between views
 */
function switchView(view: 'terminal' | 'sessions'): void {
  if (view === 'terminal') {
    viewTerminal.classList.add('active');
    viewSessions.classList.remove('active');
    tabTerminal.classList.add('active');
    tabSessions.classList.remove('active');
  } else {
    viewTerminal.classList.remove('active');
    viewSessions.classList.add('active');
    tabTerminal.classList.remove('active');
    tabSessions.classList.add('active');
    loadAndDisplaySessions();
  }
}

/**
 * Setup event listeners
 */
function setupEventListeners(): void {
  // Port controls
  refreshPortsBtn.addEventListener('click', refreshPorts);
  connectBtn.addEventListener('click', toggleConnection);

  // Session controls
  togglePinBtn.addEventListener('click', togglePin);
  endSessionBtn.addEventListener('click', endSession);

  // View switching
  tabTerminal.addEventListener('click', () => switchView('terminal'));
  tabSessions.addEventListener('click', () => switchView('sessions'));

  // Sessions view
  sessionSearch.addEventListener('input', loadAndDisplaySessions);
  showActiveOnly.addEventListener('change', loadAndDisplaySessions);
  refreshSessions.addEventListener('click', loadAndDisplaySessions);

  // View options
  showTimestampsInput.addEventListener('change', () => {
    showTimestamps = showTimestampsInput.checked;
    redrawTerminal();
  });

  localEchoInput.addEventListener('change', () => {
    localEcho = localEchoInput.checked;
  });

  lineWrapInput.addEventListener('change', () => {
    lineWrap = lineWrapInput.checked;
    const terminalContainer = document.querySelector('.custom-terminal') as HTMLElement;
    if (terminalContainer) {
      terminalContainer.classList.toggle('no-wrap', !lineWrap);
    }
  });

  clearConsoleBtn.addEventListener('click', () => {
    clearEditor();
    logHistory = [];
    writeln('\x1b[90m--- Console cleared ---\x1b[0m');
  });

  // Command input
  commandInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      sendCommand();
    }
  });

  sendBtn.addEventListener('click', sendCommand);

  // Core events
  window.uartHub.events.onLogLine(handleLogLine);

  window.uartHub.events.onPortStatus((event) => {
    if (event.port_id === currentPortId) {
      if (event.state === 'closed' || event.state === 'error') {
        isConnected = false;
        currentPortId = null;
        connectBtn.textContent = 'Connect';
        commandInput.disabled = true;
        sendBtn.disabled = true;
        
        if (event.error) {
          writeln(`\x1b[91m--- Port error: ${event.error} ---\x1b[0m`);
        } else {
          writeln('\x1b[93m--- Port closed ---\x1b[0m');
        }
      }
    }
  });

  window.uartHub.events.onCoreConnected(() => {
    updateConnectionStatus(true, 'Connected to core');
    refreshPorts();
  });

  window.uartHub.events.onCoreDisconnected(() => {
    updateConnectionStatus(false, 'Disconnected from core');
    isConnected = false;
    currentPortId = null;
    connectBtn.textContent = 'Connect';
    commandInput.disabled = true;
    sendBtn.disabled = true;
  });
}

/**
 * Initialize the application
 */
async function init(): Promise<void> {
  // Clean up session on window close
  window.addEventListener('beforeunload', async (e) => {
    if (currentSession) {
      try {
        await window.uartHub.sessions.end(currentSession.id);
      } catch (err) {
        console.error('Failed to end session on close:', err);
      }
    }
  });

  initTerminal();
  setupEventListeners();

  // Initial state
  updateConnectionStatus(true, 'Connected to core');
  updateSessionUI();
  
  // Load initial data
  await refreshPorts();
}

// Start the app
init().catch((err) => {
  console.error('Failed to initialize:', err);
});
