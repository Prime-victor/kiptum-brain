# Registers a Windows scheduled task that starts Kiptum Brain at logon, hidden, and keeps it running.
#   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
# Remove it with: Unregister-ScheduledTask -TaskName 'Kiptum Brain' -Confirm:$false

$script = Join-Path $PSScriptRoot 'run-forever.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`"" `
  -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'Kiptum Brain' -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Kiptum Brain: Telegram bot + scheduler (restarts itself if it stops)' -Force | Out-Null
Write-Host "Installed. Kiptum Brain will start at every logon. Start it now with: Start-ScheduledTask -TaskName 'Kiptum Brain'"
