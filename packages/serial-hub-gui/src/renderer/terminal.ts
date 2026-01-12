/**
 * Custom Terminal Component
 * Lightweight terminal viewer with ANSI color support
 */

export interface TerminalLine {
  text: string;
  html: string;
  timestamp?: number;
}

export class Terminal {
  private container: HTMLElement;
  private linesContainer: HTMLElement;
  private lines: TerminalLine[] = [];
  private maxLines = 10000;
  private isAtBottom = true;

  constructor(container: HTMLElement) {
    this.container = container;
    this.container.className = 'custom-terminal';
    
    this.linesContainer = document.createElement('div');
    this.linesContainer.className = 'terminal-lines';
    this.container.appendChild(this.linesContainer);

    // Track scroll position
    this.container.addEventListener('scroll', () => {
      const threshold = 50;
      this.isAtBottom = 
        this.container.scrollHeight - this.container.scrollTop - this.container.clientHeight < threshold;
    });
  }

  /**
   * Parse ANSI color codes to HTML
   */
  private parseAnsi(text: string): string {
    const colorMap: { [key: string]: string } = {
      // Normal colors
      '30': '#666666', '31': '#cd3131', '32': '#0dbc79', '33': '#e5e510',
      '34': '#2472c8', '35': '#bc3fbc', '36': '#11a8cd', '37': '#cccccc',
      // Bright colors
      '90': '#888888', '91': '#f14c4c', '92': '#23d18b', '93': '#f5f543',
      '94': '#3b8eea', '95': '#d670d6', '96': '#29b8db', '97': '#ffffff',
    };

    // First, strip out all non-color ANSI codes (cursor movement, clear, etc)
    let cleaned = text
      .replace(/\x1b\[[0-9]*[ABCDEFGJKST]/g, '') // Cursor movement and clear codes
      .replace(/\x1b\[[0-9;]*[HfsuKhl]/g, '')     // Position and erase codes
      .replace(/\x1b\[[\?]?[0-9;]*[hl]/g, '')     // Mode setting codes
      .replace(/\x1b\[[0-9]*D/g, '')              // Cursor back
      .replace(/\x1b\[J/g, '')                    // Clear screen
      .replace(/\x1b\]0;.*?\x07/g, '')            // Terminal title sequences
      .replace(/\r/g, '');                         // Remove carriage returns

    let html = '';
    let currentStyles: string[] = [];
    let isBold = false;
    const regex = /\x1b\[([0-9;]*)m/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(cleaned)) !== null) {
      // Add text before this ANSI code
      if (match.index > lastIndex) {
        const textPart = cleaned.substring(lastIndex, match.index);
        const escaped = textPart
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/ /g, '&nbsp;');
        html += escaped;
      }

      // Process ANSI code
      const codes = match[1].split(';').filter(c => c);
      
      if (codes.length === 0 || codes.includes('0')) {
        // Reset all styles
        if (currentStyles.length > 0) {
          html += '</span>'.repeat(currentStyles.length);
          currentStyles = [];
        }
        isBold = false;
      } else {
        // Apply codes
        for (const code of codes) {
          if (code === '1') {
            // Bold
            isBold = true;
          } else if (colorMap[code]) {
            // Close previous color span if exists
            if (currentStyles.length > 0) {
              html += '</span>';
              currentStyles.pop();
            }
            // Open new color span with optional bold
            const style = isBold ? `color: ${colorMap[code]}; font-weight: bold` : `color: ${colorMap[code]}`;
            html += `<span style="${style}">`;
            currentStyles.push(code);
          }
        }
      }

      lastIndex = regex.lastIndex;
    }

    // Add remaining text
    if (lastIndex < cleaned.length) {
      const textPart = cleaned.substring(lastIndex);
      const escaped = textPart
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/ /g, '&nbsp;');
      html += escaped;
    }

    // Close any remaining spans
    if (currentStyles.length > 0) {
      html += '</span>'.repeat(currentStyles.length);
    }

    return html || '&nbsp;';
  }

  /**
   * Write a line to the terminal
   */
  writeln(text: string): void {
    const html = this.parseAnsi(text);
    const line: TerminalLine = { text, html, timestamp: Date.now() };
    
    this.lines.push(line);
    if (this.lines.length > this.maxLines) {
      this.lines.shift();
      this.linesContainer.firstChild?.remove();
    }

    const lineElement = document.createElement('div');
    lineElement.className = 'terminal-line';
    lineElement.innerHTML = html;
    this.linesContainer.appendChild(lineElement);

    if (this.isAtBottom) {
      this.scrollToBottom();
    }
  }

  /**
   * Clear the terminal
   */
  clear(): void {
    this.lines = [];
    this.linesContainer.innerHTML = '';
  }

  /**
   * Scroll to bottom
   */
  scrollToBottom(): void {
    this.container.scrollTop = this.container.scrollHeight;
  }

  /**
   * Get all lines as text
   */
  getAllText(): string {
    return this.lines.map(l => l.text).join('\n');
  }

  /**
   * Get selected text
   */
  getSelection(): string {
    const selection = window.getSelection();
    return selection?.toString() || '';
  }

  /**
   * Redraw all lines (for timestamp toggle, etc)
   */
  redraw(lines: TerminalLine[]): void {
    this.lines = lines;
    this.linesContainer.innerHTML = '';
    
    for (const line of lines) {
      const lineElement = document.createElement('div');
      lineElement.className = 'terminal-line';
      lineElement.innerHTML = line.html;
      this.linesContainer.appendChild(lineElement);
    }

    if (this.isAtBottom) {
      this.scrollToBottom();
    }
  }

  /**
   * Check if terminal is at bottom
   */
  isScrolledToBottom(): boolean {
    return this.isAtBottom;
  }
}
