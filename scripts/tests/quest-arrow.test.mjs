// The quest arrow (0.6.123): when the goal (Nell, Tilla, Stan, a marked monster or a glowing thing) is on the screen,
// the arrow floats just above it and points down at it. Before, it stayed at the top edge pointing up, which looked
// like it pointed at the sky. Off the screen it stays at the edge and turns toward the goal. Run:
//   node --test scripts/tests/quest-arrow.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Quest arrow place'), game.indexOf('// ---- end Quest arrow place'));
const place = new Function(block + '; return missionArrowPlace;')();
const W = 360, H = 780;

test('a goal on the screen gets the arrow just above it, pointing down at it', () => {
  const a = place(270, 180, true, 0.4, W, H, 0);
  assert.equal(a.over, true);
  assert.equal(a.x, 270);
  assert.ok(a.y < 180 && a.y > 140, 'just above the goal, not at the top edge');
  assert.equal(a.rot, Math.PI, 'pointing down');
});

test('a goal behind the camera gets the edge arrow, turned toward it along the ground', () => {
  for (const [sx, sy] of [[270, 180], [-50, 300]]) {
    const a = place(sx, sy, false, Math.PI / 2, W, H, 0);
    assert.equal(a.over, false);
    assert.ok(a.x < W / 2, 'a goal to the left puts the arrow on the left');
    assert.equal(a.rot, -Math.PI / 2);
  }
});

test('0.6.166: a goal in front but off the screen gets the arrow at the nearest edge, pointing at its real place', () => {
  const left = place(-50, 300, true, 0, W, H, 0);
  assert.equal(left.x, 30); assert.equal(left.y, 300); assert.equal(left.rot, -Math.PI / 2, 'points left');
  const up = place(200, 10, true, 0, W, H, 0);
  assert.equal(up.x, 200); assert.equal(up.y, 70); assert.equal(up.rot, 0, 'a goal high up a hill: points up at it, from the edge just under it');
  const low = place(200, H, true, 0, W, H, 0);
  assert.equal(Math.abs(low.rot), Math.PI, 'below: points down');
});

test('0.6.166: the distance under the arrow is in metres, then kilometres from 1000 m, and the arrow uses the goal\'s own ground', () => {
  const units = game.slice(game.indexOf('// ---- Units (0.6.197'), game.indexOf('// ---- end of units ----'));
  const blk = game.slice(game.indexOf('function missionDistWords'), game.indexOf('// ---- end Quest arrow place'));
  const words = new Function('localStorage', 'navigator', 'logEvent', units + blk + '; return missionDistWords;')({ getItem: () => 'metric' }, { language: 'en-US' }, () => {});
  assert.equal(words(12.4), '12 m away'); assert.equal(words(999), '999 m away');
  assert.equal(words(1000), '1 km away'); assert.equal(words(1240), '1.2 km away'); assert.equal(words(0.2), '1 m away');
  assert.match(game, /lt = missionGoalFloor\(best\.t\[0\], best\.t\[1\]\)/);   // 0.6.178: a castle's floor, not its roof
  assert.match(game, /md\.textContent = dw/);
});

test('the arrow aims above the goal\'s own ground height, not the child\'s, and the bob stays small', () => {
  assert.match(game, /missionScr\.set\(best\.t\[0\], ty \+ 1\.6, best\.t\[1\]\)\.sub\(camera\.position\)/);
  assert.match(game, /bm && bm\.y \? bm\.y : lt > 1 \? lt : py/);
  const lo = place(200, 300, true, 0, W, H, 0), hi = place(200, 300, true, 0, W, H, 1);
  assert.ok(Math.abs(lo.y - hi.y) <= 8);
});

test('0.6.168: a goal farther than the camera draws still counts as in front (no arrow at the sky for a far goal)', () => {
  assert.match(game, /const front = missionScr\.dot\(fwd\) > 0\.1;/, 'in front by direction, not by the drawing distance');
  assert.match(game, /if \(missionScr\.length\(\) > 100\) missionScr\.setLength\(100\);/, 'far goals are projected 100 blocks out, same direction');
  assert.doesNotMatch(game, /const front = v\.z > -1 && v\.z < 1;/);
  // straight ahead and far, on the horizon: the arrow floats over it and points down
  const a = place(180, 340, true, 0, 360, 780, 0);
  assert.equal(a.over, true); assert.equal(a.rot, Math.PI);
});

