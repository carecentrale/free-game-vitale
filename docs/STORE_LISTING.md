# Google Play store page: the words (SPEC-056 version 3)

This file is the source for the words on the game's Google Play page (main store listing, English). The words are exactly
those of SPEC-056 version 3, approved by Nick on 2 Dec 2026. They were entered in Play Console and sent to Google for review
on 2 Dec 2026 with closed testing build 0.6.153. A change to the words is a new version of SPEC-056: change this file in the
same release, and paste the new words into Play Console (the owner does that, or the PM through his browser when he asks).

`scripts/tests/store-listing.test.mjs` checks Google's limits (title 30 characters, short description 80, full description
4,000), the words Google does not allow, and the privacy address. The pictures are in `assets/store/listing/` (SPEC-057).

Rules (SPEC-056): every claim is true in the build that is public; a line whose claim is not true for that build is left
out, not reworded. No ranking or award words, no price or offer words, no calls to action, no names of Google Play programs
or other games, no quotes from players, no emoji, no capitals for emphasis, no lists of search words. Learning is described
by what the game does, never by a promised result.

SPEC-125 (EPIC-15, 9 Dec 2026, 0.6.230): the full description's first line is now "A block-building adventure for kids,
teens and their families." (no age numbers: Google Play stays 9 and over). Not yet in Play Console: it goes out with the
SPEC-115 `listing` step, or the PM pastes it, only after Nick says yes to that exact step. Target audience and content
rating are unchanged.

## Title

```text
Adventurers of Drenerics
```

## Short description

```text
Dig, build and explore a block world. Maths and word quizzes. Parents in charge.
```

## Full description

```text
A block-building adventure for kids, teens and their families. Adventurers of Drenerics is your world of learning and solving. Dig, build, explore castles and practise maths and words along the way, with grown-ups in control.

Dig, build and explore
• Dig into hills, mountains and caves, and build your own places with the blocks you find.
• Explore seven kinds of land, from desert and rainforest to snowy tundra.
• Follow the roads to castles. Each one has a market, missions and a notice board.
• Find 100 kinds of real trees at their real size. Tap one to learn about it and fill your Ringbook.
• Watch dragons fly overhead, and tap a bird to read a fun fact about it.

Take to the sky
• Climb a sky harbour and board an airship. Your first sky ticket is on the house.
• Ride between castles and floating sky islands, and find the secret ones.
• Jump off with your umbrella, or glide down on a glider. Landing never hurts.

Make your hero
• A short story welcomes you to Drenerics. Tap Read to me to hear it read aloud.
• Make your own hero and pick a name from the game's list.
• Collect gems, grow your powers and learn magic from Mirelo the mage.
• Visit the Blacksmith, the Tailor and the Dyer to improve your gear and your look.

Learn while you play
• Quiz friends walk up during play with a maths or word question. A right answer earns gems.
• 100 maths levels and 100 word levels follow your child, so questions stay just hard enough.
• No timers on questions.
• Vital the elephant takes new players on a first adventure, one step at a time, and stays until they know how to play.
• Earn badges for quizzes, trees, trading and more. Badges give gems.

Play together in private worlds
• Every world is private. Friends join only with the code you give them.
• No chat and no messages between players.
• Trade at trading posts, with limits set by a grown-up.

For parents
• See what your child practised: questions answered, right the first time, and hints used.
• Choose the learning level, set gem spending limits, answer requests and switch features on or off.
• The parent area is in Settings under For grown-ups, behind a PIN you choose.
• Parent controls are part of the game and are never sold.
• No ads.
• No purchases in this version.
• Delete your data from Settings at any time.

Play on a phone or tablet, or in a browser at dreneric.com.
Privacy: https://dreneric.com/privacy.html
```

## Each claim and the build it is true in

The claims table of SPEC-056 version 3 (written against 0.6.152), brought to 0.6.154 on 3 Dec 2026: nothing built since
(0.6.153 chopping trees, 0.6.154 bushes and stumps) makes a claim untrue. When a release makes a claim untrue, its line
comes out of the full description in the same release.

| Claim | Where it comes from | True in 0.6.154 |
| :- | :- | :- |
| Seven kinds of land | Guide part 17 (desert, savanna, rainforest, grassland, forest, taiga, tundra) | Yes |
| Castles with a market, missions and a notice board | SPEC-050, SPEC-051 (0.6.111 to 0.6.122) | Yes |
| 100 kinds of real trees at their real size; tap one; the Ringbook | EPIC-3: SPEC-063, SPEC-064, SPEC-065 (0.6.132 to 0.6.139) | Yes |
| Sky harbours, airships, first ticket free, sky islands and secret ones, umbrella, glider, landing never hurts | EPIC-5 (0.6.140 to 0.6.152). The owner's Sky travel switches must be on in the public build | Yes |
| Badges for quizzes, trees, trading and more; badges give gems | SPEC-070 (0.6.133); "Badges give gems" (owner, 2 Dec 2026) | Yes |
| The parent area is in Settings under For grown-ups, behind a PIN | SPEC-061 (0.6.146) | Yes |
| Dragons; tap a bird for a fun fact | SPEC-033, SPEC-034, SPEC-037 (0.6.94 to 0.6.101) | Yes |
| A short story welcomes you; Read to me | SPEC-059 (0.6.126) | Yes |
| Make your own hero, name from the game's list | 0.6.125 | Yes |
| Mirelo teaches magic | SPEC-028 (0.6.93) | Yes |
| Blacksmith, Tailor and Dyer | SPEC-050 (0.6.112 to 0.6.116) | Yes |
| Quiz friends, 100 maths and 100 word levels, no timers | SPEC-003, SPEC-004 | Yes |
| Vital takes new players on a first adventure | SPEC-041 version 4 (0.6.129) | Yes |
| Every world is private, joined by a code | SPEC-039 | Yes |
| No chat and no messages between players | Product rule; typed hero names are off until a grown-up turns them on, and are not messages | Yes |
| Trade at trading posts, with limits set by a grown-up | SPEC-051, SPEC-052 (0.6.120 to 0.6.122) | Yes |
| Learning report; level; gem limits; requests; switches | Parent area and parent portal (SPEC-052, SPEC-067) | Yes |
| Parent controls are never sold | Owner's rule of 28 Nov 2026 | Yes |
| No ads | Backlog L2 | Yes |
| No purchases in this version | X2 not built; sky ticket top-ups switched off. Take this line out in the release that turns any purchase on | Yes |
| Delete your data from Settings | SPEC-010 (0.6.92) | Yes |
| Plays in a browser at dreneric.com | SPEC-055 (0.6.108) | Yes |
