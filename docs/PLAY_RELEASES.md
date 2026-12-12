# Google Play releases (SPEC-115)

One line for every run of the build laptop's release tool (`play-release.mjs` in `Desktop\Claude tools for access\drenerics-build\`,
see `docs/RELEASE.md`, "Releases to Google Play"): every build going to internal testing (and, before 12 Dec 2026, closed testing), every production step
(20%, pause, resume, 100%), the store page and the Data safety answers.

Play review rule (the PM, 12 Dec 2026): since then every build goes to internal testing only; closed testing, Early
access, open testing and production get one send a Toronto day, never while a review is in progress, and only an
`override crash`, `override safety` (the release note says so) or `override nicola` lets Google restart a review. The
release tool reads this table for the day's sends, so a release made by hand in Play Console gets its line here the same
day. Each send is also logged (time, tracks, version) in the CHANGELOG release section. The weekly spec versus build check reads it.

The laptop writes each line to `build-requests\play-releases.md` and posts the result on the branch `build-status`
(`remote-build.sh result`). The builder copies the lines here in the next release of the game (the laptop never pushes to
`dev` or `main`).

Production moves only on Nicola's word for that version in the build chat. The first step is 20% of players; 100% comes
after 2 days if Android vitals shows no rise in crashes or freezes (settings: `docs/play/release-settings.json`).

| When (UTC) | Who | Version | Track | Share | Result |
|---|---|---|---|---|---|
| 2026-12-09 18:36Z | github | - | status | - | OK: first check with the release key. internal 0.6.222 (95), closed 0.6.153 (59), production nothing (read only) |
| 2026-12-10 19:02Z | github | - | listing | - | OK: store words (SPEC-125 first line "A block-building adventure for kids, teens and their families.") and 13 pictures sent, on Nick's yes of 10 Dec 2026; target audience and rating unchanged |
| 2026-12-11 12:25Z | Nicola (Publish in Play Console, by hand: Google's API does not list the Early access track) | 0.6.259 | early access | 100% | OK: build 121 on the Early access track "Early access", 177 countries and the rest of the world, open invites unlimited (SPEC-135). Production from 2026-12-18 12:25Z at the earliest |
