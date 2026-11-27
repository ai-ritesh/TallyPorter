$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$existing = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host 'Frontend is already running at http://127.0.0.1:3000' -ForegroundColor Green
  Write-Host 'Stop the existing Vite process before starting another one.' -ForegroundColor Yellow
  exit 0
}

npm run dev -- --host 127.0.0.1 --port 3000 --strictPort
