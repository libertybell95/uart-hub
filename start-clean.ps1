# Kill any existing UART Hub processes more aggressively
Write-Host "Stopping all UART Hub processes..." -ForegroundColor Yellow

# List existing node processes for debugging
Write-Host "Current node processes:" -ForegroundColor Gray
Get-Process node -ErrorAction SilentlyContinue | ForEach-Object {
    Write-Host "  PID $($_.Id): $($_.Path)" -ForegroundColor Gray
}

# Kill electron processes
$electronCount = 0
Get-Process electron -ErrorAction SilentlyContinue | Where-Object { 
    $_.Path -like "*uart-hub*" -or 
    $_.MainWindowTitle -like "*UART Hub*"
} | ForEach-Object {
    Write-Host "  Killing Electron process: PID $($_.Id)" -ForegroundColor Gray
    $electronCount++
    $_ | Stop-Process -Force -ErrorAction SilentlyContinue
}
if ($electronCount -gt 0) {
    Write-Host "Killed $electronCount Electron process(es)" -ForegroundColor Yellow
}

# Kill only node processes related to UART Hub
$nodeCount = 0
Get-Process node -ErrorAction SilentlyContinue | ForEach-Object {
    $proc = $_
    try {
        $cmdLine = (Get-CimInstance Win32_Process -Filter "ProcessId = $($proc.Id)" -ErrorAction SilentlyContinue).CommandLine
        if ($cmdLine -like "*uart-hub*" -or $cmdLine -like "*serial-hub*") {
            Write-Host "  Killing Node process: PID $($proc.Id)" -ForegroundColor Gray
            $nodeCount++
            $proc | Stop-Process -Force -ErrorAction SilentlyContinue
        }
    } catch {
        # Ignore errors accessing process info
    }
}
if ($nodeCount -gt 0) {
    Write-Host "Killed $nodeCount Node process(es)" -ForegroundColor Yellow
}

Write-Host "Cleaning up IPC endpoint files..." -ForegroundColor Yellow

# Clean up named pipe endpoint file
$endpointFile = "$env:APPDATA\uart-hub\endpoint.json"
if (Test-Path $endpointFile) {
    Remove-Item $endpointFile -Force -ErrorAction SilentlyContinue
    Write-Host "Removed endpoint.json" -ForegroundColor Gray
}

# Clean up database lock files if they exist
$dbPath = "$env:APPDATA\uart-hub\uarthub.db"
if (Test-Path "$dbPath-wal") {
    Remove-Item "$dbPath-wal" -Force -ErrorAction SilentlyContinue
}
if (Test-Path "$dbPath-shm") {
    Remove-Item "$dbPath-shm" -Force -ErrorAction SilentlyContinue
}

Write-Host "Waiting for cleanup to complete..." -ForegroundColor Yellow
Start-Sleep -Seconds 3

# Start the app
Write-Host "Starting UART Hub..." -ForegroundColor Green
Set-Location $PSScriptRoot
pnpm start
