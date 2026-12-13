# Starts the API and the console in two PowerShell windows (Windows).
# Usage, from the repo root:   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
# Ports are configurable when 8000/3000 are taken by another project:
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -ApiPort 8100 -WebPort 3100
param(
    [int]$ApiPort = 8100,
    [int]$WebPort = 3000
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$api = Join-Path $root "api"
$web = Join-Path $root "web"

foreach ($port in @($ApiPort, $WebPort)) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        Write-Host "Port $port is already in use by another program. Pick another, e.g. -ApiPort 8200 -WebPort 3200" -ForegroundColor Red
        exit 1
    }
}

if (-not (Test-Path (Join-Path $api ".venv"))) {
    Write-Host "Creating the Python environment (first run only)..."
    python -m venv (Join-Path $api ".venv")
    & (Join-Path $api ".venv\Scripts\python.exe") -m pip install -r (Join-Path $api "requirements-dev.txt")
}
if (-not (Test-Path (Join-Path $web "node_modules"))) {
    Write-Host "Installing the console's packages (first run only)..."
    Push-Location $web; npm install; Pop-Location
}

$apiCmd = "Set-Location '$api'; & '.venv\Scripts\python.exe' -m uvicorn app.main:app --reload --host 127.0.0.1 --port $ApiPort"
$webCmd = "Set-Location '$web'; `$env:API_URL='http://127.0.0.1:$ApiPort'; `$env:PORT='$WebPort'; npm run dev"

Start-Process powershell -ArgumentList "-NoExit", "-Command", $apiCmd
Start-Process powershell -ArgumentList "-NoExit", "-Command", $webCmd

Write-Host ""
Write-Host "Console:  http://localhost:$WebPort   (give it 10-20 seconds the first time)" -ForegroundColor Green
Write-Host "API docs: http://127.0.0.1:$ApiPort/docs"
Write-Host "Close the two new windows to stop."
Start-Sleep -Seconds 12
Start-Process "http://localhost:$WebPort"
