// Double jump to climb up 2 blocks (0.6.190, SPEC-101). The rules block ("Double jump and climbing: the rules") is copied out
// of the game file with the world code, as in caves-castles.test.mjs, and run on a real world and on built test walls:
// the second jump's height, the ledge catch, the easy way first, the climb times, the owner's settings card, and the
// dungeon check (nothing in a puzzle room can be skipped with a 2-block reach). The browser test "SPEC-101" plays the
// double jump, the pull-up, the tip and a climbing monster in the game.
// Run from the repository root:  node --test scripts/tests/double-jump.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), events = read('docs/EVENTS.md');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ CLIMB, setClimbSettings, djSpeed, ledgeTop, monEasyWay, monClimbTime, JUMP, GRAV, HH, JUMP_PEAK, CLIMB_CATCH, MON_REACH,
  initWorld, get, groundY, T, CENTER, dunFloorPlan, setDunSettings, dunCellAt, DC, DUN_FL, DUN_W, DUN_WS, DUN_LOW_WALL, DUN_LAVA_GAP, DUN_LAVA_ROOF, SPEED, overDeepWater })`;
const ctx = vm.createContext({ txt, Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Intl, Date,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
W.setDunSettings({});
const rules = game.slice(game.indexOf('// ---- Double jump and climbing: the rules (0.6.190, SPEC-101) ----'), game.indexOf('// ---- end of double jump and climbing rules ----'));
const MARKET_ROWS = [['dj_on', 1], ['dj_height', 2.5], ['dj_air_jumps', 1], ['ledge_reach', 2], ['ledge_time', 0.5], ['mon_climb_on', 1], ['mon_climb_fast', 0.5], ['mon_climb_slow', 1], ['mon_detour', 6], ['mon_giveup', 10], ['dj_tip', 1]];

// The hero's flight, played like the game's update(): a jump, then the second jump `tap` seconds later (or never)
function flight(tap, { from = 0, first = W.JUMP, ceiling = Infinity, dt = 1 / 240 } = {}) {
  let y = from, vy = first, t = 0, peak = y, tapped = tap === null;
  while (t < 5) {
    if (!tapped && t >= tap) { vy = W.djSpeed(y, from); tapped = true; }
    vy -= W.GRAV * dt; y += vy * dt; t += dt;
    if (y + W.HH > ceiling) { y = ceiling - W.HH; vy = Math.min(vy, 0); }
    peak = Math.max(peak, y);
    if (y <= from && vy < 0 && t > 0.05) return { peak, air: t };
  }
  return { peak, air: t };
}

test('the rules block is there, and draws nothing, sends nothing, reads no clock and uses no chance', () => {
  assert.ok(rules.length > 2000);
  assert.doesNotMatch(rules, /THREE\.|document\.|logEvent|Math\.random|Date\.now|performance\.now|sb\./);
});

test('SPEC-101: one jump reaches 1.28 blocks; the second jump takes the feet 2.5 above the ground, whenever it is tapped in the air', () => {
  assert.ok(Math.abs(W.JUMP_PEAK - 1.28) < 1e-9);
  assert.ok(Math.abs(flight(null).peak - 1.28) < 0.02, 'a normal jump is unchanged');
  for (const tap of [0.03, 0.1, 0.2, 0.3, 0.32, 0.4, 0.5]) {
    const p = flight(tap).peak;
    assert.ok(p > 2.45 && p < 2.55, `tapped after ${tap} s: the feet reach ${p.toFixed(2)}`);
    assert.ok(p > 2 && p < 3, 'a 2-block wall is cleared, a 3-block wall is not');
  }
});

test('SPEC-101: with Spring berries the first jump is high and the second is the normal double jump (about 1.2 more)', () => {
  const berry = W.JUMP * Math.sqrt(3), peak1 = berry * berry / (2 * W.GRAV);
  const p = flight(berry / W.GRAV, { first: berry }).peak;   // tapped at the top of the berry jump
  assert.ok(Math.abs(p - peak1 - (W.CLIMB.height - W.JUMP_PEAK)) < 0.05, `berries ${peak1.toFixed(2)} then ${p.toFixed(2)}`);
  assert.ok(p - peak1 < 1.35, 'the berry jump plus about 1.3 at most');
});

test('SPEC-101: the owner\'s double jump height changes the jump; the switch values match the admin card', () => {
  const was = { ...W.CLIMB };
  W.setClimbSettings({ dj_on: 1, dj_height: 2.8, dj_air_jumps: 1, ledge_reach: 2, ledge_time: 0.5, mon_climb_on: 1, mon_climb_fast: 0.5, mon_climb_slow: 1, mon_detour: 6, mon_giveup: 10, dj_tip: 1 });
  const p = flight(0.3).peak;
  assert.ok(p > 2.75 && p < 2.85, 'dj_height 2.8: ' + p);
  W.setClimbSettings({ dj_on: 1, dj_height: 2.5, dj_air_jumps: 1, ledge_reach: 2, ledge_time: 0.5, mon_climb_on: 1, mon_climb_fast: 0.5, mon_climb_slow: 1, mon_detour: 6, mon_giveup: 10, dj_tip: 1 });
  assert.deepEqual({ ...W.CLIMB }, was);
  for (const [k, v] of MARKET_ROWS) {
    assert.match(game, new RegExp(`\\['${k}', 'jump', ${v}, `), 'game row ' + k);
    assert.match(admin, new RegExp(`\\['${k}', 'jump', ${v}, `), 'admin row ' + k);
  }
  assert.match(admin, /\['jump', 'Jumping and climbing', \[\]\]/);
  assert.match(admin, /CHART_NO_MARK = new Set\(\['jump'[,\]]/, 'not economy numbers: no marker on the economy chart');
});

// A test wall: solid blocks listed as 'x,y,z' on flat ground (y < 0 is ground)
const wall = cells => { const s = new Set(cells); return (x, y, z) => y < 0 || s.has(x + ',' + y + ',' + z); };
const column = (x, z, h) => Array.from({ length: h }, (_, y) => x + ',' + y + ',' + z);

test('SPEC-101: the ledge ahead: a 1 or 2-block wall is caught, a 3-block wall is not; no room on top or a ceiling above stops it', () => {
  const two = wall(column(1, 0, 2)), three = wall(column(1, 0, 3));
  assert.equal(W.ledgeTop(two, 0.5, 0, 0.5, 1.1, 0.5, 0, 2, 2), 2);
  assert.equal(W.ledgeTop(wall(column(1, 0, 1)), 0.5, 0, 0.5, 1.1, 0.5, 0, 2, 2), 1);
  assert.equal(W.ledgeTop(three, 0.5, 0, 0.5, 1.1, 0.5, 0, 2, 2), null, '3 blocks is too high');
  assert.equal(W.ledgeTop(three, 0.5, 2, 0.5, 1.1, 0.5, 0, 2, 2), null, 'measured from the ground jumped from, not the feet now');
  assert.equal(W.ledgeTop(wall([...column(1, 0, 2), '1,3,0']), 0.5, 0, 0.5, 1.1, 0.5, 0, 2, 2), null, 'no room for the hero on top');
  assert.equal(W.ledgeTop(wall([...column(1, 0, 2), '0,3,0']), 0.5, 0, 0.5, 1.1, 0.5, 0, 2, 2), null, 'a ceiling over the hero: no pull-up through it');
  assert.equal(W.ledgeTop(wall(['1,1,0', '1,2,0']), 0.5, 0, 0.5, 1.1, 0.5, 0, 2, 2), null, 'an overhang is not a ledge');
  assert.equal(W.ledgeTop(two, 0.5, 0, 0.5, 0.6, 0.5, 0, 2, 2), null, 'the hero\'s own cell is not ahead');
  // the catch: a single jump's top (1.28) is 0.72 under a 2-block top, more than the hands' reach; the second jump gets there
  assert.ok(2 - W.JUMP_PEAK > W.CLIMB_CATCH && 2 - 2.5 < W.CLIMB_CATCH);
  assert.equal(W.MON_REACH, 2, 'monsters never climb more than 2 blocks');
});

test('SPEC-101: monsters climb in 0.5 s (power 3 and up) or 1 s (Goblins and Imps); a one-block step is a hop', () => {
  for (const p of [3, 4]) assert.equal(W.monClimbTime(p, 2), 0.5);
  for (const p of [1, 2]) assert.equal(W.monClimbTime(p, 2), 1);
  assert.equal(W.monClimbTime(1, 1), 0.25);
});

test('SPEC-101: easy way first: a 1-block step within 6 blocks is used; one further away, or none, means climbing', () => {
  // a 2-block shelf along x = 3 (z from -10 to 10) with a 1-block step at z = sz, x = 2
  const shelf = sz => { const c = []; for (let z = -10; z <= 10; z++) for (let x = 3; x <= 6; x++) c.push(...column(x, z, 2)); if (sz !== null) c.push(2 + ',0,' + sz); return wall(c); };
  const w4 = W.monEasyWay(shelf(4), 2.5, 0, 0.5, 4.5, 0.5, 2, 6, 2);
  assert.ok(w4 && w4.length, 'a step 4 blocks along is found');
  assert.ok(w4.some(c => c[0] === 2 && c[2] === 4 && c[1] === 1), 'up the step');
  assert.equal(w4[w4.length - 1][1], 2, 'the way ends on top');
  assert.equal(W.monEasyWay(shelf(9), 2.5, 0, 0.5, 4.5, 0.5, 2, 6, 2), null, 'a step 9 blocks away is too far to look');
  assert.equal(W.monEasyWay(shelf(null), 2.5, 0, 0.5, 4.5, 0.5, 2, 6, 2), null, 'no step: climb');
  assert.equal(W.monEasyWay(shelf(4), 2.5, 0, 0.5, 4.5, 0.5, 2, 0, 2), null, 'mon_detour 0: no looking');
});

// 8,552 lookups on this land (13 Dec 2026), about 3 ms on a laptop; the budget leaves room for small changes, not a bigger look.
const LOOK_BUDGET = 12000;
test('SPEC-101 builder question 5: the easy-way look for 8 chasing monsters at once is short', () => {
  W.initWorld(4242);
  const spots = [];
  for (let i = 0; spots.length < 8 && i < 400; i++) { const x = W.CENTER + (i * 37) % 300 - 150, z = W.CENTER + (i * 53) % 300 - 150, y = W.groundY(x, z) + 1; if (y > 30) spots.push([x + 0.5, y, z + 0.5]); }
  const isSolid = (x, y, z) => { const t = W.get(x, y, z); return t !== W.T.AIR && t !== W.T.WATER; };
  for (const [x, y, z] of spots) W.monEasyWay(isSolid, x, y, z, x + 3, z, y + 2, 6, 2);   // warm the land's chunks
  // Counted in block lookups, not in milliseconds: a wall-clock limit failed again and again on GitHub's shared machines
  // (8 to 11 ms there, 28 times from 9 to 13 Dec 2026) with nothing wrong in the game. The look is bounded by its square
  // (r = 6: 13 by 13 columns, at most 2000 cells), so the lookups say how much work it does on any computer.
  let looks = 0;
  const counted = (x, y, z) => { looks++; return isSolid(x, y, z); };
  for (const [x, y, z] of spots) W.monEasyWay(counted, x, y, z, x + 3, z, y + 2, 6, 2);
  const t0 = process.hrtime.bigint(), N = 20;
  for (let k = 0; k < N; k++) for (const [x, y, z] of spots) W.monEasyWay(isSolid, x, y, z, x + 3, z, y + 2, 6, 2);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log(`# 8 monsters' easy-way look: ${looks} block lookups, ${ms.toFixed(2)} ms in all on this computer (for information only)`);
  assert.equal(spots.length, 8, '8 monsters on the land');
  assert.ok(looks <= LOOK_BUDGET, 'all 8 at once well inside one frame: ' + looks + ' block lookups (at most ' + LOOK_BUDGET + ')');
});

