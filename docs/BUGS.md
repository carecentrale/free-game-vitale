# Bug log

Every bug Nick (or a tester) reports, and every bug a builder finds in play, gets a row here: what was seen, where, in
which version, what caused it, and the version that fixed it. Builders read this file with `docs/LESSONS.md` before building
(CLAUDE.md, step 0) and check new work against the areas listed. Started 11 Dec 2026 (Nick: "Ideally we should track the bugs
so we consider them during our development").

Rules:
- The repository is public: never a player's name, hero tag, world code, email, picture or anything a child typed. Describe
  what was seen in game words. Screenshots stay out of the repository.
- One row per bug, newest at the top of its table. Open bugs stay in "Open" until fixed, then move to "Fixed" with the fix version.
- Lesson: point to the `docs/LESSONS.md` section that holds the rule learned, or write "none" when the fix taught nothing new.
- Each fix also has its CHANGELOG entry (the details) and a test (`scripts/tests/`). `scripts/tests/bugs-log.test.mjs` checks this file.

Areas (use one): Dungeons, Camera, Quest arrow, World and quests, Shared worlds, Catapults, Sky travel, Heroes and looks,
Layout (phone, tablet, PC), Controls, Saves and sign-in, Parent portal, Android build, Website, Server.

## Open

| Reported | Area | What was seen | Version | Notes |
|---|---|---|---|---|
| 11 Dec 2026 (builder) | Dungeons | Coming back up from a dungeon into the world still makes 2 to 5 shader programs inside a frame once (a small hitch) | 0.6.290 | Found while fixing smooth frames below; not fixed yet |
| 11 Dec 2026 (builder) | Tests | Browser test "SPEC-111: a rock digs 1 block and a cannonball a crater of 4" fails: the cannonball dug 3 blocks | 0.6.312 | Already failing on dev before 0.6.313 (checked with the 0.6.312 game); not fixed yet |
| 9 Dec 2026 (builder) | Tests | Browser test "SPEC-016 B" fails (digging 5.5 blocks away) | 0.6.228 | Already failing before 0.6.228; reported to Nick, not fixed yet |

## Fixed

| Reported | Area | What was seen | Version seen | Cause | Fixed in | Lesson |
|---|---|---|---|---|---|---|
| 12 Dec 2026 (Nick) | Castles | Dark in the castle: no lanterns or torches in the halls | 0.6.324 | Castles never had wall torches; only 6 to 12 moon jars in the keep's rooms and towers, so halls and passages stayed dark | 0.6.326 | Smooth frames |
| 12 Dec 2026 (Nicola) | Parent portal | Parents page, Limits, "Your child's friends": the same hero with "No friends yet." repeated about 48 times | before 0.6.236 (rows made 1 to 8 Dec 2026) | Leftovers of the 0.6.236 bug: every start registered the hero again, and each parents-page list showed one entry per server row of the grown-up | database, 12 Dec 2026 (migration 0078, game still 0.6.325) | Shared worlds and the server |
| 12 Dec 2026 (Nick) | Moon flowers | A carried moon jar showed as a small coloured cube in the hero's hand | 0.6.319 | The chosen-block cube was shown for jars too, and the jar model was hidden by a flag (`handViewOn`) that is always true once the first-person hand exists | 0.6.325 | Selection and chosen states |
| 12 Dec 2026 (Nick) | World and quests | Mirelo walked out over a lake and stood on the water next to a swimming hero | 0.6.323 | Only his walk along behind the child checked for dry ground; his walk up to the child and away from it went straight over water (the water's top counts as a friend's floor) | 0.6.324 | Movement, places and collision |
| 12 Dec 2026 (Nick) | World and quests | A quiz friend came to give a question almost as soon as the game started | 0.6.323 | By design since 0.6.67: the first friend came 3 seconds after play started; Nick wants 5 to 10 minutes | 0.6.324 | none |
| 12 Dec 2026 (Nick) | World and quests | The signpost by a castle's gate, next to the waystone, showed scribbles instead of castle names, flickered constantly, and its arms poked into the waystone | 0.6.319 | By design (SPEC-020) the arms had tiny castle pictures and no words; the picture was 0.005 blocks off the board, so they flickered. The post was placed without looking at where the waystone (EPIC-17) stands | 0.6.322 | Things drawn on top of each other |
| 12 Dec 2026, Nick (web) | Moon flowers | The quick bar slot still showed a Rosewick jar with "x0" after the last one was used | 0.6.320 | Blocks keep their slot at 0 on purpose; moon jars and flowers cannot be dug back, so the slot stayed | 0.6.321 | Selection and chosen states |
| 12 Dec 2026 (Nick) | Controls | Tapping jump again and again in deep water looked like running on the water: the hero hopped across a lake | 0.6.319 | Once the middle of the body bobbed out of the water the hero no longer counted as swimming: the next tap gave the double jump, walking or running speed | 0.6.320 | Movement, places and collision |
| 12 Dec 2026 (Nick) | Owner admin | The owner tab (SPEC-154) followed the mockups' layout but not their look: light side menu with checkboxes, plain tiles, pins and changes as buttons and tables, no search box or pills in a section, groups without the mockup's boxes | website, 11 Dec 2026 | Built from the spec's words and checked for working, not compared with the mockup pictures | website, 12 Dec 2026 (game still 0.6.318) | Owner admin |
| 11 Dec 2026, player report (AI line) | Bird facts | Built-in fact b-songbird-4 reported "Not right": it said songbirds make their nests from grass, moss and little sticks | 0.6.101 to 0.6.317 | True of many songbirds but written as true of all (some build with mud or nest in holes) | 0.6.318 | Hints, words and buttons |
| 27 Nov 2026, player report (AI line) | Bird facts | Built-in fact b-gull-3 reported "Not right": it said gulls nest close to other gulls, near the sea | 0.6.101 to 0.6.317 | True of most gulls but written as true of all, and many gulls nest by lakes | 0.6.318 | Hints, words and buttons |
| 11 Dec 2026, Nick (web) | Moon flowers | A wild moon garden's card said "This patch is resting" with the Pick a seedling button still showing; unclear what resting meant | 0.6.314 | The card kept its button after the day's pick and the line did not say why | 0.6.316 | Hints, words and buttons |
| 11 Dec 2026, Nick (web) | Catapults | Still stepped off the catapult when a quiz friend came by, while the castle bell message showed, and again later | 0.6.313 to 0.6.316 | Esc (or the controller's Back) stepped the hero away even with a card open over the catapult; other causes not seen in the test browser, so every step away now records why | 0.6.317 | Movement, places and collision |
| 11 Dec 2026, Nick (web) | Catapults | The helper carrying planks out to rebuild the practice hut turned from the 3D model into the old box shape | 0.6.313 | Helpers got 3D bodies only within 24 blocks of the hero; the hut is rebuilt 30 to 45 m away | 0.6.315 | Things drawn on top of each other |
| 11 Dec 2026, Nick (web, tablet) | Catapults | At a catapult the hero was stepped off and back on by itself, and the aim (turn) went back to the middle each time; the knocked-down hut was rebuilt and then jumped back to another spot | 0.6.312 | The owner's numbers are read again every 5 minutes; since 0.6.240 every read made all drawn ranges again (even with nothing changed): the hero was stepped off, the practice's arrow stepped them on again at turn 0, and the hut went back to its first spot. A card opening by itself (Vital, a quiz friend) also stepped the hero off | 0.6.313 | Start-up order and saved games |
| 11 Dec 2026, Nick (web) | Catapults | White dotted lines of earlier throws stayed on the field, pointing away from the targets, and no line showed where the next throw would go until after throwing | 0.6.312 | At Steady (10 hits) the aim line was hidden by design and the last 3 paths were kept for the whole game, from any catapult | 0.6.313 | Things drawn on top of each other |
| 11 Dec 2026, Nick (web) | Catapults | The target rings looked broken: half of a ring went into the next step of the hillside | 0.6.312 | Each ring was one flat disc at the height of its middle | 0.6.313 | Things drawn on top of each other |
| 11 Dec 2026, builder (found while building SPEC-154) | Owner admin | Save and Back to starting values did nothing in the setting groups Purchase engine and AI costs, Products and Supporter packages (drawn inside the AI costs, Purchases: products and Supporters cards) | 0.6.159 to 0.6.312 | Each card that draws a group had its own click listener; these three cards never got one | website, 11 Dec 2026 (game still 0.6.312) | Owner admin |
| 11 Dec 2026, Nick (web) | Wanderers | A wanderer slid along slowly with walking legs, sank half into a grass block and walked up over a castle wall | 0.6.309 | Exploring circled at a fifth of walking speed with walking legs; the drawn height was taken where the wanderer was heading; walks were straight lines through castles and up cliffs | 0.6.312 | Movement, places and collision |
| 11 Dec 2026, Nick (web) | Shared worlds | The same hero opened in two browsers was in one world twice: two identical heroes, only one with a name label | 0.6.308 | Every window joined the world as its own player; nothing told two windows of the same hero apart | 0.6.309 | Shared worlds and the server |
| 11 Dec 2026, Nick (web) | Heroes and looks | Near a castle and a catapult range, the guards with spears riding with a merchant's cart still looked like the old simple box figures, not the 3D hero models | 0.6.300 | Only the castle staff had been given 3D bodies (0.6.253); the merchants' escort guards, the cart riders, the catapult helpers, trading-post and stall keepers (and courtyard walkers when staff are off) still used the old shapes; Mirelo, the airship captains and Ottie kept hand-made shapes | 0.6.303, 0.6.307 | Tests and checks |
| 11 Dec 2026, Nick (computer) | Parents website, Pay | Membership, Pay for Lifetime (CA$99.99): Continue to payment stayed greyed out with no clear reason; the small line under the limits named the grown-up's email instead of the plan, and with a CA$20 top-up picked it asked for a CA$60 top-up, which was still not enough | 0.6.300 | The limit check was right (CA$20 budget + CA$20 top-up is below the price), but the line read the plan name from the first bold text (now the Buying for email), the top-up it asked for added to the one picked instead of replacing it, and the line sat far from the button | website, game still 0.6.300 | Hints, words and buttons |
| 11 Dec 2026, Nick (PC) | Parent portal | The parents page's second step ("Type the 6 numbers from your authenticator app") felt like a block: it did not say the app was set up earlier or which entry in the app to open | 0.6.300 | The screen gave one line and no context; the entry's name was shown only during set-up | website after 0.6.300 (game still 0.6.300) | Sign-in and the website |
| 11 Dec 2026, Nick (phone) | Shared worlds | Inside a dungeon, joining a Dreneric world from the Worlds tab changed the world with no message and no loading screen; the dungeon stayed on screen | 0.6.295 | The world trip did not know about the dungeon: nothing asked, nothing walked the hero out, no loading moment | 0.6.299 | Shared worlds and the server |
| 11 Dec 2026, Nick (phone) | Dungeons | The Letter runes room's sign said "Spell KEY": the answer was in the sign, and the letters were signs on posts | 0.6.295 | Easier floors copied the word onto the sign although the room's statue is the clue | 0.6.299 | Things drawn on top of each other |
| 11 Dec 2026, Nick (Android phone, Chrome) | Website | The home page dreneric.com showed "500 MIDDLEWARE_INVOCATION_FAILED" instead of the website | 0.6.279 (live with the 11 Dec push) | The home page's middleware imported api/_site-logic.mjs; Vercel runs it as CommonJS, where that import is a require() of an ES module, which crashed on load (ERR_REQUIRE_ESM) | 0.6.296 | Sign-in and the website |
| 11 Dec 2026, Nick (phone) | Dungeons | The toll room's coin box was a word sign ("In the box: 7") and the coins were number signs on posts | 0.6.275 | Built with word signs although 3D models (chest, coin stacks) were in the game | 0.6.295 | Things drawn on top of each other |
| 11 Dec 2026, Nick (phone) | Dungeons | Over the toll room's gate, a small sign read "C py he atte n": letters missing | 0.6.275 | It was the next room's sign ("Copy the pattern") seen through the gate's bars; rooms behind a shut gate were drawn and could be tapped | 0.6.294 | Things drawn on top of each other |
| 10 Dec 2026, Nick | Dungeons | Frames stopped for a moment on each new dungeon floor | before 0.6.290 | Shader programs and the shadow light were made inside a frame | 0.6.290 | Smooth frames |
| 10 Dec 2026, Nick | Dungeons | Walking out of a dungeon did not work as expected | before 0.6.286 | See CHANGELOG 0.6.286 | 0.6.286 | Movement, places and collision |
| 10 Dec 2026, Nick | Dungeons | Stuck in a dark dungeon | before 0.6.284 | See CHANGELOG 0.6.284 | 0.6.284 | Start-up order and saved games |
| 10 Dec 2026, Nick | Quest arrow | The Quests tab did not show the dungeon being played | before 0.6.280 | See CHANGELOG 0.6.280 | 0.6.280 | The quest arrow and goal markers |
| 10 Dec 2026 (builder) | Android build | Every Play build stopped after 0.6.272 | 0.6.272 | The Android sync step called a repository script the laptop's work folder does not have | 0.6.275 | Android build steps |
| 10 Dec 2026, Nick | Dungeons | The Falling bridge could not be crossed on foot | before 0.6.260 | See CHANGELOG 0.6.260 | 0.6.260 (stars by level 0.6.261) | Tests and checks |
| 8 Dec 2026, Nick | Dungeons | A dungeon quest's dungeon was black | before 0.6.244 | The hero's lamp below did not shine from the first moment | 0.6.244 | Colours and readability |
| 10 Dec 2026, Nick | Layout | Fact cards too big for a phone | before 0.6.241 | See CHANGELOG 0.6.241 | 0.6.241 | Phone, tablet and PC layouts |
| 10 Dec 2026, Nick | Catapults | No catapult in a world after hopping worlds | before 0.6.240 | Ranges of the last world were kept when another world opened | 0.6.240 | Shared worlds and the server |
| 10 Dec 2026, Nick | Shared worlds | A visited world forgot where the hero stood | before 0.6.239 | See CHANGELOG 0.6.239 | 0.6.239 | Start-up order and saved games |
| 10 Dec 2026, Nick | Quest arrow | After tapping a vendor, the arrow went elsewhere before the chosen quest | before 0.6.238 | A first-time lesson took the arrow from a chosen quest | 0.6.238 | The quest arrow and goal markers |
| 10 Dec 2026, Nick | Saves and sign-in | A saved game lost its server identity when it started again | before 0.6.236 | See CHANGELOG 0.6.236 | 0.6.236 | Start-up order and saved games |
| 10 Dec 2026, Nick | Camera | Dungeon camera on phones | before 0.6.235 | See CHANGELOG 0.6.235 | 0.6.235 | Camera |
| 10 Dec 2026, Nick | Catapults | Nothing at a shared world's catapult range | before 0.6.234 | See CHANGELOG 0.6.234 | 0.6.234 | Shared worlds and the server |
| 10 Dec 2026, Nick | Shared worlds | Join re-joined the world already open | before 0.6.233 | See CHANGELOG 0.6.233 | 0.6.233 | Shared worlds and the server |
| 9 Dec 2026, Nick | Shared worlds | The Worlds tab lost its lists while hopping between worlds | before 0.6.231 | See CHANGELOG 0.6.231 | 0.6.231 | Shared worlds and the server |
| 9 Dec 2026, Nick | Dungeons | Monsters left their room and chased forever | before 0.6.228 | See CHANGELOG 0.6.228 | 0.6.228 | Fighting |
| 9 Dec 2026, Nick | Catapults | Catapults stood in the ground | before 0.6.227 | No deck under them | 0.6.227 | Movement, places and collision |
| 9 Dec 2026, Nick | Catapults | A throw dug the child's own target ring | before 0.6.225 | See CHANGELOG 0.6.225 | 0.6.225 | none |
| 8 Dec 2026, Nick | Dungeons | The gears room's gears were not real gears | before 0.6.194 | See CHANGELOG 0.6.194 | 0.6.194 | none |
| 8 Dec 2026, Nick | Quest arrow | The arrow left the humstone; "Quest done" missing on the end card | before 0.6.193 | See CHANGELOG 0.6.193 | 0.6.193 | The quest arrow and goal markers |
| 8 Dec 2026, Nick | Dungeons | Dungeon monsters had their own life bar and moves | before 0.6.186 | See CHANGELOG 0.6.186 | 0.6.186 | Fighting |
| 8 Dec 2026, Nick | Controls | Mouse turning too fast | before 0.6.185 | See CHANGELOG 0.6.185 | 0.6.185 | Camera |
| 8 Dec 2026, Nick | Controls | Could not fight without a sword | before 0.6.184 | See CHANGELOG 0.6.184 | 0.6.184 | Fighting |
| 6 Dec 2026, Nick | Saves and sign-in | Cloud save failed for big games; the portal asked to sign in again | before 0.6.181 | See CHANGELOG 0.6.181 | 0.6.181 | Sign-in and the website |
| 6 Dec 2026, Nick | Dungeons | Untidy dungeon screen; the tiles room's numbers hidden under the floor stones | before 0.6.180 | Tiles drawn below the Underhum's floor stones | 0.6.180 | Things drawn on top of each other |
| 6 Dec 2026, Nick | Heroes and looks | The old hero showed before the 3D hero | before 0.6.179 | See CHANGELOG 0.6.179 | 0.6.179 | Start-up order and saved games |
| 6 Dec 2026, Nick | Quest arrow | The arrow did not lead where the child chose | before 0.6.178 | See CHANGELOG 0.6.178 | 0.6.178 | The quest arrow and goal markers |
| 6 Dec 2026, Nick | Dungeons | Camera shook below; balance stones covered the numbers | before 0.6.177 | Stones sat on the number's own pan | 0.6.177 | Camera; Things drawn on top of each other |
| 6 Dec 2026, Nick | Layout | The dungeon menu covered a phone's screen | before 0.6.176 | See CHANGELOG 0.6.176 | 0.6.176 | Phone, tablet and PC layouts |
| 5 Dec 2026, Nick | Controls | Mouse too fast on PC | before 0.6.174 | See CHANGELOG 0.6.174 | 0.6.174 | Camera |
| 5 Dec 2026, Nick | Dungeons | Steady camera, hidden statues, fighting below, a purple screen | before 0.6.171 | See CHANGELOG 0.6.171 | 0.6.171 | Camera |
| 5 Dec 2026, Nick | Dungeons | Statue hints did not help ("can't figure this one out") | before 0.6.170 | See CHANGELOG 0.6.170 | 0.6.170 | Hints, words and buttons |
