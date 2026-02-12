# Fixes to Prevent Core Hanging

## Root Cause Analysis

The core process hung at 15:57:29 when the `PORTS_LIST` handler was called but never completed. This caused:
1. All subsequent requests to queue up
2. MCP clients to retry connections repeatedly
3. A connection storm with clients connecting/disconnecting rapidly

## Proposed Solutions

### 1. **Add Timeout Wrapper for Handlers** (High Priority)

Wrap all IPC handlers with a timeout to prevent indefinite blocking:

```typescript
// In ipc-server.ts - modify handleMessage method
private async handleMessage(client: ConnectedClient, msg: IpcMessage): Promise<void> {
  // ... existing code ...
  
  try {
    const handler = this.handlers.get(request.method);
    if (!handler) {
      // ... existing error handling ...
    } else {
      const paramsWithClient = { 
        ...request.params, 
        __client_id: client.id 
      };
      
      // ADD TIMEOUT WRAPPER
      const HANDLER_TIMEOUT_MS = 30000; // 30 seconds
      const result = await Promise.race([
        handler(paramsWithClient),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Handler timeout')), HANDLER_TIMEOUT_MS)
        )
      ]);
      
      logger.log(`[IPC Server] Handler completed for ${request.method}`);
      response = createSuccessResponse(request.id, result);
    }
  } catch (err) {
    // ... existing error handling ...
  }
}
```

### 2. **Add Timeout to SerialPort.list()** (High Priority)

The `listPorts()` call can hang on Windows if there's a hardware issue:

```typescript
// In serial-manager.ts
async listPorts(): Promise<PortInfo[]> {
  const LIST_TIMEOUT_MS = 10000; // 10 seconds
  
  try {
    const ports = await Promise.race([
      SerialPort.list(),
      new Promise<never>((_, reject) => 
        setTimeout(() => reject(new Error('SerialPort.list() timeout')), LIST_TIMEOUT_MS)
      )
    ]);
    
    return ports.map(p => ({
      port_id: this.generatePortId(p.path),
      path: p.path,
      manufacturer: p.manufacturer,
      serialNumber: p.serialNumber,
      vendorId: p.vendorId,
      productId: p.productId,
      pnpId: p.pnpId,
      locationId: p.locationId,
    }));
  } catch (err) {
    logger.error('Failed to list ports:', err);
    throw err;
  }
}
```

### 3. **Add Database Query Timeout** (Medium Priority)

SQLite queries can occasionally hang:

```typescript
// In database.ts - add timeout wrapper for queries
private async withTimeout<T>(
  promise: Promise<T>, 
  timeoutMs: number, 
  operation: string
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => 
      setTimeout(() => reject(new Error(`${operation} timeout`)), timeoutMs)
    )
  ]);
}
```

### 4. **Prevent Multiple MCP Instances** (Medium Priority)

Add singleton check to MCP server:

```typescript
// In packages/serial-hub-mcp/src/index.ts
// Add at the top after imports
const LOCK_FILE = join(getAppDataDir(), 'mcp.lock');

async function acquireLock(): Promise<boolean> {
  try {
    if (existsSync(LOCK_FILE)) {
      const pid = parseInt(readFileSync(LOCK_FILE, 'utf-8'));
      // Check if process is still running
      try {
        process.kill(pid, 0); // Doesn't kill, just checks existence
        return false; // Another instance is running
      } catch {
        // Process is dead, remove stale lock
        unlinkSync(LOCK_FILE);
      }
    }
    writeFileSync(LOCK_FILE, process.pid.toString());
    return true;
  } catch {
    return false;
  }
}
```

### 5. **Add Graceful Degradation** (Low Priority)

If serial port enumeration fails, return cached results or empty array:

```typescript
// In serial-manager.ts
private cachedPorts: PortInfo[] = [];

async listPorts(): Promise<PortInfo[]> {
  try {
    const ports = await this.listPortsWithTimeout();
    this.cachedPorts = ports; // Cache successful results
    return ports;
  } catch (err) {
    logger.error('Failed to list ports, returning cached results:', err);
    return this.cachedPorts;
  }
}
```

### 6. **Add Connection Rate Limiting** (Low Priority)

Prevent connection storms:

```typescript
// In ipc-server.ts
private connectionAttempts: Map<string, number[]> = new Map();
private readonly MAX_CONNECTIONS_PER_MINUTE = 10;

private isRateLimited(remoteAddress: string): boolean {
  const now = Date.now();
  const attempts = this.connectionAttempts.get(remoteAddress) || [];
  const recentAttempts = attempts.filter(t => now - t < 60000);
  
  if (recentAttempts.length >= this.MAX_CONNECTIONS_PER_MINUTE) {
    return true;
  }
  
  recentAttempts.push(now);
  this.connectionAttempts.set(remoteAddress, recentAttempts);
  return false;
}
```

## Priority Implementation Order

1. **Handler timeout wrapper** - Prevents any handler from blocking indefinitely
2. **SerialPort.list() timeout** - Addresses the specific call that likely caused the hang
3. **Prevent multiple MCP instances** - Reduces connection load
4. **Database query timeout** - Additional safety layer
5. **Graceful degradation** - Better UX when failures occur
6. **Connection rate limiting** - Prevents connection storms

## Testing Plan

1. Simulate serial port hang by unplugging/replugging USB devices
2. Test with broken/unresponsive serial devices
3. Run multiple MCP clients simultaneously
4. Test database timeout by introducing artificial delays
5. Monitor logs for timeout events
