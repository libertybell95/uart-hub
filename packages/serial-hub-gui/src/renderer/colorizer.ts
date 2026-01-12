/**
 * Line colorizer for terminal display
 * 
 * Applies ANSI color codes based on log patterns (UI-only, doesn't affect stored data)
 */

// ANSI escape codes
const ANSI = {
  RESET: '\x1b[0m',
  BOLD: '\x1b[1m',
  RED: '\x1b[91m',        // Bright red for errors
  YELLOW: '\x1b[93m',     // Bright yellow for warnings
  GREEN: '\x1b[92m',      // Bright green for info
  CYAN: '\x1b[96m',       // Cyan for TX
  BLUE: '\x1b[94m',       // Blue for debug
  GRAY: '\x1b[90m',       // Gray for dimmed text
  DIM: '\x1b[2m',         // Dim for debug
};

// Color map for ANSI to CSS
const colorMap: { [key: string]: string } = {
  '30': '#666666', '31': '#cd3131', '32': '#0dbc79', '33': '#e5e510',
  '34': '#2472c8', '35': '#bc3fbc', '36': '#11a8cd', '37': '#cccccc',
  '90': '#888888', '91': '#f14c4c', '92': '#23d18b', '93': '#f5f543',
  '94': '#3b8eea', '95': '#d670d6', '96': '#29b8db', '97': '#ffffff',
};

/**
 * Colorize log level tags in text
 */
function colorizeLogLevels(text: string): string {
  // Match log level tags like <inf>, <err>, <wrn>, <dbg>
  return text
    .replace(/<err>/gi, `${ANSI.BOLD}${ANSI.RED}<err>${ANSI.RESET}`)
    .replace(/<wrn>/gi, `${ANSI.BOLD}${ANSI.YELLOW}<wrn>${ANSI.RESET}`)
    .replace(/<inf>/gi, `${ANSI.BOLD}${ANSI.GREEN}<inf>${ANSI.RESET}`)
    .replace(/<dbg>/gi, `${ANSI.BOLD}${ANSI.BLUE}<dbg>${ANSI.RESET}`);
}

/**
 * Colorize a line based on content patterns
 */
export function colorizeLine(text: string, dir: 'RX' | 'TX'): string {
  // TX lines get cyan color
  if (dir === 'TX') {
    return `${ANSI.CYAN}→ ${text}${ANSI.RESET}`;
  }

  // Colorize log level tags
  return colorizeLogLevels(text);
}

/**
 * Format timestamp for display
 */
export function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const seconds = date.getSeconds().toString().padStart(2, '0');
  const millis = date.getMilliseconds().toString().padStart(3, '0');
  return `${ANSI.GRAY}[${hours}:${minutes}:${seconds}.${millis}]${ANSI.RESET} `;
}

/**
 * Parse ANSI color codes to HTML
 */
export function parseAnsiToHtml(text: string): string {
  // First, strip out all non-color ANSI codes (cursor movement, clear, etc)
  let cleaned = text
    .replace(/\x1b\[[0-9]*[ABCDEFGJKST]/g, '')
    .replace(/\x1b\[[0-9;]*[HfsuKhl]/g, '')
    .replace(/\x1b\[[\?]?[0-9;]*[hl]/g, '')
    .replace(/\x1b\[[0-9]*D/g, '')
    .replace(/\x1b\[J/g, '')
    .replace(/\x1b\]0;.*?\x07/g, '')
    .replace(/\r/g, '');

  let html = '';
  let currentStyles: string[] = [];
  let isBold = false;
  const regex = /\x1b\[([0-9;]*)m/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const textPart = cleaned.substring(lastIndex, match.index);
      const escaped = textPart
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/ /g, '&nbsp;');
      html += escaped;
    }

    const codes = match[1].split(';').filter(c => c);
    
    if (codes.length === 0 || codes.includes('0')) {
      if (currentStyles.length > 0) {
        html += '</span>'.repeat(currentStyles.length);
        currentStyles = [];
      }
      isBold = false;
    } else {
      for (const code of codes) {
        if (code === '1') {
          isBold = true;
        } else if (colorMap[code]) {
          if (currentStyles.length > 0) {
            html += '</span>';
            currentStyles.pop();
          }
          const style = isBold ? `color: ${colorMap[code]}; font-weight: bold` : `color: ${colorMap[code]}`;
          html += `<span style="${style}">`;
          currentStyles.push(style);
        }
      }
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < cleaned.length) {
    const textPart = cleaned.substring(lastIndex);
    const escaped = textPart
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/ /g, '&nbsp;');
    html += escaped;
  }

  if (currentStyles.length > 0) {
    html += '</span>'.repeat(currentStyles.length);
  }

  return html;
}

/**
 * Format a log line for terminal display (returns HTML)
 */
export function formatLogLine(
  text: string,
  dir: 'RX' | 'TX',
  showTimestamp: boolean = false,
  timestamp?: number
): string {
  let ansiOutput = '';

  if (showTimestamp && timestamp) {
    ansiOutput += formatTimestamp(timestamp);
  }

  ansiOutput += colorizeLine(text, dir);

  // Convert ANSI to HTML
  return parseAnsiToHtml(ansiOutput);
}
