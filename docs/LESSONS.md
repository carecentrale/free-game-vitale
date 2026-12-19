# Lessons from past fixes

Read this before building anything new. Each line is a rule learned from a bug that reached Nick (or nearly did), with the version that fixed it, so the details can be found in `CHANGELOG.md`. Every fix already has an automated test; this list is for the next feature, so the same kind of bug is not built again somewhere else.

**Adding a lesson**: when a fix teaches something a later feature could get wrong, add one line here in the same commit as the fix: the rule first, then the version in brackets. Put it under the area it belongs to (start a new area if none fits). Keep each line short; the story belongs in `CHANGELOG.md`. If a lesson becomes a rule in `CLAUDE.md` or a test that checks every feature, keep the line here and say so.

## Camera
- Anything that carries the hero (an airship, a lift, later a raft or cart) moves before the hero and the camera are placed in the frame, and moves the drawn body, the camera and its smooth follow by the same step, also while a card has the game standing still (0.6.353: the airship shook and the hero seemed left behind in the sky under a card).
- Mouse look (0.6.342): while the mouse is locked, every click is at the cross in the middle (mseCentre rewrites the event's place); a new click handler on the canvas must read clientX/Y from the event as usual, and a new panel, menu or drag mode must count in mseBusy so the pointer comes back.
- From behind, the middle of the screen is the hero: never aim a click, a controller's dot or a pick there. Locked clicks and the dot use `aimSpot()` (just above the head from behind) and the dashed box shows the block (0.6.361, Nick could not dig from behind).
- Looking up from behind must never swing the camera under the ground: it stops level with the head and the camera tilts up instead (0.6.340, Nick could not look at the sky). Check every look angle, up and down, in a picture.
- A smoothed (eased) position keeps its own value from frame to frame. Anything that pulls the drawn camera in (a wall, a roof, a hull) is applied after the smoothing, on a copy, never written back into it, or the camera jumps in and out every frame (0.6.177).
- Find walls and obstacles finely (about 1 cm), not in big steps, so the camera moves smoothly as it turns (0.6.177).
- Two checks that answer the same question ("is something between the camera and the hero?") must use the same steps and the same box, or their answers flip frame to frame and the picture shakes (0.6.171).
- Ease by elapsed time, not by a fixed share per frame; uneven frame times otherwise shake the picture (0.6.54).
- Test camera changes on a PC with a mouse as well as on a phone: a mouse turns the camera a little every frame, which shows shaking that a finger hides (0.6.177). Mouse and finger turn speeds are set separately (0.6.174).
- A mouse turns the view by a fixed angle a pixel (0.15 degrees, the genre's usual default), never a share of the screen height, which made small laptops faster; every turn speed has a slider in Settings (0.6.185).
- When the camera is squeezed close to the head, hide the hero (with a gap between hide and show distances so it does not flicker) rather than showing the inside of the face (0.6.168).
- Every new place (a dungeon, an airship, a castle hall) needs its own camera check: walls, roof height, and a start spot that leaves room behind the hero (0.6.172).
- A camera limit for a place (how far back, how high) must still follow the child's zoom, and must be checked on a phone held upright: a narrow picture sees only about 30 degrees across, so a close camera shows nothing but the hero's hat (0.6.235).

## The quest arrow and goal markers
- Anything drawn near the hero and kept in a list (ranges, stalls, decorations) must be dropped when another world opens: tag it with the world (`catWorldN`) and drop what is not of this world, or the arrow leads to a thing of the last world (0.6.240).
- There is one goal arrow. A goal the child chose (Go, Show me) is the arrow's only goal while it is on; never pick "the nearest of all goals" when the child chose one (0.6.178).
- Vital's first-time lessons are goals the child did not choose: they give the arrow up while a quest chosen with Go is on (`tutYieldsArrow`, 0.6.238). Only the adventure's own steps lead before a chosen quest.
- A goal with no height of its own stands on the floor where the child walks there (a castle's `floorY`), never on the tallest block at its spot, which is often a roof (0.6.178), and never at the child's own height (0.6.166).
- "In front of the camera" is the goal's direction from the camera, not whether the camera draws that far; far goals are projected in the same direction (0.6.168).
- An arrow on screen floats above its goal and points down at it; off screen it sits at the nearest edge and points toward the goal's real place (0.6.123, 0.6.166).
- Reaching a goal is not the end of the goal: keep it until the child does the thing it leads to (goes in, hands over), or taps Stop. Clearing it on arrival made the one arrow fall back to another goal far away (0.6.193: humstone, then an errand 2 km off). At the goal, say or open what to do next.
- Whatever the arrow follows must also be marked as chosen where the child chose it (the Quests tab's "Following" frame) (0.6.178).
- A list of things to do must also show the one being done now: inside a dungeon, the Quests tab starts with that dungeon (floor, progress, Walk out) and its row says You are here, not Go (0.6.280).
- The arrow hides where the thing can be used, not at a fixed 3 or 6 m: a goal used from 4.5 m (a catapult's reach) showed "4 m away" beside it. A goal that is a place to do something (a range) also starts when the child does it there without Go, and ends only when the task is done or Stop (0.6.201).
- Something aimed at a far target (a catapult) gets its own camera that shows the target; through the eyes the hero's own machine fills the screen. Switch back to the child's view on leaving, without saving it (0.6.201).
- Anything a child aims at that moves (a rebuilt hut) moves far enough to notice (30 m) but stays where the child can see it: on the same level as the field, inside the view, and the aiming view can zoom out (0.6.204).

## Selection and chosen states
- Anything a child can choose shows that it is chosen, in the warm panels' blue, until something else is chosen (0.6.178: "I can't even see if it's selected").
- A choice the child made (a quest, a goal) is kept with the saved game, so it survives closing and reopening (0.6.172).
- A held thing with its own model (a moon jar) is left out of the chosen-block cube in all three places (`updateHand`, `updateHandView`, `hero3Tick`), and is shown by the view it is in (`viewMode`), never by `handViewOn`, which only says the first-person hand exists (0.6.325, SPEC-155). Check it in a picture from behind.

## Phone, tablet and PC layouts
- Every new panel, menu or button row is checked on a phone held upright (about 360 and 320 px wide), a phone on its side, a tablet and a PC. A panel that is fine on a PC can cover a phone's whole screen (0.6.176).
- On a phone, show the few things needed all the time and put the rest one tap away (0.6.176).
- New buttons never cover other buttons: measure the gap on screen, and give rows room to grow when their words get longer (0.6.69, 0.6.100, 0.6.176).
- Build actions for taps first: a touch screen has no right-click (0.6.62).
- Tap targets that move (monsters) need a generous hit area; a tap should carry the thing itself, not its number in a list that can shrink (0.6.171).
- A panel that must stay on screen during play (the dungeon hearts) is a small strip that opens on a tap, on every screen size, placed next to the other status lists, never in the middle of the view (0.6.180).
- Every menu closes the same way: an X in the corner and a tap outside the box (0.6.180).
- A panel's height counts where its bottom sits (above the stick, the bubble): cap it at the screen's height minus that, so its tabs and X never go above the top (0.6.200, tablet). On a PC with a mouse, side panels are drawn smaller (zoom .8) so they cover a corner, not a third of the game (0.6.200).
- A card that opens during play (facts, tips) gets its own phone sizes: smaller title and words, a small picture beside the words, and held upright a strip above the stick, never the PC card scaled by the screen width (0.6.241).
- A panel that shows a side-by-side layout (picture beside choices) must itself be wide enough on every screen that switches that layout on; check each panel that reuses the block (the start wizard was 420 px while Change my hero was 780 px) (0.6.214).
- Anything that must follow the hero below (the lamp, the lights near the hero) is set when the floor is made and also while the game stands still, never only in the frame that runs while playing (0.6.244).
- Below, the dungeon is drawn only around the dungeon box: anything that moves the hero (a power, a lift out of blocks, a save read back, a world switch) must check `DG` first, and `dunFrame` brings a hero found outside the box back to their room and records `dungeon_hero_back` with the step that did it (0.6.284). Never send the hero to the world's start during a run.

## Smooth frames
- Never make the graphics chip learn a new way of drawing (a shader program) during play: prepare a new place's materials behind its loading moment (`renderer.compileAsync`, then one drawing of everything, hidden parts and shadows included, as `dunWarm` does) and draw nothing while that runs (0.6.290).
- Anything that changes how every material is drawn (a light casting shadows switched on or off, the number of lights) stays the same for the whole place; a light with nothing to light only goes dark (intensity 0), and a slow device's "fewer shadows" waits for the next loading moment (0.6.290).
- Lights up in the world (0.6.314, SPEC-151): the world has one fixed pool of 8 point lights (`mfLights`), made at start and only moved or dimmed. A new light in the world (a lamp, the Glow Drink, a later night sky or tunnel lamp) takes a place in that pool through `mfFrame`; never `new THREE.PointLight` or `scene.add` of a light during play.
- A place the child goes into (castle, house, cave room) needs its own light sources, not only the dimmed sky light: castle torches (0.6.326) take places in the same pool. Work that scans many blocks (a whole castle) is done a little each frame (`ctWork`, 3 ms), never all in one frame.

- Names in the one game file (0.6.330, SPEC-156): `SKY`, `SKY_TEXT`, `setSkySettings` and most `sky*` names belong to Sky travel (EPIC-5). Before naming a new block, grep the name: two `function` or `var` declarations of one name break the whole script, and a `var` quietly takes over the other. Day and night uses `DN` and `dn*`.

## Things drawn on top of each other
- While a new model loads, draw nothing in its place rather than an old stand-in that is swapped out a moment later; show the stand-in only if loading fails (0.6.179).
- Labels, numbers, stones and signs placed in 3D must never sit on the number or words a child has to read. Lay several things out in rows with their own spots, and test that none overlap each other or the label (0.6.177, 0.6.172).
- Anything painted on the ground (a target ring) is laid on the top of each block it covers, never as one flat disc at one height: on a hillside the disc went into the next step and floated over the lower one (0.6.313). Lines left on the field (a throw's path) belong to the place they came from and fade after a while (0.6.313).
- A 3D body given only near the hero must also cover what a special camera shows far off (the catapult's range view watches the hut 30 to 45 m away): keep those people 3D farther (`people3(p, { keep: true })`) (0.6.315).
- Signs measure their words and shrink or wrap to fit; never guess the size from the letter count (0.6.166).
- Signs and boards go above doors and openings, never in front of them (0.6.173).
- Two surfaces in the same place fight and flicker: cut the far-view copy wherever the real one is drawn, for every material (0.6.86).
- A picture or plate laid on another surface sits at least 0.02 blocks in front of it, with a polygon offset: 0.005 apart flickered from a few blocks away (gate signposts, 0.6.322). Anything placed beside a castle's gate or road also keeps clear of the things already there (the waystone, EPIC-17), and a thing that needs the land under it waits until that chunk is loaded instead of being left out.
- Things placed by the seed (trees) must keep clear of things built later in the same place (stairs, masts, moorings) (0.6.149).
- Branches, leaves and decorations stay inside the shape they belong to (0.6.143).
- Anything lying on a floor (tiles, plates, switches, boards) is drawn above the floor's own models, which stand a little above the walking level (`DUN_ON_FLOOR`); check it in a picture with the real models loaded (0.6.180).
- Words lying flat on the floor are turned to read the right way up for a hero walking in (`dunFlat`); check a 6 and a 9 in a picture (0.6.187).
- A puzzle piece that is a thing in the story (a gear, a box, a wheel) is drawn as that thing in 3D, not as a sign with its name or a symbol; signs on posts are for words a child reads, and buttons on posts crowd the hero. Taking a piece out is a tap on the piece itself, not a separate board (0.6.194).
- Whatever stands in a later room (signs, numbers, pieces) can be seen through an open grid or a gate's bars, cut into pieces: a room behind a shut gate draws nothing a child could read or tap until its gate opens (`dunRoomShut`, 0.6.294, Nick's report of 11 Dec 2026). A text that looks garbled is often something else seen through bars, so look at what is behind it first.
- A word puzzle's sign never shows the answer: the statue or picture is the clue, and easier floors help another way (fewer stones, the first letter in place) (0.6.299, Letter runes: "Spell KEY").
- If a 3D object can show something (an item, a count, a goal, a state), use a 3D object, not words (Nick, 11 Dec 2026: "if a 3d object can help represent we should use it"). Look first in the models already in the game (`www/models/`, rows in `docs/ASSETS.md`), then ask the PM to source one; text stays only for what a thing cannot show (a total on the chest's plate, a value on a coin). 0.6.295: the toll room's word box and number signs became a KayKit chest that fills with coin stacks and gold coins.
- Something that belongs on water (or any one kind of ground) is checked point by point, not only at its middle: a spread of dots or a wide shape near a shore lies over the land otherwise. It sits on the surface, not above it, and does not step away from the hero onto other ground (sea sparkle, 0.6.347).
- Glowing dots are drawn round and soft (a small round texture or a shader); plain points are hard squares (0.6.347).

## Colours and readability
- Never use the browser's own `alert()`, `confirm()` or `prompt()`: they show "dreneric.com says" in the browser's look. Use `askBox` (the game's warm box, or the portal's card); a test fails otherwise (0.6.181).
- Every word on a button or panel passes the 4.5 to 1 contrast line; new panels use the warm panel colours, and any leftover white-on-white is caught by the safety rule (0.6.155).
- Distant textures use mipmaps; nearest-pixel only up close (0.6.82).

## Start-up order and saved games
- Nothing may read a list or setting before the line that makes it. Saved games are read early, so anything they point to (dyes, looks, prices) must wait for start-up to finish (`jarReady`, Startup). `scripts/start-order.mjs` checks this (0.6.142, 0.6.133).
- Test every new saved field by closing and reopening a game that has it, with each kind of value it can hold (0.6.142).
- Never set a saved value back to new after it has been loaded (a `var x = new()` lower in the file undid the load) (0.6.172). It happened again to the game's server identity (`var tradeGame = null`, every start a new game on the server, 0.6.236): `scripts/tests/save-restore-order.test.mjs` now checks every load function of the restore block.
- A call that creates something on the server once (a registration) shares one call when several parts ask at the same time (0.6.236).
- A block written above a list made further down the file (`mapDrawHooks` is made with the map, near the end) must not use it at start-up: join it on first use, or the whole game stops at load with nothing on screen, and `scripts/start-order.mjs` does not see a call (0.6.301).
- Settings read again on a timer (the owner's numbers, every 5 minutes) must change nothing when the values are the same: compare first. A real change never rebuilds the thing the child is using right now; it waits until they leave it. Rebuilding a catapult range on every read kicked the hero off, stepped them on again at turn 0 and put the knocked-down hut back (0.6.313).
- A card that opens by itself (Vital, a quiz friend) never ends what the child was doing: hide its panel under the card and bring it back on closing (0.6.313, catapults).
- Errors before start-up need their own safety net, set up first on the page; a logger further down never sees them (0.6.144).
- Check that newer browser drawing calls exist on older browsers (`roundRect`) before using them, or add a small stand-in (0.6.144).

## Fighting
- Every way of doing something has a weaker fallback rather than a dead end: no sword still fights with the pickaxe or bare hands, slower and softer (0.6.184). A rule for fighting is written once and used both up in the world and in the dungeons.

- Anything that flies (a fireball, a thrown rock, later arrows) must check drawn scenery that looks solid (trees, rock spires) as well as blocks: trees are drawn, not blocks, so a block check alone lets it fly through them (0.6.354, Nick: "fireballs go right through the trees").
- From behind the hero, a tap low on the screen lands on the ground between the camera and the hero. Never aim a shot from the hero at such a point: it flies back at the camera, which is the hero's front when the camera is turned round (0.6.354). Fly level the way the tap points instead.
## Movement, places and collision
- Turn a hero or character toward its speed only when that speed is not 0: `Math.atan2(0, 0)` is 0, a fixed way of the world. A move that carries the hero itself (a pull-up, a lift) holds the speed at 0 while a key is still held, and the hero snapped sideways in every climb (0.6.341).
- Anything that moves the hero (a push, a knock-back) must not run after the hero has left that place; check the hero is still where the move was meant for (0.6.171).
- Collision follows exactly what is drawn: a solid edge at the drawn edge, no invisible walls (0.6.136); a model's face on the cell wall it stands for (0.6.175).
- Friends, pets and helpers find their floor on everything a hero can stand on (airships, masts), not only on land blocks (0.6.167).
- Walk every new climb, stair or path with the game's own walking in a test, from bottom to top (0.6.149).
- A place joined from elsewhere uses that place's own start point, never the spot picked for a new world (0.6.87).
- Monsters below (the Underhum) are world monsters (`ENEMY_KINDS`, in `enemies`): give a new kind its own `height` and reuse the world's functions (`updateLifeBars`, `enemyTurn`, `enemySquash`, `hurtEnemy`) instead of a copy; only where it goes and what a touch does are the Underhum's own (0.6.186). Test hooks that look for things in the scene use `playRoot()`, not `scene`.

- Anything many of which can head for the same spot (monsters chasing a hero) needs a rule that keeps them apart, and a following thing needs an end (it loses interest), or they pile up on the hero (0.6.228, `monSpread`).
- Anything that places the hero (a step-up, a jump to a spot) stands them on the highest land under the whole body (`heroStandTop`), never only under its middle: a body 0.6 wide can reach a higher cell next door and start inside it, stuck (0.6.198, catapults). A safety net lifts a hero found inside blocks; its error reports (`unstuck`) show places that still do it.
- A hero standing on the ground can be a hair below the top of its block: height checks against "N blocks above the ground" need a little give (0.05), or a 2-block ledge reads as 2.01 and is refused (0.6.190).
- A jump can carry a running hero much further than it lifts: a second jump tapped late nearly doubles the distance in the air. Before a jump change, check every gap a puzzle relies on (lava rows, pits), not only wall heights (0.6.190, SPEC-101).

- Characters that move by the clock (wanderers, 0.6.312): a walking animation needs walking speed (about 1.6 blocks a second), the drawn height comes from the ground under where the body is drawn (not where it is heading), and a planned walk must go round castles and steps of more than one block (`wanRoute`), using the land-maker's ground only so every device agrees.
- A state checked at one point of the body (in water: the middle) flickers at its edge: a hero bobbing at the surface is out of the water for a moment. Give a move's rules (speed, running, extra jumps) the in-between state too (`overDeepWater`, 0.6.320), and test it by tapping, not only holding, the button.
- Esc and Back close an open card before they end a mode (catapult, map): check `anyPanelOpen()` before stepping a hero out of anything (0.6.317).
- A character that walks (Mirelo, helpers) checks every step it takes with one rule, in every state (coming, following, leaving), never only in one of them: Mirelo's dry-ground check was only in his follow walk, so he walked over a lake to a swimming child (0.6.324, `mireloDry`).

- The hero's heights are the owner's Hero size card (SPEC-165): `HH` (body), `EYE` (eyes), `HERO_SIZE.head` (head top) and `camLift()` (the camera behind). Never write 1.6, 1.5, 1.8 or 1.9 for the hero in new code. A body check that samples heights (`skyBodiesHit`) needs a sample at least every half block up the body, or a half-block cell slips between two samples.
- A 3D hero's head (with its hair) comes from the face's file, not the outfit's: its height follows the face (`HERO_FACES[].top`). Measure a new face's head top in the idle pose before adding its row (SPEC-165).

## Hints, words and buttons
- A key shortcut that presses a button must show its result where the player is looking: a number key that picked a quest closed the list at once, so nothing was seen to happen (0.6.351). Keep the panel open and mark what changed.
- Every box closes when the child taps the dark area around it (0.6.345, Nick: "triple check all boxes"). A new full-screen box goes in AWAY_BOXES (with how it closes), AWAY_OWN (it closes itself) or AWAY_STAYS (with the reason it must be answered); click-away.test.mjs fails otherwise.
- A distance or size a child reads goes through the Units helpers (`unitsFar`, `unitsNear`, `unitsTall`, `unitsThin`), never a number with "m" or "km" written after it: US players see yards, miles and feet (0.6.197).
- A hint is the next real step from where the child stands now, in words that do not change with the camera ("toward the arrow", not "left") (0.6.170).
- A button never leads nowhere: when a child cannot do something yet, say so with a "Not yet" button, not one that asks a grown-up for something impossible (0.6.151).
- Button words say what happens ("Give 10 wood"), not an item's internal name (0.6.151).
- Names picked by chance from a short list must not repeat in one world (0.6.151).
- A lit or chosen tool stays lit after use until the child turns it off (0.6.107).
- A fact about a whole group of animals or plants says "many" or "most" unless it is true of every kind in the group (songbird nests, gull colonies, 0.6.318): children and grown-ups report a fact that is not true of the bird they know.
- A button that is off says why right beside it, with a one-tap fix when there is one; never read a name from "the first bold text" of a card (the Pay step showed the grown-up's email as the plan, 11 Dec 2026). Read it from data set when the card is drawn.

## Tests and checks
- Anything that grows with play (a saved game, a list) is checked against the database's limits with a big example, not only a fresh game; a value from an outside service (a QR picture, a message) goes into a page tag encoded, never written in raw (0.6.181).
- Browser tests do run in the cloud workspace (`CHROME_PATH=/usr/bin/google-chrome`), even though older notes say they cannot: use them to reproduce a reported bug before fixing it (0.6.177).
- When a browser test fails, first check whether the test is out of date (it taps something that moved); fix old tests in the same release (0.6.100).
- Browser tests wait for the game's own clock, never for wall time (0.6.100).
- Every bug report gets a test that fails before the fix and passes after; say in the changelog what was checked and what Nick has not played yet.
- When a new model replaces an old one (the 3D heroes), carry over everything the old one wore or showed in the same release; a "later spec" note left in code is a feature quietly lost (0.6.192).
- A model change covers every character drawn with the old shape, not only the one the spec names: search for every caller of the old maker (`personModel`, `guardPerson`) and give each the new model, or write down why not. The castle staff got 3D bodies in 0.6.253, but the merchants' guards, cart riders, catapult helpers and shopkeepers kept the box shapes until Nick saw them (0.6.303).
- Characters drawn in code from their own shapes (not through `personModel` or `guardPerson`), like Dunna below, are missed by that search: also search the code for a skin-coloured ball on a body (`b.ball(` with a skin colour), and look at every named character in a picture. A body with no arms, legs or face reads as a head on a stand (0.6.329). Below is its own scene where `updatePeople3` never runs: a 3D body there is ticked and freed by the dungeon (`dunDunnaTick`, `dunDunnaFree`).
- Anything shown only for a time (a festival, a season) is tested the day after it ends too: the button, decorations and goals must all go, not only the day before it starts (0.6.189).
- A bar or strip shown at the top of the screen (the first adventure's step bar) must push down the other top strips under it, such as the dungeon's hearts (`--tutH`), checked on a phone picture (0.6.183).
- Dungeon room pieces (0.6.188): below, the camera looks along +z, so world x runs right to left on screen. A kind's `view` gives x left to right as the child sees it; `dunPiecePlace` and the walk check's props turn it (12 - x). Never place a view piece at `dunWX(pc.x)` directly.
- Team puzzle rooms (0.6.191): a team room's state comes only from where the heroes stand (`stand`), on each device; a device's own role comes from the sorted presence keys. Never send a room's state or a hint between devices.
- Anything that changes blocks without a hand on them (a catapult's throw) must keep every block a child placed: the game stores only a block's kind, so compare with what the land-maker makes there (`catSeedBlock`) rather than guessing, and keep a list of protected places (castles, roads, posts, humstones, the range itself) (0.6.222, SPEC-111).
- A panel that grows (− and + beside sliders) is checked again on a phone on its side: it must still leave the top buttons free; put things side by side on short screens instead of under each other (0.6.222).
- Keys shared by aiming and walking (0.6.195, SPEC-103): while the hero is at something that uses the arrows, A, D, digits or Space (a catapult), the keydown handler hands those keys to it first, `update()` zeroes the walk and blocks the jump, and only keys or the stick not used for aiming walk the hero off. Otherwise the hero walks or jumps while aiming.

## Pictures of the game
- Picture scripts (website, store) open the game through one shared helper (`scripts/shots-game.mjs`): a new card or first-time step at start (a safety card, Vital's offer, a step bar) is marked seen there, or every picture script quietly takes pictures with the card over them (SPEC-136, 10 Dec 2026).
- The test browser draws only a few frames a second, so `hero3Budget` drops and other heroes are drawn as box heroes: picture scripts call `gameTest.hero3HoldFps()` before a picture with other heroes, and check `gameTest.shot3d()` (3D heroes on screen, their height share and turn, box parts in view) rather than trusting the picture (SPEC-153, 0.6.311).
- A caption band is drawn below the game's own view, never over it: a card at the bottom of a phone screen (Catapult) was cut by the band (SPEC-153).
- A picture that needs a hero facing the camera holds the camera with `gameTest.holdCamera` after searching for a clear line to the hero (a camera inside a castle wall showed only blocks); the catapult turns the hero to its field every frame, so its picture moves the camera instead of the hero (SPEC-153).
- A new button in the bottom row needs its own label in `CONTROL_LABELS` (scripts/site-shots.mjs) and a retake: from 0.6.298 to 0.6.348 the phone picture's "Jump" label sat on top of RUN, unnamed (found in 0.6.349, SPEC-168). Look at the picture after every retake.

## Server calls
- Every database call made with the game's id and secret counts toward the server's 30 calls a minute per game (`actions_per_min`): count a feature's calls per tap, and keep the last good answer on screen when a call is refused, rather than blanking a list (0.6.231).

## Server calls
- Every database call made with the game's id and secret counts toward the server's 30 calls a minute per game (`actions_per_min`): count a feature's calls per tap, and keep the last good answer on screen when a call is refused, rather than blanking a list (0.6.231).
- Before raising a server limit or adding calls, first cut repeat calls by reusing recent results (caching: share a call already in flight, reuse an answer younger than a few seconds, skip asking for what the last answer already gave), and offer that option first. Ask about raising the limit only after the calls are as few as they can be (Nick, 0.6.232: "is caching not part of your building consideration and best practices?").

## Owner admin
- A data- attribute used to find a button (`closest('[data-x]')`) must never be put on its container too, as a "done" flag: every click inside the container then counts as a press (13 Dec 2026, owner cards closed when tapped). Match the element type (`button[data-x]`) and give flags their own name.
- When a spec has mockups, build their look, not only their layout: put a screenshot of each screen beside its mockup before release and go through the differences (colours, sizes, words, where buttons sit). SPEC-154 shipped with the right sections but the wrong look (12 Dec 2026).
- A button drawn in many places (a setting group's Save) gets one listener on the owner tab, not one per card: three cards that drew groups never got theirs, so their Save did nothing (SPEC-154). Every owner card and setting group names its section (`OWNER_PART_SEC`, `scripts/tests/owner-sections.test.mjs`).

## Sign-in and the website
- Google names the address its sign-in returns to (13 Dec 2026): the redirect way (`signInWithOAuth`) returns through the database's own address, so Google said "to continue to ...supabase.co". On the website use Google's own button (`www/google-signin.mjs`: Google's script loaded only after a tap, a new nonce each time, `signInWithIdToken`), so Google names dreneric.com. The page's address must be in the web client's Authorized JavaScript origins in Google Cloud.
- An emailed sign-in code makes an account that stays unconfirmed until the code is used, and the sign-in service refuses a password for an unconfirmed address ("Email not confirmed"): whatever gives an existing account a password must also confirm it (13 Dec 2026, the reviewer account).
- `middleware.js` imports nothing (0.6.296): Vercel compiles it to CommonJS, so an `import` of an `.mjs` file becomes a require() of an ES module and crashes before any code runs. A try/catch cannot save a page from a crash at load, so the home page showed 500 MIDDLEWARE_INVOCATION_FAILED. Since 0.6.297 there is no middleware at all: work that changes a page is done when the site is built (scripts/site-tags.mjs). Add a middleware only if nothing else can do the job, and then copy the few rules it needs into it, keep every line inside the try, and give its server calls a time limit.
- Reading a file is not loading it (11 Dec 2026): the fast tests passed while the live home page crashed, because they only read `middleware.js`. Anything Vercel runs (pages, server routes, the build step) is proved only by opening the live site: the live-site check (`scripts/live-check.mjs`, after every push to main) must pass before a release counts as done.
- The sign-in service fires "signed in" again when a tab comes back into view, when it refreshes the session and when a step-2 code passes. Never restart a screen the grown-up is in the middle of (a set-up, a code entry) on such an event: an authenticator set-up that re-enrolls on it hands out a new key, and the code from the app is refused (0.6.207).
- A lockout counter needs a time window: wrong tries counted for ever add up across days and lock a grown-up out on their first tries (0.6.210). When the page holds a key (an authenticator set-up), check the code there first and give a clear reason, instead of spending a try on the server.

- A security step the grown-up set up days ago must say so and say exactly what to open (the app entry's name, the day it was set up) and the way out (backup codes, lost phone) on the same screen; a bare "Type the 6 numbers" reads as a wall (11 Dec 2026, Nick's report).

## Shared worlds and the server
- A bug that made extra server rows is fixed twice: stop new rows, then clean up the old ones (a clean-up migration that moves what hangs on them and keeps an undo list), and make every list a grown-up sees read one row per device and hero (`parent_games()`, migration 0078). 0.6.236 stopped the repeats but the parents page went on showing about 48 copies of one hero until 12 Dec 2026.
- Every way to another world (Join, a world code, a friend, an invite, Go home, the server sending a hero home) goes through `wtVisit` or `wtGoHome`, which first leave anything the hero is inside (a dungeon below: `wtDunOut`) and show the loading moment (`wtTrip`). A new place a hero can be inside (a ride, a room, a mini-game) must be left there too, and a choice the child makes asks first while they are inside it (0.6.299: the world changed with the dungeon still on screen).
- A code someone can learn (a 4-letter world code, a list number) is only a way in, never a right to change something: every server function that writes a world checks the character id and its secret and who owns the world (CF-010, migration 0055). Never give a write function a code alone, and never let a "first one to ask becomes owner" rule stand where a visitor could ask first.
- `window.gameTest` is one object literal: a new hook with the name of an older one is silently replaced by the later key (0.6.254: `castleLife` was already the courtyard count). grep the name before adding a hook.
- A puzzle crossed on foot is tested by walking it cell by cell (forward or sideways, never a teleport onto each block): every cell the hero's middle passes through counts as a step. Moving to another column always touches a cell beside the path (0.6.260, Falling bridge). A path a child must follow is visible on every row to the goal, or the room says plainly how to find it: a pattern shown once and then left plain reads as a broken room (0.6.261).
- Things worked out in blocks from the seed and the clock (seats, watches): something cut at a block's end belongs to the next block's first moment too, so look in the block before as well (0.6.305: travellers whose trip was cut at a block's end vanished instead of walking off).
- Shared worlds (0.6.309): a presence key is a window, not a hero. Anything that must happen once per hero in a world (drawing, saving, leading) must check the hero's tag (`tw`), because one hero can be open in two windows or on two devices.

## Languages (0.6.263, SPEC-117)
- Tables of words (`*_TEXT`) stay plain `const` objects where they are written, and are registered with `langTable` in the block at the end of the module script: many tests cut a block out by its marks and run it alone, where a call to `langTable` does not exist.
- Start-up code (the first "Welcome back" say) must not call a helper that reads values declared later (`myNameIn` reads `profile`): it throws before the game starts. Use the plain value there (start-order test).
- A line a player reads goes in a table (`langTable`) or through `txt('English {0}', [values])` (0.6.265): never a new bare string in a panel, note or card (`languages.test.mjs` counts them and fails if they grow). A test that runs a block on its own imports `scripts/tests/lang-stub.mjs` (and lists `txt` in a vm context).
- The checker missed a single word between tags (`<span>empty</span>`), words inside a value put into a `txt` line, and the page's own HTML (0.6.287): those count now; the page's HTML words live in `PAGE_WORDS`. A new panel gets a row in the browser test "SPEC-117 H" (`PANEL_STEPS`), which loads longer French and Spanish and finds words left in English or cut.
- Never cut words with `text-overflow:ellipsis` or a fixed width with `overflow:hidden` on a label: French and Spanish run 20 to 30% longer. Let it wrap; buttons break a long word with a hyphen in the page's language (0.6.287).
- Something drawn once at start (top bar, quick bar) must redraw on a change of language: add it to `langRedraw` (0.6.287).
- Pick the line's maker by who reads it: `txt` (a child's line, checked by AI), `txtK` (a child's line a person must approve: start wizard, Settings, First dive, quiz panels, key `k.`), `txtG` (a grown-up's safety line, key `g.`, translated with vous/usted). Never use `txtG` for a child's line just to get a person's check (0.6.288).

## Android build steps (0.6.275)
- `package.json`'s `capacitor:sync:after` runs on the laptop in its own work folder, which has `www/` and `package.json` but no `scripts/`: a hook step must not call a repository script by path (0.6.272's `node scripts/app-music.mjs` stopped every Play build). Keep every step inside the hook's one `node -e` code; `app-icon.test.mjs` and `more-music.test.mjs` check it.

## Google Play releases (12 Dec 2026, the Play review rule)
- Every new release to a reviewed Play track (closed testing, Early access, open testing, production) cancels and restarts Google's review. On 11 Dec the automatic build sent each of 9 releases in 70 minutes to closed testing, so the review restarted 9 times and nothing was approved. An automatic step sends to internal testing only; a reviewed track gets one send a Toronto day, bundled, never while a review is in progress (`ERROR_IF_IN_REVIEW` on every save), and never in the same edit as internal testing. Only `override crash`, `override safety` (the release note says so) or `override nicola` may restart a review. A new release step must follow this, and any Google Play edit outside `play-release.mjs` too (`upload-play.mjs` saves with the same flag).

## Server costs
- A cost that is not Anthropic's (Google Translate, any outside service) never counts in the game's AI cap, which stops children's talks; give each job its own limit, count free tiers, and make warnings name what used the money (13 Dec 2026, migration 0081).

## Roads and scenery (0.6.356, SPEC-150)
- Anything that asks `roadAt` before its chunk is made sees no road (the road mask is written when the chunk is paved). A cached spot (spires, trees, posts) must be cleared when the roads change (`spireCache` in `upgradeWorld`), and a test that finds scenery from `groundY` alone must make the chunk before it checks it.
- A new road maker keeps every old one: never change what maker 3 lays; `roadPlan` sends maker 4 worlds to `roadPlan4`, and a record from a newer maker is kept as it came (`worldTooNew`).

## Land (0.6.358, Nick: "very mountainous, not many flat play areas")
- How the land looks is measured, not guessed: before changing `groundY`, count the share of mountain land, level ground and water over a few seeds (`landShares` in `scripts/tests/terrain.test.mjs`). The old land had a mountain range over 46% of the world.
- Never change what a land kind makes: a new look is a new kind in `LAND_KINDS` (`LAND_NOW`), recorded as `land` in the world. Old worlds keep their kind, so nothing a child built ends up floating or buried.
- A new world-record field that an older version would drop on saving goes with a higher `maker` (`ROAD_MAKER`), so versions since 0.6.356 keep the record as it is and show the update card.
- Tests that check things at fixed spots of a seed (a shore, a road, a castle's hens) pin the land kind they were measured on (`initWorld(seed, gen, gap, town, 1)`).

## Fire and other effects that touch many systems (0.6.360, SPEC-173)
- Before naming a new block's settings or state, grep the game for the name: `FIRE` was already the fireball list, so the new settings are `FIRE_SET`. A clash only shows as "Identifier has already been declared" for the whole module, and the game does not start.
- A drawn effect in the world (flames, smoke, ash) is made once at start as an instanced mesh with count 1 below the world, so no shader is learnt during play, and its glow takes places in the one light pool (`mfFrame`'s `shine` list), never a new light.
- An effect that follows from one shared message (a tree lit at a place) can run on every device from the seed and the shared clock instead of the leader sending each step: fewer messages, same result for everyone.

## Names and text from the server (0.6.362, security review SR-01)
- The server is not a filter: anything a device sends (a game name, a label) can be changed by a modified copy of the game. Every player name shown from a server answer (lists, shelves, friends, invites) goes through `safeName` or `safeNames` at the point the answer arrives, not where it is drawn, so a new screen reading the same data is covered.
