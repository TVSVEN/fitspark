$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$minimumApiVersion = 39
$nodeHome = Join-Path $env:LOCALAPPDATA 'nvm\v24.15.0'
$node = Join-Path $nodeHome 'node.exe'
$npm = Join-Path $nodeHome 'npm.cmd'
if (-not (Test-Path $node)) {
  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($nodeCommand) {
    $node = $nodeCommand.Source
    $nodeHome = Split-Path -Parent $node
    $npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($npmCommand) { $npm = $npmCommand.Source }
  }
}

if (-not (Test-Path $node)) {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show("Node.js was not found at:`n$node`n`nInstall Node.js 22 or newer, then run this launcher again.", 'FitSpark') | Out-Null
  exit 1
}
$env:Path = "$nodeHome;$env:Path"
$env:FITSPARK_DISABLE_LOCAL_ENV = '0'
if (-not (Test-Path Env:FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS)) {
  $env:FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS = '0'
}

function Test-Endpoint([string]$uri) {
  try {
    $response = Invoke-WebRequest -Uri $uri -UseBasicParsing -TimeoutSec 2
    return $response.StatusCode -eq 200
  } catch { return $false }
}

$apiHealth = $null
try { $apiHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:4173/api/health' -TimeoutSec 2 } catch { }
$expectedGymProvider = 'openstreetmap'
$apiEnvPath = Join-Path $root 'services\api\.env'
if (Test-Path $apiEnvPath) {
  $googleKeyLine = Get-Content -LiteralPath $apiEnvPath | Where-Object { $_ -match '^FITSPARK_GOOGLE_PLACES_SERVER_KEY=(.+)$' } | Select-Object -First 1
  if ($googleKeyLine -and (($googleKeyLine -replace '^FITSPARK_GOOGLE_PLACES_SERVER_KEY=','').Trim() -ne '')) { $expectedGymProvider = 'google-maps-demo' }
}
$apiReady = $apiHealth -and [int]$apiHealth.apiVersion -ge $minimumApiVersion -and $apiHealth.gymProvider -eq $expectedGymProvider
if (-not $apiReady) {
  $listener = Get-NetTCPConnection -LocalPort 4173 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) {
    $oldProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
    $commandLine = [string]$oldProcess.CommandLine
    $isFitSparkApi = $oldProcess -and ([System.IO.Path]::GetFileName([string]$oldProcess.ExecutablePath) -ieq 'node.exe') -and $commandLine.Replace('\','/').Contains('services/api/server.mjs')
    if ($isFitSparkApi) {
      Stop-Process -Id $listener.OwningProcess -Force
      Start-Sleep -Milliseconds 400
    } else {
      Add-Type -AssemblyName PresentationFramework
      [System.Windows.MessageBox]::Show("Port 4173 is occupied by another app, so FitSpark could not start its updated API. Close that app and open FitSpark again.", 'FitSpark') | Out-Null
      exit 1
    }
  }
  Start-Process -FilePath $node -ArgumentList 'services/api/server.mjs' -WorkingDirectory $root -WindowStyle Hidden
}
if (-not (Test-Endpoint 'http://127.0.0.1:5173/')) {
  $webRoot = Join-Path $root 'apps\web'
  Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$npm`" run dev -- --host 127.0.0.1 --port 5173 --strictPort") -WorkingDirectory $webRoot -WindowStyle Hidden
}

$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  try { $apiHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:4173/api/health' -TimeoutSec 2 } catch { $apiHealth = $null }
  if ($apiHealth -and [int]$apiHealth.apiVersion -ge $minimumApiVersion -and $apiHealth.gymProvider -eq $expectedGymProvider -and (Test-Endpoint 'http://127.0.0.1:5173/')) {
    $ready = $true
    break
  }
  Start-Sleep -Milliseconds 500
}

if ($ready) {
  Start-Process 'http://localhost:5173/overview'
} else {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show("FitSpark could not start on ports 4173 and 5173. Check that Node.js 22 or newer is installed and those ports are available.", 'FitSpark') | Out-Null
  exit 1
}
