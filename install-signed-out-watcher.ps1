# Installs (or removes, with -Remove) the second build watcher task, "Drenerics build watcher (signed out)" (9 Dec 2026, Nick's choice):
# it starts build-watcher.ps1 when Windows starts and every 5 minutes, also when nobody is signed in (after an update restart).
# The watcher itself makes sure only one copy runs and steps aside when Nick signs in (see the top of build-watcher.ps1).
# Needs administrator rights (a start-up trigger) and Nick's Windows password, typed into Windows' own box: never stored in a file.
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'Drenerics build watcher (signed out)'
if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed '$name'. The normal watcher task is unchanged." -ForegroundColor Green
  exit 0
}
$tools = $PSScriptRoot
$root = Join-Path ([Environment]::GetFolderPath('Desktop')) 'adventurers-of-drenerics-game'
$ps = (Get-Command powershell.exe).Source
$watcher = Join-Path $tools 'build-watcher.ps1'
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$cred = Get-Credential -UserName $user -Message "Your Windows password for $user, so the build watcher can run when nobody is signed in. Windows keeps it; it is not written to any file."
if (-not $cred) { Write-Host 'Cancelled: nothing changed.'; exit 1 }
$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$watcher`"" -WorkingDirectory $root
$triggers = @(
  (New-ScheduledTaskTrigger -AtStartup),
  (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5))
)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
try {
  Register-ScheduledTask -TaskName $name -Action $action -Trigger $triggers -Settings $settings -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Force -ErrorAction Stop | Out-Null
} catch {
  Write-Host "NOT installed: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'If it says the user name or password is incorrect: type the Microsoft account password (not the PIN), and check that'
  Write-Host 'Settings, Accounts, Sign-in options, "only allow Windows Hello sign-in for Microsoft accounts" is Off.'
  exit 1
}
$t = Get-ScheduledTask -TaskName $name
Write-Host "Installed: '$name' for $($cred.UserName) ($($t.Principal.LogonType)). State: $($t.State)." -ForegroundColor Green
