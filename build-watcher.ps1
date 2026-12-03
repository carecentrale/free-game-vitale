# Build watcher: runs in the background on this PC (Windows Task Scheduler task "Drenerics build watcher").
# Claude (or anyone) asks for work by writing one word into build-requests\request.txt:
#   full   update from GitHub, run the tests, build, sign, upload to Play internal testing
#   quick  update, build, sign, upload (no tests: only when the tests already passed for this version)
#   build  update, run the tests, build and sign (no upload)
#   test   update and run all the tests only: no app build, no upload, no build number used (2 Dec 2026; the weekly tune-up sends it)
#   check  only check that the Play key works (uploads nothing)
#   push   push this folder's main branch to GitHub (needs github-sign-in.bat once)
#   tidy   close finished "Press any key" windows left by the project's .bat files
#   run    run build-requests\run.ps1 (a PowerShell script Claude writes for one job, e.g. a maintenance step), then
#          delete it. Its output goes to last.log, and the script is kept with the log in history\.
#   status write build-requests\machine.txt: Windows, uptime, free disk, power and sleep settings, tool versions,
#          the build watcher task and its processes (read-only)
#   restart  stop this watcher; the scheduled task starts it again within 5 minutes (picks up a new version)
# Requests from anywhere (remote requests): about once a minute the watcher also looks at the GitHub branch "build-remote"
#   for a file request.txt holding one line: a word and an id, e.g. "quick 20261117T233000Z". A new line is run once.
#   Only full, quick, build, test, check and status are accepted this way (never run, push, restart or tidy).
#   The result goes back to the GitHub branch "build-status" as status.txt (one short status, no logs: the repository is public).
#   Posting the result needs github-sign-in.bat done once on this PC; without it the build still runs.
#   Ask from any clone of the repository with: remote-build.sh quick   (and: remote-build.sh result; the script is in this folder and in the project doc)
# Results in build-requests\:
#   status.txt          RUNNING, OK or FAILED, with the request and the times
#   last.log            everything the last run printed; last-errors.log: its error stream
#   history.log         one line per run, kept forever; history\  the full log of the last 30 runs
#   errors.log          every failure, with the end of its log
#   watcher-alive.txt   updated every 15 seconds; watcher-errors.log: problems in the watcher itself
# Every finished build, push or failure also shows a Windows notification on this PC.
# Build reports for the Cost and Build Optimizer: after every full, quick or build request, build-report.mjs adds a row to
#   build-log.csv and rewrites latest-build.txt (also after test; a failure keeps its reason in the CSV column "failure") in the Google Drive folder "Adventurers of Drenerics - Build machine reports";
#   about once an hour it checks whether the weekly machine report (machine-status.ps1, cleaned) is due. Only numbers and
#   cleaned log lines go there, never keys. A report problem never stops a build (see watcher-errors.log).
# Time limits (25 Nov 2026): a run that takes longer than its limit is stopped with everything it started, and reported as
#   FAILED ("BUILD STOPPED: ... took longer than N minutes"). Minutes: full 75, build 75, test 45, quick 30, run 60, check 5, status 5, push 5.
# Health (25 Nov 2026): about every 5 minutes, also during a run, the watcher writes health.txt into the Drive reports folder
#   (time, idle or what is running and for how long, the last finished run). If its "Written" time is older than 15 minutes,
#   the laptop is off, asleep, logged out, or the watcher stopped. During a run asked for through GitHub, the status on the
#   branch build-status is also refreshed about every 5 minutes with the minutes so far.
# Builds run hidden: no windows open. Before each request the watcher closes finished .bat windows from this folder.
# When this file changes, the watcher stops itself and the scheduled task starts the new version within 5 minutes.
# Install or reinstall: install-build-watcher.bat. Remove: remove-build-watcher.bat.
$ErrorActionPreference = 'Continue'
# This file lives with the other build tools in Desktop\Claude tools for access\drenerics-build (not in the game folder).
$tools = $PSScriptRoot
$root = Join-Path ([Environment]::GetFolderPath('Desktop')) 'adventurers-of-drenerics-game'   # the game folder: git and the build run there
Set-Location $root
$dir = Join-Path $tools 'build-requests'
$histDir = Join-Path $dir 'history'
New-Item -ItemType Directory $histDir -Force | Out-Null
$req = Join-Path $dir 'request.txt'
$log = Join-Path $dir 'last.log'
$errLog = Join-Path $dir 'last-errors.log'
$status = Join-Path $dir 'status.txt'
$alive = Join-Path $dir 'watcher-alive.txt'
$history = Join-Path $dir 'history.log'
$errors = Join-Path $dir 'errors.log'
$watcherErrors = Join-Path $dir 'watcher-errors.log'
$ps = (Get-Command powershell.exe).Source
$myFile = $PSCommandPath
$myStamp = (Get-Item $myFile).LastWriteTimeUtc

