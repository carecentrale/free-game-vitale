# The parents page: every line and what makes it true (SPEC-084)

The claims table of dreneric.com/parents (www/admin.html, the part `<div id="landing">`). Every line a visitor reads there is a row here,
marked in the page with `data-claim`. `scripts/tests/parents-page.test.mjs` fails when a marked line is not here word for word, or a row here
is not on the page. A line whose feature is off or not built is not shown. The written-from-lists parts are checked by the same test:
the Example card (www/glance.mjs with portal.json's example numbers), the portal's parts (portal.json: each part's line and each row's
`landing` line, so a control named on the page is always a row of the portal) and the common questions (help.json, article `parents-page`).
The Plans block (A7) and the Support block are added by the page only while Offers in For grown-ups (`buy_live`) is on (SPEC-100).

| Mark | The words on the page | Built in |
| --- | --- | --- |
| `headline` | Learning through play, in a world built safe | The rows below; the owner's rule that safety controls are never paid (28 Nov 2026) |
| `subline` | No open chat, no ads, nothing collected about your child. You hold every control, and every control is free. | No open chat, No ads and Nothing about your child below; "nothing collected" links to the privacy page, which lists the anonymous play records (builder note, SPEC-084 question 7) |
| `label_chat` | No open chat | Product rule; Playing together (0.6.90); SPEC-039 |
| `label_ads` | No ads | site-look.test.mjs (no ads on the website); the game has no ad code |
| `label_private` | Private worlds only | Shared worlds open with a code only (0.6.90) |
| `label_bought` | Nothing bought without a grown-up | SPEC-079 money check and budget (0.6.156); gem purchases wait for a grown-up when Ask me is on (0.6.120) |
| `optional` | An account is optional. Your child can play without one, and the controls in the game's For grown-ups work on that device. | The game plays fully without an account; For grown-ups works on the device (SPEC-061, 0.6.146) |
| `tile_chat` | No open chat Players cannot type to each other. Friends play together only when you allow it. | Product rule; Playing together (0.6.90); SPEC-039. Changes in the controlled chat's own spec when it ships |
| `tile_private` | Private worlds A shared world is joined only with its code. No world is public. | 0.6.90 |
| `tile_nothing` | Nothing about your child We never ask your child's name, age or anything else. | Product rule; privacy page |
| `tile_ads` | No ads No ads in the game or on this website. | site-look.test.mjs |
| `tile_report` | Report anything A Report button for anything that looks wrong in a shared world. | SPEC-038 (0.6.91) |
| `tile_grownups` | Grown-ups only The controls in the game open only with your grown-up PIN. | SPEC-061 (0.6.146), SPEC-079 (0.6.156) |
| `tile_ratings` | Rated by the official age rating boards In your browser the game is free for ages 6 and up. See every country and what the ratings mean | SPEC-148: shown only while the owner's ratings_on is on; the ratings line between the title and "In your browser" is built from the owner's Age ratings card (for example "Everyone 10+ in the US and Canada, 7 in Europe, 6 in Germany."). |
| `example_real` | Real numbers after you sign in. Your own child's card is on the portal's Home, and the full report is under Learning. | SPEC-098 (0.6.196): the card on the portal's Home; the report under Learning |
| `example_counts` | The card is made from counts the game already keeps. No question, answer or typed word is kept. The numbers here are an example, not a real child. | SPEC-098: www/glance.mjs reads levels, quiz counts and the gem ledger only; the Example card's numbers are fixed in www/data/portal.json |
| `protect_steps` | Two steps to sign in An authenticator app or a second emailed code, with backup codes and devices you trust. | SPEC-068 (0.6.150) |
| `protect_told` | You are told, and asked again Anything that makes a setting less safe asks you again, and we email you when it changes. | SPEC-068 (0.6.150): portalSafe asks again; security emails (migration 0038) |
| `free_band` | Free. Every control on this page is free, and stays free. Safety is never something we sell. | Owner's rule of 28 Nov 2026; SPEC-100 part J (safety never paid on any plan) |

## Written from the lists

| Part | Words from | Built in |
| --- | --- | --- |
| A3 Example card | portal.json `glance` (words and example numbers), drawn by www/glance.mjs | SPEC-004 (0.6.72), quiz report (0.6.65), quiz badges (0.6.133), SPEC-052 Activity; the same card as SPEC-098 |
| A4 Portal parts | portal.json `parts` (name, line) and each row's `landing` line; pictures by `scripts/portal-shots.mjs parents` with stand-in data | SPEC-067, SPEC-052, SPEC-039, SPEC-051, SPEC-050, SPEC-022, SPEC-026, SPEC-060, SPEC-090, SPEC-004, SPEC-068, SPEC-010, cloud save |
| A8 Common questions | help.json article `parents-page` | The same answers as the help centre |
