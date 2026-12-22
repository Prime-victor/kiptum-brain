# Keeps Kiptum Brain running: starts it, and restarts it 15 seconds after it stops
# (crash, lost connection, etc.). Output goes to data\log.txt (rotated at 5 MB).
# Windows Task Scheduler runs this at logon; see scripts\install-autostart.ps1.

$ErrorActionPreference = 'Continue'
# A stray Ctrl+C / console signal ends the bot (then we restart it), never this loop.
try { [Console]::TreatControlCAsInput = $true } catch {}
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
New-Item -ItemType Directory -Force (Join-Path $root 'data') | Out-Null
$log = Join-Path $root 'data\log.txt'

# Only one bot may poll Telegram: stop any copy already running from this folder.
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like '*src/main.ts*' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

while ($true) {
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) {
    Move-Item $log "$log.1" -Force
  }
  Add-Content $log "`n[run-forever] starting at $(Get-Date -Format s)"
  & cmd.exe /c "npm start >> `"$log`" 2>&1"
  Add-Content $log "[run-forever] stopped (exit $LASTEXITCODE) at $(Get-Date -Format s); restarting in 15s"
  Start-Sleep -Seconds 15
}