function Stamp { Get-Date -Format 'yyyy-MM-dd HH:mm:ss' }

# ---- Requests from anywhere, through GitHub (see the top of this file) ----
# git must never stop to ask for a password here: it runs hidden, so a question would hang the watcher
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
$remoteLast = Join-Path $dir 'remote-last.txt'      # the last request line seen on GitHub, so each one runs once
$remoteStatus = Join-Path $dir 'remote-status.txt'  # what was last posted to the build-status branch
$remoteAllowed = @('full', 'quick', 'build', 'test', 'check', 'status')
$tick = 0

# Posts a short status to the GitHub branch "build-status" (file status.txt). It does not touch the game's files or the main branch.
function Report($line, $text) {
  $idx = Join-Path $dir 'remote-index.tmp'
  try {
    $head = ((& git rev-parse --short HEAD 2>$null) -join '').Trim()
    Set-Content $remoteStatus @("request: $line", "status: $text", ("reported: " + (Stamp) + " (build laptop time)"), "game folder commit: $head")
    Remove-Item $idx -Force -ErrorAction SilentlyContinue
    $env:GIT_INDEX_FILE = $idx
    $blob = ((& git hash-object -w $remoteStatus 2>$null) -join '').Trim()
    & git update-index --add --cacheinfo "100644,$blob,status.txt" 2>$null | Out-Null
    $tree = ((& git write-tree 2>$null) -join '').Trim()
    Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue
    $commit = ((& git -c user.name=build-watcher -c user.email=build-watcher@localhost commit-tree $tree -m build-status 2>$null) -join '').Trim()
    if ($commit -notmatch '^[0-9a-f]{40}$') { Add-Content $watcherErrors ((Stamp) + "  remote status: could not make the status commit"); return }
    & git push --quiet --force origin "${commit}:refs/heads/build-status" 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { Add-Content $watcherErrors ((Stamp) + "  remote status: could not push to GitHub (run github-sign-in.bat once on this PC)") }
  } catch {
    Add-Content $watcherErrors ((Stamp) + "  remote status: " + $_)
  } finally {
    Remove-Item Env:\GIT_INDEX_FILE -ErrorAction SilentlyContinue
    Remove-Item $idx -Force -ErrorAction SilentlyContinue
  }
}

# Looks on GitHub for a new request. Returns its line ("word id") when there is a new one that is allowed, otherwise nothing.
function RemoteRequest {
  try {
    & git fetch --quiet origin '+refs/heads/build-remote:refs/remotes/origin/build-remote' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { return $null }   # GitHub not reachable, or no such branch yet: look again later
    $out = & git show 'origin/build-remote:request.txt' 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $out) { return $null }
    $line = ([string](@($out)[0])).Trim()
    if (-not $line) { return $null }
    $seen = $null
    if (Test-Path $remoteLast) { $seen = ([string](Get-Content $remoteLast -Raw)).Trim() }
    if ($line -eq $seen) { return $null }
    Set-Content $remoteLast $line
    if ($null -eq $seen) { return $null }       # the first look only remembers what is there: an old request is never run
    $word = ($line -split '\s+')[0].ToLower()
    if ($remoteAllowed -notcontains $word) {
      Add-Content $history ((Stamp) + "  remote request '$line'  REFUSED")
      Report $line "REFUSED: '$word' cannot be asked for from GitHub (use full, quick, build, test, check or status)"
      return $null
    }
    return $line
  } catch {
    Add-Content $watcherErrors ((Stamp) + "  remote request: " + $_)
    return $null
  }
}

