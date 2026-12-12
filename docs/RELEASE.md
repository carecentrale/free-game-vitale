# Release Guide: Google Play

The GitHub workflow in `.github/workflows/release.yml` builds, signs, and uploads the app. Your part is the one-time setup below. Each release after that is one command.

## Part 1: Things only you can do (about 1–2 hours, plus waiting)

1. **Google Play Console account.** Sign in with your dedicated Google account at play.google.com/console, pay the $25 one-time fee, and verify your identity with government ID. Google may take a few days to approve it.
2. **Choose the app ID.** The chosen ID is `com.drenerics.adventurers`. Put it in `capacitor.config.json` (replace `com.example.kidsgame`) and in the GitHub variable `APP_ID`. It can't be changed later.
3. **Create the app** in Play Console (name: "Kids Game" or your choice; free; for kids).
4. **Upload keystore (keep it safe).** Create it once on your computer:
   `keytool -genkey -v -keystore upload.keystore -alias upload -keyalg RSA -keysize 2048 -validity 10000`
   Save the password and alias somewhere safe, like a password manager. Losing this file means you can't update the app.
5. **Service account for automatic uploads.** In Play Console → Setup → API access, create a service account, grant it release permissions, and download its JSON key.
6. **GitHub secrets and variables.** In the repository settings, add the secrets and the `APP_ID` variable listed at the top of `release.yml`. The keystore goes in as base64: `base64 -w0 upload.keystore`.
7. **Store questionnaires (required before release):**
   - Data safety: say the app collects no personal data.
   - Content rating questionnaire.
   - Target audience: children, with the Families policy questions answered.
   - Store listing: short and full description, icon (512×512), feature graphic (1024×500), and at least 2 phone and 2 tablet screenshots.
   - Privacy policy URL: the page from `docs/privacy-policy.md` once it is hosted (GitHub Pages).
8. **Closed test.** New personal developer accounts must have at least 12 testers opted in for 14 days before a production release. Add the testers' Google accounts to the test track and ask them to opt in. This is the longest wait, so start it early.

## Part 2: Releasing (automated)

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Commit and tag:
   `git tag v0.5.0 && git push origin main --tags`
3. GitHub builds the app, signs it, and uploads it to the **internal testing** track in Play Console.
4. When the closed test is done and the questionnaires are complete, promote the release to production from Play Console.

## Uploading from this PC (no GitHub)