test('SPEC-101: nothing in a dungeon puzzle room can be skipped with a 2-block reach: inner walls and statues are 3 high, the lava is too long to jump under its low roof', () => {
  const FL = W.DUN_FL;
  assert.equal(W.DUN_LOW_WALL, 3); assert.equal(W.DUN_LAVA_GAP, 2); assert.equal(W.DUN_LAVA_ROOF, 3);
  let tiles = 0, statues = 0, lava = 0, secret = 0, bestAir = 0;
  for (let tap = 0.01; tap < 0.7; tap += 0.005) bestAir = Math.max(bestAir, flight(tap, { ceiling: 3 }).air);   // tapped early, at the top or just before landing
  for (const dun of ['clinkety', 'cindermarch', 'glintwell']) for (const setting of ['gentle', 'bold', 'daring']) for (let f = 1; f <= 60; f++) {
    const P = W.dunFloorPlan({ seed: 4242, dun, day: '2026-12-08', floor: f, setting, math: 40, words: 40, last: 60 });
    const cell = (x, y, z) => W.dunCellAt(P, x, y, z);
    const inRoom = z => P.rooms.some(rm => z >= rm.z0 && z <= rm.z1);
    // every wall or statue standing inside a room (not the outer walls) is at least 3 blocks high
    for (let z = 0; z < P.DZ; z++) for (let x = 1; x < W.DUN_WS - 1; x++) {
      const c = cell(x, FL, z);
      if (c !== W.DC.WALL && c !== W.DC.STATUE) continue;
      if (c === W.DC.STATUE && P.rooms.some(rm => rm.kind === 'climb' && z >= rm.z0 && z <= rm.z1)) continue;   // Block climb's blocks are one high on purpose (0.6.191): the stair up its 3-high ledge
      const inside = x < W.DUN_W - 1 ? inRoom(z) : !!(P.secret && x > W.DUN_W && x < W.DUN_W + P.secret.p.S - 1 && z > P.secret.oz && z < P.secret.oz + P.secret.p.S - 1);
      if (!inside) continue;
      for (let y = FL; y < FL + 3; y++) assert.ok([W.DC.WALL, W.DC.STATUE].includes(cell(x, y, z)), `${dun} ${setting} floor ${f}: ${x},${z} is lower than 3 blocks`);
      if (c === W.DC.STATUE) statues++; else if (x >= W.DUN_W) secret++; else tiles++;
    }
    for (const rm of P.rooms) if (rm.kind === 'lava') {
      lava++;
      for (let z = rm.lavaFrom; z <= rm.lavaTo; z++) for (let x = 1; x <= 11; x++) assert.equal(cell(x, FL + 3, z), W.DC.WALL, 'the roof over the lava');
      // the best double jump under the roof (any tap time) at full running speed, from the very edge (the body overhangs by 0.3 at each
      // end), stays short of the far side; the stones are still reached with single jumps (2 rows of lava before and after)
      const across = W.SPEED * bestAir + 0.6, lavaLen = rm.lavaTo - rm.lavaFrom + 1;
      assert.ok(across < lavaLen, `${dun} floor ${f}: a jump carries ${across.toFixed(2)} blocks over ${lavaLen} blocks of lava`);
      const stones = []; for (let z = rm.lavaFrom; z <= rm.lavaTo; z++) if (cell(6, FL - 1, z) === W.DC.PLAT) stones.push(z);
      assert.equal(stones.length, rm.p.n); assert.equal(stones[0] - rm.lavaFrom, 2); assert.equal(rm.lavaTo - stones[stones.length - 1], 2);
      assert.ok(W.SPEED * flight(null).air > 2 + 0.7, 'one jump crosses the 2 rows to a stone');
      assert.ok(rm.z1 >= rm.lavaTo + 2, 'room beyond the lava to land and cross');
    }
  }
  assert.ok(tiles > 0 && statues > 0 && lava > 0, `checked ${tiles} wall cells, ${statues} statues, ${lava} lava rooms, ${secret} secret room walls`);
  // the reason: in the open a double jump tapped just before landing carries a running hero about 8 blocks, more than the
  // old lava (4 to 6 rows) and the new one (7 to 9)
  let open = 0; for (let tap = 0.01; tap < 0.7; tap += 0.005) open = Math.max(open, flight(tap).air);
  assert.ok(W.SPEED * open + 0.6 > 8, 'in the open a double jump carries ' + (W.SPEED * open).toFixed(2));
});

