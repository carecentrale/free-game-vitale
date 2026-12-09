# Disk use on this build PC (9 Dec 2026, weekly tune-up: free disk fell about 3 GB a day from 3 to 6 Dec and nothing
# showed where it went). Measures the free space on C: and the size of the folders that can grow with builds or with
# Windows, and writes them to build-requests\disk.txt (and prints them). Read-only: never deletes or changes anything.
#   -Drive   also add one row to disk-log.csv in the Drive reports folder (the watcher does this once a day, hidden)
# Takes about 30 to 60 seconds (the Android SDK and npm cache have many small files).
param([switch]$Drive)
$ErrorActionPreference = 'Continue'
$tools = $PSScriptRoot
$game = Join-Path ([Environment]::GetFolderPath('Desktop')) 'adventurers-of-drenerics-game'
# Name (also the CSV column) and folder. Keep the names: the CSV columns follow this order; add new rows at the end only.
$folders = [ordered]@{
  'releases'            = Join-Path $tools 'releases'
  'build_android_work'  = Join-Path $tools 'build-android-work'
  'build_requests'      = Join-Path $tools 'build-requests'
  'game_folder'         = $game
  'gradle_caches'       = Join-Path $env:USERPROFILE '.gradle\caches'
  'gradle_wrapper'      = Join-Path $env:USERPROFILE '.gradle\wrapper'
  'npm_cache'           = Join-Path $env:LOCALAPPDATA 'npm-cache'
  'playwright_browsers' = Join-Path $env:LOCALAPPDATA 'ms-playwright'
  'android_sdk'         = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
  'user_temp'           = $env:TEMP
  'windows_temp'        = Join-Path $env:WINDIR 'Temp'
  'windows_update'      = Join-Path $env:WINDIR 'SoftwareDistribution\Download'
  'drive_cache'         = Join-Path $env:LOCALAPPDATA 'Google\DriveFS'
  'recycle_bin'         = 'C:\$Recycle.Bin'
}
function SizeGB($p) {
  if (-not (Test-Path -LiteralPath $p)) { return '' }
  $b = (Get-ChildItem -LiteralPath $p -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
  if ($null -eq $b) { $b = 0 }
  return [math]::Round($b / 1GB, 2).ToString([Globalization.CultureInfo]::InvariantCulture)
}
$c = Get-PSDrive C
$free = [math]::Round($c.Free / 1GB, 1).ToString([Globalization.CultureInfo]::InvariantCulture)
$used = [math]::Round($c.Used / 1GB, 1).ToString([Globalization.CultureInfo]::InvariantCulture)
$when = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
$sizes = [ordered]@{}
foreach ($k in $folders.Keys) { $sizes[$k] = SizeGB $folders[$k] }
$lines = @("Disk use on the build PC, $when (laptop time). GB; empty = folder not found.", "C: free $free GB, used $used GB")
foreach ($k in $sizes.Keys) { $lines += ("{0,-20} {1}" -f $k, $(if ($sizes[$k] -eq '') { '-' } else { $sizes[$k] })) }
$text = $lines -join "`r`n"
Set-Content (Join-Path $tools 'build-requests\disk.txt') $text
if ($Drive) {
  try {
    $f = $null
    $named = Join-Path $tools 'build-requests\reports-folder.txt'
    if (Test-Path $named) { $p = ([string](Get-Content $named -Raw)).Trim(); if ($p -and (Test-Path $p)) { $f = $p } }
    if (-not $f) { foreach ($d in 'GHIJKLMNOPQRSTUVWXYZDEF'.ToCharArray()) { $p = "${d}:\My Drive\Adventurers of Drenerics - Build machine reports"; if (Test-Path $p) { $f = $p; break } } }
    if ($f) {
      $csv = Join-Path $f 'disk-log.csv'
      if (-not (Test-Path $csv)) { Set-Content $csv ((@('measured', 'c_free_gb', 'c_used_gb') + @($sizes.Keys | ForEach-Object { $_ + '_gb' })) -join ',') }
      Add-Content $csv ((@($when, $free, $used) + @($sizes.Values)) -join ',')
    }
  } catch { Add-Content (Join-Path $tools 'build-requests\watcher-errors.log') ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + "  disk-sizes: " + $_) }
}
$text
