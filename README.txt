Build tools for Adventurers of Drenerics (moved here from the game folder on 17 Nov 2026)

These files build the Android app and send it to Google Play. They are not part of the game,
so they live here and not in Desktop\adventurers-of-drenerics-game or on GitHub.
The game folder holds only the game, its tests and its documents.

  build-watcher.ps1            the background helper that runs builds (Windows task "Drenerics build watcher")
  install-build-watcher.bat    install or reinstall the watcher      remove-build-watcher.bat   remove it
  build-android*.bat           build by hand (double-click): with or without tests, with or without upload
  build-android.ps1            the build itself          upload-play.mjs   the upload to Google Play
  check-play-key.bat           checks the Play key, uploads nothing
  play-release.mjs             Google Play releases (SPEC-115, 9 Dec 2026): every build to internal AND closed testing;
                               production 20% then 100% only on Nicola's word (version typed twice), pause, resume,
                               store words and pictures, Data safety. Key: PLAY_RELEASE_KEY, else
                               %USERPROFILE%\.drenerics\play-release.json (drenerics-release, never the purchases account).
                               Log: build-requests\play-releases.md. Test: node --test tests\play-release.test.mjs
                               SPEC-134 (10 Dec 2026): opentest V V puts a version's build on open testing (every
                               country, no tester cap) after checking the app file (no AD_ID, location, Bluetooth,
                               ads or Facebook code); production then takes only a version 7 days on open testing
                               (openDays in docs/play/release-settings.json); the first production release is 100%.
                               SPEC-135 (10 Dec 2026): earlyaccess V V puts a version's build on the Early access track
                               (earlyTrack in docs/play/release-settings.json) before launch; the first production
                               release then needs 7 days on Early access (or a by-hand Early access line in
                               docs/PLAY_RELEASES.md); status also lists every track name Google returns.
                               Play review rule (12 Dec 2026): every build goes to internal testing ONLY. closed V V is
                               the day's one closed-testing send (internal V resends a held build). Every save asks Google
                               to refuse it while a review is in progress (PLAY QUEUED, exit 3, nothing sent); closed,
                               earlyaccess, opentest, production: one send a Toronto day. override crash|safety|nicola
                               (crash/safety: the release note must say so) lets Google cancel the review. upload-play.mjs
                               (old key) also never cancels a review.
                               SPEC-153 (11 Dec 2026): listing sends the store words ONLY; the pictures on Google Play
                               stay. listing --pictures (from GitHub: listing pictures SEND PICTURES) checks the pictures
                               (assets/store/listing/shots.json: 3D hero, no box hero, game version), opens the contact
                               sheet and sends only after SEND PICTURES is typed. --old-pictures-ok (oldpicturesok).
  play-quality.mjs             Google Play quality check (10 Dec 2026): once a week (the watcher), or remote-build.sh
                               quality. Memory P90 from Android vitals (Play Developer Reporting API, release key) and the
                               DEX size of the newest .aab, against Google's limits of 15 Feb 2027. Writes play-quality.txt
                               and play-quality-log.csv in the Drive reports folder. Changes nothing on Google Play.
                               Test: node --test tests\play-quality.test.mjs
  update-game.bat              gets the latest game from GitHub into the game folder
  github-sign-in.bat           one-time GitHub sign-in for pushes
  machine-status.ps1           report on this PC ("status" request)
  save-tools.ps1               saves these files to the branch "build-tools" of the game's GitHub repository
  remote-build.sh              asks for a build from anywhere through GitHub (run it in any clone that can push)
  serve-local.mjs              local test server: serves the game folder's www (read only) to this PC and the home Wi-Fi
  start-local-test.bat         starts it (double-click): play the game before any push. Close the window to stop it.
                               Uses port 8080. Added 18 Nov 2026. Not part of the build; nothing is pushed or built.
  tests\                       tests for upload-play.mjs and serve-local.mjs (run: node --test tests\serve-local.test.mjs)

  build-requests\              write one word into request.txt to ask for a build; status and logs are here
                               ("test", added 2 Dec 2026: all tests only, no build or upload; the weekly tune-up sends it)
  build-android-work\          the build's work folder (safe to delete; it is made again)
  releases\                    the built app files (.aab). Kept: the last 10 builds, plus the last build of every month.

Version history: these files are saved on the branch "build-tools" of the game's GitHub repository
(not on main, so they are not in the game folder). After changing a file here, run save-tools.ps1.
Older versions, up to 17 Nov 2026, are in the main branch's history (last in commit efd5f65).

Play build by itself (2 Dec 2026, Nick): about once a minute the watcher reads the game version on main (GitHub).
When it is new, it starts a quick build by itself, posted on build-status like a GitHub request. A commit that does not
change the version starts nothing. The last version is in build-requests\auto-version.txt. Pause: create
build-requests\auto-off.txt. Old copy of the watcher before this change: build-requests\build-watcher-before-20261202.ps1.txt

Build improvements (2 Dec 2026, Nicola's yes): the "test" request (also from GitHub: remote-build.sh test), Gradle's
build cache (build-android.ps1 --build-cache; -NoBuildCache turns it off for one build), and build-log.csv columns
gradle_from_cache, flaky_tests, failed_tests and failure, so every failure keeps its reason in Drive. Old copies of the
changed files: build-requests\*-before-20261203.*.txt