test('SPEC-101: records and presence: climb (game words) and mv are listed; the friends\' move word holds dj or up only', () => {
  assert.match(events, /\| `climb` \|/);
  assert.match(events, /\| `mv` \|/);
  assert.match(game, /mv: Array\.isArray\(m\.mv\) && m\.mv\.length === 2 && Number\.isInteger\(m\.mv\[0\]\) && \(m\.mv\[1\] === 'dj' \|\| m\.mv\[1\] === 'up'\)/);
  for (const w of ['double_jump', 'pull_up', 'tip', 'monster_climb', 'monster_gave_up']) assert.match(game, new RegExp(`climbLog\\('${w}'\\)`));
});

test('SPEC-101: the first-time tip says Tap JUMP twice (Space on a computer), once per hero, kept with the hero\'s saved game', () => {
  assert.match(game, /isTouch \? txt\('Two blocks high\? Tap JUMP twice to climb up!'\) : txt\('Two blocks high\? Press Space twice to climb up!'\)/);
  assert.match(game, /profile\.djTip = 1;/);
});

// Bug of 12 Dec 2026 (Nick: "looks like I'm running on water when I continuously jump"): bobbing up at the surface of a lake,
// tapping jump gave the second jump and full walking or running speed, so the hero hopped across the water. Over deep water
// the hero keeps swimming: swimming speed, no running, no second jump unless pressed against a shore.
test('bug 12 Dec 2026: over deep water the hero keeps swimming: no second jump, no running, swimming speed', () => {
  W.initWorld(4242);
  // The lake of the browser tests (column 199960, 200040 in seed 4242: sand at 3, water from 4 to 8)
  assert.equal(W.get(199960, 8, 200040), W.T.WATER);
  assert.equal(W.overDeepWater(199960.5, 8.5, 200040.5), true, 'in the water');
  assert.equal(W.overDeepWater(199960.5, 9.3, 200040.5), true, 'bobbing just above the surface');
  assert.equal(W.overDeepWater(199960.5, 10.6, 200040.5), true, 'a hop above the surface');
  assert.equal(W.overDeepWater(199960.5, 12.2, 200040.5), false, 'high above: a jump from a cliff, not swimming');
  // Dry land and shallow water are not deep water
  const g = W.groundY(200000, 200000);
  assert.notEqual(W.get(200000, g, 200000), W.T.WATER);
  assert.equal(W.overDeepWater(200000.5, g + 1.2, 200000.5), false, 'over dry land');
  // In the game: the surface counts as swimming for running, speed, the second jump and the 3D hero
  assert.match(game, /const surf = !inWater && !onGround && wetT > 0 && !dunP && overDeepWater\(px, py, pz\);/);
  assert.match(game, /runTick\(dt, [^\n]*\{ swim: inWater \|\| surf,/);
  assert.match(game, /const walkTop = SPEED \* \(inWater \|\| surf \? 0\.6 : 1\)/);
  assert.match(game, /airJumpLeft > 0 && \(!surf \|\| blocked\) &&/);
  assert.match(game, /hero3Tick\(dt, inWater, surf\)/);
});

test('bug 13 Dec 2026: the hero keeps facing the way it walks during a pull-up (no turn from a speed of 0)', () => {
  const upd = game.slice(game.indexOf('\nfunction update(dt) {'), game.indexOf('headGroup.rotation.y = headYaw;'));
  assert.match(upd, /vx = vz = vy = 0|heroLedgeTick\(dt\)/, 'the pull-up holds the speed at 0 while the keys are held');
  const turns = upd.match(/avatar\.rotation\.y = Math\.atan2\(vx, vz\)/g) || [];
  assert.equal(turns.length, 1, 'one place turns the hero to where it walks');
  assert.match(upd, /if \(moving && \(vx \|\| vz\)\) avatar\.rotation\.y = Math\.atan2\(vx, vz\)/, 'never atan2(0, 0), which faced one fixed way of the world');
});
