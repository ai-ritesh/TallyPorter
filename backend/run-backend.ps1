$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not $env:DATABASE_URL) {
  $envFile = Join-Path $PSScriptRoot '.env'
  if (Test-Path $envFile) {
    $line = Get-Content $envFile | Where-Object { $_ -match '^DATABASE_URL=(.+)$' } | Select-Object -First 1
    if ($line) { $env:DATABASE_URL = ($line -replace '^DATABASE_URL=', '').Trim().Trim('"') }
  }
}
if (-not $env:DATABASE_URL) {
  throw 'DATABASE_URL is empty. Set it in backend/.env before starting the API.'
}

$devData = Join-Path $PSScriptRoot '.local\tallyporter-dev-utf8\data'
$pgCtl = Join-Path $PSScriptRoot '.venv\postgresql-local\postgres\bin\pg_ctl.exe'
if ((Test-Path $devData) -and (Test-Path $pgCtl) -and -not (Get-NetTCPConnection -LocalPort 55434 -State Listen -ErrorAction SilentlyContinue)) {
  & $pgCtl -D $devData -l (Join-Path (Split-Path $devData) 'server.log') -o '-h 127.0.0.1 -p 55434' -w start
  if ($LASTEXITCODE -ne 0) { throw 'Could not start the local PostgreSQL development cluster on port 55434.' }
}

$env:APP_ENV = if ($env:APP_ENV) { $env:APP_ENV } else { 'development' }
$env:CORS_ORIGINS = if ($env:CORS_ORIGINS) { $env:CORS_ORIGINS } else { 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001' }
& (Join-Path $PSScriptRoot '.venv\Scripts\python.exe') -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
