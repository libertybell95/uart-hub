import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  makeStyles,
  shorthands,
  tokens,
  Tab,
  TabList,
  Button,
  Input,
  Label,
  Switch,
  Checkbox,
  Badge,
  Text,
  Card,
  Spinner,
  Dialog,
  DialogTrigger,
  DialogSurface,
  DialogTitle,
  DialogBody,
  DialogActions,
  DialogContent,
  Menu,
  MenuTrigger,
  MenuList,
  MenuItem,
  MenuPopover,
  Popover,
  PopoverTrigger,
  PopoverSurface,
  Link,
} from '@fluentui/react-components';
import { useToast } from './Toast';
import {
  ArrowSyncRegular,
  PlugConnectedRegular,
  PlugDisconnectedRegular,
  DeleteRegular,
  PinRegular,
  PinOffRegular,
  SendRegular,
  CopyRegular,
  CheckmarkRegular,
  EditRegular,
  EyeRegular,
  PowerRegular,
  HistoryRegular,
  LinkRegular,
} from '@fluentui/react-icons';
import type { PortInfo, Session, LogLineEvent, NewlineMode } from '@uart-hub/shared';
import { Terminal } from '../terminal';
import { formatLogLine } from '../colorizer';
import { MCPView } from './MCPView';
import '../types'; // Import Window.uartHub type augmentation

const useStyles = makeStyles({
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    backgroundColor: tokens.colorNeutralBackground1,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    ...shorthands.gap(tokens.spacingHorizontalL),
    ...shorthands.padding(tokens.spacingVerticalS, tokens.spacingHorizontalL),
    backgroundColor: tokens.colorNeutralBackground2,
    ...shorthands.borderBottom('1px', 'solid', tokens.colorNeutralStroke2),
  },
  title: {
    fontSize: tokens.fontSizeBase400,
    fontWeight: tokens.fontWeightSemibold,
  },
  tabs: {
    flex: 1,
  },
  connectionStatus: {
    display: 'flex',
    alignItems: 'center',
    ...shorthands.gap(tokens.spacingHorizontalS),
    fontSize: tokens.fontSizeBase200,
  },
  statusDot: {
    width: '8px',
    height: '8px',
    ...shorthands.borderRadius('50%'),
    backgroundColor: tokens.colorPaletteYellowBackground2,
  },
  statusDotConnected: {
    backgroundColor: tokens.colorPaletteGreenBackground2,
  },
  statusDotDisconnected: {
    backgroundColor: tokens.colorPaletteRedBackground2,
  },
  mainContainer: {
    display: 'flex',
    flex: 1,
    ...shorthands.overflow('hidden'),
    minHeight: 0,
  },
  sidebar: {
    width: '320px',
    minWidth: '320px',
    maxWidth: '320px',
    backgroundColor: tokens.colorNeutralBackground2,
    ...shorthands.borderRight('1px', 'solid', tokens.colorNeutralStroke2),
    overflowY: 'auto',
    overflowX: 'hidden',
    ...shorthands.padding(tokens.spacingVerticalM),
  },
  panel: {
    backgroundColor: tokens.colorNeutralBackground3,
    ...shorthands.border('1px', 'solid', tokens.colorNeutralStroke1),
    ...shorthands.borderRadius(tokens.borderRadiusMedium),
    ...shorthands.padding(tokens.spacingVerticalM, tokens.spacingHorizontalM),
    marginBottom: tokens.spacingVerticalM,
    ...shorthands.overflow('hidden'),
  },
  panelTitle: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    color: tokens.colorNeutralForeground3,
    marginBottom: tokens.spacingVerticalM,
    display: 'block',
  },
  formGroup: {
    marginBottom: tokens.spacingVerticalM,
    display: 'flex',
    flexDirection: 'column',
    ...shorthands.gap(tokens.spacingVerticalXS),
    width: '100%',
  },
  formGroupRow: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    ...shorthands.gap(tokens.spacingHorizontalS),
    marginBottom: tokens.spacingVerticalM,
    width: '100%',
    minWidth: 0,
    ...shorthands.overflow('hidden'),
  },
  fullWidth: {
    width: '100%',
    minWidth: 0,
  },
  sessionStatus: {
    display: 'flex',
    alignItems: 'center',
    ...shorthands.gap(tokens.spacingHorizontalS),
    marginBottom: tokens.spacingVerticalM,
  },
  sessionIndicator: {
    display: 'flex',
    alignItems: 'center',
    ...shorthands.gap(tokens.spacingHorizontalS),
    flex: 1,
    ...shorthands.padding(tokens.spacingVerticalM),
    backgroundColor: tokens.colorNeutralBackground1,
    ...shorthands.border('1px', 'solid', tokens.colorNeutralStroke1),
    ...shorthands.borderRadius(tokens.borderRadiusMedium),
  },
  sessionIndicatorActive: {
    ...shorthands.border('1px', 'solid', tokens.colorPaletteGreenBorder1),
    backgroundColor: `color-mix(in srgb, ${tokens.colorPaletteGreenBackground1} 10%, transparent)`,
  },
  sessionDot: {
    width: '8px',
    height: '8px',
    ...shorthands.borderRadius('50%'),
    backgroundColor: tokens.colorNeutralForeground3,
  },
  sessionDotActive: {
    backgroundColor: tokens.colorPaletteGreenForeground1,
    boxShadow: `0 0 8px ${tokens.colorPaletteGreenForeground1}`,
  },
  sessionName: {
    flex: 1,
    ...shorthands.overflow('hidden'),
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
  },
  sessionNameActive: {
    color: tokens.colorNeutralForeground1,
    fontWeight: tokens.fontWeightSemibold,
  },
  terminalArea: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    ...shorthands.overflow('hidden'),
    ...shorthands.margin(tokens.spacingVerticalM),
  },
  terminalContainer: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    ...shorthands.overflow('hidden'),
    ...shorthands.borderRadius(tokens.borderRadiusMedium),
    ...shorthands.border('1px', 'solid', tokens.colorNeutralStroke1),
    backgroundColor: tokens.colorNeutralBackground1,
  },
  terminal: {
    flex: 1,
    ...shorthands.overflow('auto'),
    ...shorthands.padding(tokens.spacingVerticalM, 0, tokens.spacingVerticalM, tokens.spacingHorizontalM),
    fontFamily: "'Cascadia Code', 'Consolas', 'Courier New', monospace",
    fontSize: '13px',
    lineHeight: '1.6',
    minHeight: 0,
  },
  terminalWithLineNumbers: {
    paddingLeft: 0,
  },
  terminalLineWrapper: {
    display: 'flex',
    margin: 0,
    ...shorthands.padding(0),
  },
  lineNumber: {
    flexShrink: 0,
    width: '50px',
    paddingRight: tokens.spacingHorizontalS,
    paddingLeft: tokens.spacingHorizontalS,
    backgroundColor: tokens.colorNeutralBackground2,
    color: tokens.colorNeutralForeground4,
    textAlign: 'right',
    userSelect: 'none',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  terminalLine: {
    margin: 0,
    ...shorthands.padding(0, tokens.spacingHorizontalM),
    whiteSpace: 'pre-wrap',
    wordWrap: 'break-word',
    userSelect: 'text',
    cursor: 'text',
    flex: 1,
    minWidth: 0,
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Hover,
      ...shorthands.borderRadius(tokens.borderRadiusSmall),
    },
    '::selection': {
      backgroundColor: tokens.colorBrandBackground,
      color: tokens.colorNeutralForegroundOnBrand,
    },
  },
  terminalLineNoWrap: {
    whiteSpace: 'pre',
    overflowX: 'auto',
  },
  inputContainer: {
    display: 'flex',
    ...shorthands.gap(tokens.spacingHorizontalS),
    ...shorthands.padding(tokens.spacingVerticalM),
    backgroundColor: tokens.colorNeutralBackground2,
    ...shorthands.borderTop('1px', 'solid', tokens.colorNeutralStroke2),
    ...shorthands.borderRadius(
      '0',
      '0',
      tokens.borderRadiusMedium,
      tokens.borderRadiusMedium
    ),
    position: 'relative',
  },
  commandInput: {
    flex: 1,
  },
  historyMenuContainer: {
    position: 'relative',
  },
  historyMenu: {
    position: 'absolute',
    bottom: '100%',
    left: 0,
    marginBottom: tokens.spacingVerticalXS,
    backgroundColor: tokens.colorNeutralBackground1,
    ...shorthands.border('1px', 'solid', tokens.colorNeutralStroke1),
    ...shorthands.borderRadius(tokens.borderRadiusMedium),
    boxShadow: tokens.shadow16,
    maxHeight: '300px',
    overflowY: 'auto',
    minWidth: '250px',
    zIndex: 1000,
  },
  historyMenuItem: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    ...shorthands.padding(tokens.spacingVerticalS, tokens.spacingHorizontalM),
    backgroundColor: 'transparent',
    ...shorthands.border('none'),
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    fontFamily: 'monospace',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground2,
    },
  },
  sessionsContainer: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    ...shorthands.padding(tokens.spacingHorizontalXXL),
    ...shorthands.overflow('hidden'),
  },
  sessionsHeader: {
    marginBottom: tokens.spacingVerticalM,
  },
  sessionsTitle: {
    fontSize: tokens.fontSizeBase500,
    fontWeight: tokens.fontWeightSemibold,
    marginBottom: tokens.spacingVerticalS,
  },
  sessionsControls: {
    display: 'flex',
    ...shorthands.gap(tokens.spacingHorizontalM),
    alignItems: 'center',
  },
  sessionsList: {
    flex: 1,
    overflowY: 'auto',
    ...shorthands.border('1px', 'solid', tokens.colorNeutralStroke1),
    ...shorthands.borderRadius(tokens.borderRadiusMedium),
    backgroundColor: tokens.colorNeutralBackground2,
  },
  sessionCard: {
    ...shorthands.padding(tokens.spacingVerticalM, tokens.spacingHorizontalL),
    ...shorthands.borderBottom('1px', 'solid', tokens.colorNeutralStroke1),
  },
  sessionCardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: tokens.spacingVerticalXS,
    ...shorthands.gap(tokens.spacingHorizontalL),
  },
  sessionCardTitleRow: {
    display: 'flex',
    alignItems: 'center',
    ...shorthands.gap(tokens.spacingHorizontalS),
    flex: 1,
    minWidth: 0,
  },
  sessionCardTitle: {
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase300,
  },
  sessionCardMeta: {
    display: 'flex',
    ...shorthands.gap(tokens.spacingHorizontalM),
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    flexWrap: 'wrap',
  },
  sessionCardActions: {
    display: 'flex',
    ...shorthands.gap(tokens.spacingHorizontalXS),
    flexShrink: 0,
  },
});