# Keeps Windows awake while the watcher runs, so the build PC stays reachable (the screen can still turn off).
# This is what media players do; it changes no Windows setting, and ends when the watcher stops.
# To let the PC sleep again, create build-requests\allow-sleep.txt (the watcher checks every 15 seconds).
$awakeOk = $true
try { Add-Type -Namespace Drenerics -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);' -ErrorAction Stop }
catch { $awakeOk = $false }
# ---- Play build when main gets a new game version (Nick, 2 Dec 2026) ----
# About once a minute: if main on GitHub has a new game version, ask for a quick build here, as a GitHub request would
# (the result is posted on build-status the same way). A commit that does not change the version starts nothing.
# The first run only remembers the version. Pause: create build-requests\auto-off.txt.
$autoLast = Join-Path $dir 'auto-version.txt'   # the last game version on main that was built (or seen at the first run)
function AutoMainCheck {
  if (Test-Path (Join-Path $dir 'auto-off.txt')) { return $null }
  try {
    & git fetch --quiet origin '+refs/heads/main:refs/remotes/origin/main' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { return $null }
    $src = (& git show 'origin/main:build/prototype-3d-v7.html' 2>$null) -join "`n"
    if ($src -notmatch "const VERSION = '([0-9.]+)'") { return $null }
    $ver = $Matches[1]
    if (-not (Test-Path $autoLast)) { Set-Content $autoLast $ver; return $null }
    if (([string](Get-Content $autoLast -Raw)).Trim() -eq $ver) { return $null }
    Set-Content $autoLast $ver
    Add-Content $history ((Stamp) + "  main is now $ver`: quick Play build started by itself")
    return "quick $(Get-Date -Format 'yyyyMMddTHHmmss') auto $ver"
  } catch { Add-Content $watcherErrors ((Stamp) + "  auto build: " + $_); return $null }
}

function StayAwake {
  if (-not $awakeOk) { return }
  # ES_CONTINUOUS (0x80000000) + ES_SYSTEM_REQUIRED (0x1), or ES_CONTINUOUS alone to allow sleep again
  $flags = if (Test-Path (Join-Path $dir 'allow-sleep.txt')) { [uint32]2147483648 } else { [uint32]2147483649 }
  try { [Drenerics.Power]::SetThreadExecutionState($flags) | Out-Null } catch { }
}

# A Windows notification on this PC. Never stops the watcher if notifications are not available.
function Notify($title, $text) {
  try {
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $t = $xml.GetElementsByTagName('text')
    $t.Item(0).AppendChild($xml.CreateTextNode($title)) | Out-Null
    $t.Item(1).AppendChild($xml.CreateTextNode($text)) | Out-Null
    $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
  } catch { Add-Content $watcherErrors ((Stamp) + " notification failed: " + $_) }
}

# Closes finished windows of the build tools' .bat files (and the game folder's) (a cmd window with no running program left, waiting at "Press any key").
# A window that is still running something (a build, a test) is never closed.
function Tidy {
  $closed = 0
  $procs = @(Get-CimInstance Win32_Process)
  foreach ($p in $procs) {
    if ($p.Name -ne 'cmd.exe' -or -not $p.CommandLine) { continue }
    if (($p.CommandLine -notlike "*$root*" -and $p.CommandLine -notlike "*$tools*") -or $p.CommandLine -notmatch '\.bat') { continue }
    $busy = $procs | Where-Object { $_.ParentProcessId -eq $p.ProcessId -and $_.Name -ne 'conhost.exe' }
    if ($busy) { continue }
    try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $closed++ } catch { }
  }
  return $closed
}

