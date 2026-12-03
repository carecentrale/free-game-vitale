# Build machine tune-ups

Weekly check of the build laptop (LAPTOP-N8LD8GM1): build watcher, recent runs, Play key, git, disk, and ideas to make builds faster and steadier. Newest section first. Recommendations stay listed until marked done.

## Build improvements, 2 to 3 Dec 2026 (Nicola's yes in the tune-up chat: "make all these improvements", laptop access for this chat only)
All three recommendations of 30 Nov are **done**. Build tools changed on the laptop (account 15144, LAPTOP-N8LD8GM1) and saved on the branch `build-tools` (commits a472ec4, 14d4547, a569576). Old copies on the laptop: `build-requests\*-before-20261203.*.txt`.
- **1. Weekly laptop tests: new request word `test`** (also from GitHub: `remote-build.sh test`). It updates the game folder and runs every test with `scripts/run-tests.mjs`; no app build, no upload, no build number used. Limit 45 minutes. No Windows notification when it passes. The weekly tune-up should send it (its prompt needs updating: Nicola asks for that in a new message).
- **2. Gradle build cache on** (`--build-cache` in `build-android.ps1`; `-NoBuildCache` turns it off for one build). The work folder's Android project is made new every build, so before this all ~227 tasks ran every time (Gradle 42 to 102 s). The first build after the change fills the cache; the CSV column `gradle_from_cache` shows the hits from the second build on. Not yet measured.
- **3. Failure reasons kept** (the tracking part): `build-log.csv` has 4 new columns, `gradle_from_cache`, `flaky_tests`, `failed_tests` and `failure` (one cleaned line saying why a run failed; the old header was brought up to date, old rows unchanged). `latest-build.txt` starts a failure with "Why it failed:" and lists the failed tests. Test runs get a row too. `scripts/run-tests.mjs` now prints `Failed tests: name; name` (at most 20 names; test names only), which the watcher adds to `status.txt` and the `build-status` line on GitHub. Nothing about players is in any of this: test names, numbers and cleaned log lines only.
- **Checked:** the new watcher started by itself after the change (23:41 laptop time) and answered a `test` request sent through GitHub at 04:41 UTC; the Drive report was written with the new columns; `build-report.mjs` tests pass (12) on the laptop's copy; `run-tests` tests pass. **Not checked yet:** a real app build with the cache (the next automatic quick build will be the first), and the "Failed tests:" line on the laptop (it needs this branch on main first).
- **First laptop test run (main 4a66f34, 0.6.153, 3 Dec 04:42 UTC):** 10.7 minutes with the graphics chip. 920 run, 904 passed, **16 failed**:
  - Windows paths (test bug, **fixed** on this branch): `"vercel.app" appears nowhere ...` compared `scripts\tests\...` with `scripts/tests/...`.
  - Requests to the network that only happen where the Supabase client can load (the cloud workspace cannot reach the CDN, the laptop can): "the quiz report counts questions ..." and "learning level ..." see GET requests to `market_catalog` and `market_settings` and expect none; "SPEC-038: a player is reported and hidden ..." sees two `net::ERR_FAILED` console errors. These tests check what leaves the device, so loosening them is a privacy decision: **needs Nicola** (either the game should not ask for the market while a quiz runs, or the tests should allow those two read-only requests).
  - Normal frame rate (the laptop draws about 23 frames a second, the cloud 1.5): "at Fighting level 2 ... F shoots a fireball", "a fireball aimed at water bursts on the water", "on a touch screen the fireball needs no quick bar slot ...", "SPEC-016 A ... Spell button ...", "SPEC-016 B: a sword hits only from 2 blocks ...", "sound and music ...", "a right first answer gives 5 gems ...", "0.6.125: Make your hero ..." (the Next button is already on), "SPEC-050 C missions ..." (timed out after 90 s), "SPEC-064 ... a real tap on a tree ...".
  - Windows screen layout and text: "SPEC-016 H: ... Powers button ... beside Map and Settings" (not beside), "on a phone held sideways, the question panel fits ..." (a button off screen), "SPEC-058 rate the game ..." (no spaces between the text parts in innerText).
  - Not yet known for each whether the test or the game is wrong. They cannot be reproduced in the cloud workspace; each laptop run takes about 11 minutes. Next step: fix them one group at a time with `test` runs on the laptop.
