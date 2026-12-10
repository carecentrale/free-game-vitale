# Art and Audio Assets

Source: Quaternius (https://quaternius.com/), free low-poly 3D game assets.

## License check (do this before the Play Store release)

- A third-party summary (GameFromScratch) describes Quaternius assets as **CC0** (public domain, free for commercial use, no attribution required).
- The official License page could not be read from this session. Open https://quaternius.com/ → License and confirm it still says CC0. Save a screenshot or copy of that page in `docs/` for the Play Store review file.
- Keep a list of which packs were used (below). Do not add any pack without checking its page on the site.

## Packs chosen for the game

| Pack (site page) | Used for | Status |
|---|---|---|
| Universal Base Characters (`universalbasecharacters.html`) | Player character body, rigged | To download |
| Universal Animation Library (`universalanimationlibrary.html`) | Walk, run, jump, dig, and attack animations for the player | To download |
| Cute Animated Monsters Pack (`cutemonsters.html`) | Replaces the slimes with animated monsters that wander and get hit | To download |
| Modular Weapons Pack (`medievalweapons.html`) | Sword and pickaxe models for the hands | To download |
| Cube World Kit (`cubeworldkit.html`) | Block look for dirt, stone, grass, and gems (matches the Minecraft feel) | To download |
| Stylized Nature MegaKit (`stylizednaturemegakit.html`) | Trees, flowers, and bushes on the surface (later version) | Later |

Other packs to look at later: Survival Pack (first-aid items for health), Ultimate Furniture (houses in instances), Animated Fish (for a water area).

## Where the files go

Download the zip files from the pack pages and put the extracted models in:
- `assets/models/characters/` (player and monsters)
- `assets/models/items/` (sword, pickaxe)
- `assets/models/blocks/` (block textures, if used)
- `assets/models/nature/` (trees and flowers, later)

Keep the original zip files out of git (add them to `.gitignore`), but keep the extracted `.glb` files in the repository so the game can load them.

## Next steps for the asset work

1. Download the five packs above and add the extracted files to the folders listed.
2. Replace the block-drawn character with the rigged Universal Base Character, and play its animations.
3. Replace the slimes with an animated monster from Cute Animated Monsters.
4. Replace the box-drawn sword and pickaxe with the Modular Weapons models.
5. Test on the tablet, and check the file size (large models slow down the browser version).

## Audio files (music and sound effects)

Rules from hand-off 002 (17 Nov 2026). A file may be used only if its own page says public domain, CC0 or CC BY. Not allowed: NC, ND, SA, anything from YouTube, a streaming service or a CD, and anything whose licence page cannot be read.

For every audio file:
1. Put the file in `www/audio/sfx/` (effects, at most 40 KB each, 600 KB in total) or `www/audio/music/` (music, 2 to 3 minutes, at most 1.5 MB each, 6 MB in total).
2. Save a copy of its licence page in `docs/licences/` and name that copy in the last column.
3. Add a row to the table below. "Use" is `music`, or the sound it plays: dig, place, gem, jump, land, swing, hit, defeat, hurt, fireball, fizzle, teleport, splash, break, tap, open, close. Write `-` for an effect's composer. "Shortened" is yes or no.
4. Run `node scripts/audio-credits.mjs`. It writes `www/audio/credits.json` (the game reads it) and the credits on `www/terms.html`.

The tests fail if a file has no row, a row has no file, a licence is not allowed, a licence copy is missing, or the credits are out of date.

| File | Use | Piece or sound | Composer | Performer or maker | Source address | Licence | Licence link | Shortened | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|---|
| sfx/dig.mp3 | dig | Dig a block sound (impactMining_000, Impact Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/impact-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-impact-sounds-License.txt |
| sfx/place.mp3 | place | Place a block sound (impactPlank_medium_000, Impact Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/impact-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-impact-sounds-License.txt |
| sfx/gem.mp3 | gem | Pick up a gem sound (confirmation_002, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| sfx/jump.mp3 | jump | Jump sound (maximize_003, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| sfx/land.mp3 | land | Land sound (footstep_grass_000, Impact Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/impact-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-impact-sounds-License.txt |
| sfx/swing.mp3 | swing | Sword swing sound (knifeSlice, RPG Audio pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-rpg-audio-License.txt |
| sfx/hit.mp3 | hit | Sword hit sound (impactSoft_medium_000, Impact Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/impact-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-impact-sounds-License.txt |
| sfx/defeat.mp3 | defeat | Enemy defeated sound (impactSoft_heavy_001, Impact Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/impact-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-impact-sounds-License.txt |
| sfx/fireball.mp3 | fireball | Fireball sound (cloth3, RPG Audio pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-rpg-audio-License.txt |
| sfx/fizzle.mp3 | fizzle | Fireball fizzle sound (scratch_001, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| sfx/teleport.mp3 | teleport | Teleport sound (bong_001, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| sfx/splash.mp3 | splash | Splash sound (drop_002, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| sfx/break.mp3 | break | Gear breaking sound (impactMetal_medium_001, Impact Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/impact-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-impact-sounds-License.txt |
| sfx/tap.mp3 | tap | Button tap sound (click1, UI Audio pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/ui-audio | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-ui-audio-License.txt |
| sfx/open.mp3 | open | Panel open sound (open_001, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| sfx/close.mp3 | close | Panel close sound (close_001, Interface Sounds pack) | - | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | no | 17 Nov 2026 | kenney-interface-sounds-License.txt |
| music/morning-mood.mp3 | music | "Morning Mood" from Peer Gynt Suite No. 1, Op. 46 | Edvard Grieg | Musopen Symphony Orchestra (Czech National Symphony Orchestra), Musopen Kickstarter project | https://commons.wikimedia.org/wiki/File:Musopen_-_Morning.ogg | Public domain (released by Musopen) | https://commons.wikimedia.org/wiki/File:Musopen_-_Morning.ogg | yes | 17 Nov 2026 | musopen-morning-commons.txt |

## Quiz words and pictures (0.6.72, SPEC-004)

Chosen and licence-checked by the product manager (SPEC-004 version 4, 18 Nov 2026); the owner said yes to both on 18 Nov 2026. `scripts/tests/quiz.test.mjs` fails if a word of 3 to 5 letters has no picture file, if `www/quiz/pics/` holds a file no word uses, or if the ENABLE list is found in `www/`.

| Files | Use | What it is | Maker | Source address | Licence | Licence link | Shipped in the game | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/quiz/pics/*.svg (124 files, 217,299 bytes) | Picture clues for word questions of 3 to 5 letters | Twemoji 17.0.3, folder assets/svg, files unchanged. The file for each word is named in `QUIZ_WORD_ROWS` in the game file | Twitter, Inc and other contributors (jdecked/twemoji) | https://github.com/jdecked/twemoji | CC BY 4.0 | https://creativecommons.org/licenses/by/4.0/ | yes, with the credit in Settings and on www/terms.html | 18 Nov 2026 | twemoji-LICENSE-GRAPHICS.txt |
| scripts/tests/data/enable1.txt (1,743,363 bytes, 172,823 words) | The word check in the tests: every quiz word must be in it, and share its letters with no other word in it | ENABLE word list (enable1.txt) | Alan Beale and others | https://github.com/dolph/dictionary (copy used); licence statement: https://sources.debian.org/src/scowl/6-2/r/enable/README | Public domain | https://sources.debian.org/src/scowl/6-2/r/enable/README | no: tests only, never copied into www/ or the app | 18 Nov 2026 | enable-word-list.txt |

### Quiz words for levels 101 to 150 (SPEC-126, EPIC-15, added with the feature)

Written by the product manager and delivered in the zip "SPEC-126 assets (for the builder)" (SHA-256 e32548f3...cf22, checked 10 Dec 2026). Checked against the child-safety rules by the builder on 10 Dec 2026. `scripts/tests/quiz.test.mjs` checks every English word against ENABLE (with no ENABLE anagram), its length and its clue.

| Files | Use | Maker | Licence |
|---|---|---|---|
| www/quiz/words-teen-en.tsv | Quiz words, levels 101-150, English, with clues (SPEC-126) | Written by the product manager, 9 Dec 2026 | Project's own work (docs/licences/drenerics-quiz-words-teen.txt) |
| www/quiz/words-teen-fr.tsv | Quiz words, levels 101-150, French, with clues (SPEC-126) | Written by the product manager, 9 Dec 2026 | Project's own work (docs/licences/drenerics-quiz-words-teen.txt) |
| www/quiz/words-teen-es.tsv | Quiz words, levels 101-150, Spanish, with clues (SPEC-126) | Written by the product manager, 9 Dec 2026 | Project's own work (docs/licences/drenerics-quiz-words-teen.txt) |

## 3D models for SPEC-033 (added with the feature)


| File | Use | What it is | Maker | Source address | Licence | Licence link | Changed | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/models/dragons/dragon-meadow-drake.glb | Meadow Drake and all baby dragons | "Dragon (Ultimate Monsters)", clips: Death, Fast_Flying, Flying_Idle, Headbutt, HitReact, No, Punch, Yes | Quaternius | https://poly.pizza/m/3rUm1cN3yp (file https://static.poly.pizza/ae5b8510-1fa5-4d53-b943-a4f3b88fb629.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-033.txt |
| www/models/dragons/dragon-great-sky.glb | Great Sky Dragon | "Dragon Evolved (Ultimate Monsters)", clips: Death, Fast_Flying, Flying_Idle, Headbutt, HitReact, No, Punch, Yes | Quaternius | https://poly.pizza/m/LlwD0QNUPj (file https://static.poly.pizza/90ed3740-d8c4-4910-88ce-ac2ed426022d.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-033.txt |
| www/models/dragons/dragon-long-tail-wyvern.glb | Long-tail Wyvern | "Dragon (older Quaternius animated pack)", clips: Dragon_Attack, Dragon_Attack2, Dragon_Death, Dragon_Flying, Dragon_Hit | Quaternius | https://poly.pizza/m/VBvzjFIYws (file https://static.poly.pizza/9714f533-5d2d-4cfd-b8f1-c8dfff64a672.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-033.txt |

## 3D models for SPEC-035 (added with the feature)


| File | Use | What it is | Maker | Source address | Licence | Licence link | Changed | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/models/monsters/brute-yeti.glb | Brute, look 1 | "Yeti", clips: Death, Duck, HitReact, Idle, Jump, Jump_Idle, Jump_Land, No, Punch, Run, Walk, Wave, Weapon, Yes | Quaternius | https://poly.pizza/m/ceRHrn8HHE (file https://static.poly.pizza/40a831b3-686a-4af8-b189-a13b38a3c26a.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/brute-orc.glb | Brute, look 2 | "Orc", clips: Death, Duck, HitReact, Idle, Jump, Jump_Idle, Jump_Land, No, Punch, Run, Walk, Wave, Weapon, Yes | Quaternius | https://poly.pizza/m/5vO2YJsPEf (file https://static.poly.pizza/52a479b3-a635-4a23-92cb-6697eaa5eed5.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/brute-blue-demon.glb | Brute, look 3 | "Blue Demon", clips: Death, Duck, HitReact, Idle, Jump, Jump_Idle, Jump_Land, No, Punch, Run, Run2, Walk, Wave, Weapon, Yes | Quaternius | https://poly.pizza/m/S7jYW6Amye (file https://static.poly.pizza/6fbb8914-bd11-45e1-a906-51ace2ca5d2d.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/brute-big-arm.glb | Brute, look 4 | "Big arm", clips: Death, HitReact, Idle, Jump, Jump_Idle, Jump_Land, No, Punch, Run, Run_Arms, Run_Attack, Walk, Wave, Yes | Quaternius | https://poly.pizza/m/KaVJET0WHx (file https://static.poly.pizza/02774147-cf49-4915-a70f-81ac5a8d625b.glb) | CC BY 3.0 | https://creativecommons.org/licenses/by/3.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged; its one texture re-saved as WebP at quality 90 (EXT_texture_webp, as imp.glb) to bring it from 640,560 bytes under the 600 KB limit | 24 Nov 2026 | polypizza-quaternius-big-arm-cc-by-3.0.txt |
| www/models/monsters/goblin-orc-enemy.glb | Goblin, look 1 | "Orc Enemy", clips: Bite_Front, Dance, Death, HitRecieve, Idle, Jump, No, Walk, Yes | Quaternius | https://poly.pizza/m/Q3z8ZX4kUy (file https://static.poly.pizza/3076c5f7-9bdf-4c27-8083-f280ee6cd64b.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/goblin-tribal.glb | Goblin, look 2 | "Tribal", clips: Death, Fast_Flying, Flying_Idle, Headbutt, HitReact, No, Punch, Yes | Quaternius | https://poly.pizza/m/t91lDHaqRW (file https://static.poly.pizza/1b4759ca-2c00-4718-90f6-2f84bc8e44f9.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/hood-goblin-ninja.glb | Hood Goblin, look 1 | "Ninja", clips: Bite_Front, Dance, Death, HitRecieve, Idle, Jump, No, Walk, Yes | Quaternius | https://poly.pizza/m/mCNoqcqpvC (file https://static.poly.pizza/42162a27-0aaa-40be-b50e-919776021a11.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/hood-goblin-ninja-2.glb | Hood Goblin, look 2 | "Ninja (second model)", clips: Death, Duck, HitReact, Idle, Jump, Jump_Idle, Jump_Land, No, Punch, Run, Walk, Wave, Weapon, Yes | Quaternius | https://poly.pizza/m/xGYmeDpfTu (file https://static.poly.pizza/2ed11876-720e-457a-8a69-4a14ba7234dc.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/spear-imp-demon-2.glb | Spear Imp, look 1 | "Demon (with trident)", clips: Death, Duck, HitReact, Idle, Jump, Jump_Idle, Jump_Land, No, Punch, Run, Walk, Wave, Weapon, Yes | Quaternius | https://poly.pizza/m/LnfIziKv4o (file https://static.poly.pizza/46b52ba4-5d2a-4fc8-85cc-3e980f199141.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/spear-imp-demon.glb | Spear Imp, look 2 (shown hovering low) | "Demon (flying set)", clips: Death, Fast_Flying, Flying_Idle, Headbutt, HitReact, No, Punch, Yes | Quaternius | https://poly.pizza/m/Mo2ky6vkf8 (file https://static.poly.pizza/c2e39eb4-4b8e-4d31-b014-d637bf4e15c6.glb) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: resampled animation keys, removed duplicate data and unused empty nodes (glTF-Transform 4: resample, dedup, prune); meshes, skeleton and clips unchanged | 24 Nov 2026 | polypizza-quaternius-cc0-models-SPEC-035.txt |
| www/models/monsters/imp-spike-beast-moves.glb | Animation clips for the Imp (imp.glb) and the Spike Beast (puglin.glb) | Clips Death01, Hit_Chest, Idle_Loop, Jog_Fwd_Loop, Punch_Cross, Sword_Attack, Walk_Loop from "Universal Animation Library" (Standard), skeleton only | Quaternius | https://quaternius.com/packs/universalanimationlibrary.html (copy: UAL1_Standard.glb, see the licence copy) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: kept 7 clips, removed meshes, textures and unused tracks | 24 Nov 2026 | quaternius-universal-animation-library.txt |

Credit needed (CC BY 3.0) in Settings credits and on www/terms.html, next to the Twemoji credit:
"Big arm" by Quaternius (https://poly.pizza/m/KaVJET0WHx), CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/). Changed: texture re-saved as WebP.

## 3D heroes for SPEC-078 (added with the feature)

| File | Use | What it is | Maker | Source address | Licence | Licence link | Changed | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/models/heroes/hero-knight.glb (330,284 bytes) | Warrior outfit; Knight_Head face (short blond hair); Helmet | KayKit Adventurers 2.0, Knight.glb (Rig_Medium skeleton) | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: texture made 512 px and WebP (glTF-Transform 4: resize, webp, prune); mesh, skeleton and parts unchanged | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/hero-mage.glb (339,912 bytes) | Wizard outfit; Mage_Head face (long black hair); Mage_Hat | KayKit Adventurers 2.0, Mage.glb (Rig_Medium skeleton) | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: texture made 512 px and WebP (glTF-Transform 4: resize, webp, prune); mesh, skeleton and parts unchanged | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/hero-moves.glb (473,192 bytes) | Every hero's moves | Skeleton and 15 clips, no mesh: Idle_A, Hit_A, Interact, Walking_A, Running_A, Jump_Full_Short, Ranged_Magic_Raise, Ranged_Magic_Shoot, Ranged_Magic_Spellcasting, Melee_1H_Attack_Slice_Diagonal, Melee_Dualwield_Attack_Slice, Pickaxing, Sit_Floor_Down (KayKit Character Animations, Rig_Medium); Swim_Fwd_Loop, Swim_Idle_Loop (Quaternius Universal Animation Library, moved onto the KayKit skeleton) | Kay Lousberg; Quaternius | https://kaylousberg.itch.io/kaykit-character-animations ; https://quaternius.com/packs/universalanimationlibrary.html | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: clips picked from 6 files, the two swim clips retargeted (world rotations, 30 frames a second), meshes removed, resampled and pruned (three.js GLTFExporter, glTF-Transform 4) | 4 Dec 2026 | kaykit-character-animations.txt, quaternius-universal-animation-library.txt |
| www/models/heroes/hero-ranger.glb (473,320 bytes) | Ranger outfit; Ranger_Head face (brown hair, small beard); Quiver | KayKit Adventurers 2.0, Ranger.glb (Rig_Medium skeleton) | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: texture made 512 px and WebP (glTF-Transform 4: resize, webp, prune); mesh, skeleton and parts unchanged | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/hero-rogue-hooded.glb (368,720 bytes) | Rogue outfit; RogueHooded_Head (the neutral hooded face); Mask | KayKit Adventurers 2.0, Rogue_Hooded.glb (Rig_Medium skeleton) | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: texture made 512 px and WebP (glTF-Transform 4: resize, webp, prune); mesh, skeleton and parts unchanged | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/hero-rogue.glb (396,652 bytes) | Explorer outfit; Rogue_Head face (brown hair) | KayKit Adventurers 2.0, Rogue.glb (Rig_Medium skeleton) | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: texture made 512 px and WebP (glTF-Transform 4: resize, webp, prune); mesh, skeleton and parts unchanged | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/items/item-bow.glb (23,876 bytes) | Held item | KayKit Adventurers 2.0, bow.gltf | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: packed to one .glb, texture 512 px WebP | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/items/item-dagger.glb (13,708 bytes) | Held item | KayKit Adventurers 2.0, dagger.gltf | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: packed to one .glb, texture 512 px WebP | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/items/item-staff.glb (24,428 bytes) | Held item | KayKit Adventurers 2.0, staff.gltf | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: packed to one .glb, texture 512 px WebP | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/items/item-sword-1handed.glb (18,564 bytes) | Held item | KayKit Adventurers 2.0, sword_1handed.gltf | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: packed to one .glb, texture 512 px WebP | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/models/heroes/items/item-wand.glb (11,800 bytes) | Held item | KayKit Adventurers 2.0, wand.gltf | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: packed to one .glb, texture 512 px WebP | 4 Dec 2026 | kaykit-adventurers-LICENSE.txt |

Credits (owner, 3 Dec 2026; CC0 needs none by law): website credits on www/terms.html and Settings credits: "3D heroes and moves: KayKit by Kay Lousberg, www.kaylousberg.com (CC0). Swimming moves: Quaternius (CC0)."

## 3D models for SPEC-093, the Underhum look pass (added with the feature)

| Files | Use | What it is | Maker | Source address | Licence | Licence link | Changed | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/models/underhum/kaykit-dungeon/*.glb (38 files, 1962424 bytes) | SPEC-093 Underhum look pass: walls, arches, floors, pillars, torches, banners, chests, grates and props for the stone halls, rune floor and lava vault looks | KayKit Dungeon Remastered 1.0, free version, Assets/gltf. Files: banner_patternA_blue, banner_thin_red, barrel_large, candle_lit, candle_triple, chest, chest_gold, coin_stack_medium, column, crates_stacked, floor_dirt_large, floor_dirt_large_rocky, floor_tile_big_grate, floor_tile_big_spikes, floor_tile_grate, floor_tile_large, floor_tile_large_rocks, floor_tile_small_broken_A, floor_wood_large, keyring_hanging, pillar, pillar_decorated, rubble_half, rubble_large, stairs, torch_lit, torch_mounted, wall, wall_arched, wall_archedwindow_gated, wall_broken, wall_corner, wall_corner_scaffold, wall_cracked, wall_doorway, wall_gated, wall_half, wall_scaffold | Kay Lousberg (KayKit) | https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 (also https://kaylousberg.itch.io/kaykit-dungeon-remastered) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: converted to single self-contained .glb with glTF-Transform 4.5.1 (copy; textures embedded); meshes and materials unchanged | 5 Dec 2026 | kaykit-dungeon-remastered-LICENSE.txt |
| www/models/underhum/kaykit-resource/*.glb (11 files, 712700 bytes) | SPEC-093 Underhum look pass: ore nuggets, stone chunks, logs and pallets for the old mine look | KayKit Resource Bits 1.0 FREE, Assets/gltf. Files: Copper_Nugget_Large, Gold_Nugget_Large, Gold_Nugget_Medium, Iron_Nugget_Large, Pallet_Wood, Parts_Cog, Silver_Nugget_Large, Stone_Chunks_Large, Stone_Chunks_Small, Wood_Log_Stack, Wood_Planks_Stack_Medium | Kay Lousberg (KayKit) | https://kaylousberg.itch.io/resource-bits | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: converted to single self-contained .glb with glTF-Transform 4.5.1 (copy; textures embedded); meshes and materials unchanged | 5 Dec 2026 | kaykit-resource-bits-LICENSE.txt |
| www/models/underhum/kaykit-blocks/*.glb (11 files, 973916 bytes) | SPEC-093 Underhum look pass: ore blocks, lava blocks and stone blocks for the old mine, floating deep and lava vault looks | KayKit Block Bits 1.0 FREE. Files: bricks_A, bricks_B, dirt, gravel, lava, metal, stone, stone_dark, stone_with_copper, stone_with_gold, stone_with_silver | Kay Lousberg (KayKit) | https://kaylousberg.itch.io/block-bits | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: converted to single self-contained .glb with glTF-Transform 4.5.1 (copy; textures embedded); meshes and materials unchanged | 5 Dec 2026 | kaykit-block-bits-LICENSE.txt |
| www/models/underhum/kenney-cave/*.glb (14 files, 4641824 bytes) | SPEC-093 Underhum look pass: rocky cave rooms, corridors and gates for the old mine and glow caverns looks | Kenney Modular Cave Kit 1.0, Models/GLB format. Files: corridor-corner, corridor-wide, corridor, gate-metal-bars, gate-rock, room-large-variation, room-large, room-small-variation, room-small, room-wide-variation, room-wide, stairs, template-floor-layer-hole, template-floor-layer-raised | Kenney (kenney.nl) | https://kenney.nl/assets/modular-cave-kit | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: converted to single self-contained .glb with glTF-Transform 4.5.1 (copy; textures embedded); meshes and materials unchanged | 5 Dec 2026 | kenney-modular-cave-kit-License.txt |
| www/models/underhum/kenney-mini/*.glb (4 files, 122560 bytes) | SPEC-093 Underhum look pass: mine timbers (wood support, wood structure), rocks and stones | Kenney Mini Dungeon, Models/GLB format. Files: rocks, stones, wood-structure, wood-support | Kenney (kenney.nl) | https://kenney.nl/assets/mini-dungeon | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: converted to single self-contained .glb with glTF-Transform 4.5.1 (copy; textures embedded); meshes and materials unchanged | 5 Dec 2026 | kenney-mini-dungeon-License.txt |

## 3D models for SPEC-103, catapult ranges at castles (added with the feature)

| Files | Use | What it is | Maker | Source address | Licence | Licence link | Changed | Date checked | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/models/castle/siege-catapult.glb (1 file, 91384 bytes) | SPEC-103 catapult ranges: the catapult at every castle's range (its arm node "catapult" swings when it throws) | Kenney Castle Kit 2.0, Models/GLB format, siege-catapult | Kenney (kenney.nl) | https://kenney.nl/assets/castle-kit (kenney.nl refused the cloud workspace, so the file was taken from a public GitHub copy of the same kit, series-ai/jam-ready-assets, kenney-castle-kit/3D/fantasy/Models/GLB format/siege-catapult.glb; its Git LFS id, sha256 35a7484f..., is the same in 9 separate repositories that hold the kit) | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: converted to a single self-contained .glb with glTF-Transform 4.5.1 (copy; its texture colormap.png embedded); mesh and materials unchanged | 8 Dec 2026 | kenney-castle-kit-License.txt |

## App icon art for SPEC-112 version 2 (added with the feature, 0.6.221)

Rows to add to docs/ASSETS.md. The art is a picture made by the product manager (9 Dec 2026) from the game's own KayKit hero files, already listed above. No new source and no new licence file.

| File | Used for | Source | Author | Source page | Licence | Licence page | Changed? | Date | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/app-icon/source/icon-background.png (238137 bytes) | App icon background layer: sky, light rays, sun, cloud, two sparkles. 1536 x 1536 px = the 108 dp adaptive canvas; the middle 1024 px shows | Drawn in HTML and CSS by the product manager | Adventurers of Drenerics | none (made for the game) | Owned by the game | none | n/a | 9 Dec 2026 | none |
| www/app-icon/source/icon-foreground.png (551690 bytes) | App icon foreground layer: the hero raising a wand with a glowing tip, transparent around it, 1536 x 1536 px | Picture of www/models/heroes/hero-rogue.glb holding items/item-wand.glb, pose Ranged_Magic_Raise at 0.7 s from hero-moves.glb, drawn with three.js; glow and sparkles drawn by the PM | Kay Lousberg (models); picture by the product manager | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: a still picture of the 3D model, no change to the model | 9 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/app-icon/source/icon-monochrome.png (53581 bytes) | Monochrome layer for Android 13 themed icons: white hero outline with eyes and brows cut out, 1536 x 1536 px | Made from icon-foreground.png | as above | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: one-colour version | 9 Dec 2026 | kaykit-adventurers-LICENSE.txt |
| www/app-icon/source/icon-512-preview.png (178719 bytes) | How the finished 512 x 512 Play Store icon should look (middle 1024 px of both layers, scaled down). For checking, not shipped in the app | Made from the two layers | as above | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | yes: as above | 9 Dec 2026 | kaykit-adventurers-LICENSE.txt |

## Website pictures of the game for SPEC-136 (added with the feature, 10 Dec 2026)

Every picture is a screenshot of the game itself, made in a local browser with a test game (hero name Kestrel from the game's own list, made-up gems and quiz numbers, made-up parent portal data, no world code, no real child's data). The 3D models seen in them are already listed above with their CC0 licences (KayKit Adventurers, KayKit block and resource bits, Kenney castle kit, Quaternius). No new outside source.

| File | Used for | Source | Author | Source page | Licence | Licence page | Changed? | Date | Licence copy |
|---|---|---|---|---|---|---|---|---|---|
| www/home/castle.webp | Home page top picture: the hero in front of a castle | Screenshot of the game (0.6.259, store picture 1 of 9 Dec 2026), cropped to 1200 x 750 | Adventurers of Drenerics | none (made for the game) | Owned by the game; models CC0 as listed above | none | cropped, WebP | 10 Dec 2026 | none |
| www/home/build.webp | Home page card "Dig and build" | Screenshot of the game (0.6.259, scripts/site-shots.mjs), 640 x 400 | Adventurers of Drenerics | none | Owned by the game; models CC0 as listed above | none | WebP | 10 Dec 2026 | none |
| www/home/blacksmith.webp | Home page card "Find gems and grow stronger": the Blacksmith | Screenshot of the game (0.6.259, store picture 4 of 9 Dec 2026), cropped to 640 x 400 | Adventurers of Drenerics | none | as above | none | cropped, WebP | 10 Dec 2026 | none |
| www/home/quiz-friend.webp | Home page card "Meet Vital and the quiz friends" | Screenshot of the game (0.6.259, scripts/site-shots.mjs), 640 x 400 | Adventurers of Drenerics | none | as above | none | WebP | 10 Dec 2026 | none |
| www/home/map.webp | Home page card "Play with friends": the map | Screenshot of the game (0.6.259, scripts/site-shots.mjs), 640 x 400 | Adventurers of Drenerics | none | as above | none | WebP | 10 Dec 2026 | none |
| www/home/quiz-question.webp | Home page "Transform screen time into learning": a maths question | Screenshot of the game (0.6.259, store picture 5 of 9 Dec 2026), cropped to 900 x 562 | Adventurers of Drenerics | none | Owned by the game | none | cropped, WebP | 10 Dec 2026 | none |
| www/home/parent-portal.webp | Home page "For parents and teachers": parent portal Home | Screenshot of the parent portal (scripts/portal-shots.mjs stand-in data, store picture 8 of 9 Dec 2026), cropped to 900 x 562 | Adventurers of Drenerics | none | Owned by the game | none | cropped, WebP | 10 Dec 2026 | none |
| www/guide/controls-computer-3d.webp | How to play: the buttons on a computer, labelled | Screenshot of the game (0.6.259, scripts/site-shots.mjs controls), 1200 x 750 | Adventurers of Drenerics | none | as above | none | WebP | 10 Dec 2026 | none |
| www/guide/controls-phone-3d.webp | How to play: the buttons on a phone, labelled | Screenshot of the game (0.6.259, scripts/site-shots.mjs controls), 1200 x 554 | Adventurers of Drenerics | none | as above | none | WebP | 10 Dec 2026 | none |
| www/preview-3d.jpg | Link preview picture (og:image) for every page | The Play feature graphic of 9 Dec 2026 (hero with wand, KayKit CC0) scaled and cropped to 1200 x 630 | Kay Lousberg (model); picture by the product manager | https://kaylousberg.itch.io/kaykit-adventurers | CC0 1.0 | https://creativecommons.org/publicdomain/zero/1.0/ | scaled, cropped | 10 Dec 2026 | kaykit-adventurers-LICENSE.txt |