# ---- Time limits and health (see the top of this file) ----
$limits = @{ full = 75; build = 75; test = 45; quick = 30; run = 60; check = 5; status = 5; push = 5 }   # minutes
$healthFolderName = 'Adventurers of Drenerics - Build machine reports'
function HealthFolder {
  $named = Join-Path $dir 'reports-folder.txt'
  if (Test-Path $named) { $p = ([string](Get-Content $named -Raw)).Trim(); if ($p -and (Test-Path $p)) { return $p } }
  foreach ($d in 'GHIJKLMNOPQRSTUVWXYZDEF'.ToCharArray()) { $p = "${d}:\My Drive\$healthFolderName"; if (Test-Path $p) { return $p } }
  return $null
}
# Writes health.txt in the Drive reports folder. Never stops the watcher.
function Health($state) {
  try {
    $f = HealthFolder
    if (-not $f) { return }
    $last = ''
    if (Test-Path $history) { $last = [string](Get-Content $history -Tail 1) }
    Set-Content (Join-Path $f 'health.txt') @(
      'Build machine health. Written by the build watcher about every 5 minutes.',
      'If "Written" is older than 15 minutes: the laptop is off, asleep, logged out, or the watcher stopped.',
      ("Written: " + (Stamp) + " (build laptop time)"),
      "State: $state",
      "Last line of history.log: $last")
  } catch { Add-Content $watcherErrors ((Stamp) + "  health: " + $_) }
}

# Keeps the full logs of the last 30 runs
function Archive($mode, $result) {
  $name = (Get-Date -Format 'yyyyMMdd-HHmmss') + "-$mode-$result.log"
  $out = Join-Path $histDir $name
  if (Test-Path $log) { Copy-Item $log $out -Force }
  if ((Test-Path $errLog) -and (Get-Item $errLog).Length -gt 0) { Add-Content $out "`r`n---- error stream ----"; Get-Content $errLog | Add-Content $out }
  Get-ChildItem $histDir -Filter *.log | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force -ErrorAction SilentlyContinue
  return $name
}