const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];
const NEWLINE_MODES: { value: NewlineMode; label: string }[] = [
  { value: 'LF', label: 'LF' },
  { value: 'CRLF', label: 'CRLF' },
  { value: 'CR', label: 'CR' },
  { value: 'NONE', label: 'None' },
];

interface LogEntry {
  text: string;
  dir: 'RX' | 'TX';
  ts: number;
  formatted: string;
}

interface TerminalViewProps {}

export const TerminalView: React.FC<TerminalViewProps> = () => {
  const { showToast } = useToast();
  const styles = useStyles();
  const terminalRef = useRef<HTMLDivElement>(null);

  // Connection state
  const [coreConnected, setCoreConnected] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [currentPortId, setCurrentPortId] = useState<string | null>(null);
  const [availablePorts, setAvailablePorts] = useState<PortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState('');
  const [selectedBaud, setSelectedBaud] = useState(115200);

  // Session state
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionRetention, setSessionRetention] = useState(30);

  // Terminal state
  const [logHistory, setLogHistory] = useState<LogEntry[]>([]);
  const [commandInput, setCommandInput] = useState('');
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [newlineMode, setNewlineMode] = useState<NewlineMode>('LF');
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [localEcho, setLocalEcho] = useState(false);
  const [lineWrap, setLineWrap] = useState(true);

  // View state
  const [activeTab, setActiveTab] = useState('terminal');
  const [sessionSearch, setSessionSearch] = useState('');
  const [showActiveOnly, setShowActiveOnly] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [editingCurrentSession, setEditingCurrentSession] = useState(false);
  const [currentSessionRenameValue, setCurrentSessionRenameValue] = useState('');

  // Unpin retention modal state
  const [unpinModalOpen, setUnpinModalOpen] = useState(false);
  const [unpinModalSession, setUnpinModalSession] = useState<Session | null>(null);
  const [unpinRetentionDays, setUnpinRetentionDays] = useState('30');

  // Auto-scroll tracking
  const [autoScroll, setAutoScroll] = useState(true);

  // Copy feedback state
  const [copiedButton, setCopiedButton] = useState<string | null>(null);

  // Command history menu state
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);

  // Refresh ports
  const refreshPorts = useCallback(async () => {
    try {
      const ports = await window.uartHub.ports.list();
      setAvailablePorts(ports);
    } catch (err) {
      console.error('Failed to list ports:', err);
      addLogEntry(`\x1b[91mError listing ports: ${err}\x1b[0m`, 'RX');
    }
  }, []);

  // Add log entry helper
  const addLogEntry = useCallback((text: string, dir: 'RX' | 'TX') => {
    // Remove null characters immediately to prevent string truncation issues
    const cleanText = text.replace(/\x00/g, '');
    const entry: LogEntry = {
      text: cleanText,
      dir,
      ts: Date.now(),
      formatted: formatLogLine(cleanText, dir, true, Date.now()),
    };
    setLogHistory(prev => {
      const newHistory = [...prev, entry];
      
      // Warn at 4500 lines
      if (newHistory.length === 4500) {
        const warningEntry: LogEntry = {
          text: '⚠️  Warning: Approaching line limit (4500/5000). Terminal will clear and start new session at 5000 lines.',
          dir: 'RX',
          ts: Date.now(),
          formatted: formatLogLine('\x1b[93m⚠️  Warning: Approaching line limit (4500/5000). Terminal will clear and start new session at 5000 lines.\x1b[0m', 'RX', true, Date.now()),
        };
        return [...newHistory, warningEntry];
      }
      
      // Auto-clear and cycle session at 5000 lines
      if (newHistory.length >= 5000) {
        // Schedule session cycling after a brief delay to allow the UI to update
        setTimeout(async () => {
          try {
            // End current session if it exists
            if (currentSession) {
              await window.uartHub.sessions.end(currentSession.id);
            }
            
            // Create new session
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
            const sessionName = `Session-${timestamp}`;
            const newSession = await window.uartHub.sessions.create(sessionName, sessionRetention, false);
            setCurrentSession(newSession);
            
            // Clear terminal
            setLogHistory([{
              text: `\x1b[92m--- New session started: ${sessionName} (Previous session reached 5000 lines) ---\x1b[0m`,
              dir: 'RX',
              ts: Date.now(),
              formatted: formatLogLine(`\x1b[92m--- New session started: ${sessionName} (Previous session reached 5000 lines) ---\x1b[0m`, 'RX', true, Date.now()),
            }]);
          } catch (err) {
            console.error('Failed to cycle session:', err);
          }
        }, 100);
        
        // Return current history (will be cleared by setTimeout)
        return newHistory.slice(-5000);
      }
      
      return newHistory;
    });
  }, [currentSession, sessionRetention]);

  // Toggle connection
  const toggleConnection = useCallback(async () => {
    if (isConnected && currentPortId) {
      // Disconnect
      try {
        await window.uartHub.ports.close(currentPortId);
        setIsConnected(false);
        setCurrentPortId(null);
        addLogEntry('\x1b[93m--- Disconnected ---\x1b[0m', 'RX');

        // End session on disconnect
        if (currentSession) {
          try {
            await window.uartHub.sessions.end(currentSession.id);
            addLogEntry(`\x1b[93m--- Session ended: ${currentSession.name} ---\x1b[0m`, 'RX');
            setCurrentSession(null);
          } catch (err) {
            console.error('Failed to end session:', err);
          }
        }
      } catch (err) {
        console.error('Failed to disconnect:', err);
        addLogEntry(`\x1b[91mError disconnecting: ${err}\x1b[0m`, 'RX');
      }
    } else {
      // Connect
      if (!selectedPort) {
        addLogEntry('\x1b[91mPlease select a port.\x1b[0m', 'RX');
        return;
      }

      // Auto-create session if none exists
      let session = currentSession;
      if (!session) {
        try {
          const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
          const sessionName = `Session-${timestamp}`;
          session = await window.uartHub.sessions.create(sessionName, sessionRetention, false);
          setCurrentSession(session);
          addLogEntry(`\x1b[92m✓ Auto-created session: ${session.name}\x1b[0m`, 'RX');
        } catch (err) {
          console.error('Failed to create session:', err);
          addLogEntry(`\x1b[91mError creating session: ${err}\x1b[0m`, 'RX');
          return;
        }
      }

      try {
        const { port_id } = await window.uartHub.ports.open(selectedPort, selectedBaud, session!.id);
        setCurrentPortId(port_id);
        setIsConnected(true);
        addLogEntry(`\x1b[92m--- Connected to ${selectedPort} @ ${selectedBaud} baud ---\x1b[0m`, 'RX');
      } catch (err) {
        console.error('Failed to connect:', err);
        addLogEntry(`\x1b[91mError connecting: ${err}\x1b[0m`, 'RX');
      }
    }
  }, [isConnected, currentPortId, selectedPort, selectedBaud, currentSession, sessionRetention, addLogEntry]);

  // Toggle pin
  const togglePin = useCallback(async () => {
    if (!currentSession) return;
    try {
      await window.uartHub.sessions.pin(currentSession.id, !currentSession.pinned);
      setCurrentSession({ ...currentSession, pinned: !currentSession.pinned });
      addLogEntry(`\x1b[92m✓ Session ${!currentSession.pinned ? 'pinned' : 'unpinned'}\x1b[0m`, 'RX');
    } catch (err) {
      console.error('Failed to toggle pin:', err);
      addLogEntry(`\x1b[91mError toggling pin: ${err}\x1b[0m`, 'RX');
    }
  }, [currentSession, addLogEntry]);

  // End session
  const endSession = useCallback(async () => {
    if (!currentSession) return;

    // Disconnect first if connected
    if (isConnected && currentPortId) {
      await toggleConnection();
      return;
    }

    try {
      await window.uartHub.sessions.end(currentSession.id);
      addLogEntry(`\x1b[93m--- Session ended: ${currentSession.name} ---\x1b[0m`, 'RX');
      setCurrentSession(null);
    } catch (err) {
      console.error('Failed to end session:', err);
      addLogEntry(`\x1b[91mError ending session: ${err}\x1b[0m`, 'RX');
    }
  }, [currentSession, isConnected, currentPortId, toggleConnection, addLogEntry]);

  // Create new session and clear console
  const createNewSessionAndClear = useCallback(async () => {
    try {
      // End current session if it exists
      if (currentSession) {
        await window.uartHub.sessions.end(currentSession.id);
      }
      
      // Create new session
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
      const sessionName = `Session-${timestamp}`;
      const newSession = await window.uartHub.sessions.create(sessionName, sessionRetention, false);
      setCurrentSession(newSession);
      
      // Clear terminal
      setLogHistory([{
        text: `\x1b[92m✓ New session created: ${sessionName}\x1b[0m`,
        dir: 'RX',
        ts: Date.now(),
        formatted: formatLogLine(`\x1b[92m✓ New session created: ${sessionName}\x1b[0m`, 'RX', true, Date.now()),
      }]);
    } catch (err) {
      console.error('Failed to create new session:', err);
      addLogEntry(`\x1b[91mError creating session: ${err}\x1b[0m`, 'RX');
    }
  }, [currentSession, sessionRetention, addLogEntry]);

  // Connect and clear console
  const connectAndClear = useCallback(async () => {
    if (isConnected) return; // Already connected
    
    // Clear the console first
    setLogHistory([]);
    
    // Then connect
    await toggleConnection();
  }, [isConnected, toggleConnection]);

  // Send command
  const sendCommand = useCallback(async () => {
    if (!commandInput) return;
    
    // If we have a session but no port, try to open the port first
    if (currentSession && !currentPortId) {
      try {
        const portStatus = await window.uartHub.ports.status();
        const sessionPort = portStatus.find(p => p.session_id === currentSession.id && p.state === 'open');
        if (sessionPort) {
          setCurrentPortId(sessionPort.port_id);
          setSelectedPort(sessionPort.path);
          if (sessionPort.baud) {
            setSelectedBaud(sessionPort.baud);
          }
          setIsConnected(true);
          addLogEntry(`\x1b[92m--- Reconnected to ${sessionPort.path} @ ${sessionPort.baud} baud ---\x1b[0m`, 'RX');
        } else {
          addLogEntry(`\x1b[91mError: No open port found for this session. Please connect to a port first.\x1b[0m`, 'RX');
          return;
        }
      } catch (err) {
        console.error('Failed to find session port:', err);
        addLogEntry(`\x1b[91mError finding session port: ${err}\x1b[0m`, 'RX');
        return;
      }
    }
    
    if (!currentPortId) return;

    try {
      if (localEcho) {
        addLogEntry(`\x1b[96m→ ${commandInput}\x1b[0m`, 'TX');
      }
      await window.uartHub.ports.write(currentPortId, commandInput, newlineMode);
      
      // Add to command history (avoid duplicates of last command)
      setCommandHistory(prev => {
        if (prev[prev.length - 1] === commandInput) {
          return prev;
        }
        return [...prev, commandInput];
      });
      setHistoryIndex(-1);
      setCommandInput('');
    } catch (err) {
      console.error('Failed to send:', err);
      addLogEntry(`\x1b[91mError sending: ${err}\x1b[0m`, 'RX');
    }
  }, [currentSession, currentPortId, commandInput, localEcho, newlineMode, addLogEntry]);

  // Clear terminal
  const clearTerminal = useCallback(() => {
    setLogHistory([]);
  }, []);

  // Load sessions
  const loadSessions = useCallback(async () => {
    try {
      // Always get all sessions from API
      const list = await window.uartHub.sessions.list(100, true);
      
      // Filter for active only if checkbox is checked
      let filtered = list;
      if (showActiveOnly) {
        filtered = list.filter(s => !s.ended_at);
      }
      
      // Apply search filter
      if (sessionSearch) {
        const search = sessionSearch.toLowerCase();
        filtered = filtered.filter(s => s.name.toLowerCase().includes(search));
      }
      
      setSessions(filtered);
    } catch (err) {
      console.error('Failed to load sessions:', err);
    }
  }, [showActiveOnly, sessionSearch]);

  // View session logs
  const handleViewSession = useCallback(async (session: Session) => {
    setActiveTab('terminal');
    try {
      const logs = await window.uartHub.logs.tail(session.id, undefined, 1000);
      clearTerminal();
      
      // Add header message
      const headerText = `--- Viewing logs for: ${session.name} (${logs.length} lines) ---`;
      const headerEntry: LogEntry = {
        text: headerText,
        dir: 'RX',
        ts: Date.now(),
        formatted: `<span style="color: #888;">${headerText}</span>`,
      };
      setLogHistory([headerEntry]);
      
      // Add all log entries
      for (const log of logs) {
        const formatted = formatLogLine(log.text, log.dir, showTimestamps, log.ts_host);
        setLogHistory(prev => [...prev, {
          text: log.text,
          dir: log.dir,
          ts: log.ts_host,
          formatted,
        }]);
      }
    } catch (err) {
      console.error('Failed to view session logs:', err);
      const errorText = `Error loading session logs: ${err}`;
      const errorEntry: LogEntry = {
        text: errorText,
        dir: 'RX',
        ts: Date.now(),
        formatted: `<span style="color: #ff5555;">${errorText}</span>`,
      };
      setLogHistory([errorEntry]);
    }
  }, [clearTerminal, showTimestamps]);

  // Attach to active session
  const handleAttachSession = useCallback(async (session: Session) => {
    setActiveTab('terminal');
    setCurrentSession(session);
    try {
      const logs = await window.uartHub.logs.tail(session.id, undefined, 1000);
      clearTerminal();
      
      // Add header message
      const headerText = `--- Attached to: ${session.name} ---`;
      const headerEntry: LogEntry = {
        text: headerText,
        dir: 'RX',
        ts: Date.now(),
        formatted: `<span style="color: #5599ff;">${headerText}</span>`,
      };
      setLogHistory([headerEntry]);
      
      // Add all log entries
      for (const log of logs) {
        const formatted = formatLogLine(log.text, log.dir, showTimestamps, log.ts_host);
        setLogHistory(prev => [...prev, {
          text: log.text,
          dir: log.dir,
          ts: log.ts_host,
          formatted,
        }]);
      }

      // Check if there's an open port for this session and connect to it
      try {
        const portStatus = await window.uartHub.ports.status();
        const sessionPort = portStatus.find(p => p.session_id === session.id && p.state === 'open');
        if (sessionPort) {
          setCurrentPortId(sessionPort.port_id);
          setSelectedPort(sessionPort.path);
          if (sessionPort.baud) {
            setSelectedBaud(sessionPort.baud);
          }
          setIsConnected(true);
          addLogEntry(`\x1b[92m--- Reconnected to ${sessionPort.path} @ ${sessionPort.baud} baud ---\x1b[0m`, 'RX');
        }
      } catch (portErr) {
        console.error('Failed to check port status:', portErr);
      }
    } catch (err) {
      console.error('Failed to attach to session:', err);
      const errorText = `Error attaching to session: ${err}`;
      const errorEntry: LogEntry = {
        text: errorText,
        dir: 'RX',
        ts: Date.now(),
        formatted: `<span style="color: #ff5555;">${errorText}</span>`,
      };
      setLogHistory([errorEntry]);
    }
  }, [clearTerminal, showTimestamps, addLogEntry]);

  // Deactivate (end) session
  const handleDeactivateSession = useCallback(async (sessionId: string) => {
    try {
      await window.uartHub.sessions.end(sessionId);
      await loadSessions();
    } catch (err) {
      console.error('Failed to deactivate session:', err);
    }
  }, [loadSessions]);

  // Toggle pin/unpin session
  const handleTogglePin = useCallback(async (sessionId: string, currentlyPinned: boolean, session: Session) => {
    try {
      if (currentlyPinned) {
        // Unpinning - show modal to ask about retention policy
        setUnpinModalSession(session);
        setUnpinRetentionDays('30');
        setUnpinModalOpen(true);
      } else {
        // Pinning - pin and clear retention policy (set to null for indefinite)
        await window.uartHub.sessions.pin(sessionId, true);
        await window.uartHub.sessions.setRetention(sessionId, null);
        await loadSessions();
      }
    } catch (err) {
      console.error('Failed to toggle pin:', err);
    }
  }, [loadSessions]);

  // Handle unpin with retention update
  const handleUnpinConfirm = useCallback(async (updateRetention: boolean) => {
    if (!unpinModalSession) return;
    
    try {
      await window.uartHub.sessions.pin(unpinModalSession.id, false);
      
      if (updateRetention) {
        const retention = parseInt(unpinRetentionDays, 10);
        if (!isNaN(retention) && retention > 0) {
          await window.uartHub.sessions.setRetention(unpinModalSession.id, retention);
        }
      }
      
      setUnpinModalOpen(false);
      setUnpinModalSession(null);
      await loadSessions();
    } catch (err) {
      console.error('Failed to unpin session:', err);
    }
  }, [unpinModalSession, unpinRetentionDays, loadSessions]);

  // Handle unpin cancel
  const handleUnpinCancel = useCallback(() => {
    setUnpinModalOpen(false);
    setUnpinModalSession(null);
  }, []);

  // Delete session
  const handleDeleteSession = useCallback(async (sessionId: string, sessionName: string) => {
    if (!confirm(`Are you sure you want to delete session "${sessionName}"? This will permanently delete all logs.`)) {
      return;
    }
    try {
      await window.uartHub.sessions.delete(sessionId);
      await loadSessions();
    } catch (err) {
      console.error('Failed to delete session:', err);
    }
  }, [loadSessions]);

  // Start renaming session
  const handleStartRename = useCallback((session: Session) => {
    setRenamingSessionId(session.id);
    setRenameValue(session.name);
  }, []);

  // Cancel rename
  const handleCancelRename = useCallback(() => {
    setRenamingSessionId(null);
    setRenameValue('');
  }, []);

  // Confirm rename
  const handleConfirmRename = useCallback(async (sessionId: string) => {
    if (!renameValue.trim()) {
      return;
    }
    try {
      await window.uartHub.sessions.rename(sessionId, renameValue.trim());
      setRenamingSessionId(null);
      setRenameValue('');
      await loadSessions();
    } catch (err) {
      console.error('Failed to rename session:', err);
    }
  }, [renameValue, loadSessions]);

  // Start editing current session name
  const handleStartEditCurrentSession = useCallback(() => {
    if (currentSession) {
      setEditingCurrentSession(true);
      setCurrentSessionRenameValue(currentSession.name);
    }
  }, [currentSession]);

  // Cancel editing current session
  const handleCancelEditCurrentSession = useCallback(() => {
    setEditingCurrentSession(false);
    setCurrentSessionRenameValue('');
  }, []);

  // Confirm rename current session
  const handleConfirmRenameCurrentSession = useCallback(async () => {
    if (!currentSession || !currentSessionRenameValue.trim()) {
      return;
    }
    try {
      await window.uartHub.sessions.rename(currentSession.id, currentSessionRenameValue.trim());
      setCurrentSession({ ...currentSession, name: currentSessionRenameValue.trim() });
      setEditingCurrentSession(false);
      setCurrentSessionRenameValue('');
    } catch (err) {
      console.error('Failed to rename current session:', err);
    }
  }, [currentSession, currentSessionRenameValue]);

  // Initialize and set up event listeners
  useEffect(() => {
    // Set up log line listener - only show logs for current session
    const unsubscribeLogLine = window.uartHub.events.onLogLine((data: LogLineEvent) => {
      // Only add log entries if this log line belongs to the current session
      if (currentSession && data.session_id === currentSession.id) {
        addLogEntry(data.text, data.dir);
      }
    });

    // Set up core connection listeners
    const unsubscribeCoreConnected = window.uartHub.events.onCoreConnected(() => {
      setCoreConnected(true);
    });

    const unsubscribeCoreDisconnected = window.uartHub.events.onCoreDisconnected(() => {
      setCoreConnected(false);
      setIsConnected(false);
      setCurrentPortId(null);
    });

    // Set up session ended listener
    const unsubscribeSessionEnded = window.uartHub.events.onSessionEnded((data: { session_id: string }) => {
      // If the ended session is our current session, disconnect
      if (currentSession && currentSession.id === data.session_id) {
        setIsConnected(false);
        setCurrentPortId(null);
        setCurrentSession(null);
        
        // Show toast notification
        showToast('Session Ended', 'Your active session was ended externally.', 'warning');
      } else {
        // Show deactivated toast for other sessions
        showToast('Session Deactivated', 'A session was ended.', 'info');
      }
      // Refresh sessions list if on sessions tab
      if (activeTab === 'sessions') {
        loadSessions();
      }
    });

    // Set up session created listener
    const unsubscribeSessionCreated = window.uartHub.events.onSessionCreated((data: { session_id: string; name: string }) => {
      // Show toast notification with attach button
      showToast(
        'Session Created', 
        `Session "${data.name}" was created.`, 
        'success',
        {
          label: 'Attach',
          onClick: async () => {
            try {
              // Load the session details
              const sessions = await window.uartHub.sessions.list();
              const session = sessions.find(s => s.id === data.session_id);
              if (session) {
                setCurrentSession(session);
                setCurrentPortId(session.port_id);
                setIsConnected(true);
                setActiveTab('terminal');
              }
            } catch (error) {
              console.error('Failed to attach to session:', error);
            }
          }
        }
      );
      
      // Refresh sessions list if on sessions tab
      if (activeTab === 'sessions') {
        loadSessions();
      }
    });

    // Initial load
    refreshPorts();
    setCoreConnected(true);

    // Cleanup on window close
    const handleBeforeUnload = async () => {
      if (currentSession) {
        try {
          await window.uartHub.sessions.end(currentSession.id);
        } catch {
          // Ignore errors on close
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      unsubscribeLogLine();
      unsubscribeCoreConnected();
      unsubscribeCoreDisconnected();
      unsubscribeSessionEnded();
      unsubscribeSessionCreated();
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [refreshPorts, addLogEntry, currentSession, activeTab, loadSessions]);

  // Load sessions when tab changes or filters change
  useEffect(() => {
    if (activeTab === 'sessions') {
      loadSessions();
    }
  }, [activeTab, loadSessions]);

  // Auto-scroll terminal
  useEffect(() => {
    if (autoScroll && terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [logHistory, autoScroll]);

  // Handle terminal scroll
  const handleTerminalScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const target = e.target as HTMLDivElement;
    const isAtBottom = target.scrollHeight - target.scrollTop - target.clientHeight < 50;
    setAutoScroll(isAtBottom);
  }, []);

  // Handle keyboard shortcuts
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      sendCommand();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (commandHistory.length === 0) return;
      
      const newIndex = historyIndex === -1 
        ? commandHistory.length - 1 
        : Math.max(0, historyIndex - 1);
      
      setHistoryIndex(newIndex);
      setCommandInput(commandHistory[newIndex]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIndex === -1) return;
      
      const newIndex = historyIndex + 1;
      if (newIndex >= commandHistory.length) {
        setHistoryIndex(-1);
        setCommandInput('');
      } else {
        setHistoryIndex(newIndex);
        setCommandInput(commandHistory[newIndex]);
      }
    }
  }, [sendCommand, commandHistory, historyIndex]);

  // Render formatted terminal line
  const renderTerminalLine = useCallback((entry: LogEntry, index: number) => {
    const formatted = showTimestamps
      ? formatLogLine(entry.text, entry.dir, true, entry.ts)
      : formatLogLine(entry.text, entry.dir, false, entry.ts);
    
    return (
      <div key={index} className={styles.terminalLineWrapper}>
        <div className={styles.lineNumber}>{index + 1}</div>
        <div
          className={`${styles.terminalLine} ${lineWrap ? '' : styles.terminalLineNoWrap}`}
          dangerouslySetInnerHTML={{ __html: formatted }}
        />
      </div>
    );
  }, [showTimestamps, lineWrap, styles]);

  // Strip ANSI escape codes from text
  const stripAnsi = useCallback((text: string): string => {
    return text
      .replace(/\x1b\[[0-9;]*m/g, '')           // Color codes
      .replace(/\x1b\[[0-9]*[ABCDEFGJKST]/g, '') // Cursor movement
      .replace(/\x1b\[[0-9;]*[HfsuKhl]/g, '')    // Position and erase
      .replace(/\x1b\[[\?]?[0-9;]*[hl]/g, '')    // Mode setting
      .replace(/\x1b\[[0-9]*D/g, '')             // Cursor back
      .replace(/\x1b\[J/g, '')                   // Clear screen
      .replace(/\x1b\]0;.*?\x07/g, '')           // Terminal title
      .replace(/\r/g, '');                        // Carriage returns
  }, []);

  // Copy terminal content
  const copyTerminalLines = useCallback(async (buttonId: string, count?: number) => {
    try {
      // Get all text, strip ANSI codes, and join with newlines
      const allText = logHistory
        .map(entry => stripAnsi(entry.text))
        .join('\n');
      
      // Split into individual visual lines
      const allVisualLines = allText.split('\n');
      
      // Get the lines we want to copy
      let textToCopy: string;
      if (count) {
        const linesToCopy = allVisualLines.slice(-count);
        textToCopy = linesToCopy.join('\n');
      } else {
        textToCopy = allText;
      }
      
      await navigator.clipboard.writeText(textToCopy);
      
      // Show success feedback
      setCopiedButton(buttonId);
      setTimeout(() => setCopiedButton(null), 800);
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  }, [logHistory, stripAnsi]);

  return (
    <div className={styles.container}>
      {/* Header */}
      <header className={styles.header}>
        <Text className={styles.title}>UART Hub</Text>
        <TabList
          className={styles.tabs}
          selectedValue={activeTab}
          onTabSelect={(_, data) => setActiveTab(data.value as string)}
        >
          <Tab value="terminal">Terminal</Tab>
          <Tab value="sessions">Sessions</Tab>
          <Tab value="mcp">MCP Info</Tab>
        </TabList>
        <div className={styles.connectionStatus}>
          <div
            className={`${styles.statusDot} ${
              coreConnected ? styles.statusDotConnected : styles.statusDotDisconnected
            }`}
          />
          <Text size={200}>{coreConnected ? 'Core' : 'Core disconnected'}</Text>
        </div>
      </header>

      {/* Terminal View */}
      {activeTab === 'terminal' && (
        <div className={styles.mainContainer}>
          {/* Sidebar */}
          <aside className={styles.sidebar}>
            {/* Port Selection */}
            <div className={styles.panel}>
              <Text className={styles.panelTitle}>Serial Port</Text>
              <div className={styles.formGroup}>
                <Label htmlFor="port-select">Port</Label>
                <div className={styles.formGroupRow}>
                  <select
                    id="port-select"
                    value={selectedPort}
                    onChange={(e) => setSelectedPort(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '8px',
                      borderRadius: '4px',
                      border: `1px solid ${tokens.colorNeutralStroke1}`,
                      backgroundColor: tokens.colorNeutralBackground1,
                      color: tokens.colorNeutralForeground1,
                      fontSize: tokens.fontSizeBase300,
                      fontFamily: tokens.fontFamilyBase,
                    }}
                  >
                    <option value="">Select port...</option>
                    {availablePorts.map(port => (
                      <option key={port.path} value={port.path}>
                        {port.manufacturer ? `${port.path} (${port.manufacturer})` : port.path}
                      </option>
                    ))}
                  </select>
                  <Button
                    icon={<ArrowSyncRegular />}
                    appearance="subtle"
                    onClick={refreshPorts}
                    title="Refresh ports"
                  />
                </div>
              </div>
              <div className={styles.formGroup}>
                <Label htmlFor="baud-select">Baud Rate</Label>
                <select
                  id="baud-select"
                  value={selectedBaud.toString()}
                  onChange={(e) => setSelectedBaud(parseInt(e.target.value, 10))}
                  className={styles.fullWidth}
                  style={{
                    padding: '8px',
                    borderRadius: '4px',
                    border: `1px solid ${tokens.colorNeutralStroke1}`,
                    backgroundColor: tokens.colorNeutralBackground1,
                    color: tokens.colorNeutralForeground1,
                    fontSize: tokens.fontSizeBase300,
                    fontFamily: tokens.fontFamilyBase,
                  }}
                >
                  {BAUD_RATES.map(rate => (
                    <option key={rate} value={rate.toString()}>
                      {rate.toString()}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                appearance="primary"
                icon={isConnected ? <PlugDisconnectedRegular /> : <PlugConnectedRegular />}
                onClick={toggleConnection}
                className={styles.fullWidth}
                style={{ marginBottom: tokens.spacingVerticalS }}
              >
                {isConnected ? 'Disconnect' : 'Connect'}
              </Button>
              {!isConnected && (
                <Button
                  appearance="secondary"
                  icon={<PlugConnectedRegular />}
                  onClick={connectAndClear}
                  className={styles.fullWidth}
                >
                  Connect & Clear Console
                </Button>
              )}
            </div>

            {/* Session */}
            <div className={styles.panel}>
              <Text className={styles.panelTitle}>Session</Text>
              <div className={styles.sessionStatus}>
                <div
                  className={`${styles.sessionIndicator} ${
                    currentSession ? styles.sessionIndicatorActive : ''
                  }`}
                >
                  <div
                    className={`${styles.sessionDot} ${
                      currentSession ? styles.sessionDotActive : ''
                    }`}
                  />
                  {editingCurrentSession && currentSession ? (
                    <Input
                      value={currentSessionRenameValue}
                      onChange={(_, data) => setCurrentSessionRenameValue(data.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleConfirmRenameCurrentSession();
                        } else if (e.key === 'Escape') {
                          handleCancelEditCurrentSession();
                        }
                      }}
                      autoFocus
                      size="small"
                      style={{ flex: 1 }}
                    />
                  ) : (
                    <Text
                      className={`${styles.sessionName} ${
                        currentSession ? styles.sessionNameActive : ''
                      }`}
                    >
                      {currentSession?.name || 'No active session'}
                    </Text>
                  )}
                </div>
                {currentSession && (
                  <>
                    {editingCurrentSession ? (
                      <>
                        <Button
                          icon={<CheckmarkRegular />}
                          appearance="primary"
                          size="small"
                          onClick={handleConfirmRenameCurrentSession}
                          title="Save"
                        />
                        <Button
                          appearance="subtle"
                          size="small"
                          onClick={handleCancelEditCurrentSession}
                          title="Cancel"
                        >
                          ✕
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          icon={<EditRegular />}
                          appearance="subtle"
                          onClick={handleStartEditCurrentSession}
                          title="Rename session"
                        />
                        <Button
                          icon={currentSession.pinned ? <PinOffRegular /> : <PinRegular />}
                          appearance="subtle"
                          onClick={togglePin}
                          title={currentSession.pinned ? 'Unpin session' : 'Pin session'}
                        />
                      </>
                    )}
                  </>
                )}
              </div>
              <div className={styles.formGroup}>
                <Label htmlFor="retention">Retention (days)</Label>
                <Input
                  id="retention"
                  type="number"
                  value={sessionRetention.toString()}
                  onChange={(_, data) => setSessionRetention(parseInt(data.value, 10) || 30)}
                  min={1}
                  max={365}
                />
              </div>
              {currentSession && (
                <>
                  <Button
                    appearance="secondary"
                    onClick={endSession}
                    className={styles.fullWidth}
                    style={{ marginBottom: tokens.spacingVerticalS }}
                  >
                    End Session
                  </Button>
                  <Button
                    appearance="secondary"
                    onClick={createNewSessionAndClear}
                    className={styles.fullWidth}
                  >
                    New Session & Clear Console
                  </Button>
                </>
              )}
            </div>

            {/* View Options */}
            <div className={styles.panel}>
              <Text className={styles.panelTitle}>View Options</Text>
              <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS }}>
                <Switch
                  label="Show timestamps"
                  checked={showTimestamps}
                  onChange={(_, data) => setShowTimestamps(data.checked)}
                />
                <Switch
                  label="Local echo"
                  checked={localEcho}
                  onChange={(_, data) => setLocalEcho(data.checked)}
                />
                <Switch
                  label="Line wrap"
                  checked={lineWrap}
                  onChange={(_, data) => setLineWrap(data.checked)}
                />
              </div>
              <Button
                appearance="secondary"
                icon={<DeleteRegular />}
                onClick={clearTerminal}
                className={styles.fullWidth}
                style={{ marginTop: tokens.spacingVerticalM }}
              >
                Clear Console
              </Button>
            </div>

            {/* Copy Terminal Content */}
            <div className={styles.panel}>
              <Text className={styles.panelTitle}>Copy Terminal</Text>
              <Button
                appearance={copiedButton === 'all' ? 'primary' : 'secondary'}
                icon={copiedButton === 'all' ? <CheckmarkRegular /> : <CopyRegular />}
                onClick={() => copyTerminalLines('all')}
                className={styles.fullWidth}
                style={{ 
                  marginBottom: tokens.spacingVerticalS,
                  backgroundColor: copiedButton === 'all' ? tokens.colorPaletteGreenBackground2 : undefined,
                }}
                disabled={logHistory.length === 0}
              >
                Copy All{logHistory.length > 0 && ` (${logHistory.length} lines)`}
              </Button>
              <Button
                appearance={copiedButton === '200' ? 'primary' : 'secondary'}
                icon={copiedButton === '200' ? <CheckmarkRegular /> : <CopyRegular />}
                onClick={() => copyTerminalLines('200', 200)}
                className={styles.fullWidth}
                style={{ 
                  marginBottom: tokens.spacingVerticalS,
                  backgroundColor: copiedButton === '200' ? tokens.colorPaletteGreenBackground2 : undefined,
                }}
                disabled={logHistory.length < 200}
              >
                Copy Last 200 Lines{logHistory.length >= 200 && ` (${logHistory.length - 199}-${logHistory.length})`}
              </Button>
              <Button
                appearance={copiedButton === '100' ? 'primary' : 'secondary'}
                icon={copiedButton === '100' ? <CheckmarkRegular /> : <CopyRegular />}
                onClick={() => copyTerminalLines('100', 100)}
                className={styles.fullWidth}
                style={{ 
                  marginBottom: tokens.spacingVerticalS,
                  backgroundColor: copiedButton === '100' ? tokens.colorPaletteGreenBackground2 : undefined,
                }}
                disabled={logHistory.length < 100}
              >
                Copy Last 100 Lines{logHistory.length >= 100 && ` (${logHistory.length - 99}-${logHistory.length})`}
              </Button>
              <Button
                appearance={copiedButton === '50' ? 'primary' : 'secondary'}
                icon={copiedButton === '50' ? <CheckmarkRegular /> : <CopyRegular />}
                onClick={() => copyTerminalLines('50', 50)}
                className={styles.fullWidth}
                style={{ 
                  backgroundColor: copiedButton === '50' ? tokens.colorPaletteGreenBackground2 : undefined,
                }}
                disabled={logHistory.length < 50}
              >
                Copy Last 50 Lines{logHistory.length >= 50 && ` (${logHistory.length - 49}-${logHistory.length})`}
              </Button>
            </div>
          </aside>

          {/* Terminal Area */}
          <div className={styles.terminalArea}>
            <div className={styles.terminalContainer}>
              <div
                ref={terminalRef}
                className={`${styles.terminal} ${styles.terminalWithLineNumbers}`}
                onScroll={handleTerminalScroll}
              >
                {logHistory.map(renderTerminalLine)}
              </div>
              <div className={styles.inputContainer}>
                <div className={styles.historyMenuContainer}>
                  <Button
                    appearance="subtle"
                    icon={<HistoryRegular />}
                    disabled={!isConnected || commandHistory.length === 0}
                    title="Command history"
                    onClick={() => setHistoryMenuOpen(!historyMenuOpen)}
                  />
                  {historyMenuOpen && commandHistory.length > 0 && (
                    <div className={styles.historyMenu}>
                      {commandHistory.slice(-25).reverse().map((cmd, index) => (
                        <button
                          key={index}
                          className={styles.historyMenuItem}
                          onClick={() => {
                            setCommandInput(cmd);
                            setHistoryMenuOpen(false);
                          }}
                        >
                          {cmd}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Input
                  className={styles.commandInput}
                  placeholder="Type command and press Enter"
                  value={commandInput}
                  onChange={(_, data) => setCommandInput(data.value)}
                  onKeyDown={handleKeyDown}
                  disabled={!isConnected && !currentSession}
                />
                <select
                  value={newlineMode}
                  onChange={(e) => setNewlineMode(e.target.value as NewlineMode)}
                  style={{
                    width: '80px',
                    padding: '8px',
                    borderRadius: '4px',
                    border: `1px solid ${tokens.colorNeutralStroke1}`,
                    backgroundColor: tokens.colorNeutralBackground1,
                    color: tokens.colorNeutralForeground1,
                    fontSize: tokens.fontSizeBase300,
                    fontFamily: tokens.fontFamilyBase,
                  }}
                >
                  {NEWLINE_MODES.map(mode => (
                    <option key={mode.value} value={mode.value}>
                      {mode.label}
                    </option>
                  ))}
                </select>
                <Button
                  appearance="primary"
                  icon={<SendRegular />}
                  onClick={sendCommand}
                  disabled={(!isConnected && !currentSession) || !commandInput}
                >
                  Send
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sessions View */}
      {activeTab === 'sessions' && (
        <div className={styles.sessionsContainer}>
          <div className={styles.sessionsHeader}>
            <Text className={styles.sessionsTitle}>Session History</Text>
            <div className={styles.sessionsControls}>
              <Input
                placeholder="Search sessions..."
                value={sessionSearch}
                onChange={(_, data) => setSessionSearch(data.value)}
                style={{ maxWidth: '300px' }}
              />
              <Switch
                label="Active only"
                checked={showActiveOnly}
                onChange={(_, data) => setShowActiveOnly(data.checked)}
              />
              <Button
                icon={<ArrowSyncRegular />}
                appearance="subtle"
                onClick={loadSessions}
              >
                Refresh
              </Button>
            </div>
          </div>
          <div className={styles.sessionsList}>
            {sessions.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: tokens.colorNeutralForeground3 }}>
                No sessions found
              </div>
            ) : (
              sessions.map(session => {
                const isRenaming = renamingSessionId === session.id;
                const formatDateTime = (timestamp: number) => {
                  const date = new Date(timestamp);
                  return date.toLocaleString('en-US', {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  });
                };
                return (
                  <div key={session.id} className={styles.sessionCard}>
                    <div className={styles.sessionCardHeader}>
                      <div className={styles.sessionCardTitleRow}>
                        {isRenaming ? (
                          <Input
                            value={renameValue}
                            onChange={(_, data) => setRenameValue(data.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleConfirmRename(session.id);
                              } else if (e.key === 'Escape') {
                                handleCancelRename();
                              }
                            }}
                            autoFocus
                            style={{ flex: 1 }}
                          />
                        ) : (
                          <Text className={styles.sessionCardTitle}>{session.name}</Text>
                        )}
                        {!isRenaming && (
                          <>
                            {!session.ended_at && (
                              <Badge appearance="filled" color="success">Active</Badge>
                            )}
                            {session.pinned && (
                              <Badge appearance="filled" color="informative">Pinned</Badge>
                            )}
                          </>
                        )}
                      </div>
                      <div className={styles.sessionCardActions}>
                        {isRenaming ? (
                          <>
                            <Button
                              appearance="primary"
                              size="small"
                              onClick={() => handleConfirmRename(session.id)}
                            >
                              Save
                            </Button>
                            <Button
                              appearance="secondary"
                              size="small"
                              onClick={handleCancelRename}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            {session.ended_at ? (
                              <Button
                                appearance="subtle"
                                size="small"
                                icon={<EyeRegular />}
                                onClick={() => handleViewSession(session)}
                                title="View logs"
                              >
                                View
                              </Button>
                            ) : (
                              <Button
                                appearance="subtle"
                                size="small"
                                icon={<LinkRegular />}
                                onClick={() => handleAttachSession(session)}
                                title="Attach to this session"
                              >
                                Attach
                              </Button>
                            )}
                            <Button
                              appearance="subtle"
                              size="small"
                              icon={<EditRegular />}
                              onClick={() => handleStartRename(session)}
                              title="Rename session"
                            >
                              Rename
                            </Button>
                            <Button
                              appearance="subtle"
                              size="small"
                              icon={session.pinned ? <PinOffRegular /> : <PinRegular />}
                              onClick={() => handleTogglePin(session.id, session.pinned, session)}
                              title={session.pinned ? 'Unpin session' : 'Pin session'}
                            >
                              {session.pinned ? 'Unpin' : 'Pin'}
                            </Button>
                            {!session.ended_at && (
                              <Button
                                appearance="subtle"
                                size="small"
                                icon={<PowerRegular />}
                                onClick={() => handleDeactivateSession(session.id)}
                                title="Deactivate session"
                              >
                                Deactivate
                              </Button>
                            )}
                            <Button
                              appearance="subtle"
                              size="small"
                              icon={<DeleteRegular />}
                              onClick={() => handleDeleteSession(session.id, session.name)}
                              title="Delete session"
                            >
                              Delete
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className={styles.sessionCardMeta}>
                      <Text>Created: {formatDateTime(session.created_at)}</Text>
                      {session.ended_at && (
                        <Text>Ended: {formatDateTime(session.ended_at)}</Text>
                      )}
                      {!session.pinned && (
                        <>
                          <Text>Retention: {session.retention_days ? `${session.retention_days} days` : 'Default (30 days)'}</Text>
                          {session.ended_at && session.retention_days !== null && (
                            <Text>
                              Delete on: {formatDateTime(session.ended_at + session.retention_days * 24 * 60 * 60 * 1000)}
                            </Text>
                          )}
                          {session.ended_at && session.retention_days === null && (
                            <Text>
                              Delete on: {formatDateTime(session.ended_at + 30 * 24 * 60 * 60 * 1000)}
                            </Text>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Unpin Retention Modal */}
      <Dialog open={unpinModalOpen} onOpenChange={(_, data) => setUnpinModalOpen(data.open)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Reset Retention Policy?</DialogTitle>
            <DialogContent>
              {unpinModalSession && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalM }}>
                  <Text>
                    {unpinModalSession.retention_days && unpinModalSession.ended_at ? (
                      <>
                        Current: {unpinModalSession.retention_days} days (Delete on: {new Date(unpinModalSession.ended_at + unpinModalSession.retention_days * 24 * 60 * 60 * 1000).toLocaleString('en-US', {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })})
                      </>
                    ) : (
                      'No current retention policy'
                    )}
                  </Text>
                  <Text>New delete date will be calculated from now.</Text>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXS }}>
                    <Label htmlFor="retention-days">Retention Days</Label>
                    <Input
                      id="retention-days"
                      type="number"
                      value={unpinRetentionDays}
                      onChange={(_, data) => setUnpinRetentionDays(data.value)}
                      min="1"
                    />
                  </div>
                  <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
                    New delete date: {new Date(Date.now() + parseInt(unpinRetentionDays || '30', 10) * 24 * 60 * 60 * 1000).toLocaleString('en-US', {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })}
                  </Text>
                </div>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={handleUnpinCancel}>
                Unpin Without Changing
              </Button>
              <Button appearance="primary" onClick={() => handleUnpinConfirm(true)}>
                Unpin and Update
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* MCP Information View */}
      {activeTab === 'mcp' && <MCPView />}
    </div>
  );
};