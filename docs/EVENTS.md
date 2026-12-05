# Tracking records: everything the game sends off the device

Nick's rule (23 Nov 2026): every feature records tracking events, for safety (backtracking, accountability, traceability). Records hold visit codes, world codes, counts and game words only, never a name typed by anyone and never anything typed. Each new kind of record is listed here in the same release. The privacy page (`www/privacy.html`) describes records by category (Nick's decision, 23 Nov 2026): a new kind that fits an existing row (for example a new gameplay record) needs no change to the page; a new kind of information, a new place it goes, or a new company that receives it gets new wording on the page in the same release, after Nick's yes.

`scripts/tests/events.test.mjs` reads the game file and fails when the game sends a record (an event kind, a database table, a database function, a shared-world message or a presence field) that is not in this file in backticks. For every row it also checks that the privacy-page row named in the last column exists on `www/privacy.html`. A row whose last column starts with **Not yet** is a known gap waiting for Nick's decision: the test lists it as "todo" and does not fail.

First listed: 23 Nov 2026, game 0.6.86, from the code (not from what the privacy page says).

## 1. Gameplay records: table `game_events`
Sent every 10 seconds and when the page closes. Each row: the event kind, game version, visit code (random each visit, never stored on the device), world code (4 letters), a short detail (at most 200 characters, game words and numbers only), and the time.