Since 17 Nov 2026 the build files named here are not in the game folder: they are in `Desktop\Claude tools for access\drenerics-build\` on the build PC.

`build-android-upload.bat` gets the latest game from GitHub (`git pull --ff-only`, needs Git for Windows; skip with `-NoUpdate`), then builds and signs the app on the PC (the same as `build-android.bat`), then uploads it to the **internal testing** track with `upload-play.mjs`. Add `-SkipTests` when the tests have already passed for this version.

One-time setup:
1. In Google Cloud (the project that owns the service account), switch on the **Google Play Android Developer API**.
2. In Play Console → Users and permissions, invite the service account's email (it ends in `.iam.gserviceaccount.com`) and give it the release permissions for this app.
3. Download a JSON key for the service account and save it as `Desktop\Claude tools for access\play-service-account.json`. It is a secret: keep it out of the project folder.
4. Check it: `check-play-key.bat` (or a `check` request to the build watcher). It signs in and opens the app on Google Play without uploading anything, and says in plain words what is wrong if it cannot.

To upload a file that is already built: in the build tools folder, `node upload-play.mjs releases\drenerics-<version>-code<N>.aab`.

## Releases to Google Play (SPEC-115, 9 Dec 2026)

The build laptop's `play-release.mjs` (in the build tools folder, with its tests in `tests\play-release.test.mjs`) talks to the
Google Play Developer Publishing API. It needs nothing installed beyond Node.js.

- **The Play review rule (the PM, 12 Dec 2026).** Google reviews closed testing, Early access, open testing and production,
  and every new release to one of them cancels and restarts the review in progress (on 11 Dec, 9 releases between 2:09 and
  3:19 PM Toronto restarted it 9 times, so nothing could be approved). So:
  1. Before any Play release, check for a review in progress (Publishing overview, or the Publishing API). The tool saves
     every edit with `changesInReviewBehavior=ERROR_IF_IN_REVIEW`: while a review is in progress Google refuses the save,
     nothing changes and the run ends with `PLAY QUEUED` (exit 3). The build then waits; `remote-build.sh internal
     <version>` sends a held build to internal testing later.
  2. Closed testing and Early access at most once a day (Toronto day), only when no review is running, with the day's
     builds bundled into one release (the newest version carries them all). The tool refuses a second send to closed
     testing, Early access, open testing or production on the same day (its log and this repository's
     `docs/PLAY_RELEASES.md`).
  3. Internal testing needs no review: every build goes there by itself, but never in the same edit as a closed or Early
     access change (the tool checks every edit before saving).
  4. Never cancel or restart a review without Nicola's yes (`override nicola`). Exception: a crash or safety fix
     (`override crash`, `override safety`), and the release note says so (the tool refuses otherwise).
  5. Early access stays on its approved build until the PM or Nicola says to update it; it is never an automatic send.
  6. After each send, the builder logs the time (Toronto), tracks and version in the CHANGELOG release section, and the
     laptop's line goes into `docs/PLAY_RELEASES.md`.
- **Every build** (`build-android.ps1 -Upload`, so every `full` and `quick`, the automatic build after a release included):
  one edit puts the build on **internal testing only** (since 12 Dec 2026, the Play review rule), named by its version,
  with the release note `docs/play/release-note.txt` (the version's What has changed lines, written by
  `scripts/site-pages.mjs`; at most 500 characters, no promotion: the tool refuses otherwise). If the release key does not
  work, the old key uploads to internal testing as before (it never cancels a review either); a review in progress
  (`PLAY QUEUED`) does not fall back to the old key.
- **Closed testing (alpha), once a day at most**: `remote-build.sh closed 0.6.260 0.6.260` (typed twice) takes the
  version's build from internal testing (nothing is uploaded again) and puts it on closed testing, when no review is
  running and nothing went to a reviewed track that day. Add `override crash`, `override safety` or `override nicola` at
  the end only as rule 4 says.
- **Early access (SPEC-135, 10 Dec 2026), before the first production release only, on Nicola's word for that version**
  ("early access X"): Play Console allows open testing only in countries that already have a production release, so the
  launch uses Google's Early access track instead. The track "Early access" was made once in Play Console on 10 Dec 2026
  (Test and release, Early access): all countries plus the rest of the world, open invites with no limit, feedback to
  support@send.dreneric.com. `remote-build.sh earlyaccess 0.6.260 0.6.260` (typed twice) does what open testing does
  below, on the track named `earlyTrack` in `docs/play/release-settings.json`, if Google's Publishing API lists it
  (`remote-build.sh playstatus` prints every track name Google returns). If it does not, the release is made by hand in
  Play Console (Early access, Create a release, Add from library, the same build) and the builder writes an
  `early access` line with OK in `docs/PLAY_RELEASES.md` on the day it goes live; the 7 days count from that line.
  Early access players move to production by themselves at launch; their private reviews may become public then.
- **Open testing (SPEC-134, 10 Dec 2026), for updates after launch, only on Nicola's word for that version** ("open test X" in the build chat):
  `remote-build.sh opentest 0.6.260 0.6.260` (typed twice). It takes the version's build from closed testing (nothing is
  uploaded again) and puts it on **open testing (beta)**: anyone with a Google account can join from Google Play and sends
  private feedback only. Before Google is asked, the tool opens the app file in `releases\` and refuses it if it holds the
  advertising ID (AD_ID), a location or Bluetooth permission, or Facebook, ads or Firebase Analytics code (Families policy),
  and it prints the file's permissions. The edit is saved only if open testing reaches every country (the same as
  production, or at least 150): Google's API reads a track's countries but cannot set them, so they are set once in Play
  Console (Testing, Open testing, Countries/regions, all). There is no tester cap unless one is set in Play Console (leave
  it so). Managed publishing is on: the release waits for Nicola's Publish in Play Console after Google's review.
- **Production, only on Nicola's word for that version in the build chat**: `remote-build.sh production 0.6.260 0.6.260`
  (the version typed twice). The **first** production release takes a version that has been on Early access for `openDays`
  (7) days, counted from its first OK `early access` line (the laptop's log or `docs/PLAY_RELEASES.md`), from the Early
  access track (or closed testing, which has the same build, when Early access was released by hand); it ends Early access.
  Later releases take a version on open testing now, there for `openDays` days, counted from its first OK `open testing`
  line. The tool prints the start date and stops before that. The **first**
  production release goes to everyone (Google allows no staged first release); later ones go to 20% of players
  (`inProgress`). SPEC-114 step 8: Nicola says "release X" only when Android vitals (crash and ANR rates) are below
  Google's bad-behaviour thresholds and no tester reported a serious problem.
- **Pause** `remote-build.sh pause` (halted: no new players get it), **resume** `remote-build.sh resume`, **complete**
  `remote-build.sh complete` (100%; refused before 2 days unless `complete early`, used only on Nicola's word). Before
  completing, check Android vitals in Play Console for a rise in crashes or freezes.
- **Store page** (SPEC-153, 0.6.311): `remote-build.sh listing` sends the words of `docs/STORE_LISTING.md` only; Google Play
  keeps the pictures it has. `remote-build.sh listing pictures SEND PICTURES` also sends the pictures of
  `assets/store/listing/` (feature graphic, phone and tablet screenshots), only after the picture check passes (shots.json:
  every file and hash, 3D heroes at 20% of the height or more, no box hero, the maker in picture 6, the feature graphic made
  from today's icon art, pictures made from a game version not older than the release, unless `oldpicturesok`) and only
  when the words SEND PICTURES were given. The owner looks at `assets/store/listing/contact-sheet.png` first. Only after a
  spec that changes them is approved. The pictures come from `CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs`
  (`--out DIR` to look first; `--lang fr|es` once the captions in those languages are approved).
- **Data safety**: `remote-build.sh datasafety` sends `docs/play/data-safety.csv`, Play Console's own CSV export (App content,
  Data safety, Export to CSV). Only after a spec that changes the answers is approved; Google reviews the change.
- `remote-build.sh playstatus` shows what is on each track. Every run adds a line to `build-requests\play-releases.md` on the
  laptop and ends with `PLAY DONE: ...` or `PLAY STOPPED: ...` on `build-status`; the builder copies the lines into
  `docs/PLAY_RELEASES.md`.
- If someone edits the app in Play Console at the same time, Google throws the change away: the tool says so and stops; it
  never retries in a loop.
- Settings (not game tuning): `docs/play/release-settings.json` (first step 0.2, wait 2 days, testing tracks, language).
- Still by hand in Play Console (Google has no API): content rating, target audience, ads, app access and the other App
  content forms, legal consents, unpublishing.

**The release key.** Service account `drenerics-release@drenerics-play.iam.gserviceaccount.com`, no Google Cloud roles, with
only these Play Console permissions for this app: Release apps to testing tracks; Release to production, exclude devices, and
use Play App Signing; Manage store presence. Never financial data, orders or Admin. The purchases account
`drenerics-purchases` is never used for releases (the tool refuses it). Its JSON key is on the build laptop at
`%USERPROFILE%\.drenerics\play-release.json`, outside the game folder; the tool reads the environment variable
`PLAY_RELEASE_KEY` (the build watcher sets it to that path when it is not set). Never in the repository, the game, the
website, a chat or Drive: `.gitignore` blocks key files by name and `scripts/tests/play-release.test.mjs` fails if a key's
contents are found anywhere in the repository folder. It cannot spend money; it can publish, so it is a sensitive key.
If it ever leaks: delete the key in Google Cloud (IAM, Service accounts, drenerics-release, Keys) and remove the account in
Play Console, Users and permissions. The older key (`Desktop\Claude tools for access\play-service-account.json`) stays as
the fallback for internal testing until a real release works with the new one; then Nicola deletes it in Google Cloud.

**Only the build laptop signs the app bundle** (the upload key in `Claude tools for access\drenerics-upload-key`, used only by
`build-android.ps1`), so the key-file rule applies on that one machine.

## Important notes

- The first workflow run is a test. The signing step edits Android's build file with `sed`, so check the first run's log. Tell me what fails and I'll fix it.
- The app can't be built on this session's computer (the Android tools are blocked), so the first real build happens on GitHub after the repository is pushed.
- Never commit the keystore, its password, or the service account JSON. `.gitignore` blocks key files, but the GitHub secrets are the safe place.
