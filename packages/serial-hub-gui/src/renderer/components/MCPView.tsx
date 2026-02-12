import React, { useState } from 'react';
import {
  makeStyles,
  shorthands,
  tokens,
  Card,
  Text,
  Title3,
  Title2,
  Subtitle1,
  Body1,
  Badge,
  Button,
  Accordion,
  AccordionItem,
  AccordionHeader,
  AccordionPanel,
} from '@fluentui/react-components';
import {
  CopyRegular,
  CheckmarkRegular,
} from '@fluentui/react-icons';

const useStyles = makeStyles({
  container: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    ...shorthands.padding('20px'),
    ...shorthands.gap('20px'),
    overflowY: 'auto',
    minHeight: 0,
  },
  header: {
    display: 'flex',
    flexDirection: 'column',
    ...shorthands.gap('8px'),
  },
  statusCard: {
    ...shorthands.padding('16px'),
  },
  statusRow: {
    display: 'flex',
    alignItems: 'center',
    ...shorthands.gap('12px'),
    ...shorthands.padding('8px', '0'),
  },
  instructionCard: {
    ...shorthands.padding('16px'),
  },
  codeBlock: {
    backgroundColor: tokens.colorNeutralBackground3,
    ...shorthands.padding('12px'),
    ...shorthands.borderRadius('4px'),
    fontFamily: 'monospace',
    fontSize: '13px',
    overflowX: 'auto',
    position: 'relative',
  },
  copyButton: {
    position: 'absolute',
    top: '8px',
    right: '8px',
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    ...shorthands.gap('12px'),
  },
  badge: {
    marginLeft: '8px',
  },
  successIcon: {
    color: tokens.colorPaletteGreenForeground1,
  },
  errorIcon: {
    color: tokens.colorPaletteRedForeground1,
  },
});

interface MCPViewProps {
  // Could add props for server status when we implement IPC checking
}