while ($true) {
  try {
    if ((Get-Item $myFile).LastWriteTimeUtc -ne $myStamp) {
      Set-Content $alive ("Watcher stopped to update itself at " + (Stamp) + ". The scheduled task starts the new version within 5 minutes.")
      Add-Content $history ((Stamp) + "  watcher restarting for an update")
      exit 0
    }
    StayAwake
    $awakeNote = if (-not $awakeOk) { ' (could not keep the PC awake)' } elseif (Test-Path (Join-Path $dir 'allow-sleep.txt')) { ' (sleep allowed)' } else { ' (keeping the PC awake)' }
    Set-Content $alive ("Watcher running. Last check: " + (Stamp) + $awakeNote)
    # About once a minute, and only when nothing is waiting here: look for a request sent through GitHub
    $remoteLine = $null
    if (($tick % 4) -eq 0 -and -not (Test-Path $req)) {
      $remoteLine = RemoteRequest
      if ($remoteLine) { Set-Content $req (($remoteLine -split '\s+')[0].ToLower()) }
    }
    # A new game version on main: a quick Play build by itself (2 Dec 2026, see AutoMainCheck)
    if (-not $remoteLine -and ($tick % 4) -eq 0 -and -not (Test-Path $req)) {
      $remoteLine = AutoMainCheck
      if ($remoteLine) { Set-Content $req 'quick' }
    }
    # About once an hour: the weekly machine report for the Drive reports folder (build-report.mjs decides if it is due)
    if (($tick % 240) -eq 2 -and -not (Test-Path $req)) {
      try { & node (Join-Path $tools 'build-report.mjs') weekly 2>&1 | Out-Null } catch { Add-Content $watcherErrors ((Stamp) + "  weekly report: " + $_) }
    }
    if (($tick % 20) -eq 1) { Health 'idle, waiting for requests' }
    $tick++
    if (Test-Path $req) {
      $mode = ''
      try { $mode = ([string](Get-Content $req -Raw)).Trim().ToLower() } catch { }
      Remove-Item $req -Force -ErrorAction SilentlyContinue
      $start = Stamp
      $tidied = Tidy
      $build = Join-Path $tools 'build-android.ps1'
      $runScript = Join-Path $dir 'run.ps1'
      $statusScript = Join-Path $tools 'machine-status.ps1'
      $argList = $null
      $handled = $false   # set inside the switch when the request is already dealt with (a continue there would only leave the switch)
      switch ($mode) {
        'full'  { $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$build`" -Upload" }
        'quick' { $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$build`" -Upload -SkipTests" }
        'build' { $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$build`"" }
        'test'  { $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$build`" -TestsOnly" }
        'check' { $argList = "-NoProfile -ExecutionPolicy Bypass -Command `"node '$(Join-Path $tools 'upload-play.mjs')' --check; exit `$LASTEXITCODE`"" }
        'push'  { $argList = "-NoProfile -ExecutionPolicy Bypass -Command `"`$env:GCM_INTERACTIVE='never'; `$env:GIT_TERMINAL_PROMPT='0'; cmd /c 'git push origin main 2>&1'; exit `$LASTEXITCODE`"" }
        'run'   {
          if (Test-Path $runScript) { $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$runScript`"" }
          else { Set-Content $status "FAILED: run, but there is no build-requests\run.ps1. At $start"; Add-Content $history "$start  run  FAILED  no run.ps1"; $handled = $true }
        }
        'status' { $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$statusScript`"" }
        'restart' {
          Set-Content $status "OK: restart requested at $start. The scheduled task starts the watcher again within 5 minutes."
          Add-Content $history "$start  restart  OK"
          Set-Content $alive ("Watcher stopped on request at " + (Stamp) + ". The scheduled task starts it again within 5 minutes.")
          exit 0
        }
        'tidy'  {
          Set-Content $status "OK: tidy, $tidied finished window(s) closed, at $start."
          Add-Content $history "$start  tidy  OK  ($tidied window(s) closed)"
          $handled = $true
        }
      }
      if ($handled) { continue }
      if (-not $argList) {
        Set-Content $status "FAILED: unknown request '$mode' (use full, quick, build, test, check, push, tidy, run, status or restart). At $start"
        Add-Content $history "$start  '$mode'  FAILED  unknown request"
        continue
      }
      Set-Content $status "RUNNING: $mode, started $start"
      if ($remoteLine) { Add-Content $history "$start  $mode  asked for through GitHub ($remoteLine)"; Report $remoteLine "RUNNING: $mode, started $start" }
      Remove-Item $log, $errLog -Force -ErrorAction SilentlyContinue
      $code = 1
      try {
        # Waits for the run itself only: Start-Process -Wait would also wait for any background process the build left running
        $p = Start-Process -FilePath $ps -ArgumentList $argList -WorkingDirectory $root -NoNewWindow -PassThru -RedirectStandardOutput $log -RedirectStandardError $errLog
        $null = $p.Handle   # keeps the exit code readable after the process ends
        $limit = if ($limits.ContainsKey($mode)) { $limits[$mode] } else { 60 }
        $began = Get-Date
        $beat = 0
        $timedOut = $false
        Health "running $mode, started $start (limit $limit min)"
        while (-not $p.WaitForExit(15000)) {
          $mins = [int][Math]::Floor(((Get-Date) - $began).TotalMinutes)
          StayAwake
          Set-Content $alive ("Watcher running. Last check: " + (Stamp) + " (busy: $mode for $mins min, limit $limit min)")
          $beat++
          if (($beat % 20) -eq 0) {
            Health "running $mode for $mins min (limit $limit min), started $start"
            if ($remoteLine) { Report $remoteLine "RUNNING: $mode, started $start, $mins min so far (limit $limit min)" }
          }
          if ($mins -ge $limit) {
            $timedOut = $true
            & taskkill.exe /PID $p.Id /T /F 2>$null | Out-Null
            $p.WaitForExit(15000) | Out-Null
            Start-Sleep -Seconds 2
            Add-Content $log "`r`nBUILD STOPPED: the $mode run took longer than $limit minutes and was stopped by the build watcher."
            break
          }
        }
        $code = if ($timedOut) { 124 } else { $p.ExitCode }
      } catch { Add-Content $errLog ("Watcher could not start the run: " + $_) }
      $text = ''
      if (Test-Path $log) { $text = [string](Get-Content $log -Raw) }
      $stopped = $text -match 'BUILD STOPPED|UPLOAD STOPPED'
      $result = if ($code -eq 0 -and -not $stopped) { 'OK' } else { 'FAILED' }
      $detail = ''
      if ($text -match 'Done: build (\d+) is on the (\w+) track[^\r\n]*') { $detail = $matches[0] }
      elseif ($text -match '(BUILD|UPLOAD) STOPPED:[^\r\n]*') { $detail = $matches[0] }
      # The failed tests by name (test names only: no logs go to GitHub), so the cause shows outside the laptop (2 Dec 2026)
      if ($result -eq 'FAILED' -and $text -match 'Failed tests: ([^\r\n]*)') { $f = $matches[1]; if ($f.Length -gt 300) { $f = $f.Substring(0, 300) + '...' }; $detail = ("$detail Failed tests: $f").Trim() }
      $tests = ''
      if ($text -match '(?m)^Tests: ([^\r\n]*)') { $tests = 'Tests: ' + $matches[1] }   # at a line start: not the "Failed tests:" line
      elseif ($text -match '# pass (\d+)') { $tests = "tests passed: $($matches[1])" }
      $flaky = @([regex]::Matches($text, 'FLAKY \(failed, then passed on the rerun\): ([^\r\n]*)') | ForEach-Object { $_.Groups[1].Value })
      if ($flaky.Count) { Add-Content (Join-Path $dir 'flaky.log') ($flaky | ForEach-Object { "$start  $mode  $_" }) }
      $end = Stamp
      $saved = Archive $mode $result
      if ($mode -eq 'run' -and (Test-Path $runScript)) {
        $kept = Join-Path $histDir $saved
        Add-Content $kept "`r`n---- the script that was run (run.ps1) ----"
        Get-Content $runScript | Add-Content $kept
        Remove-Item $runScript -Force -ErrorAction SilentlyContinue
      }
      Set-Content $status ("$result`: $mode, started $start, finished $end, exit code $code. $tests $detail Full log: history\$saved").Trim()
      Add-Content $history ("$start  $mode  $result  exit $code  $tests  $detail").TrimEnd()
      if ($mode -in @('full', 'quick', 'build', 'test')) {
        try { & node (Join-Path $tools 'build-report.mjs') build $mode $result $code $start $end $log 2>&1 | Out-Null } catch { Add-Content $watcherErrors ((Stamp) + "  build report: " + $_) }
      }
      if ($result -eq 'FAILED') {
        Add-Content $errors ("==== $end  $mode FAILED (exit $code)  log: history\$saved")
        if ($text) { ($text -split "`r?`n" | Select-Object -Last 30) | Add-Content $errors }
        if ((Test-Path $errLog) -and (Get-Item $errLog).Length -gt 0) { Add-Content $errors '-- error stream (end) --'; Get-Content $errLog | Select-Object -Last 15 | Add-Content $errors }
        Notify "Drenerics: $mode FAILED" ($(if ($detail) { $detail } else { "Exit code $code. See build-requests\errors.log" }))
      } elseif ($mode -notin @('check', 'run', 'status', 'test')) {
        Notify "Drenerics: $mode OK" ($(if ($detail) { $detail } else { "Finished at $end" }))
      }
      if ($remoteLine) { Report $remoteLine ("$result`: $mode, started $start, finished $end, exit code $code. $tests $detail").Trim() }
      Health "idle, the last run ($mode) ended $result at $end"
    }
  } catch {
    Add-Content $watcherErrors ((Stamp) + "  " + $_)
  }
  Start-Sleep -Seconds 15
}
