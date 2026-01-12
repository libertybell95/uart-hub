#!/usr/bin/env node
/**
 * UART Hub Launcher
 * Starts the core service and optionally the GUI
 */

import { spawn, execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const isWindows = process.platform === 'win32';

const args = process.argv.slice(2);
const showHelp = args.includes('--help') || args.includes('-h');
const guiOnly = args.includes('--gui');
const coreOnly = args.includes('--core');
const mcpOnly = args.includes('--mcp');

if (showHelp) {
  console.log(`
UART Hub Launcher

Usage: node scripts/start.mjs [options]

Options:
  --core     Start only the core service
  --gui      Start the GUI (with embedded core service)
  --mcp      Start the MCP server (connects to running core)
  --help     Show this help message

Default (no options): Starts the GUI which includes the core service
`);
  process.exit(0);
}

function spawnProcess(name, cwd, command, spawnArgs = []) {
  console.log(`[${name}] Starting...`);
  
  // On Windows, use shell for .cmd files, otherwise spawn directly
  const useShell = isWindows && (command.endsWith('.cmd') || command.endsWith('.bat'));
  
  const proc = spawn(command, spawnArgs, {
    cwd,
    stdio: 'inherit',
    shell: useShell,
    env: { ...process.env, FORCE_COLOR: '1' }
  });

  proc.on('error', (err) => {
    console.error(`[${name}] Failed to start: ${err.message}`);
  });

  proc.on('exit', (code) => {
    console.log(`[${name}] Exited with code ${code}`);
  });

  return proc;
}

// Determine what to start
if (mcpOnly) {
  // MCP server only
  const mcpDir = join(rootDir, 'packages', 'serial-hub-mcp');
  spawnProcess('MCP', mcpDir, process.execPath, [join(mcpDir, 'dist/index.js')]);
} else if (coreOnly) {
  // Core service only
  const coreDir = join(rootDir, 'packages', 'serial-hub-core');
  spawnProcess('Core', coreDir, process.execPath, [join(coreDir, 'dist/index.js')]);
} else {
  // GUI (default) - the GUI now spawns core internally
  const guiDir = join(rootDir, 'packages', 'serial-hub-gui');
  
  // Find electron executable
  const electronCmd = isWindows ? 'electron.cmd' : 'electron';
  const electronPath = join(guiDir, 'node_modules', '.bin', electronCmd);
  
  if (existsSync(electronPath)) {
    spawnProcess('GUI', guiDir, electronPath, ['.']);
  } else {
    // Fallback: use npx
    const npxCmd = isWindows ? 'npx.cmd' : 'npx';
    spawnProcess('GUI', guiDir, npxCmd, ['electron', '.']);
  }
}