export const MCPView: React.FC<MCPViewProps> = () => {
  const styles = useStyles();
  const [copiedSection, setCopiedSection] = useState<string | null>(null);

  const copyToClipboard = (text: string, section: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSection(section);
    setTimeout(() => setCopiedSection(null), 2000);
  };

  const vsCodeConfig = `{
  "mcpServers": {
    "uart-hub": {
      "command": "node",
      "args": [
        "C:\\\\git\\\\uart-hub\\\\packages\\\\serial-hub-mcp\\\\dist\\\\index.js"
      ]
    }
  }
}`;

  const claudeDesktopConfigWindows = `{
  "mcpServers": {
    "uart-hub": {
      "command": "node",
      "args": [
        "C:\\\\git\\\\uart-hub\\\\packages\\\\serial-hub-mcp\\\\dist\\\\index.js"
      ]
    }
  }
}`;

  const claudeDesktopConfigMac = `{
  "mcpServers": {
    "uart-hub": {
      "command": "node",
      "args": [
        "/path/to/uart-hub/packages/serial-hub-mcp/dist/index.js"
      ]
    }
  }
}`;

  const availableTools = [
    { name: 'uarthub_list_sessions', description: 'List UART Hub logging sessions. Each session has an associated serial port.' },
    { name: 'uarthub_create_session', description: 'Create a new session and open a serial port. Port automatically closes when session ends.' },
    { name: 'uarthub_end_session', description: 'End a session and automatically close its associated port' },
    { name: 'uarthub_pin_session', description: 'Pin or unpin a session to prevent auto-deletion' },
    { name: 'uarthub_list_ports', description: 'List available serial ports on the system (shows active sessions)' },
    { name: 'uarthub_tail', description: 'Get the most recent log lines from a session' },
    { name: 'uarthub_query', description: 'Query log lines from a session with filters' },
    { name: 'uarthub_write', description: 'Write data to a serial port (requires active session)' },
  ];

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Title2>MCP Integration</Title2>
        <Body1>
          UART Hub integrates with AI assistants through the Model Context Protocol (MCP).
          Configure your AI assistant to start its own MCP server instance using the instructions below.
        </Body1>
      </div>

      {/* Available Tools Card */}
      <Card className={styles.instructionCard}>
        <Title3>Available Tools</Title3>
        <Body1>The MCP server exposes the following tools to AI assistants:</Body1>
        <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {availableTools.map((tool) => (
            <div key={tool.name} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Badge appearance="filled">{tool.name}</Badge>
              <Text size={300}>{tool.description}</Text>
            </div>
          ))}
        </div>
      </Card>

      {/* Setup Instructions */}
      <Card className={styles.instructionCard}>
        <Title3>Setup Instructions</Title3>
        
        <Accordion multiple collapsible>
          {/* VS Code / GitHub Copilot */}
          <AccordionItem value="vscode">
            <AccordionHeader>
              <Subtitle1>Visual Studio Code / GitHub Copilot</Subtitle1>
            </AccordionHeader>
            <AccordionPanel>
              <div className={styles.section}>
                <Body1>
                  To use UART Hub with GitHub Copilot in VS Code, add the following to your settings:
                </Body1>
                
                <Text weight="semibold" size={300}>
                  1. Open VS Code Settings (JSON)
                </Text>
                <Text>
                  Press <code>Ctrl+Shift+P</code> (Windows/Linux) or <code>Cmd+Shift+P</code> (Mac),
                  then search for "Preferences: Open User Settings (JSON)"
                </Text>

                <Text weight="semibold" size={300}>
                  2. Add the MCP server configuration
                </Text>
                <div className={styles.codeBlock}>
                  <Button
                    appearance="subtle"
                    size="small"
                    icon={copiedSection === 'vscode' ? <CheckmarkRegular /> : <CopyRegular />}
                    className={styles.copyButton}
                    onClick={() => copyToClipboard(vsCodeConfig, 'vscode')}
                  />
                  <pre>{vsCodeConfig}</pre>
                </div>

                <Text weight="semibold" size={300}>
                  3. Update the path
                </Text>
                <Text>
                  Replace the path in the config with the absolute path to your UART Hub installation.
                  Use double backslashes (\\) on Windows or forward slashes (/) on Mac/Linux.
                </Text>

                <Text weight="semibold" size={300}>
                  4. Restart VS Code
                </Text>
                <Text>
                  After saving the settings, restart VS Code for the changes to take effect.
                </Text>
              </div>
            </AccordionPanel>
          </AccordionItem>

          {/* Claude Desktop - Windows */}
          <AccordionItem value="claude-windows">
            <AccordionHeader>
              <Subtitle1>Claude Desktop (Windows)</Subtitle1>
            </AccordionHeader>
            <AccordionPanel>
              <div className={styles.section}>
                <Body1>
                  To use UART Hub with Claude Desktop on Windows:
                </Body1>
                
                <Text weight="semibold" size={300}>
                  1. Locate the configuration file
                </Text>
                <Text>
                  Open or create the file at:
                </Text>
                <div className={styles.codeBlock}>
                  %APPDATA%\Claude\claude_desktop_config.json
                </div>

                <Text weight="semibold" size={300}>
                  2. Add the MCP server configuration
                </Text>
                <div className={styles.codeBlock}>
                  <Button
                    appearance="subtle"
                    size="small"
                    icon={copiedSection === 'claude-win' ? <CheckmarkRegular /> : <CopyRegular />}
                    className={styles.copyButton}
                    onClick={() => copyToClipboard(claudeDesktopConfigWindows, 'claude-win')}
                  />
                  <pre>{claudeDesktopConfigWindows}</pre>
                </div>

                <Text weight="semibold" size={300}>
                  3. Update the path
                </Text>
                <Text>
                  Replace the path with your actual UART Hub installation path. Remember to use
                  double backslashes (\\) in the JSON file.
                </Text>

                <Text weight="semibold" size={300}>
                  4. Restart Claude Desktop
                </Text>
                <Text>
                  Close and reopen Claude Desktop for the changes to take effect.
                </Text>
              </div>
            </AccordionPanel>
          </AccordionItem>

          {/* Claude Desktop - Mac */}
          <AccordionItem value="claude-mac">
            <AccordionHeader>
              <Subtitle1>Claude Desktop (macOS/Linux)</Subtitle1>
            </AccordionHeader>
            <AccordionPanel>
              <div className={styles.section}>
                <Body1>
                  To use UART Hub with Claude Desktop on macOS or Linux:
                </Body1>
                
                <Text weight="semibold" size={300}>
                  1. Locate the configuration file
                </Text>
                <Text>
                  Open or create the file at:
                </Text>
                <div className={styles.codeBlock}>
                  ~/Library/Application Support/Claude/claude_desktop_config.json
                </div>

                <Text weight="semibold" size={300}>
                  2. Add the MCP server configuration
                </Text>
                <div className={styles.codeBlock}>
                  <Button
                    appearance="subtle"
                    size="small"
                    icon={copiedSection === 'claude-mac' ? <CheckmarkRegular /> : <CopyRegular />}
                    className={styles.copyButton}
                    onClick={() => copyToClipboard(claudeDesktopConfigMac, 'claude-mac')}
                  />
                  <pre>{claudeDesktopConfigMac}</pre>
                </div>

                <Text weight="semibold" size={300}>
                  3. Update the path
                </Text>
                <Text>
                  Replace <code>/path/to/uart-hub</code> with your actual UART Hub installation path.
                </Text>

                <Text weight="semibold" size={300}>
                  4. Restart Claude Desktop
                </Text>
                <Text>
                  Close and reopen Claude Desktop for the changes to take effect.
                </Text>
              </div>
            </AccordionPanel>
          </AccordionItem>

          {/* General Notes */}
          <AccordionItem value="notes">
            <AccordionHeader>
              <Subtitle1>Important Notes</Subtitle1>
            </AccordionHeader>
            <AccordionPanel>
              <div className={styles.section}>
                <Body1>
                  <strong>Prerequisites:</strong>
                </Body1>
                <ul>
                  <li>Node.js must be installed on your system</li>
                  <li>The UART Hub Core service must be running (starts automatically with the GUI)</li>
                  <li>Configure your AI assistant to start its own MCP server instance</li>
                </ul>

                <Body1 style={{ marginTop: '12px' }}>
                  <strong>How It Works:</strong>
                </Body1>
                <ul>
                  <li>Your AI assistant (VS Code, Claude Desktop, etc.) starts its own MCP server process</li>
                  <li>The MCP server connects to UART Hub Core via named pipe/socket</li>
                  <li>Multiple AI assistants can connect simultaneously, each with their own MCP server instance</li>
                  <li>Sessions and ports are managed automatically - creating a session opens the port, ending it closes the port</li>
                </ul>

                <Body1 style={{ marginTop: '12px' }}>
                  <strong>Troubleshooting:</strong>
                </Body1>
                <ul>
                  <li>Ensure the MCP server is started before using AI assistants</li>
                  <li>On Windows, use double backslashes (\\) in JSON files</li>
                  <li>Update the configuration paths to match your installation location</li>
                  <li>Restart the IDE/application after making configuration changes</li>
                  <li>Check the IDE's logs for MCP connection errors</li>
                </ul>

                <Body1 style={{ marginTop: '12px' }}>
                  <strong>Testing the Connection:</strong>
                </Body1>
                <Text>
                  Once configured, you can test the connection by asking your AI assistant:
                  "Can you list the available UART Hub tools?" or "What serial ports are available?"
                </Text>
              </div>
            </AccordionPanel>
          </AccordionItem>
        </Accordion>
      </Card>

      {/* Additional Resources */}
      <Card className={styles.instructionCard}>
        <Title3>Additional Resources</Title3>
        <div className={styles.section}>
          <Body1>
            Learn more about the Model Context Protocol (MCP):
          </Body1>
          <ul>
            <li>
              <a href="https://modelcontextprotocol.io/docs" target="_blank" rel="noopener noreferrer">
                MCP Documentation
              </a>
            </li>
            <li>
              <a href="https://modelcontextprotocol.io/quickstart" target="_blank" rel="noopener noreferrer">
                MCP Quickstart Guide
              </a>
            </li>
            <li>
              <a href="https://github.com/modelcontextprotocol" target="_blank" rel="noopener noreferrer">
                MCP on GitHub
              </a>
            </li>
          </ul>
        </div>
      </Card>
    </div>
  );
};