test('0.6.168: the hero is hidden while the camera is squeezed in close to the head, and shown again when it backs out', () => {
  const blk = game.slice(game.indexOf('function placeCamera('), game.indexOf('// The held item seen through'));
  assert.match(game, /const CAM_HIDE_NEAR = 1\.3, CAM_SHOW_FAR = 1\.6;/);
  assert.match(blk, /if \(avatar\.visible && near < CAM_HIDE_NEAR\) avatar\.visible = false;/);
  assert.match(blk, /else if \(!avatar\.visible && near > CAM_SHOW_FAR\) avatar\.visible = true;/);
  assert.ok(blk.indexOf('near < CAM_HIDE_NEAR') > blk.indexOf("viewMode === 'eyes'"), 'only in the view from behind (the eyes view returns first)');
});

test('0.6.169: see-through land: only land blocks are cut (in the fragment shader, around the hero, nearer than the hero); caves and airships keep the close camera; taps go through cut land', () => {
  const blk = game.slice(game.indexOf('// ---- See-through land (0.6.169'), game.indexOf('// ---- end of see-through land ----'));
  assert.ok(blk.length > 200);
  assert.match(blk, /for \(const list of Object\.values\(blockMats\)\) for \(const m of new Set\(list\)\) cutMat\(m\);/);
  assert.match(blk, /vViewPosition\.z < uCut\.w - 0\.7/, 'only what is nearer than the hero');
  assert.match(game, /if \(dunP \|\| camRoof\(px, py, pz\) \|\| !camLandHit\(/, 'below (0.6.172), a roof or an airship hull still brings the camera in');
  assert.match(game, /landCutHides\(e\.clientX, e\.clientY\)/, 'a tap goes through cut-away land');
  const eyes = game.slice(game.indexOf("if (viewMode === 'eyes') {", game.indexOf('function placeCamera(')), game.indexOf('backGoal(camGoal);', game.indexOf('function placeCamera(')));
  assert.match(eyes, /landCut\.on\.value = 0;/, 'nothing is cut through the eyes');
});

test('0.6.171: no shaking: the land check walks the same steps with the same small box as the camera check, so they never disagree', () => {
  const room = game.slice(game.indexOf('function camRoom('), game.indexOf('const camHead'));
  const land = game.slice(game.indexOf('function camLandHit('), game.indexOf('// Where the see-through window goes:'));
  assert.match(room, /t \+= 0\.1/); assert.match(land, /t \+= 0\.1/);
  assert.match(game.slice(game.indexOf('function camClear('), game.indexOf('function camRoom(')), /const r = 0\.2;/);
  assert.match(land, /const r = 0\.2;/);
  assert.match(land, /for \(const ox of \[-r, r\]\) for \(const oy of \[-r, r\]\) for \(const oz of \[-r, r\]\)/);
});

test('0.6.172: below, the camera stays low and close (Nick: zoomed out above the dungeon)', () => {
  // 0.6.235: how far back and how high comes from dunCamReach (more room on a phone held upright, the zoom counts), still
  // under the ceiling (checked in dungeon-camera-scale.test.mjs)
  assert.match(game, /if \(dunP\) \{   \/\/ below \(0\.6\.172\): the camera stays low, under the ceiling[^\n]*\n    const R = dunCamReach\(camera\.aspect, zoom\);[^\n]*\n[^\n]*flat > R\.flat \? R\.flat \/ flat : 1;\n    camGoal\.set\(px \+ ox \* k, Math\.min\(camGoal\.y, py \+ R\.up \+ camLift\(\)\), pz \+ oz \* k\);/);
});

// 0.6.178 (Nick's report of 6 Dec 2026: "why is it pointing to the castle flag roof?"): inside a castle the arrow stands on the
// castle's walking level; a parcel's arrow leads to the cousin at their stall once that castle is drawn; Go is the only goal
test('0.6.178: a goal inside a castle uses the castle floor; a parcel leads to the cousin; a quest chosen with Go is the only goal', () => {
  const blk = game.slice(game.indexOf("// ---- The arrow at a person, not on a roof (0.6.178"), game.indexOf('// ---- end of the arrow at a person ----'));
  const floor = new Function('castlesIn', 'landTop', 'THREE', 'vendorsNear', 'castleId', blk + '; return missionGoalFloor;');
  const inCastle = floor((x0, z0) => x0 > 100 ? [{ floorY: 14 }] : [], () => 46, { Vector3: class {} }, () => [], c => c);
  assert.equal(inCastle(150, 0), 14, 'the castle floor');
  assert.equal(inCastle(50, 0), 46, 'elsewhere the top of the land, as before');
  assert.match(game, /m\.kind === 'deliver' && m\.at\) out\.push\(missionCousinAt\(m\) \|\| m\.at\)/);
  assert.match(game, /if \(typeof dunGoal !== 'undefined' && dunGoal\) \{ const t = \[dunGoal\.x, dunGoal\.z\]; t\.what = DUN_TEXT\.arrowWhat; return \[t\]; \}/);
});

// 0.6.193 (Nick's report of 8 Dec 2026: "I get to the destination and then once I reach it it sends me somewhere else"):
// reaching the quest's humstone cleared the goal, so the one arrow fell back to an errand 2 km away. Now the goal stays
// until the child goes in or taps Stop, and arriving opens the humstone's card once (or says to tap it).
test('humstones tap to join (12 Dec 2026): arriving keeps the goal and the stone hums once; its card never opens by itself', () => {
  const a = game.slice(game.indexOf('// ---- Arriving at the quest\'s humstone'), game.indexOf('// ---- end of arriving at the quest\'s humstone'));
  assert.ok(a.length > 100, 'the block is marked');
  const arrive = new Function(a + '; return dunArrive;')();
  const g = { x: 0, z: 0 };
  assert.equal(arrive(g, 41), '', 'far away: nothing');
  assert.equal(arrive(g, 3), 'hum', 'at the stone: it hums');
  assert.equal(arrive(g, 2), '', 'only once while standing there');
  assert.equal(arrive(g, 8), '', 'a few steps away: still nothing');
  assert.equal(arrive(g, 3), '', 'and back: not again');
  assert.equal(arrive(g, 12), '', 'walked away');
  assert.equal(arrive(g, 3), 'hum', 'back again: it hums again');
  assert.equal(arrive(null, 1), '');
  // the goal is no longer cleared on arrival: only going in (dunStart), Stop, another goal or the first dive's end clear it
  const upd = game.slice(game.indexOf('function updateHumstones('), game.indexOf('// ---- Arriving at the quest\'s humstone'));
  assert.ok(!/dunGoal\s*=\s*null/.test(upd), 'updateHumstones never clears the goal');
  assert.ok(!/openHumstone\(/.test(upd), 'walking up to a humstone never opens its card (only a tap does)');
  assert.match(upd, /dunArrive\(o, [^)]*\)\) === 'hum'\) \{ addNote\(fillText\(DUN_TEXT\.humming/, 'the hum is a line in the Activity log');
  assert.ok(/humming: 'The humstone of \{name\} is humming\. Tap it to go in\.'/.test(game));
  assert.match(game, /if \(m\.hum\) \{ openHumstone\(m\); return; \}/, 'a tap on the stone opens the card');
});

// 0.6.201 (Nick's report of 8 Dec 2026, two pictures at a catapult range): following Catapult practice, the arrow still said
// "Catapult range · 4 m away" beside the catapult and nothing said what to do; after stepping away, the practice (2 of 4) was no
// longer followed and the one arrow pointed at an errand 2.6 km off. Now the arrow hides once a catapult is in reach, arriving
// steps the hero up by itself (once, when no card is open), and the range stays the practice's goal until it is done or Stop.
test('0.6.201: arriving at the practice\'s catapult steps up once; the range stays the goal until the practice is done', () => {
  const a = game.slice(game.indexOf('// ---- Arriving at the practice\'s catapult'), game.indexOf('// ---- end of arriving at the practice\'s catapult ----'));
  assert.ok(a.length > 100, 'the block is marked');
  const arrive = new Function('CAT_REACH', a.slice(0, a.indexOf('// The goal range')) + '; return catArrive;')(3);
  const g = { c: {} };
  assert.equal(arrive(g, 40, false), '', 'far away: nothing');
  assert.equal(arrive(g, 4, true), '', 'in reach with the Quests panel open: wait');
  assert.equal(arrive(g, 4, false), 'step', 'in reach (4 m, as in the picture) with nothing open: step up');
  assert.equal(arrive(g, 3, false), '', 'only once while standing there (stepping away does not step up again)');
  assert.equal(arrive(g, 8, false), '', 'a few steps away: nothing');
  assert.equal(arrive(g, 12, false), '', 'walked away');
  assert.equal(arrive(g, 4.4, false), 'step', 'back again: step up again');
  assert.equal(arrive(null, 1, false), '');
  assert.equal(arrive({ c: {}, here: true }, 2, false), '', 'a goal set by stepping up is already here');
  const w = game.slice(game.indexOf('// ---- Catapult ranges in the world (0.6.195'), game.indexOf('// ---- end of catapult ranges in the world ----'));
  const up = w.slice(w.indexOf('function catStepUp('), w.indexOf('// Where the hero stands at a catapult'));
  assert.ok(!/catGoal\s*=\s*null\s*;/.test(up.replace("catQuest().done ? null", '')), 'stepping up no longer clears the goal');
  assert.match(up, /catGoal = catQuest\(\)\.done \? null : \{ c: R\.c, here: true(, w: catWorldN)? \}/, 'stepping up makes this range the practice\'s goal');
  assert.match(w, /q\.done = true; catHero\.boots = q\.day; catGoal = null;/, 'the goal ends with the practice');
  assert.match(w, /t\.near = catAt && catAt\.L === G\.L \? Infinity : CAT_REACH \+ 1\.5/, 'the arrow hides in reach and at the catapult');
  assert.match(w, /catArriveTick\(\);/, 'checked every frame');
  assert.match(w, /const R = catRange\(c\), \[mx, mz\] = R \? \[R\.x, R\.z\] : castleMid\(c\)/, 'Go measures to the range, not the castle\'s middle');
});

// 0.6.201 (Nick, 8 Dec 2026: "first person view doesn't work well ... better yet an aerial view"): at a catapult the camera
// rises behind and above it and looks down the field toward the target, through the eyes too.
test('0.6.201: the range view stands behind and above the catapult and looks toward the target', () => {
  const b = game.slice(game.indexOf('// ---- The range view (0.6.201'), game.indexOf('// ---- end of the range view ----'));
  assert.ok(b.length > 100, 'the block is marked');
  const spot = new Function(b.slice(b.indexOf('function catCamSpot'), b.indexOf('function catCamPlace')) + '; return catCamSpot;')();
  const S = spot(0, 10, 0, 0, 30);   // facing +z, target 30 m off
  assert.ok(S.cam[2] < -2 && S.cam[1] > 10 + 7, 'behind and above: ' + S.cam);
  assert.ok(S.look[2] > 10 && S.look[2] < 30, 'looks down the field, short of the target: ' + S.look);
  const far = spot(0, 10, 0, 0, 90);
  assert.ok(far.cam[1] > S.cam[1], 'higher for a far target');
  assert.match(game, /if \(catCamFn && catCamFn\(cp, dt, snap\)\) return;/, 'placeCamera uses it');
  assert.match(game, /if \(viewMode === 'eyes'\) \{ catEyesBack = true; setView\('back', false\); \}/, 'through the eyes: behind the hero while at the catapult');
  assert.match(game, /if \(catEyesBack\) \{ catEyesBack = false; setView\('eyes', false\); \}/, 'and back on stepping away');
});
