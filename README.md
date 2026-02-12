# UART Hub

A cross-platform UART monitoring and logging system with an Electron GUI and MCP server integration.

## Features

- **Single-owner serial**: Only one process (the core service) manages serial ports
- **Cross-platform IPC**: Named Pipes (Windows) / Unix Domain Sockets (macOS/Linux)
- **Raw log storage**: SQLite database preserving exact line content with whitespace
- **Interactive console**: Send commands with configurable newline modes (LF, CR, CRLF, None)
- **Log colorization**: Visual highlighting for error/warning/info/debug patterns
- **Session management**: Organize logs by session with retention policies
- **MCP integration**: LLM/agent access to logs via Model Context Protocol

## Architecture

```
┌─────────────────┐     IPC      ┌──────────────────┐
│  Electron GUI   │◄────────────►│   Core Service   │
└─────────────────┘              │  (serial-hub)    │
                                 │                  │
┌─────────────────┐     IPC      │  - Serial ports  │
│   MCP Server    │◄────────────►│  - SQLite DB     │
└─────────────────┘              │  - Retention     │
                                 └──────────────────┘
```

## Project Structure

```
uart-hub/
├── packages/
│   ├── shared/              # IPC protocol types and utilities
│   ├── serial-hub-core/     # Core service (serial + SQLite + IPC)
│   ├── serial-hub-gui/      # Electron GUI application
│   └── serial-hub-mcp/      # MCP server for LLM access
├── package.json             # Root workspace config
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

## Requirements

- Node.js >= 18.0.0
- pnpm >= 8.0.0

## Installation

```bash
# Clone the repository
git clone <repo-url>
cd uart-hub

# Install dependencies
pnpm install

# Build all packages
pnpm build
```

## Development

### Running in Development Mode

**Terminal 1 - Start the core service:**
```bash
pnpm dev:core
```

**Terminal 2 - Start the Electron GUI:**
```bash
pnpm dev:gui
```

**Terminal 3 - (Optional) Start the MCP server:**
```bash
pnpm dev:mcp
```

### Running in Production Mode

```bash
# Start the core service
pnpm start:core

# Start the GUI (will connect to running core)
pnpm start:gui

# Start the MCP server (requires running core)
pnpm start:mcp
```

## Usage

### GUI Application

1. **Create a Session**: Enter a session name and click "Create Session"
2. **Select Port**: Choose a serial port from the dropdown and select baud rate
3. **Connect**: Click "Connect" to open the port
4. **Monitor**: View incoming data in the terminal
5. **Send Commands**: Type in the input field and press Enter
6. **End Session**: Click "End Session" when done

### View Options

- **Auto-scroll**: Automatically scroll to new messages
- **Show timestamps**: Display timestamp prefix on each line
- **Local echo**: Show sent commands in the terminal
- **Clear Console**: Clear the terminal display

### Newline Modes

- **LF**: Line Feed (`\n`) - Unix/Linux style
- **CR**: Carriage Return (`\r`) - Old Mac style
- **CRLF**: Both (`\r\n`) - Windows style
- **None**: No newline character added

### Log Colorization

The terminal automatically colorizes lines based on patterns:

- 🔴 **Red**: Lines containing `<err>`, `[err]`, or `error`
- 🟡 **Yellow**: Lines containing `<wrn>`, `[wrn]`, or `warning`
- 🟢 **Green**: Lines containing `<inf>` or `[inf]`
- ⚫ **Gray/Dim**: Lines containing `<dbg>`, `[dbg]`, or `debug`
- 🔵 **Cyan**: Transmitted (TX) lines

## MCP Server

The MCP server exposes UART Hub functionality to LLMs and agents.

### Configuration for Claude/Copilot

Add to your MCP settings:

```json
{
  "mcpServers": {
    "uart-hub": {
      "command": "node",
      "args": ["<path-to-uart-hub>/packages/serial-hub-mcp/dist/index.js"]
    }
  }
}
```

### Available Tools

| Tool | Description |
|------|-------------|
| `uarthub_list_sessions` | List logging sessions |
| `uarthub_create_session` | Create a new session |
| `uarthub_end_session` | End a session |
| `uarthub_pin_session` | Pin/unpin a session |
| `uarthub_list_ports` | List available serial ports (shows active sessions) |
| `uarthub_tail` | Get recent log lines |
| `uarthub_query` | Query logs with filters |

## IPC Protocol

The core service and clients communicate via framed JSON over Named Pipes (Windows) or Unix Domain Sockets (macOS/Linux).

### Message Format

**Request:**
```json
{
  "id": "uuid",
  "type": "request",
  "method": "ports.list",
  "params": {}
}
```

**Response:**
```json
{
  "id": "uuid",
  "type": "response",
  "ok": true,
  "result": [...]
}
```

**Event (push from core):**
```json
{
  "id": "uuid",
  "type": "event",
  "event": "event:log_line",
  "data": {
    "session_id": "...",
    "port_id": "...",
    "ts_host": 1704672000000,
    "dir": "RX",
    "text": "Hello World"
  }
}
```

## Database

SQLite database stored at:
- Windows: `%APPDATA%/uart-hub/uarthub.db`
- macOS: `~/Library/Application Support/uart-hub/uarthub.db`
- Linux: `~/.config/uart-hub/uarthub.db`

### Tables

- **sessions**: Session metadata (name, created_at, ended_at, retention_days, pinned)
- **ports**: Port information (id, path, label)
- **log_lines**: Raw log data (session_id, port_id, ts_host, dir, text)

## Retention Policy

- Sessions have configurable retention days (default: 30)
- Pinned sessions are never auto-deleted
- Only ended sessions are eligible for deletion
- Retention sweep runs hourly
- Deletes entire sessions (including all log lines)

## Troubleshooting

### Core service won't start

- Check if another instance is running
- On Unix: Remove stale socket file at `~/.uart-hub/uarthub.sock`
- Check logs for port binding errors

### GUI can't connect to core

- Ensure core service is running first
- Check `%APPDATA%/uart-hub/endpoint.json` exists
- Verify firewall isn't blocking named pipe access

### Serial port not appearing

- Verify device is connected
- Check device manager for driver issues
- Try refreshing the port list

### MCP server fails to start

- Ensure core service is running
- Check endpoint.json for correct address
- Verify MCP SDK is installed

## License

MIT
