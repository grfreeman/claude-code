# Starts a local HTTP server for the See You Down the Road economy simulator
# and opens it in the default browser. Run from the repo root in PowerShell:
#   .\start.ps1
# (You may need: Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass)

$Port = 8080

$python = Get-Command python -ErrorAction SilentlyContinue
if (-not $python) {
    $python = Get-Command python3 -ErrorAction SilentlyContinue
}
if (-not $python) {
    Write-Error "Python not found on PATH. Install Python 3 from https://www.python.org/downloads/ and try again."
    exit 1
}

Write-Host "Starting server on http://localhost:$Port ($($python.Source)) ..."
Start-Process "http://localhost:$Port"
& $python.Source -m http.server $Port