| Event kind | When | Detail | Privacy page row |
|---|---|---|---|
| `session_start` | The game opens | Game version | "Gameplay records" (named since 0.6.87) |
| `world_loaded` | A world is ready to play | How it was opened (new, saved, shared) and the world's seed number | "Gameplay records" (named since 0.6.87) |
| `world_joined` | A shared world is opened again from a saved game | "resume" | "Gameplay records" (named since 0.6.87) |
| `game_started` | The start questions are finished | Start mode chosen | "Gameplay records" |
| `hero_made` | The start questions are finished (0.6.125) | The hero picked: people, kind of hero, avatar number, face, hair colour and skin numbers, like `elf ranger avatar 5 face 2 hair 3 skin 4` (game words and numbers only, never the name; face, hair colour and skin since 0.6.161, SPEC-078). Since 0.6.126 (SPEC-060) the boy/girl/neither word is no longer recorded | "Gameplay records" |
| `hero_changed` | The hero's picture or name is changed in Settings (0.6.125) | `picture` with the same game words and numbers, `converted` with the 3D look given once to a hero saved before 0.6.161 (people, kind of hero, face, hair colour, skin), or `name rolled` / `name pieces` (never the name itself) | "Gameplay records" |
| `hero_tag` | The game's user name is made, once (0.6.125) | `made` (never the user name itself) | "Gameplay records" |
| `parent_names` | The grown-up turns typed names on or off, or takes a typed name back, in the parent area (0.6.125) | `typed on`, `typed off`, `typed name removed` | "Gameplay records" |
| `help_centre` | Get help (0.6.157, SPEC-081): the panel is opened, a help page is opened from the game, a problem is sent, a grown-up's message is sent, the day's messages are used up. The website's help pages send one when a page is opened (version `web`) | `panel`, `open playing game`, `open grownups game`, `problem stuck` (or `broken`, `lost`, `else`), `message playing` (or another topic), `limit`, `not sent offline`; on the website `open <section> <article>`. Never the message's words, never anything about the visitor | "Gameplay records" |
| `purchase_history` | Purchases and receipts (0.6.158, SPEC-080): the game's For grown-ups row opens the parent portal; on the website (version `web`) a receipt is opened, purchases are downloaded, a refund is asked (through Google Play or from us, with the reason from the list), the owner approves or refuses | `open game`, `open offline`; on the website `receipt`, `download`, `refund play`, `refund us mistake` (or another reason), `decided approved` or `decided refused`. Never an amount, an order number or anything about the family | "Gameplay records" |
| `purchase_started` | The purchase engine (0.6.159, SPEC-082): a grown-up tapped Buy in For grown-ups and passed the money check and the budget (written by our server, version `server`) | The product id, for example `supporter_monthly` | "Purchases (since 0.6.158)" |
| `purchase_completed` | Our server checked a purchase with Google Play and gave it, once (version `server`) | The product id, and `renewal` for a subscription's later months | "Purchases (since 0.6.158)" |
| `purchase_failed` | A Buy that did not go through: on the server (the budget, no budget, the currency, the money step, not offered) or in the game (stopped, offline, Google Play, pending, the server) | The product id and a reason from a list: `cancelled`, `step`, `budget`, `no_budget`, `currency`, `off`, `offline`, `not_app`, `google`, `not_paid`, `server`, `pending`. Never an amount or anything typed | "Gameplay records" |
| `subscription_state` | Google Play tells our server a subscription changed (renewed, payment problem, cancelled, ended), or a purchase was refunded (version `server`) | The product id and the state (`active`, `grace`, `hold`, `paused`, `cancelled`, `ended`, `pending`), or `refund` | "Purchases (since 0.6.158)" |
| `ai_talk_cost` | One live talk with Mirelo was answered by the AI (written by our server, version `server`; no live talk exists before SPEC-027's live talks) | The cost only, in Canadian dollars, for example `0.0123 cad`. Never what the child said or chose | "AI costs (since 0.6.159)" |
| `high_usage_flagged` | Once a month, our server lists a family whose AI cost in the last 30 days is above what their talks earned by more than the owner's line (version `server`). Nothing is sent to the family and nothing changes for them | `over 23%` (how far above) | "AI costs (since 0.6.159)" |
| `supporter_chest_opened` | Supporter packages (0.6.160, SPEC-083): a player opened the family's daily gift chest (written by our server, version `server`) | How many days it held, for example `1 day`, `3 days`. Never the hero or the family | "Supporter packages (since 0.6.160)" |
| `supporter_free` | The owner gave or ended free Supporter (version `server`), or a grown-up tapped "Write to us" under the offer in For grown-ups (game) | `granted cost` (or `school`, `tester`, `other`), `ended`; in the game `asked game`. Never the account | "Gameplay records" |
| `cloud_slot` | A grown-up used an extra cloud save in For grown-ups, Account (0.6.160, SPEC-083) | `save ok` (or `save locked`, `save failed`), `load`, `delete` | "Gameplay records" |
| `tutorial_step` | A step of Vital's first adventure is done (0.6.129, SPEC-041) | The step's id: `walk`, `turn`, `jump`, `dig`, `gem`, `build`, `bag`, `sword`, `finish`; with ` next` when the Next button was used | "Gameplay records" |
| `tutorial_done` | The first adventure is finished (0.6.129, SPEC-041) | Nothing | "Gameplay records" |
| `tutorial_skipped` | The first adventure is stopped with the box ticked, or the one-time offer is answered Not now (0.6.129, SPEC-041) | The id of the step it was stopped at, or `offer` | "Gameplay records" |
| `tutorial_again` | Play the help adventure again is tapped in Settings (0.6.129, SPEC-041) | Nothing | "Gameplay records" |
| `lesson_done` | A first-time lesson from Vital is done (0.6.129, SPEC-041) | The lesson's id: `swim`, `bagfull`, `quiz`, `home`, `save`, `market`; with ` next` when the Next button was used | "Gameplay records" |
| `tutorial_read` | Read to me is tapped on a step, a lesson or one of Vital's cards (0.6.129, SPEC-041; at most once a minute for the same one) | The step's or lesson's id, or `stop card`, `rest card`, `next card`, `start card`, `offer card`. Never the words read | "Gameplay records" |
| `vital_away` | Vital is sent to rest, or called back in Settings (0.6.129, SPEC-041) | `away` or `back` | "Gameplay records" |
| `parent_avatars` | The signed-in grown-up turns Neutral avatars on or off in the parent area (0.6.126, SPEC-060) | `neutral on`, `neutral off` | "Gameplay records" |
| `grownup_gate` | The grown-up PIN (0.6.146, SPEC-061; approved by Nick 1 Dec 2026): a PIN is chosen or changed, the parent area is opened with it, a wrong PIN is typed, the pad starts to rest, a new PIN is chosen after an unlock code or a Google sign-in | `pin set`, `opened`, `wrong`, `rested`, `reset by support`, `reset by sign-in`. Since 0.6.156 (SPEC-079 v4, approved by Nick 3 Dec 2026) also `words_passed`, `words_failed`, `words_rested` (the number-words check), `money_signin_asked`, `money_passed`, `money_pin_only`, `money_budget_set`, `money_budget_blocked` (the money level and the monthly budget), `reset_signin_only` (the Forgot the PIN? card of a device with a grown-up account), `reset_email_sent`, `reset_email_used`, `reset_portal_used`; the website sends `money_signin_asked`, `money_passed`, `money_budget_set` and `reset_portal_made` with version `web`. Never the numbers, the words, the PIN, a code or an amount. The outcome only: never the PIN, the reset code or the unlock code | "Gameplay records" |
| `parent_portal` | For grown-ups (0.6.148, SPEC-067; approved by Nick 1 Dec 2026): a part is opened, a part did not load, a change did not save, or the panel closed by itself. The website's parent portal sends the same record (version `web`) | `open home game tablet`: what (`open`, `fail`, `nosave`, `idle`), the part (`home`, `activity`, `limits`, `learning`, `account`, `owner`, `tiles`, `all`), `game` or `web`, and `phone`, `tablet` or `computer`. Counts only: nothing about the child or the account | "Gameplay records" |
| `parent_signin` | The website's parent portal only (0.6.150, SPEC-068; approved by Nick 1 Dec 2026): step 1 by Google or email, step 2 by app, email or backup code, a wrong code, a rest, set-up started or finished, a device trusted or forgotten, signed out everywhere, reset by support. Sent with version `web`; the game sends none | `step 2 app web phone`: the outcome, `web`, and `phone`, `tablet` or `computer`. Never a code, a key or the account | "Parent sign-in security (since 0.6.150)" |
| `opening_story` | The opening story (0.6.126, SPEC-059): the welcome and story end, are skipped or are played again, the start-menu offer is answered, Read to me is tapped (once per story), the arrival cards end or are skipped | `finished`, `skipped at card N` (0 is the welcome card), `replayed`, `offer yes`, `offer not now`, `read to me`, `arrival finished`, `arrival skipped at card N`. A count with its outcome only | "Gameplay records" |
| `power_up` | A power goes up a level | Power name and level | "Gameplay records" |
| `enemy_defeated` | A monster is defeated (alone or in a shared world) | Monster kind | "Gameplay records" |
| `world_entered` | This device is connected to its shared world's live channel (0.6.87) | None | "Gameplay records" |
| `world_players` | First list of players after connecting (0.6.87) | `players N`, this child included | "Gameplay records" |
| `player_joined` | Another device came into the world; recorded by the leading device only, so it is not counted twice (0.6.87) | Its visit code, `players N` | "Gameplay records" |
| `player_left` | Another device left the world; leading device only (0.6.87) | Its visit code, `players N` | "Gameplay records" |
| `world_left` | This device leaves a shared world: closing the game or Log off (0.6.87), or a grown-up turning playing together off (0.6.90). Best effort: a closing page may not send it | `players N` | "Gameplay records" |
| `share_reward` | A grown-up tapped Share the game in the parent area, or a share made on the parent stats page reached this saved game, and the share gems were added (once per saved game, 0.6.88) | `game` or `account`, and the number of gems | "Gameplay records" |
| `rate_opened` | A grown-up tapped Rate on Google Play in the parent area of the Android app and the game's Google Play page was asked for (0.6.130, SPEC-058; approved by Nick 1 Dec 2026). Nothing is given for it, and nothing is known about whether a rating was left | `row` or `card` (where it was tapped) | "Gameplay records" |
| `rate_card` | The rating card in the parent area of the Android app is shown, or answered (0.6.130, SPEC-058; approved by Nick 1 Dec 2026). Rate on Google Play on the card is counted as `rate_opened card` | `shown`, `later` (Remind me later, or the card closed another way) or `never` (Never again) | "Gameplay records" |
| `spawn_moved` | The character had to be moved so it was not inside the ground (0.6.87) | `start` or `up`, and `join` or `reload` | "Gameplay records" |
| `book_open` | The Ringbook was opened, or switched between its Trees and Bushes sides (0.6.135, SPEC-065; bushes since 0.6.154). At most once in 10 minutes | `trees` or `bushes` | "Gameplay records" |
| `badge_earned` | A badge was earned (0.6.133, SPEC-070): the set and the level number only. One record for every badge set (quiz, Mirelo, trader, trees, castle) | for example `quiz 3`, `trees 1` | "Gameplay records" |
| `look_earned` | A look was earned (0.6.133, SPEC-066): the first is the leaf hat at the first tree badge | the look's game word, for example `hat_leaf` | "Gameplay records" |
| `trunk_moved` | The character was inside a solid tree trunk (a game saved before the real trees, 0.6.132, SPEC-063) and was moved beside it. At most once in 10 minutes | `hero` | "Gameplay records" |
| `friend_newer` | A friend in the same shared world has a newer game version (0.6.132). Since 0.6.141 this device then leaves the live world until it updates or plays on its own (same version to play together, Nick's rule of 2 Dec 2026). At most once an hour | this device's game version and the newer one (`0.6.140 needs 0.6.141`) | "Gameplay records" |
| `friend_older` | A friend in the same shared world has an older game version, or sends none (0.6.141): this device plays on without them and says once that a friend needs to update. At most once an hour | this device's game version | "Gameplay records" |
| `version_alone` | The child tapped Play on my own on the "Your friends have a newer version" card (0.6.141): the world stays on this device, its code is cleared | this device's game version | "Gameplay records" |
| `frame_rate` | While the game is played and shown, after 1 minute and then every 5 minutes (0.6.139; asked for by Nick 1 Dec 2026, to see whether the new trees slow devices down) | `fps A low L trees N home H tris Tk S P`: the average and slowest frame rate of the 2-second samples, how many real trees stand within 24 blocks, the tree home there (forest, taiga, grassland, cold-edge or none), thousands of triangles drawn, the kind of screen (phone, tablet or computer) and app or web. Numbers and game words only: no device model, no screen size | "Gameplay records" |
| `map_opened` | The map is opened; at most once a minute (`logOnce`, 0.6.87) | `players N` | "Gameplay records" |
| `log_opened` | The world's log is opened; at most once a minute (`logOnce`, 0.6.87) | `notes N` | "Gameplay records" |
| `together_switch` | A grown-up signed in with Google changes Playing together in the parent area (0.6.90, SPEC-039; approved by Nick 24 Nov 2026) | `on` or `off` | "Gameplay records" |
| `economy_session` | Once per play session (0.6.109, SPEC-050 part K; count-only records approved by Nick 27 Nov 2026): when the game closes, after 10 minutes in the background, or every 30 minutes of play. Sent with no visit code and no world code | Gems earned per reason (quiz, monster, mining, pickup, selling, share_reward...), gems spent per part, gems held as a band (0-99, 100-999, 1000-9999, 10000+), play time as a band (<10, 10-30, 30-60, >60 minutes). Nothing about the child | "Gameplay records" |
| `mission_taken` | A child takes a vendor's mission (0.6.114, SPEC-050 part C; within Nick's yes to build all of EPIC-1, 29 Nov 2026) | The vendor, the kind of mission and its difficulty, for example `blacksmith riddle medium` | "Gameplay records" |
| `mission_done` | A mission is handed over and its gems are given (0.6.114, SPEC-050 part C) | The vendor, the kind and the difficulty | "Gameplay records" |
| `mission_given_back` | A child gives a mission back (0.6.114, SPEC-050 part C) | The vendor and the kind | "Gameplay records" |
| `mission_riddle` | A mission's riddle is answered to the end (0.6.114, SPEC-050 part C). The questions and answers are never sent | The vendor, who asked it (`tilla`, `stan`, `nell` or `stall`) and how many questions | "Gameplay records" |
| `look_changed` | A child changes their skin, hair or clothes colour in My looks, at most once a minute for each (0.6.115, SPEC-050 part D) | Which choice: `skin`, `hairC`, `hairS`, `shirt`, `pants`, `shoes` or `belt` | "Gameplay records" |
| `look_bought` | A child buys a look (0.6.115: a colour from the Dyer, SPEC-050 part D; 0.6.116: a cape, hat, pet or sparkle trail from the Tailor, part G; 0.6.140: sky goggles or the brass backpack from Ottie's workshop) | The vendor and the look, for example `dyer dye_red`, `tailor hat_fine_1` or `workshop hat_goggles` | "Gameplay records" |
| `castle_gift` | A child gives gems or blocks to a castle's restoration project (0.6.117, SPEC-050 part H) | The project, `gems` or `blocks`, and how many, for example `bridge gems 50` | "Gameplay records" |
| `castle_step` | A restoration step is finished, on every device that sees it (0.6.117, SPEC-050 part H) | The project and the step, for example `hall 3` | "Gameplay records" |
| `bag_binned` | A child throws away chosen things from the bag (0.6.119, SPEC-050 part I) | How many kinds of thing, for example `things 3` | "Gameplay records" |
| `parent_request` | A child taps Ask a grown-up, with a grown-up signed in (0.6.120, SPEC-052) | The vendor only, for example `dyer` | "Gameplay records" |
| `parent_answer` | The game receives a grown-up's answer (0.6.120, SPEC-052) | `yes` or `no` | "Gameplay records" |
| `safety_reminder` | The Playing together card is shown, the first time a shared world would start on this device, and when OK is tapped (0.6.90, SPEC-039; approved by Nick 24 Nov 2026) | `shown` or `closed` | "Gameplay records" |
| `dragon_landed` | A dragon lands to eat, at most once a minute (0.6.94, SPEC-033; approved by Nick 24 Nov 2026) | The dragon's kind and what it landed for: `tree`, `rest` or `fish` (0.6.95, SPEC-036), for example `wyvern fish` | "Gameplay records" |
| `animal_fact` | A child taps a bird and its card opens (since 0.6.154 also a bush, `bush_` and its number in the bush table, or a stump, `stump`), at most once a minute (0.6.98, SPEC-037; approved by Nick 24 Nov 2026); since 0.6.134 (SPEC-064, Nick's yes of 1 Dec 2026) also a tree, with the tree kind in place of the bird kind; since 0.6.137 (Nick's request of 1 Dec 2026) also a snow lands thing (snowy spruce, rock spire, frozen pool, ice slabs, ice crystal, elk, snowman), as `snow_` and its kind | The bird, tree or snow thing kind, the fact's number (or `none`) and the reading band, for example `penguin 41 band2`, `tree_36 none band3` or `snow_elk s-elk-1 band2` | "Gameplay records" |
| `tree_chopped` | A child chops a tree (0.6.153, Nick's idea of 2 Dec 2026) | The tree kind and how, for example `tree_12 axe` or `tree_12 hand` | Approved by Nick on 2 Dec 2026 (track almost everything). "Gameplay records" |
| `fact_failover` | A bird's card had to use a fact that comes with the game, because this device has no downloaded fact for that bird; at most once in 10 minutes (0.6.102; asked for by Nick 25 Nov 2026) | The bird kind, `empty` (nothing downloaded) or `flagged` (all flagged here), and `all-seen` when every built-in fact of that bird has been shown | "Gameplay records" |
| `teacher_talk` | A talk with Teacher Mirelo starts, ends or is closed (0.6.103, first part of SPEC-027; for now only with the owner's preview switch in the parent area) | The subject (`words` or `math`), `start built-in`, or `end`/`closed` with how many puzzles were right first time and how many replies were tapped, for example `math end right3 replies9` | "Gameplay records" |
| `teacher_lessons_cap` | A child has heard every built-in lesson for a subject at their ten levels, so the lessons start again; at most once in 10 minutes (0.6.103; asked for by Nick 25 Nov 2026) | The subject and the row of ten levels, for example `math row3` | "Gameplay records" |
| `signin_app` | A grown-up taps Sign in with Google in the parent area inside the Android app (0.6.105; asked for by Nick 25 Nov 2026) | How it went, in one of these words: `ok`, `no token`, `refused`, `closed or failed`, `not set up`. Never the account | "Gameplay records" |
| `signin_web` | A grown-up comes back to the game in a browser after tapping Sign in with Google in the parent area (0.6.127; asked for by Nick 1 Dec 2026) | How it went, in one of these words: `back` (signed in, the parent area opened again), `not signed in`, `too late`. Never the account | "Gameplay records" |
| `report_sent` | A child sends a report (0.6.91, SPEC-038; approved by Nick 24 Nov 2026) | Kind and category only (for example `build rude`) | "Gameplay records" |
| `player_hidden` | A child hides a player after reporting them, on this device until leaving the world (0.6.91, SPEC-038; approved by Nick 24 Nov 2026) | `hidden N` (a count only) | "Gameplay records" |
| `multiplayer_stopped` | This visit finds that the owner stopped multiplayer for it (0.6.91, SPEC-038; approved by Nick 24 Nov 2026) | Days left, or `until lifted` | "Gameplay records" |

Since 23 Nov 2026 the "Gameplay records" row on the privacy page describes these records by category (with examples), says the world code is kept with each record, and gives safety as the reason. It no longer lists every kind by name. The world's log itself (the join and leave notes) is not sent: it stays in memory on the device.
| `post_visited` | A child comes near a trading post for the first time (0.6.121, SPEC-051) | The kind of post: `road` or `hut` | "Gameplay records" |
| `trade_lesson` | The Smart trader lesson is finished (once) | `done` | "Gameplay records" |
| `trade_listed` | A child puts something up at a trading post | `gems` or `swap` | "Gameplay records" |
| `trade_done` | A child buys or swaps at a trading post | `sale`, `swap` or `ask` (waits for a grown-up) | "Gameplay records" |
| `game_move` | A child sends something to another of the family's games | How many things, for example `things 1` | "Gameplay records" |
| `chest_take` | A child takes something out of the Keeper's chest (0.6.121, SPEC-054) | Why it was there, for example `listing_expired` | "Gameplay records" |
| `keeper_request` | A child takes a keeper's request | `bring`, `learn` or `magic` | "Gameplay records" |
| `toy_found` | A keeper gives a toy | The toy, for example `kite` | "Gameplay records" |
| `post_arrow` | A child taps Show the way to a trading post on a castle board (0.6.122, SPEC-051) | `road` | "Gameplay records" |
| `sky_ticket_earned` | A hero gets a sky ticket without buying it (0.6.140, SPEC-073) | How: `first`, `chore` or `mission` | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `sky_ticket_bought` | A hero buys a sky ticket (0.6.140, SPEC-073) | `gems` (`topup` once ticket packs exist, after the purchase flow) | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `sky_chart_found` | A hero finds one of Hesper's sky charts (0.6.140, SPEC-073) | How many this hero has found, for example `2` | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `tour_boarded` | A hero boards the Skyround (0.6.140, SPEC-074; by walking aboard since 0.6.145) | Where: the harbour's number in the world, for example `h1`, or since 0.6.145 the island's game word (for example `kettlecloud`), or `air` | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `tour_left` | A hero leaves the Skyround (0.6.140, SPEC-074) | `stop` or `jump` | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `island_visited` | A hero stands on a sky island for the first time (0.6.140, SPEC-076) | The island's game word, for example `kettlecloud` | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `sky_challenge_done` | A hero opens a sky challenge's chest and gets gems (0.6.140, SPEC-076) | `first` or `day` | Approved by Nick on 2 Dec 2026 (privacy review); sent since then (owner's switch `sky_records` is 1, migration 0034). "Gameplay records" |
| `sky_good_bought` | A hero buys a glider, a glider upgrade or a spare umbrella at Ottie's workshop (0.6.147; recorded as `look_bought` from 0.6.140 to 0.6.145, though they are not looks) | The thing, for example `glider_2` or `umbrella` | Approved by Nick on 2 Dec 2026 (records kept the same way); sent while the owner's switch `sky_records` is 1. "Gameplay records" |
| `captain_asked` | A hero asks the captain at the wheel a question (0.6.147) | The question's game word: `where`, `off`, `about` or `steer`; at most once a minute for each | Approved by Nick on 2 Dec 2026; sent while the owner's switch `sky_records` is 1. "Gameplay records" |
| `quests_opened` | A hero opens the Quests tab in the Activity log (0.6.163, SPEC-085), at most once a minute | none | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `quest_started` | A hero taps Go on the Quests tab (0.6.163, SPEC-085) | The source and time label: `daily 10`, `daily 30`, `daily 60`, `special sp` or `team 30` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `quest_refreshed` | A hero shuffles a dungeon's rooms on the Quests tab (0.6.163, SPEC-085) | The dungeon's game word and how many times today, for example `clinkety 2` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `daily_all_done` | A hero finishes today's 3 and the special quest: the Golden glow (0.6.163, SPEC-085) | none | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `dungeon_found` | A hero finds a dungeon's humstone (0.6.163, SPEC-086) | How: `walked`, `hint` or `dug` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `dungeon_entered` | A hero goes down a humstone (0.6.163, SPEC-086) | The dungeon's game word, the band, the setting and `solo` or the team size, for example `clinkety Toe-deep bold solo` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `tries_used` | A run starts and uses one of the day's tries (0.6.163, SPEC-086) | How many tries today, for example `3` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `floor_cleared` | A hero clears a floor below (0.6.163, SPEC-086) | The dungeon's game word and the floor, for example `runeround 4` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `run_ended` | A run below ends (0.6.163, SPEC-086) | How (`completed`, `sealed`, `left` or `defeated`), floors cleared, minutes and the time label (`10`, `30`, `60`, `sp` or `dive`) | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `dungeon_level_up` | A hero reaches a new Delving level (0.6.163, SPEC-086) | The level, for example `5` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `hint_heard` | A character gives a hint about a humstone (0.6.163, SPEC-086) | Who: `vital`, `mirelo`, `captain`, `keeper`, `smith` or `dunna` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `bag_sealed` | A hero seals the dungeon bag at a rest stone (0.6.163, SPEC-086) | The dungeon's game word and the floor | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `dungeon_monster` | A hero sends a monster below home (0.6.163, SPEC-086), at most once every 5 seconds | `rattler` or `note` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `puzzle_solved` | A hero solves a puzzle room (0.6.163, SPEC-087) | The room kind, its school subject, seconds taken and `hint` or `nohint`, for example `levers Logic 95 nohint` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `room_rejected` | The game throws a room away before showing it (0.6.163, SPEC-087) | The room kind, the floor and the reason (`proven impossible` or `too long to check`) | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `secret_room_solved` | A hero cracks a secret room (0.6.163, SPEC-087) | The floor | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `dungeon_setting_changed` | A grown-up changes the Dungeons controls in the game (0.6.163, SPEC-090) | `gentle`, `bold`, `daring`, `dungeons on` or `dungeons off` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `dungeon_setting_picked` | A child picks Gentle, Bold or Daring at a humstone or a rest stone (0.6.163, SPEC-090) | `gentle`, `bold` or `daring` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `points_earned` | A hero earns dungeon points at the end of a run (0.6.164, SPEC-089) | The points and `run` or `replay`, for example `25 run` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `leaderboard_opened` | A hero opens the leaderboards (0.6.164, SPEC-089; only once the owner turns them on) | `day`, `week` or `month`, at most once a minute | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `leaderboard_on` | A grown-up turns the leaderboards on for their child (0.6.164, SPEC-089) | none | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `leaderboard_off` | A grown-up turns the leaderboards off (0.6.164, SPEC-089) | none | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `team_door` | A hero taps Ready at a team humstone, or a team run starts (0.6.165, SPEC-088) | `waited` or `opened` and how many heroes, for example `opened 3` | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |
| `team_run_ended` | A team run ends for this hero (0.6.165, SPEC-088) | How (`completed`, `sealed`, `left` or `defeated`) and the team size | Waits for Nick's privacy review; sent only while the owner's switch `dun_records` is 1 (0 to start). "Gameplay records" |

## 2. Error reports: table `game_errors`
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `game_errors` | A JavaScript error, a failed promise, a failed shared-world connection, or a caught error in the wizard, the shared world, drawing, castle life or dragons | Game version, visit code, message (500 characters), where it happened (80 characters), and the **stack trace** (2000 characters: the game's own code lines); since 0.6.144 also `report_id` (the report's number, made on the device, so it is stored once), `seen_at` (when the device saw it) and `via` (`game` or `backup`). Sent by the safety net at the top of the page, which keeps reports on the device (`kidsgame.errq`, 30 at most) until they are delivered; the same error once a visit, 20 reports a visit at most. Errors before the game has finished starting have where `startup ...`; a game not started after 90 seconds sends `startup slow` | "Error reports" |
| `error_report_backup` | 0.6.144: a `game_errors` report that the database did not take (the database could not be reached). Sent to the website, `dreneric.com/api/report`, which tries the database itself and otherwise keeps the report in its private backup store (Vercel Blob) until `/api/report-sync` moves it in (daily, and from the admin page) | The same report, with `via: 'backup'` | "Error reports" |

## 3. Enemy debug log: table `debug_log`
Sent every 10 seconds. World code, game version, kind, position rounded to 0.1, and a short reason with the monster kind. No visit code. Kept 30 days (owner can change it).

| Kind | When | Privacy page row |
|---|---|---|
| `enemy_off_map` | A monster leaves the map | "Enemy debug log" |
| `corpse_void` | A defeated monster's body falls into the void | "Enemy debug log" |
| `corpse_unsupported` | The ground under a resting body is dug out | "Enemy debug log" |

## 4. Worlds: database functions
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `world_create` | A new shared world is made | World code, the world's blocks | "Shared world" |
| `world_save` | A shared world's changes are saved | World code, the world's blocks, a save stamp; since 0.6.117 (SPEC-050 part H) also each castle's restoration steps and the gems and blocks given so far (counts only, no player) | "Shared world" |
| `world_get` | A shared world is opened by its code | World code (read only) | "Shared world" |
| `report_add` | A child sends a report (0.6.91, SPEC-038). Kept up to the owner's period (12 months to start), then deleted automatically; only the owner's account reads it | Kind, category; for an AI line its number; for a build the world code, place, direction looked and blocks changed nearby; for a player their visit code; this visit code; the time. Nothing typed, no name, no picture | "Reports (since 0.6.91)" |
| `report_delete_mine` | Delete my data on a device (0.6.92, SPEC-010): deletes the reports that device sent | The keys the server gave that device for its reports. Nothing else | "Reports (since 0.6.91)" |
| `reports_purge` | Called by `report_add` and the owner's page: deletes reports older than the keep period. Sends nothing about the player | None | "Reports (since 0.6.91)" |
| `mp_stop_until` | Before joining or sharing a world, and once a minute in a shared world (0.6.91, SPEC-038): has the owner stopped multiplayer for this visit? | This visit code (read only) | "Reports (since 0.6.91)" |
| `server_now` | When the game opens and every 10 minutes (0.6.109, SPEC-050 part K): the database's clock, so timed things cannot be cheated by moving the device clock | None: the answer is the time | "Gameplay records" |
| `pin_unlock_check` | A grown-up types an unlock code on the Forgot the PIN? card (0.6.146, SPEC-061) | The unlock code and this device's reset codes from the last days (at most 5), random letters and numbers that say nothing about the device or the player. The answer is ok, used, old or no | "Grown-up PIN (since 0.6.146)" |
| `pin_unlock_check_by` | Since 0.6.156 (SPEC-079): the same check as `pin_unlock_check`, answering which way the unlock code was made (by support or in the parent portal) | The same as `pin_unlock_check` | "Grown-up PIN (since 0.6.146)" |
| `pin_reset_note` | The Forgot the PIN? card shows a reset code (0.6.156, SPEC-079) | This device's random code and the reset code. The server keeps both only as scrambled forms, with one yes or no: does this device have a grown-up account | "Grown-up PIN (since 0.6.146)" |
| `pin_device_link` | A grown-up signs in behind the PIN on this device (0.6.156, SPEC-079) | This device's random code (kept by the server only as a scrambled form), with the grown-up's own sign-in | "Grown-up PIN (since 0.6.146)" |
| `grownup-pin` (server function, `email`) | A grown-up taps Email me a code on the Forgot the PIN? card (0.6.156, SPEC-079) | This device's random code only. The server emails a 6-digit code to the sign-in address of the grown-up linked to this device, at most 3 an hour, and keeps the code only as a scrambled form | "Grown-up PIN (since 0.6.146)" |
| `pin_email_check` | The grown-up types the emailed code (0.6.156, SPEC-079) | This device's random code and the 6 digits. The answer is ok, used, old or no | "Grown-up PIN (since 0.6.146)" |
| `money_step_begin` | A money step starts: a real-money purchase, or a budget raised or Fewer requests turned on (0.6.156, SPEC-079) | Nothing: the answer is a random step code | "Grown-up PIN (since 0.6.146)" |
| `money_step_finish` | After the grown-up signed in again for a money step (0.6.156, SPEC-079) | The step code, with the grown-up's sign-in; the server reads the time of the sign-in from the sign-in itself | "Grown-up PIN (since 0.6.146)" |
| `money_step_pin` | A purchase with Fewer requests within my budget on (0.6.156, SPEC-079) | The step code and the purchase's price, with the grown-up's sign-in | "Parent limits and requests (since 0.6.120)" |
| `money_status` | For grown-ups, Limits and safety, and the parent portal (0.6.156, SPEC-079) | Read only, with the grown-up's sign-in: the budget, its currency, Fewer requests, Spent and Left this month | "Parent limits and requests (since 0.6.120)" |
| `support-message` (server function) | Settings, Get help (0.6.157, SPEC-081): a child taps a problem and Send, or a grown-up (after the PIN) sends a message. At most 3 a device a day | This device's random code, the kind and topic, the game version, the kind of device (phone, tablet or computer), the grown-up's sign-in when there is one; for a grown-up only, the typed message (up to 1,000 characters). The server emails the support inbox with the family's grown-up account; it keeps a note (device code scrambled, account, kind, topic, time, never the words) for 30 days | "Support messages (since 0.6.157)" |
| `help_popular` | The help home page (0.6.157, SPEC-081), on the website only: the most opened help pages | Nothing: the answer is a list of article names and counts | "Gameplay records" |
| `claim_grant` | A parent is signed in and the game adds a gem gift that carries a one-time key, such as the share reward (0.6.109, SPEC-050 part K): has this key been used before? | The one-time key only. Nothing about the player | "Gameplay records" |
| `world_restores_get` | When a shared world is opened, and when the owner's page says so (0.6.91, SPEC-038): the owner's "put the land back" steps for this world | World code (read only) | "Shared world" |

| `dungeon_run_add` | A finished dungeon run, only while the owner's `lb_on` is 1 and the grown-up turned Leaderboards on (0.6.164, SPEC-089, migration 0046, not applied) | The game's id and secret, the dungeon's game word, time label, band, shuffles, floors, minutes and the time guess; the server works out the points | Not yet: the privacy page row "Leaderboards" comes with Nick's privacy review |
| `dungeon_board_top` | The leaderboards are opened (0.6.164, SPEC-089) | The period (day, week or month); the answer is game-made user names and points only | Not yet: the privacy page row "Leaderboards" comes with Nick's privacy review |
| `dungeon_board_mine` | The leaderboards are opened (0.6.164, SPEC-089) | The game's id and secret and the period; the answer is this game's place | Not yet: the privacy page row "Leaderboards" comes with Nick's privacy review |


## 5. Cloud save: table `cloud_saves` (parent signed in only)
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `cloud_saves` | Every 30 seconds and when the page closes, while a parent is signed in with cloud save on; read on load; deleted on request | The parent account's id, the saved game, the time | "Parent sign-in and cloud save" |

## 5c. Parent controls: tables `parent_settings` and `parent_requests` (parent signed in only, 0.6.120, SPEC-052)
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `parent_settings` | Written by the parent portal when a signed-in grown-up saves their limits; read by a game signed in to the same account when it opens and every minute | The parent account's id, the limits and switches, the email choices, whether the Set up card was seen | "Parent limits and requests (since 0.6.120)" |
| `parent_settings` (`together`, `dragons`, `calm`, `power_ups`, `learn`, `changed_from`, `changed_device`) | One store of settings (0.6.148, SPEC-067, migration 0037): a signed-in grown-up changes Playing together, Dragons, Calm motion or Power-ups in the game's For grown-ups panel or on the website, or chooses a Learning level on the website; read by a game signed in to the same account when it opens and every minute | The parent account's id, the switch or level, `website` or `game`, and `phone`, `tablet` or `computer`. Nothing about the child | "Parent limits and requests (since 0.6.120)" |
| `parent_settings` (`money_budget`, `money_currency`, `money_fewer`, `money_tz`) | Monthly budget for real money and Fewer requests within my budget (0.6.156, SPEC-079, migration 0040): set by a signed-in grown-up in the game's For grown-ups or on the website. A first or higher budget and the switch turned on need a new sign-in (checked by the database) | The parent account's id, the budget in cents, its currency, the switch and the grown-up's time zone (for the calendar month) | "Parent limits and requests (since 0.6.120)" |
| `purchases`, `refund_requests` (website only, signed in) | The parent portal's Purchases (real money) and the owner's Refund requests card (0.6.158, SPEC-080, migration 0042). Written only by our server from Google Play's verified information; the website reads the grown-up's own rows and asks for refunds (`refund_ask`) | Read: order number, item, game's preset hero name, price, tax, total, currency, who approved and how, state, dates. A refund request: the purchase and a reason from a list | "Purchases (since 0.6.158)" |
| `products` (read), `grants_mine`, `engine_mine` (signed in), `purchase-engine` (server function) | The purchase engine (0.6.159, SPEC-082, migration 0043). For grown-ups, Account, Support the game reads the products the owner offers; Buy sends the product, Google Play's price in the grown-up's currency (for the monthly budget) and the money step to `purchase-engine` (`start`), then Google Play's purchase token (`verify`). When a grown-up signs in, and every 15 minutes, the game reads what the server gave the account (`grants_mine`) and the grown-up's subscriptions and talks left (`engine_mine`). Google Play's notices go straight to our server (Pub/Sub), never through the game | Sent: product id, price in cents and currency, the money step code, the purchase token, the grown-up's sign-in. Read: grant keys, gems, taken back or not; subscription states and end dates; talks left. Our server keeps: Google's purchase token (server only), a random code for the grown-up account that Google Play carries back (`buyers`), the Buy that started it, the subscription state, what was given (`family_grants`), talks left (`talk_balances`). Never anything about the child | "Purchases (since 0.6.158)" |
| `ai_costs`, `ai_cap`, `ai_flags` (server only) | Mirelo's live talks (0.6.159, SPEC-082 part E, migration 0043): each live talk's token counts and cost, the game's monthly AI cap, and families flagged for high usage. Read only by the owner's AI costs card | The grown-up account, the product the talk came from, the model, tokens in and out, the cost. Never what the child said or chose | "AI costs (since 0.6.159)" |
| `supporter_mine`, `supporter_chest_peek`, `supporter_chest_open`, `supporter_chests_back`, `supporter_slot_put`, `supporter_slot_get`, `supporter_slot_drop` (signed in) | Supporter packages (0.6.160, SPEC-083, migration 0044). When a grown-up is signed in on the game (and every 15 minutes) it reads the family's Supporter state and extra saves, and asks whether a chest is waiting for this hero; the child's tap on Chest opens it; chests of a refunded period are read to take their gems back; a grown-up's Save here, Load and Delete in Account. The website's Activity reads `supporter_mine` for the history days and the note before extra saves are deleted | Sent: the hero's random game id (scrambled on the server, the same id the game already uses for one-time gem keys), the save slot number and the saved game. Read: the state, chests and gems, the saved games. Our server keeps (`supporters`, `supporter_heroes`, `supporter_chests`, `cloud_save_slots`): the account, the state, the free-grant reason, the scrambled player code with first and last chest days, each chest's day, days and gems, the extra saves | "Supporter packages (since 0.6.160)" |
| `parent_changes` | Read in Account (game and website) by the signed-in grown-up: every change to a control, made by the database from `parent_settings` (0.6.148, SPEC-067). Kept the owner's portal_days (90 to start) | Read only: the control, old and new value, when, from the website or the game, the kind of device | "Parent limits and requests (since 0.6.120)" |
| `parent_requests` | Made by a game signed in to the grown-up's account when the child taps Ask a grown-up; answered in the parent portal; marked done by the game | The parent account's id, the thing's id and name in game words, its gems, the answer and its time | "Parent limits and requests (since 0.6.120)" |


0.6.163 (SPEC-090, migration 0045): `parent_settings` also keeps `dungeon_max` (gentle, bold or daring) and `dungeons_on`, the grown-up's Dungeons controls. Without a grown-up signed in they stay on the device.

## 5d. Trading posts and the Keeper's chest: database functions (0.6.121, SPEC-051, SPEC-054)
Tables `trade_games`, `chest_lines`, `trade_keys`, `trade_listings`, `trade_offers`, `trade_owed`, `trade_log`, `trade_world_links`, `trade_settings`, `trade_pauses`, `trade_alerts` and `trade_rate` (migration 0027) are reached only through these functions. Trades are kept 90 days.
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `trade_register` | The first time a saved game is online at a trading post: makes its trading record | A long random secret made on the device (only its hash is kept), the game's name (made by the game), its world code, the starter tools' ids and a random code made on this device so games on the same device can send things to each other | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_hello` | When the game opens online and every 2 minutes | The game's id and secret, its name and world code. The answer: gems owed from sales, short lines from the keeper, how many things wait in the chest, and the trading settings | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `chest_list` | The Keeper's chest is opened | The game's id and secret (read only) | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `chest_take` | A thing is taken out of the chest | The game's id and secret, the chest line | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `chest_put` | A thing is put in the chest (storage, a bag-full purchase or a keeper's reward) | The game's id and secret, the thing in game words (its kind, number, level and uses), why, and a one-time key | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_list_put` | A thing is put up on a shelf | The game's id and secret, world code, post, the thing in game words, the price in gems or the swap wanted, its usual value and a one-time key | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_shelf` | A post's shelf is looked at | The game's id and secret, world code and post (read only). The answer shows other games' names (made by the game), never anything typed | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_mine` | My items is opened | The game's id and secret (read only) | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_take_back` | A thing is taken back from a shelf | The game's id and secret, the shelf line | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_buy` | A child buys or swaps | The game's id and secret, the shelf line, the thing given in a swap, the trade's value and a one-time key. A big trade becomes a request for the grown-up | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_family` | My games is opened | The game's id and secret (read only): the other games of the same grown-up or device | "Trading posts and the Keeper's chest (since 0.6.121)" |
| `trade_move` | A thing is sent to another of the family's games | The game's id and secret, the other game's id, the thing and a one-time key | "Trading posts and the Keeper's chest (since 0.6.121)" |

## 5e. User names and typed hero names: database functions (0.6.125, migration 0029)
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `hero_tag` | The first time the game is online after the hero is made (then never again) | The game's id and secret, and the start of the user name made from the game's rolled name (like `lady-talia`). The answer: the user name with 4 random digits | "User names and typed hero names (since 0.6.125)" |
| `parent_requests` (kind `name`) | The child taps Ask a grown-up on a typed hero name, only when the grown-up signed in on that device turned typed names on | The parent account's id, `name:` and the game's id, the typed hero name (checked on the device and again on the server) | "User names and typed hero names (since 0.6.125)" |
| `hero_name_set` | After the grown-up said yes | The game's id and secret. The answer: the approved name and a random key | "User names and typed hero names (since 0.6.125)" |
| `hero_name_off` | The grown-up takes the typed name back, or turns typed names off | The game's id and secret | "User names and typed hero names (since 0.6.125)" |
| `hero_names` | A friend in a shared world sends a key | Up to 20 keys. The answer: the approved names for them, nothing else | "User names and typed hero names (since 0.6.125)" |
| `hero_forget` | Delete my data | The game's id and secret, for each saved game on the device: its user name, typed name and name requests are deleted | "User names and typed hero names (since 0.6.125)" |
| `parent_settings` (`own_names`) | The grown-up turns typed names on or off (parent area or portal) | The parent account's id and the switch | "User names and typed hero names (since 0.6.125)" |
| `parent_settings` (`neutral_avatars`) | The grown-up turns Neutral avatars on or off (parent area or portal; 0.6.126, SPEC-060, migration 0030). Read by a game signed in to the same account when it opens and every minute | The parent account's id and the switch | "Parent limits and requests (since 0.6.120)" |

## 5b. Share the game: table `parent_shares` (parent signed in only, 0.6.88, SPEC-030)
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `parent_shares` | Written by the parent stats page when a signed-in parent taps Share the game; read by a game signed in to the same account in the parent area, to give the share gems once | The parent account's id and the date. Nothing about who the link went to, or whether it was sent or opened | "Share the game" |

## 6. Owner settings read when the game opens: table `game_settings` (read only, nothing sent about the player)
| Record | Fields read | Privacy page row |
|---|---|---|
| `game_settings` | Castle spacing, quiz settings, merchant prices, guards and carts, forced-update days | "World record" |
| `market_catalog` | Read only (0.6.109, SPEC-050 part K), when the game opens and every 5 minutes: the owner's list of goods and prices. Nothing about the player is in the request | "World record" |
| `market_settings` | Read only (0.6.118, SPEC-050 part J), when the game opens and every 5 minutes: the owner's Market prices, steps, amounts and times (key and number). Since 0.6.130 (SPEC-058) also the owner's Rate the game switches and numbers (`rate_on`, `rate_card`, `rate_opens`, `rate_days`, `rate_later`, `rate_year`). Nothing about the player is in the request | "World record" |
| `bird_facts` | Read only (0.6.98, SPEC-037): the numbers of the approved bird facts, then the facts this device does not have yet, always all five reading versions. Nothing about the player is in the request | "Bird, tree and bush facts" |

## 7. Shared world live messages (not stored on our servers)
Sent over the shared world's live connection to the other devices in that world only. Each carries the sender's visit code.

| Message | What it carries | Privacy page row |
|---|---|---|
| `block` | A block placed or dug: position and block type | "Shared world" |
| `ws` | The leading device's world state: monsters, carts and guards, their places and life, a clock | "Shared world: game things (since 0.6.81)" |
| `hit` | A hit on a monster: monster id and damage | "Shared world: game things (since 0.6.81)" |
| `defeat` | A monster defeated: id, place, how the reward is shared | "Shared world: game things (since 0.6.81)" |
| `drop` | A thing dropped on the ground: place and id | "Shared world: game things (since 0.6.81)" |
| `drops` | All things on the ground | "Shared world: game things (since 0.6.81)" |
| `pick` | Asking to pick a thing up | "Shared world: game things (since 0.6.81)" |
| `taken` | Who picked a thing up (visit code) | "Shared world: game things (since 0.6.81)" |
| `give` | A gift to a castle's restoration (0.6.117, SPEC-050 part H): the castle, the project, gems or blocks, how many and the step it was for (no player name) | "Shared world: game things (since 0.6.81)" |
| `chop` | A tree chopped (0.6.153): the tree's place (two numbers), so every device shows the stump | "Shared world: game things (since 0.6.81)" |
| `snap` | Things on the ground and the eaten trees, for a device that just joined | "Shared world: game things (since 0.6.81)" |
| `snapreq` | Asking for a `snap` | "Shared world: game things (since 0.6.81)" |
| `eat` | A dragon comes down: to eat a tree, to rest, or to catch a fish (0.6.95: a place and a time in the game, what for, how long) | "Shared world: game things (since 0.6.81)" |

Sent by the owner's admin page only, never by a game (0.6.91, SPEC-038). A game that receives one asks the server before doing anything:
| Record | When | Fields | Privacy page row |
|---|---|---|---|
| `mpstop` | The owner stopped multiplayer for a visit code in that world | `code`: the visit code | "Reports (since 0.6.91)" |
| `restore` | The owner put the land back in a 32 by 32 box of that world | None | "Shared world" |

## 8. Shared world presence (not stored on our servers)
Each device in a shared world sends this about its own player twice a second to the other devices in that world, keyed by the visit code.

| Field | What it is | Privacy page row |
|---|---|---|
| `name` | The character's name, from the preset list | "Your character in a shared world" |
| `race` | The character's look (human, elf or dwarf) | "Your character in a shared world" |
| `sex` | The character's clothes choice from the start questions | "Your character in a shared world" |
| `x` | Position | "Your character in a shared world" |
| `y` | Position | "Your character in a shared world" |
| `z` | Position | "Your character in a shared world" |
| `yaw` | Which way the character faces | "Your character in a shared world" |
| `since` | When this device joined the world (the first one leads) | "Your character in a shared world" |
| `n` | A counter, so a device that goes quiet is noticed | "Your character in a shared world" |
| `f` | The child's quiz friend or Vital as a character: kind, place, turn (nothing it says) | "Your character in a shared world" |
| `tk` | The merchant cart the player is trading with | "Your character in a shared world" |
| `dr` | The dragons choice of this device | "Your character in a shared world" |
| `mk` | This child's mission Askers (Tilla, Stan or Nell) and marked monsters out in the world, so the other players see them too: kind and place only, at most 3 (0.6.114, SPEC-050 part C) | "Your character in a shared world" |
| `nk` | Only when this child has a typed hero name a grown-up approved (0.6.125): a random key; friends' devices ask the server for the approved name with it. Never the name itself | "User names and typed hero names (since 0.6.125)" |
| `cl` | The hero's class (wizard, warrior or rogue) and its clothes shade as a number from 0 to 2, so friends see the same clothes colour (0.6.131) | "Your character in a shared world" |
| `h3` | The 3D hero's look as four numbers: outfit, face, hair colour and skin (0.6.161, SPEC-078), so friends see the same hero. Numbers only, nothing about the child | "Your character in a shared world" |
| `lk` | This child's looks once changed in My looks (0.6.115, SPEC-050 part D): skin tone, hair colour and style as numbers, the colour name on each clothing part, and (0.6.116, part G) the cape, hat, pet and sparkle trail worn and the cape's and hat's colours | "Your character in a shared world" |
| `v` | The game version of this device (0.6.132), so a device with an older version can suggest updating. A version number only | "Your character in a shared world" |
| `air` | Only while this hero rides the Skyround (0.6.140, SPEC-074): the airship's number (0 to 7) and the spot aboard (two numbers until 0.6.144; since 0.6.145 three: across, up, along, as the airships have three decks), so friends see them on the same airship. Nothing else | "Your character in a shared world" |
| `dg` | Only while this hero is below in the Underhum (0.6.163, EPIC-8): `1`, so the device stops leading the world and friends see the hero at the humstone (`x`, `y`, `z` are the humstone's place then). Nothing else | "Your character in a shared world" |
| `dt` | Only while this hero has a team humstone's card open or is in a team run (0.6.165, SPEC-088): five numbers: the dungeon's number, ready (0 or 1), the floor (0 at the stone), the shuffle number they said Yes to, and their grown-up's Gentle, Bold or Daring choice as 0, 1 or 2. In a team run `x`, `y`, `z` are where the hero is below, so friends in the same run see each other. Nothing else | "Your character in a shared world" |

## 9. Other requests that leave the device
| Record | What | Privacy page row |
|---|---|---|
| `google_play_update_check` | Android app only (0.6.80): when the game opens and comes back, it asks Google Play whether a newer version is on the store. Google says its in-app update library collects no data | "Google Play" (service providers) |
| `credits.json` | The list of sound files, from our own site | Not needed: our own website, nothing about the player |
| `trees.csv` | The tree table (0.6.132, SPEC-063), from our own site | Not needed: our own website, nothing about the player |
| `bushes.csv` | The bush table (0.6.154), from our own site | Not needed: our own website, nothing about the player |

## Kept on the device only (never sent)
Not tracking records, listed so nothing is missed: the saved games, the view (behind or through the eyes, on the page as "The view"), "Load my game by itself" (0.6.83, not on the page), tips seen, sound and music levels. The rating card's state (0.6.130, SPEC-058, `kidsgame.rate`): how many times the parent area was opened in the Android app, the day the game was first seen on the device, the days the card showed, the day of Remind me later, and whether Never again or Rate on Google Play was tapped; and a yes/no mark that Google Play has answered on this device (`kidsgame.playStore`). Rate on Google Play opens this app's own page in the Play Store app: the game sends nothing with it.