- **Online check (3 Dec 2026):** the app targets API 36, which meets Google Play's rule for new apps and updates from 31 Aug 2026 ([Play target API rule](https://developer.android.com/google/play/requirements/target-sdk)); API 37 is expected to be next in 2027. Android Gradle plugin 9.x is current (9.5, Oct 2026: [AGP release notes](https://developer.android.com/studio/releases/gradle-plugin)); the build uses what Capacitor 8 sets up (Gradle 8.14), so upgrade with Capacitor, not by hand. Gradle's own advice for Android: build cache first, then the configuration cache ([Gradle performance guide](https://docs.gradle.org/current/userguide/performance.html), [caching Android projects](https://docs.gradle.org/current/userguide/caching_android_projects.html)).
- **Recommendations (new):**
  1. Fix the 15 laptop-only test failures (groups above), then let the weekly tune-up's `test` run be the check before releases. Benefit: every release tested on a real machine. Needs: Nicola's decision on the network group; laptop `test` runs (no upload).
  2. After two builds with the cache, look at `gradle_from_cache`; if it is low, try the configuration cache too (`--configuration-cache`). Benefit: perhaps 20 to 60 s per build. Needs nothing from Nicola.
  3. Track the API 37 deadline (expected Aug 2027) and Capacitor 9 when it comes; plan the upgrade a month ahead.

## Tune-up 30 Nov 2026 (week 23 to 29 Nov, laptop time)
**Health: yes, healthy.** `check` sent through GitHub at 01:35 UTC was answered in 10 seconds: watcher alive, Play key OK. Laptop game folder at 3d8b411 = origin/main (0 behind). origin/main is inside origin/dev; dev is 1 commit ahead.
- **Builds this week (build-log.csv):** 20 runs, 18 OK, 2 FAILED. 22 Nov 22:00 quick (0.6.80, 2.3 min; cause not in Drive, the next quick 37 min later was OK). 25 Nov 15:15 full (0.6.100, 176 min, 52 browser tests failed; cause found and fixed the same day, see "Why 52 browser tests failed"). Every other run was `quick`: 1.4 to 2.9 min, Gradle 42 to 102 s, 227 of 227 Gradle tasks executed every time, npm ci skipped on all OK runs but one (25 Nov 15:30).
- **Disk:** free 73.0 GB on 22 Nov, 71.2 GB on 29 Nov (about 0.3 GB a day, steady). Builds kept 10; releases folder 67 MB to 104 MB because the app grew from 7.0 to 10.5 MB, not because more builds are kept.
- **GitHub Tests:** 37 runs this week, all passed, 1 to 3 min each (quick tests only; the browser tests run on GitHub only by hand). No flaky or slow runs. Not done: no test fixes were needed.
- **Seen:** no full run (browser tests) on the laptop since 25 Nov: 0.6.101 to 0.6.121 went out with `quick` builds. On 25 Nov the laptop still had 9 browser tests failing (listed below), so a `full` would not pass yet. Also seen: up to about 11 pushes to main on 29 Nov (the rule in CLAUDE.md is at most one a day); noted, not changed.
- **Needs Nicola:** a decision on recommendation 1.
- **Recommendations:**
  1. Run the browser tests on the laptop at least once a week (about 7 minutes with the graphics chip). Today nothing runs them, so a broken game feature can reach players unseen. Either allow the weekly tune-up to send `build` (tests and build, no Play upload), or add a `test` word to the watcher (tests only; build tools change, laptop work). First fix or explain the 9 tests that fail only on the laptop. Benefit: every release checked by all tests. Needs: Nicola's yes.
  2. Gradle reruns all 227 tasks on every build. Turning on Gradle's build cache (`org.gradle.caching=true` in the Android project's `gradle.properties`, copied in by the build) could cut the 50 to 100 s Gradle step to perhaps 15 to 30 s. Benefit small (builds are already under 3 min). Needs: a change in the build tools, laptop work.
  3. Post the last error line of a FAILED run into `latest-build.txt` and the `build-status` line (it already does for test counts). The 22 Nov quick failure left no cause anywhere outside the laptop. Benefit: failures understood without asking Nicola for `last.log`. Needs: build tools change, laptop work.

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

