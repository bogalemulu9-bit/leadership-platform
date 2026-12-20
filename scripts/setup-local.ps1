# Set up the Bank Leadership Platform on your own Windows PC, in one command.
# In PowerShell, inside the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-local.ps1          (add -Demo to also load the Demo Bank)
# Needs: Node.js 22 and PostgreSQL 16 installed. See docs/LOCAL-SETUP.md.
param([switch]$Demo)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "  OK  $t" -ForegroundColor Green }
function Die($t) { Write-Host "`nStopped: $t" -ForegroundColor Red; exit 1 }
function WriteUtf8($path, $lines) { [IO.File]::WriteAllLines((Join-Path (Get-Location) $path), [string[]]$lines, (New-Object Text.UTF8Encoding $false)) }

Step '1/5 Checking Node.js and PostgreSQL'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Die 'Node.js is not installed. Install Node.js 22 LTS from https://nodejs.org, then open a new PowerShell window.' }
$major = [int]((node -p "process.versions.node.split('.')[0]").Trim())
if ($major -lt 22) { Die "Node.js $major found; version 22 or newer is needed." }
Ok "Node.js $(node -v)"
$psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
if (-not $psql) {
  $psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $psql) { Die 'PostgreSQL was not found. Install PostgreSQL 16 from https://www.postgresql.org/download/windows/ (remember the password you choose for "postgres").' }
Ok "psql: $psql"

Step '2/5 Creating the database (user blp, databases blp and blp_test)'
$secure = Read-Host 'PostgreSQL password for the "postgres" user (the one you chose when installing)' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
& $psql -U postgres -h localhost -d postgres -v ON_ERROR_STOP=1 -q -f database\local-init.sql | Out-Null
$code = $LASTEXITCODE
Remove-Item Env:\PGPASSWORD
if ($code -ne 0) { Die 'Could not create the database. Check the postgres password, and that the PostgreSQL service is running (Windows Services: postgresql-x64-16).' }
Ok 'database ready'

Step '3/5 Settings files'
if (-not (Test-Path backend\.env)) {
  $rand = { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
  $jwt = & $rand; $key = & $rand
  $lines = Get-Content backend\.env.example | ForEach-Object {
    if ($_ -like 'JWT_ACCESS_SECRET=*') { "JWT_ACCESS_SECRET=$jwt" }
    elseif ($_ -like '# SECRETS_KEY=*') { "SECRETS_KEY=$key" }
    else { $_ }
  }
  WriteUtf8 'backend\.env' $lines
  Ok 'backend\.env made (with new random secrets)'
} else { Ok 'backend\.env already there: kept' }
if (-not (Test-Path frontend\.env)) {
  WriteUtf8 'frontend\.env' @('EXPO_PUBLIC_API_URL=http://localhost:4000')
  Ok 'frontend\.env made'
} else { Ok 'frontend\.env already there: kept' }

Step '4/5 Installing packages (a few minutes the first time)'
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Die 'npm install failed. The lines above show why.' }

Step '5/5 Database tables and the first accounts'
npm run -s db:migrate; if ($LASTEXITCODE -ne 0) { Die 'Creating the tables failed. The lines above show why.' }
npm run -s db:seed;    if ($LASTEXITCODE -ne 0) { Die 'Creating the Super Admin failed. The lines above show why.' }
if ($Demo) { npm run -s db:demo; if ($LASTEXITCODE -ne 0) { Die 'Loading the Demo Bank failed.' } }

$envs = @{}
Get-Content backend\.env | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $envs[$k] = $v }
Write-Host ''
Write-Host 'Done. Start the platform with two PowerShell windows in this folder:' -ForegroundColor Green
Write-Host ''
Write-Host '  Window 1 (backend, http://localhost:4000):   npm run dev'
Write-Host '  Window 2 (frontend, opens in the browser):    npm run dev:frontend   then press w'
Write-Host ''
Write-Host "Sign in as Super Admin:  $($envs['SUPER_ADMIN_EMAIL'])  /  $($envs['SUPER_ADMIN_PASSWORD'])"
if ($Demo) { Write-Host 'Demo Bank users:         regional.director@demo.bank (and other roles)  /  Welcome2026' }
Write-Host ''
Write-Host 'Run the tests:            npm test'
