# Build machine tune-ups

Weekly check of the build laptop (LAPTOP-N8LD8GM1): build watcher, recent runs, Play key, git, disk, and ideas to make builds faster and steadier. Newest section first. Recommendations stay listed until marked done.


## Tune-up 13 Dec 2026 (week 7 to 13 Dec, laptop time)
**Health: yes, healthy.** `check` sent through GitHub at 01:35 UTC on 14 Dec was answered in about 10 seconds (laptop 20:35:58): watcher alive, Play key OK. The laptop's game folder is at e1c4e9a (0.6.349), 1 commit behind origin/main (the `docs/VERSIONS.md` row written after that build: nothing to build). origin/main is inside origin/dev; they are level.
- **Builds this week (build-log.csv):** 103 runs from 9 Dec 09:42 to 13 Dec 18:17 (nothing ran 7 to 9 Dec: the laptop was signed out after Windows Update, see 9 Dec), 99 OK, 4 FAILED, all automatic `quick` (0.6.214 to 0.6.349, builds 87 to 186). Failures: 10 Dec 16:02, 16:06, 16:15 (0.6.272 to 0.6.274): "Could not create the Android project", a `capacitor:sync:after` step that called a repository script; fixed in 0.6.275 (`docs/BUGS.md`, `docs/LESSONS.md` "Android build steps"). 11 Dec 14:05 (0.6.301): the app was built but the upload did not work; the cause line is cut off in Drive ("Fix what the message above says"), so the real reason is not in Drive; the next build 4 minutes later uploaded fine.
- **Speed:** 1.2 to 2.6 min a run; Gradle 33 to 78 s (mostly 41 to 45 s), 137 of 336 tasks from the build cache; npm ci skipped on every run but 0.6.271 and 0.6.274 (package changes). No `full` or test run all week.
- **Disk:** free 78.6 GB on 9 Dec morning, 135.7 GB after the Recycle Bin was emptied, then down to 109.4 GB on 12 Dec 18:53 and back to 129 to 131 GB on 13 Dec (the bin step after builds seems to be working). Builds kept 11; `releases\` 163 to 205 MB (the app grew from 15.9 to 19.5 MB).
- **GitHub Tests:** 300 runs since 7 Dec (dev runs too since 11 Dec): 94 passed, 28 failed, 178 cancelled (a newer push cancels the older run: normal). 24 of the 28 failures were one timing test, "SPEC-101 builder question 5: the easy-way look for 8 chasing monsters at once is short" (`double-jump.test.mjs`): it timed 8 looks with the wall clock and wanted under 8 ms; GitHub's shared machines took 8.0 to 10.9 ms, so main and dev were red on almost every push from 9 Dec on with nothing wrong in the game. The other 4 were real mistakes fixed in the next push (a BUGS row, a VERSIONS row, a castle test). Run time keeps growing: about 3 min on 9 Dec, now 4 to 8 min, against the job's 10-minute limit.
- **Fixed (branch `claude/tune-up-2026-12-13`):** that test now counts block lookups instead of milliseconds (8,552 on its fixed land, budget 12,000), so it gives the same answer on every computer and still fails if the look grows. The time is still printed, for information. `npm run test:quick` here: 1,877 of 1,878 pass; the one failure is `app-icon.py` giving different PNG bytes with this workspace's Pillow (environment only; it passes on GitHub).
- **Needs Nicola:** nothing on the laptop. Bring the branch into dev when convenient (it changes one test only, no game file).
- **Earlier recommendations:** 8 Dec no. 1 (warn when main is ahead of the laptop) and no. 2 (post failed test names) are still open; no new evidence this week beyond 7 to 9 Dec, already noted on 9 Dec.
- **Recommendations (new):**
  1. The quick tests on GitHub are getting close to their 10-minute limit (8 min on many runs of 11 to 13 Dec). Run the test files in parallel (`node --test --test-concurrency=4` in `scripts/test-quick.mjs`; GitHub's runner has 4 cores) or raise `timeout-minutes` to 15. Benefit: about half the wait for a green tick, and no false failures from a timeout. Needs: nothing from Nicola (repository change; a later chat can make it after checking no test shares files).
  2. Post the upload's own error line when an upload fails (11 Dec: the `failure` column was cut at "Fix what the message above says"). Put the last line of `upload-play.mjs` / `play-release.mjs` output first in the cause. Benefit: Play upload failures understood without asking for `last.log`. Needs: build tools change, laptop work.

## 9 Dec 2026: SPEC-115, Google Play releases (prepared by the builder, waiting for Nick's yes to install)
- New `play-release.mjs` and `tests\play-release.test.mjs`; `remote-build.sh` gets the words production, pause, resume, complete, listing, datasafety and playstatus (with the 18 Nov guard and the 3 Dec `vercel.json` of the project doc's copy); `build-watcher.ps1` accepts those words from GitHub, passes the words after them (letters, digits and dots only), sets `PLAY_RELEASE_KEY` to `%USERPROFILE%\.drenerics\play-release.json` when it is not set, and posts `PLAY DONE` or `PLAY STOPPED`; `build-android.ps1 -Upload` uses `play-release.mjs testing` (internal and closed testing), falling back to `upload-play.mjs` with the old key.
- Package and installer: project files `claude/spec-115/laptop-package/` (`install-spec-115.ps1` changes nothing unless every place it edits is found exactly once, keeps the old copies as `build-requests\*-before-spec115.txt`, checks that the PowerShell files parse and the tests pass, puts the old copies back otherwise, then runs `save-tools.ps1`).
- Not installed yet on the laptop (laptop work, needs Nick's yes).
## 9 Dec 2026: disk tracking, Recycle Bin, and why the laptop stayed signed out (Nick, live in the tune-up chat)
- **Why builds stopped 7 to 9 Dec:** the laptop shut down without warning at 22:32 on 8 Dec, came back, answered the tune-up's `check` (Play key OK, 22:35), then Windows Update restarted it at 22:36, 22:39, 04:08 and 04:11. The watcher runs only while Nick is signed in, so nothing ran until he signed in at 09:35. At 09:40 the watcher built 0.6.214 by itself (build 87, 2.2 min, OK).
- **Why Windows did not sign back in:** "Use my sign-in info to automatically finish setting up after an update" is on, but this laptop is Windows 11 Home with device encryption turned off (`PreventDeviceEncryption` = 1), and Windows only does that sign-in on an encrypted disk. Open choice for Nick: turn on Device encryption, run the watcher with nobody signed in (password in Task Scheduler; Drive reports would pause while signed out), or keep signing in after update nights.
- **Where the disk went:** the Recycle Bin held 25.7 GB (the builds use about 10 GB with the Android SDK and the Drive cache). It is empty now; free space on C: went from 70 GB (6 Dec) to 121 GB (9 Dec, after Windows Update also cleaned up).
- **Changed in the build tools** (backups in `build-requests\build-watcher-before-20261209.ps1.txt` and `machine-status-before-20261209.ps1.txt`):
  - New `disk-sizes.ps1`: free and used space on C: and the size of 14 folders that can grow (releases, build-android-work, build-requests, the game folder, Gradle caches and wrapper, npm cache, Playwright browsers, Android SDK, both Temp folders, Windows Update downloads, the Drive cache, the Recycle Bin). Read-only; about 35 s. Writes `build-requests\disk.txt`; with `-Drive` it adds a row to `disk-log.csv` in the Drive reports folder.
  - `build-watcher.ps1`: `health.txt` has a "Free disk C:" line (a "LOW DISK" line under 20 GB); once a day while idle it starts `disk-sizes.ps1 -Drive` hidden (`build-requests\disk-day.txt` holds the day); after every full, quick, build or test run it empties the Recycle Bin (Nick's request) and writes the GB given back to `history.log`.
  - `machine-status.ps1` (`status`): the folder list now comes from `disk-sizes.ps1`.
  - Checked on the laptop: all three files parse; the watcher restarted by itself with the new version; `health.txt` shows free disk; a `status` request listed the folders; the daily row reached `disk-log.csv`. Not yet seen: the Recycle Bin step after a real build (the bin was already empty; "cannot find the path" from Windows means an empty bin and is not logged as an error).
- 8 Dec recommendation 3 (folder sizes) is done by this.

## Tune-up 8 Dec 2026 (week 1 to 8 Dec, laptop time)
**Health: no, the laptop is offline.** A `check` sent through GitHub at 08:18 UTC (03:18 laptop time) got no answer in 6 minutes. The Drive `health.txt` was last written 7 Dec 10:54 laptop time, so the laptop has been off, asleep or logged out (or the watcher stopped) for about 17 hours. The Play key could not be checked.
- **Play builds behind:** the last build is 0.6.182 (build 86, 6 Dec 13:20). origin/main is at 0.6.193 (42a0054): 0.6.183 to 0.6.193 (11 versions, pushed 8 Dec 03:06 to 08:17 UTC) are on the website but not on Google Play. The laptop's game folder is at 98d173d, 30 commits behind origin/main; nothing shows that the update is blocked (the last build updated fine), so the next build should catch up by itself.
- **Builds this week (build-log.csv):** 47 runs, 46 OK, 1 FAILED. The failure was the tests-only run of 2 Dec 23:53 (0.6.153, 10.7 min): 920 browser tests, 904 passed, 16 failed; nothing was built. The names of the 16 are not in Drive. Every other run was an automatic `quick`: 1.3 to 2.8 min, Gradle 36 to 95 s, npm ci skipped on all but 3 (0.6.142, 0.6.145, 0.6.159: package changes). No `full` run.
- **Gradle cache is working (since 3 Dec):** 91 to 107 tasks now come from the build cache; Gradle mostly takes 36 to 41 s, before 45 to 95 s.
- **Disk:** free 70.1 GB on 1 Dec, 79.8 GB on 3 Dec (something was cleaned), then 70.1 GB on 6 Dec: about 3 GB a day lost from 3 to 6 Dec (4.8 GB on 5 Dec at 21:24 alone), against about 0.3 GB a day in November. Not from the builds: `releases\` grew only from 105 to 159 MB (11 builds kept; the app grew from 10.6 to 15.5 MB with the Underhum models in 0.6.175). Cause unknown from outside the laptop (Windows updates, browser test caches or Gradle caches are the likely ones). No danger yet at 70 GB.
- **GitHub Tests:** 100 runs from 1 to 8 Dec, all on main: 71 passed, 3 failed, 25 cancelled (a newer push to main cancels the run before it: normal), 1 still running. The 3 failures were real mistakes caught and fixed in the next push, not flaky tests: "every gameplay record kind points to the Gameplay records row in docs/EVENTS.md" (4 Dec, twice) and "every name the game script uses is declared" (5 Dec). No test failed twice in a row by chance. Run time is creeping up: median 2.4 min on 1 Dec, 3.8 to 3.9 min on 6 and 8 Dec (max 5.1); still fine.
- **Git:** origin/main is inside origin/dev; dev and main are level (0 ahead).
- **Fixed:** nothing (no timing-flaky test seen). The notes of the 22 Nov and 30 Nov tune-ups were only on their own branches; they are copied below so the list is in one place.
- **Needs Nicola:** wake the laptop and log in (or check that it is on and online). The watcher then builds 0.6.193 by itself within a few minutes. If it does not, run `install-build-watcher.bat` in the build tools folder.
- **Earlier recommendations, now done:** 30 Nov no. 2 (Gradle build cache: on since 3 Dec, see above); 30 Nov no. 3 and 22 Nov no. 1 (a FAILED run now posts its cause line: the `failure` column in build-log.csv since 2 Dec); 30 Nov no. 1 partly (a tests-only run exists since 2 Dec; it ran once and failed 16 tests).
- **Recommendations:**
  1. Warn when the laptop is offline and main has moved on. Today a run of 11 releases can wait for hours with nobody told. A small GitHub Actions job (in this repository, no laptop change) could, every hour, compare `VERSION` on main with the version in `build-status` and the age of its last line, and open or update one GitHub issue (which emails Nicola) when main is ahead for more than 2 hours. Benefit: Play builds never lag silently. Needs: Nicola's yes (it is a new cloud step, and the rule of 13 Nov says to improve the local tools first).
  2. Post the names of failed tests (only names, no log text) with a FAILED test run, in `latest-build.txt`. The 16 failures of 2 Dec cannot be fixed from a chat because their names are only on the laptop. Then run the tests-only word weekly. Benefit: browser tests that pass on the laptop for every release. Needs: build tools change, laptop work.
  3. **Done (9 Dec 2026, `disk-sizes.ps1`):** Add the largest folders' sizes (Gradle cache, npm cache, Playwright browsers, `%TEMP%`, `build-requests\history`) to `status` or `health.txt`, to find where about 3 GB a day went from 3 to 6 Dec. Benefit: catch disk growth before it fills. Needs: build tools change, laptop work.

## Tune-up 30 Nov 2026 (week 23 to 29 Nov, laptop time)
**Health: yes, healthy.** `check` sent through GitHub at 01:35 UTC was answered in 10 seconds: watcher alive, Play key OK. Laptop game folder at 3d8b411 = origin/main (0 behind). origin/main is inside origin/dev; dev is 1 commit ahead.
- **Builds this week (build-log.csv):** 20 runs, 18 OK, 2 FAILED. 22 Nov 22:00 quick (0.6.80, 2.3 min; cause not in Drive, the next quick 37 min later was OK). 25 Nov 15:15 full (0.6.100, 176 min, 52 browser tests failed; cause found and fixed the same day, see "Why 52 browser tests failed"). Every other run was `quick`: 1.4 to 2.9 min, Gradle 42 to 102 s, 227 of 227 Gradle tasks executed every time, npm ci skipped on all OK runs but one (25 Nov 15:30).
- **Disk:** free 73.0 GB on 22 Nov, 71.2 GB on 29 Nov (about 0.3 GB a day, steady). Builds kept 10; releases folder 67 MB to 104 MB because the app grew from 7.0 to 10.5 MB, not because more builds are kept.
- **GitHub Tests:** 37 runs this week, all passed, 1 to 3 min each (quick tests only; the browser tests run on GitHub only by hand). No flaky or slow runs. Not done: no test fixes were needed.
- **Seen:** no full run (browser tests) on the laptop since 25 Nov: 0.6.101 to 0.6.121 went out with `quick` builds. On 25 Nov the laptop still had 9 browser tests failing (listed below), so a `full` would not pass yet. Also seen: up to about 11 pushes to main on 29 Nov (the rule in CLAUDE.md is at most one a day); noted, not changed.
- **Needs Nicola:** a decision on recommendation 1.
- **Recommendations:**
  1. Run the browser tests on the laptop at least once a week (about 7 minutes with the graphics chip). Today nothing runs them, so a broken game feature can reach players unseen. Either allow the weekly tune-up to send `build` (tests and build, no Play upload), or add a `test` word to the watcher (tests only; build tools change, laptop work). First fix or explain the 9 tests that fail only on the laptop. Benefit: every release checked by all tests. Needs: Nicola's yes.
  2. **Done (3 Dec 2026, Gradle cache on: see 8 Dec):** Gradle reruns all 227 tasks on every build. Turning on Gradle's build cache (`org.gradle.caching=true` in the Android project's `gradle.properties`, copied in by the build) could cut the 50 to 100 s Gradle step to perhaps 15 to 30 s. Benefit small (builds are already under 3 min). Needs: a change in the build tools, laptop work.
  3. **Done (2 Dec 2026, `failure` column):** Post the last error line of a FAILED run into `latest-build.txt` and the `build-status` line (it already does for test counts). The 22 Nov quick failure left no cause anywhere outside the laptop. Benefit: failures understood without asking Nicola for `last.log`. Needs: build tools change, laptop work.


## 2026-11-22 (weekly tune-up, done from the cloud)

Since 20 Nov, chats do not use the laptop (CLAUDE.md, "Where the builder works"), so this tune-up only used GitHub. Not checked this week: watcher-alive.txt, watcher-errors.log, history.log, errors.log, test times, git state of the laptop folder in detail, disk sizes, `tidy` (none of these can be read or sent through GitHub).

**Health: not healthy: the laptop cannot update the game.**

- Watcher: alive. A `check` sent through GitHub at 20:36 laptop time was answered within a minute.
- Play key: `check` OK (20:37 laptop time), nothing uploaded.
- Builds through GitHub: one so far, `quick` at 18:29 laptop time on 22 Nov. **FAILED in 4 seconds: "The update from GitHub did not work", nothing built.** The laptop's game folder is still at 6357e78 (0.6.76, 20 Nov), 13 commits behind origin/main (5694922, 0.6.80). `git pull --ff-only` stops, most likely because of local changes or local commits left in the game folder from earlier laptop sessions. So 0.6.77 to 0.6.80 have not been built for Play.
- GitHub tests (CI) on main: all green this week (0.6.74 to 0.6.80).
- Git on GitHub: dev contains main and is 2 commits ahead (migrations work).

**Fixed:** nothing (the fix needs the laptop).

**Needs Nicola:** on the laptop, open the game folder and look at why the update fails (run `update-game.bat`, or ask a Claude chat to do it with laptop access just for this). The end of `build-requests\last.log` names the cause. Then send `quick` again.

**Recommendations**
1. **Done (2 Dec 2026, `failure` column):** Post the cause with a failed result: when the update from GitHub fails, add one short, safe line to `build-status` (for example "local changes in: CHANGELOG.md" or "local commits not on GitHub: 2"), no log text. Cloud chats could then see why without the laptop. Needs Nicola's OK to change the watcher.
2. Let `status` through GitHub post a few safe numbers (watcher age, free disk, folder size of `releases\`, git ahead/behind/dirty). Weekly tune-ups could then run fully from the cloud, as the 20 Nov rule requires. Needs Nicola's OK to change the watcher.
3. **Done (the prompt now forbids the laptop):** Update the weekly tune-up task's prompt: it still tells Claude to use `device_bash` on the laptop, which the 20 Nov rule forbids. Needs Nicola.

## 2026-11-17: the build tools left the game folder

Nicola's decision: tools that only help to build the game are not part of the game folder. Moved to `Desktop\Claude tools for access\drenerics-build\` and removed from git: the build watcher, `build-android.ps1`, `upload-play.mjs` and its test, `machine-status.ps1`, `install-build-watcher.ps1`, `remote-build.sh`, all the build `.bat` files, and the folders `build-requests\`, `build-android-work\` and `releases\`. Their last versions in git are in commit efd5f65. File names in the older sections below (`scripts/...`) are the old places.

- The scheduled task "Drenerics build watcher" now starts `drenerics-build\build-watcher.ps1`. The tools find the game at `Desktop\adventurers-of-drenerics-game`.
- Requests go to `drenerics-build\build-requests\request.txt`.
- `releases\` holds builds 4 to 10 and one unnamed build of 11 Nov that was loose on the Desktop (`app-release-2026-11-11.aab`). New rule in the build: keep the last 10 builds plus the last build of every month, remove the rest.
- Deleted from the game folder: `assets-downloads\` (the nature pack zip and its unpacked copy, 20 MB).
- Checked after the move: the PowerShell files parse; the watcher runs from the new place; `status` and `check` requests. **Not checked: a real build from the new place.** The first one is the test; if it fails, read `build-requests\last.log`.

## 2026-11-16

**Health: not fully healthy.** The watcher answers requests, but it is still the first version (11 Nov–13 Nov, commit c25e69c), not the one in `scripts/build-watcher.ps1`. That first version cannot restart itself, so the 13 Nov updates never took effect.

- Watcher: alive (last check 2026-11-15 20:36 laptop time). Effects of the old copy: no `history.log`, `history/`, `errors.log` or `flaky.log`; no Windows notifications; `push` and `tidy` are unknown requests; and it still waits for Gradle's background process (fixed in 8c6cddd but not running).
- Runs this week: no run history was kept (see above). From git and `releases/`: three Play builds (code 5 on 11 Nov, codes 6 and 7 on 13 Nov), all on internal testing; build 7 had 92 tests, 1 flaky. The last full run (13 Nov) finished its build at 17:47 but the watcher only reported OK at 20:46: about 3 hours lost waiting for Gradle's background process.
- Slow tests: no full log available this week (none kept); check again next week.
- Play key: `check` OK, "The key works", nothing uploaded.
- Git: on main, level with origin/main, no uncommitted changes, no leftover `.lock` or push bundle.
- Disk: releases/ 15 MB (3 .aab files), build-android-work/ 178 MB, node_modules/ 90 MB, build-requests/history/ not created yet. Drive: 79 GB free of 476 GB (84% used).
- Leftover windows: `tidy` not sent (the old watcher does not know it).

**Fixed:** `install-build-watcher.ps1` now stops a running watcher copy before reinstalling. Without this, reinstalling while the old copy runs would do nothing (the task ignores a second start).

**Update, 21:11 laptop time:** while this tune-up ran, another Claude session added `run`, `status` and `restart` requests (d261e08) and the current watcher started at 21:10:52. It closed 8 leftover .bat windows (`tidy`) and now keeps `history.log` and `history/`. Nothing needed from Nicola.

**From the new `status` report:** C: 78 GB free; uptime 4.9 days; Node 26.13, npm 11.20, Git 2.56, Java 21, Android SDK 36 and 37; no Gradle processes left; on mains power the laptop sleeps after 2 hours idle.

**Recommendations**
1. **Done (16 Nov, build-android.ps1):** Skip `npm ci` when nothing changed: it runs twice per build (game folder and `build-android-work`), plus `npx playwright install`. Keep a stamp of the `package-lock.json` hash and skip when it matches. Saves roughly 1–3 minutes per build. Nothing needed from Nicola.
2. **Done (5b8d7c4, the watcher keeps the PC awake while it runs):** Keep the laptop awake while a build runs: the watcher could ask Windows not to sleep during a run (SetThreadExecutionState), without changing the 2-hour sleep setting. Avoids a run being cut off or a request waiting until someone wakes the laptop. Nothing needed from Nicola.

## Builds from anywhere (added 17 Nov 2026; running on the laptop, no request sent through GitHub yet)

The build watcher is a program on the laptop, not Claude. Besides `build-requests\request.txt`, it now looks at GitHub about once a minute:

- **Ask:** `remote-build.sh quick` (the script is in the build tools folder and in the project doc `claude/remote-build-trigger-patch.md`, not in the repository) from any clone that can push (or `full`, `build`, `check`, `status`). This writes one line, a word and a time, to the branch `build-remote`. Each new line is run once. The first time the watcher sees the branch it only remembers what is there, so an old request never runs.
- **Result:** the watcher posts one short status (running, then OK or FAILED with test counts and the build number) to the branch `build-status`. Read it with `remote-build.sh result`. No logs are posted, because the repository is public; the full logs stay in `build-requests\` on the laptop.
- **Not allowed this way:** `run`, `push`, `restart`, `tidy`. Nothing sent through GitHub can run a script on the laptop other than the project's own build.
- **Needs:** the laptop on, the parent logged in, internet, and `github-sign-in.bat` done once (for posting the result; the build runs without it).
- **Turning it off:** delete the branch `build-remote` on GitHub; the watcher then finds nothing to run.
- **If nothing happens:** `build-requests\watcher-alive.txt` shows whether the watcher runs; `watcher-errors.log` shows problems with GitHub.

## Time limits and health report (25 Nov 2026, Nick's request: "fix it so it doesn't hang")
What happened: a `full` run asked for at 12:19 took until 15:15 (52 browser tests failed on the laptop, each after about two minutes) and said nothing in between, so from outside it looked hung.
Changed in `build-watcher.ps1` (build tools folder; the file before the change is kept as `build-requests\build-watcher-before-20261125.ps1.txt`):
- **Time limits.** A run that takes longer than its limit is stopped with everything it started and reported as FAILED ("BUILD STOPPED: the full run took longer than 75 minutes..."). Minutes: full 75, build 75, quick 30, run 60, check 5, status 5, push 5.
- **Progress.** During a run asked for through GitHub, the status on the branch `build-status` is refreshed about every 5 minutes ("RUNNING: full, started ..., 20 min so far (limit 75 min)"). `watcher-alive.txt` keeps being updated during a run.
- **Health.** About every 5 minutes, idle or busy, the watcher writes `health.txt` into the Drive folder "Adventurers of Drenerics - Build machine reports": the time, what it is doing, and the last line of `history.log`. If "Written" is older than 15 minutes, the laptop is off, asleep, logged out, or the watcher stopped.
- Checked: the new watcher started by itself, answered a `status` request through GitHub (15:42). Not checked: a run actually reaching its limit and being stopped.
- Still open: why 52 browser tests fail on the laptop but pass elsewhere. Until that is found, `full` cannot succeed there; `quick` builds work.

## Why 52 browser tests failed on the laptop, and the fix (25 Nov 2026)
- Measured on the laptop with a small probe (`build-requests\probe.mjs`, run through the watcher's `run`): with software drawing (SwiftShader) the test browser draws the game at 0.3 frames a second and needs 93 seconds before play starts; the tests wait 90. With the laptop's own graphics chip (`--use-angle=d3d11`, Intel UHD) it draws 23 frames a second and play starts in 3 seconds. In the cloud workspace software drawing gives 1.5 frames a second and 24 seconds. The watcher's low priority made no difference.
- Fix in `scripts/tests/browser.test.mjs`: on Windows the graphics chip is tried first and used only when a check shows it really draws (a real chip and at least 10 frames in a second); otherwise software drawing as before. `TEST_DRAW=soft` or `TEST_DRAW=chip` sets it by hand. The run prints which one it uses.
- Not known yet: whether the chip keeps drawing with the laptop's screen locked or off. If it does not, the check falls back to software drawing and the run is slow again (and now stops at the 75 minute limit).
- Result on the laptop (25 Nov 2026, 16:34, commit 7cbe005, run through the watcher with no build): the run printed "test browser draws with: the graphics chip" and took 7 minutes (before: 3 hours). 488 tests, 479 passed, 9 failed. Website after the push: Vercel production 7cbe005 READY.
- The 9 that still fail on the laptop pass in the cloud workspace. They fail for nine different reasons that only show at a normal frame rate (the cloud draws 1.5 frames a second, the laptop 23): "at Fighting level 2 ... F shoots a fireball", "a shot at any part of an enemy is linked to that enemy", "on a touch screen the fireball needs no quick bar slot", "sound and music", "a right first answer gives 5 gems" (its last check: nothing about a question is stored on the device), "on a phone held sideways, the question panel fits", the two Vital tests, and "SPEC-016 B: a sword hits only from 2 blocks". Not yet known for each whether the test or the game is wrong.


## Play build by itself when main gets a new version (2 Dec 2026, Nick)
- `build-watcher.ps1` has a new function `AutoMainCheck`, called about once a minute when nothing else is waiting: it fetches `main`, reads `const VERSION` from `build/prototype-3d-v7.html` there, and when the version differs from `build-requests\auto-version.txt` it starts a `quick` build. The result is posted on `build-status` like a GitHub request (`quick <time> auto <version>`), and `history.log` says "started by itself".
- First run (23:17): it only noted 0.6.152 (already built as build 57). Pause: create `build-requests\auto-off.txt`.
- Made by the builder chat through the laptop link, at Nick's request in that chat. Copy before the change: `build-requests\build-watcher-before-20261202.ps1.txt`. Saved to the `build-tools` branch (8e70e33). `README.txt` there has a note.
- Not yet seen: a build started this way (it happens at the next release).
