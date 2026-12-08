// Catapult ranges at castles (0.6.195, SPEC-103). The rules block ("Catapult ranges: the rules") is copied out of the game
// file with the world code, as in caves-castles.test.mjs, and run on real worlds: where the ranges go, the arc of a throw,
// scoring, stages, tips, the practice hut, the residents' throws, the daily practice and the owner's settings card. The
// browser test "SPEC-103" plays stepping up, aiming, throwing and the panel in the game.
// Run from the repository root:  node --test scripts/tests/catapult.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), events = read('docs/EVENTS.md');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ CAT, CAT_WHAT, CAT_REACH, CAT_TURN, CAT_BULL, CAT_LIFT, setCatSettings, catSpeed, catFlat, catPullFor, catPath, catScore, catStage,
  catRingPick, catTipPick, catQuestN, catRange, catRangeCache, catCellOk, catSpotOnField, catHutSpot, catHutNext, catHutK0, CAT_HUT_MOVE, CAT_HUT_RISE, catResThrow, catClampTurn, catAngDiff,
  initWorld, frontTurn, castleNetwork, castleCovers, castleId, groundY, get, T, WATER_Y, roadAt, setDunSettings, inPlay, solid })`;
const ctx = vm.createContext({ Math, Uint8Array, Int8Array, Int16Array, Int32Array, Float32Array, Float64Array, Map, Set, JSON, Number, String, Array, Object, Intl, Date,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
W.setDunSettings({});
const rules = game.slice(game.indexOf('// ---- Catapult ranges: the rules (0.6.195, SPEC-103) ----'), game.indexOf('// ---- end of catapult range rules ----'));
const world = game.slice(game.indexOf('// ---- Catapult ranges in the world (0.6.195, SPEC-103) ----'), game.indexOf('// ---- end of catapult ranges in the world ----'));
const FLAT = { top: () => 0, wet: () => false, tree: () => null };
const defaults = () => W.setCatSettings({});
const land = (ang, pull, what, w = FLAT) => W.catPath(w, 0, 0, 0, 0, ang, pull, what);

test('the two blocks are there; the rules draw nothing, send nothing, read no clock and use no chance', () => {
  assert.ok(rules.length > 4000 && world.length > 20000);
  assert.doesNotMatch(rules, /THREE\.|document\.|logEvent|sendSync|Math\.random|Date\.now|performance\.now|trustedNow|sb\./);
  assert.ok(game.indexOf('// ---- Catapult ranges: the rules') < end, 'the rules are in the world code (the world tests run them)');
  assert.doesNotMatch(world, /setBlock\(|placeCell\(|digCell\(/, 'a throw never digs, breaks or builds a block');
});

test('physics: 45 degrees at full pull lands about 69 m (rock, 26 m/s, gravity 9.8); 30 and 60 degrees land within 3 m of each other', () => {
  defaults();
  const r = land(45, 10, 1);
  assert.ok(Math.abs(r.dist - 69) <= 1.2, '45 degrees, pull 10: ' + r.dist.toFixed(2));
  assert.ok(Math.abs(W.catFlat(45, 10, 1) - 68.98) < 0.05);
  const a = land(30, 7, 1).dist, b = land(60, 7, 1).dist;
  assert.ok(Math.abs(a - b) <= 3, `30 degrees ${a.toFixed(1)} m, 60 degrees ${b.toFixed(1)} m`);
  assert.ok(land(45, 7, 1).dist > a && land(45, 7, 1).dist > b, '45 degrees goes the farthest');
  assert.ok(land(60, 7, 1).t > land(30, 7, 1).t, 'high throws stay in the air longer');
  assert.ok(land(60, 7, 1).peak > land(30, 7, 1).peak);
});

test('what is thrown: a cannonball lands shorter and a pumpkin farther with the same angle and pull', () => {
  defaults();
  const [p, r, f, c] = [0, 1, 2, 3].map(w => land(45, 6, w).dist);
  assert.ok(c < r && r < p, `cannonball ${c.toFixed(1)}, rock ${r.toFixed(1)}, pumpkin ${p.toFixed(1)}`);
  assert.ok(Math.abs(f - r) < 0.01, 'a fireball flies like a rock');
  assert.deepEqual([...W.CAT_WHAT], ['pumpkin', 'rock', 'fireball', 'cannonball']);
});

test('the path meets the land, water and trees; residents aim with catPullFor', () => {
  defaults();
  const hill = { top: (x, z) => z > 20 ? 5 : 0, wet: () => false, tree: () => null };
  const h = land(45, 8, 1, hill);
  assert.ok(Math.abs(h.y - 5) < 0.05 && h.z >= 20, 'a throw onto a hill lands on its top');
  const lake = { top: () => 0, wet: (x, z) => z > 30, tree: () => null };
  assert.equal(land(45, 8, 1, lake).on, 'water');
  const T0 = { x: 0, z: 25 }, wood = { top: () => 0, wet: () => false, tree: (x, y, z) => Math.abs(z - 25) < 1 && y < 8 ? T0 : null };
  const t = land(20, 9, 1, wood);
  assert.equal(t.on, 'tree'); assert.equal(t.tree, T0);
  for (const d of [12, 25, 40]) { const pull = W.catPullFor(d, 45, 1); assert.ok(Math.abs(W.catFlat(45, pull, 1) - d) < 0.01); }
  assert.equal(W.catPullFor(500, 45, 1), 10, 'out of reach: full pull');
});

test('scoring: a bullseye within 1 m, a hit within the ring, a miss says short, long, left or right by whole metres', () => {
  defaults();
  assert.equal(W.catScore(0, 0, 0, 20.5, 0, 20).kind, 'bull');
  assert.equal(W.catScore(0, 0, 0, 22, 0, 20).kind, 'hit');
  const s = W.catScore(0, 0, 0, 14, 0, 20); assert.deepEqual([s.kind, s.miss, s.m, s.land, s.target], ['miss', 'short', 6, 14, 20]);
  assert.equal(W.catScore(0, 0, 0, 27, 0, 20).miss, 'long');
  assert.equal(W.catScore(0, 0, 3, 20, 0, 20).miss, 'left', 'looking down +z, +x is to the left');
  assert.equal(W.catScore(0, 0, -3, 20, 0, 20).miss, 'right');
});

test('stages: Learner, then Steady at 10 hits, Sure Shot at 25; each stage puts the ring farther', () => {
  defaults();
  assert.deepEqual([0, 9, 10, 24, 25, 99].map(W.catStage), [0, 0, 1, 1, 2, 2]);
  for (const [st, lo, hi] of [[0, 12, 25], [1, 20, 40], [2, 30, 60]]) {
    assert.equal(W.catRingPick(st, 0, 0.5).d, lo); assert.equal(W.catRingPick(st, 1, 0.5).d, hi);
  }
  assert.equal(W.catRingPick(0, 0.5, 0).ang, -18); assert.equal(W.catRingPick(0, 0.5, 1).ang, 18);
});

test('tips: a short miss gets a short tip first, a long one the long tip; none repeats until all 12 are said', () => {
  let said = [], seen = [];
  const a = W.catTipPick(said, 'short', 0); assert.equal(a.tip, 1);
  assert.equal(W.catTipPick(a.said, 'short', 0).tip, 11);
  assert.equal(W.catTipPick([], 'long', 0).tip, 2);
  for (let i = 0; i < 12; i++) { const p = W.catTipPick(said, i % 2 ? 'left' : 'short', (i * 0.37) % 1); seen.push(p.tip); said = p.said; }
  assert.equal(new Set(seen).size, 12, 'all 12 tips before any repeats');
  assert.equal(W.catTipPick(said, 'left', 0).said.length, 1, 'then they start again');
  assert.equal(new Function('return ' + world.match(/tips: (\[[\s\S]*?\]),\n/)[1])().length, 12, 'twelve tips in CAT_TEXT');
});

test('the daily practice: 3 to 6 targets, the same all day for a hero', () => {
  defaults();
  const ns = new Set();
  for (let d = 1; d <= 28; d++) { const day = '2026-12-' + String(d).padStart(2, '0'), n = W.catQuestN(day, 'heroabc'); assert.ok(n >= 3 && n <= 6); assert.equal(W.catQuestN(day, 'heroabc'), n); ns.add(n); }
  assert.ok(ns.size >= 3, 'it changes from day to day');
});

test('Q5 placement: every castle and great castle of a new world gets a range behind or beside it, never at the front; tower houses none', () => {
  defaults();
  let castles = 0, got = 0, back = 0;
  for (const s of [4242, 77, 9001]) {
    W.initWorld(s, 2);
    for (const c of W.castleNetwork().nodes) {
      const R = W.catRange(c);
      if (c.kind === 'tower') { assert.equal(R, null, 'a tower house has no range'); continue; }
      castles++;
      if (!R) continue;
      got++;
      assert.equal(R.cats.length, c.kind === 'great' ? 2 : 1);
      // never on the gate's side: the field points away from the castle's middle, and not along the front
      const mx = c.sx + c.W / 2, mz = c.sz + c.D / 2;
      assert.ok((R.x - mx) * R.dx + (R.z - mz) * R.dz > 0, 'the field points away from the castle');
      for (const k of R.cats) { assert.ok(!W.castleCovers(Math.floor(k.x), Math.floor(k.z), 1), 'outside the castle'); assert.ok(Number.isFinite(k.y)); }
      assert.ok(W.catCellOk(Math.floor(R.ring.x), Math.floor(R.ring.z)) !== null, 'the ring is on dry ground');
      const hut = W.catHutSpot(R, 0); assert.ok(hut, 'a first hut spot');
      const hd = Math.hypot(hut.x - R.x, hut.z - R.z); assert.ok(hd >= 16 && hd <= 60, 'hut 20 to 55 m out: ' + hd);
      assert.ok(Math.hypot(hut.x - R.ring.x, hut.z - R.ring.z) >= 5, 'never on the ring');
      const turn = Math.abs(W.catAngDiff(R.yaw, W.frontTurn(c))); assert.ok(turn > 1.5, 'never on the gate side: ' + turn.toFixed(2));
      if (turn > 3) back++;
      assert.deepEqual(W.catRange(c), R, 'the same range every time (cached)');
    }
  }
  assert.ok(castles >= 12, 'castles to check: ' + castles);
  assert.ok(got / castles >= 0.9, `${got} of ${castles} castles have a range`);
  assert.ok(back / got > 0.6, `most at the back: ${back} of ${got}`);
});

test('a range is the same on every device: the same castle in a fresh world gives the same spots; an old world (land-maker 1) too', () => {
  defaults();
  W.initWorld(4242, 2);
  const a = W.castleNetwork().nodes.filter(c => c.kind !== 'tower').slice(0, 4).map(c => JSON.stringify(W.catRange(c) && { ...W.catRange(c), c: 0 }));
  W.initWorld(4242, 2);
  const b = W.castleNetwork().nodes.filter(c => c.kind !== 'tower').slice(0, 4).map(c => JSON.stringify(W.catRange(c) && { ...W.catRange(c), c: 0 }));
  assert.deepEqual(a, b, 'initWorld clears the cache and the same ranges come back');
  W.initWorld(4242, 1);
  const old = W.castleNetwork().nodes.filter(c => c.kind !== 'tower');
  assert.ok(!old.length || old.some(c => W.catRange(c)), 'castles in an old world get ranges too');
});

test('the residents\' throws come from the range and the shared clock only, aim at the hut or the ring and stay within the turn', () => {
  defaults();
  W.initWorld(77, 2);
  const c = W.castleNetwork().nodes.find(c => c.kind !== 'tower' && W.catRange(c)), R = W.catRange(c), hut = W.catHutSpot(R, 0);
  let atHut = 0;
  for (let k = 1000; k < 1100; k++) {
    const t = W.catResThrow(R, k, hut);
    assert.deepEqual(t, W.catResThrow(R, k, hut), 'the same throw on every device');
    assert.ok(t.ang >= 35 && t.ang <= 60 && t.pull >= 1 && t.pull <= 10 && [0, 1].includes(t.what));
    assert.ok(Math.abs(W.catAngDiff(t.yaw, R.yaw)) <= W.CAT_TURN * Math.PI / 180 + 1e-9);
    if (t.at === 'hut') atHut++;
  }
  assert.ok(atHut > 30 && atHut < 90, 'about 60 % at the hut: ' + atHut);
  assert.equal(W.catResThrow(R, 5, null).at, 'ring', 'no hut standing: the ring');
  // a resident lands near what they aimed at (a little off, like a real person)
  const flat = { top: () => R.cats[0].y, wet: () => false, tree: () => null };
  let near = 0;
  for (let k = 0; k < 40; k++) { const t = W.catResThrow(R, k, null), K = R.cats[t.i], p = W.catPath(flat, K.x, K.y, K.z, t.yaw, t.ang, t.pull, t.what); if (Math.hypot(p.x - R.ring.x, p.z - R.ring.z) < 8) near++; }
  assert.ok(near >= 30, 'residents mostly land near the ring on flat ground: ' + near);
});

test('the turn stays within 30 degrees either way', () => {
  assert.deepEqual([-90, -30, -12.4, 0, 29.6, 45].map(W.catClampTurn), [-30, -30, -12, 0, 30, 30]);
});

test('the owner\'s Catapult range card: every number, the same in the game and the admin page; a wrong one is not used', () => {
  const keys = [...game.matchAll(/\['(cat_[a-z0-9_]+)', 'catapult'/g)].map(m => m[1]);
  const akeys = [...admin.matchAll(/\['(cat_[a-z0-9_]+)', 'catapult'/g)].map(m => m[1]);
  assert.equal(keys.length, 38); assert.deepEqual(akeys, keys);   // 38 since 0.6.205 (the hut's move by stage)
  assert.match(admin, /\['catapult', 'Catapult range \(owner only\)', \[\]\]/);
  assert.match(admin, /const CHART_NO_MARK = new Set\(\['jump', 'catapult'\]\)/);
  for (const k of keys) assert.match(rules, new RegExp('v\\.' + k + '\\b'), k + ' is read by setCatSettings');
  W.setCatSettings({ cat_gravity: 5, cat_vmax: 30, cat_stage_2: 5, cat_stage_3: 3, cat_quest_lo: 2, cat_quest_hi: 2, cat_badge_1: 3, cat_badge_2: 2 });
  assert.equal(W.CAT.g, 5); assert.equal(W.CAT.vmax, 30);
  assert.deepEqual([...W.CAT.stage], [10, 25], 'stages that do not go up are refused');
  assert.deepEqual([...W.CAT.quest], [2, 2]);
  assert.deepEqual([...W.CAT.badges], [10, 25, 50, 100]);
  defaults();
  assert.equal(W.CAT.g, 9.8);
});

test('wired into the game: saved, loaded, drawn every frame, the Quests tab, the arrow, the badges, the keys, the shared world', () => {
  assert.match(game, /wl: wlSave\(\), cat: catSave\(\), /);
  assert.match(game, /catLoad\(saved\.cat\);/);
  assert.match(game, /updateCatapults\(paused \? 0 : dt\)/);
  assert.match(game, /setCatSettings\(v\);/);
  assert.match(game, /ct: catMeta\(\), fb: catBootsMeta\(\)/);
  assert.match(game, /on\('cat', onCatThrow\); on\('cath', onCatHut\);/);
  assert.match(game, /const ca = catArrow\(\); if \(ca\) return \[ca\];/, 'the one goal arrow');
  assert.match(game, /team \+ catQuestHtml\(\) \+ errHtml/); assert.match(game, /return catQuestHtml\(\) \+ errHtml/);
  assert.match(game, /\{ id: 'catapult', nogems: true, levels: \(\) => CAT\.badges, count: \(\) => catHero\.hits/);
  assert.match(game, /names: \['Steady Arm', 'Sure Shot', 'Far Flinger', 'Range Champion'\]/);
  assert.match(game, /catKey\(e\)\) \{ e\.preventDefault\(\); return; \}/);
  assert.match(game, /if \(catAt\) \{ if \(catWalkOff\(\)\) catStepAway\(\); else sx = sz = 0; \}/);
  assert.match(game, /const ct = catTapAt\(x, y\);/); assert.match(game, /if \(m\.cat\) \{ catTap\(m\); return; \}/);
  assert.match(game, /#catPanel\{position:fixed/); assert.match(game, /#catPanel \.cw\.on\{background:#2f6fd0/, 'what is chosen shows in blue');
  assert.match(world, /'\/models\/castle\/siege-catapult\.glb'/);
  assert.ok(fs.existsSync(path.join(root, 'www/models/castle/siege-catapult.glb')));
  assert.match(read('docs/ASSETS.md'), /www\/models\/castle\/siege-catapult\.glb/);
  assert.ok(fs.existsSync(path.join(root, 'docs/licences/kenney-castle-kit-License.txt')));
  assert.doesNotMatch(world, /\balert\(|\bconfirm\(/);
});

test('a friend\'s message is checked before it is used; only the leading device\'s hut counts', () => {
  const thr = world.slice(world.indexOf('function onCatThrow'), world.indexOf('const catMeta'));
  assert.match(thr, /p\.w < 0 \|\| p\.w > 3/); assert.match(thr, /p\.a < 10 \|\| p\.a > 80 \|\| p\.p < 1 \|\| p\.p > 10/);
  const hut = world.slice(world.indexOf('function onCatHut'), world.indexOf('function onCatThrow'));
  assert.match(hut, /from !== leaderKey/);
});

test('records and messages: the catapult record, cat and cath, ct and fb are listed in docs/EVENTS.md', () => {
  assert.match(events, /\| `catapult` \|/); assert.match(events, /\| `cat` \|/); assert.match(events, /\| `cath` \|/);
  assert.match(events, /\| `ct` \|/); assert.match(events, /\| `fb` \|/);
  const kinds = [...world.matchAll(/catLog\('([a-z_ ]+)'/g)].map(m => m[1].split(' ')[0]);
  for (const k of kinds) assert.ok(events.includes('`' + k), k + ' in docs/EVENTS.md');
  assert.match(world, /logEvent\('catapult', what\)/); assert.match(world, /< 300000\) return;/, 'at most once every 5 minutes each');
});

// 0.6.202 (Nick's report of 8 Dec 2026: "the guy keeps rebuilding the target same place all the time"): the hut's first spot
// comes from the shared clock, not always spot 0, and a rebuild goes at least CAT_HUT_MOVE metres from the old spot
test('0.6.202: the practice hut starts at a spot from the shared clock and every rebuild moves it at least 10 m', () => {
  defaults();
  W.initWorld(4242, 2);
  let ranges = 0, moves = 0, far = 0, near = 1e9;
  for (const c of W.castleNetwork().nodes) {
    if (c.kind === 'tower') continue;
    const R = W.catRange(c); if (!R) continue;
    ranges++;
    let s = W.catHutSpot(R, W.catHutK0(Date.UTC(2026, 11, 8, 14, 0)), true) || W.catHutNext(R, 0, null);
    if (!s) continue;   // a range with no level spot keeps its first spot
    for (let j = 0; j < 8; j++) { const n = W.catHutNext(R, s.k, s); assert.ok(n && n.k > s.k, 'a next spot'); moves++; const d = Math.hypot(n.x - s.x, n.z - s.z); near = Math.min(near, d); assert.ok(Math.abs(n.y - R.ring.y) <= W.CAT_HUT_RISE, 'on the range\'s level, never up a hill (0.6.204): ' + (n.y - R.ring.y)); if (d >= W.CAT_HUT_MOVE) far++; s = n; }
    if (ranges >= 8) break;
  }
  assert.ok(ranges >= 3, 'ranges checked: ' + ranges);
  assert.equal(W.CAT_HUT_MOVE, 30, '30 m (0.6.203, Nick: "10m is not a lot, try 30+ m")');
  assert.ok(far >= moves * 0.75, 'most rebuilds move at least 30 m: ' + far + ' of ' + moves);
  assert.ok(near >= 15, 'and never less than 15 m (a narrow field takes its farthest spot): ' + near.toFixed(1));
  assert.notEqual(W.catHutK0(Date.UTC(2026, 11, 8, 14, 0)), W.catHutK0(Date.UTC(2026, 11, 8, 14, 15)), 'another visit later: another first spot');
  assert.equal(W.catHutK0(Date.UTC(2026, 11, 8, 14, 1)), W.catHutK0(Date.UTC(2026, 11, 8, 14, 2)), 'the same for friends playing at the same time');
  assert.ok(!/H0\.next = catHutSpot\(L\.R, H0\.k \+ 1\)/.test(world), 'the rebuild no longer takes the very next number whatever its place');
  assert.match(world, /catHutK0\(sharedNow\(\)\)/, 'the first spot comes from the shared clock');
  assert.equal(W.CAT_HUT_RISE, 4);
  assert.match(game, /if \(!R\.ring \|\| !catHutSpot\(R, 0\)\) continue;/, 'placing a range keeps its old check, so no range moves');
  assert.match(world, /H0\.spot = catHutSpot\(L\.R, p\.k, true\)/, 'friends place the hut by the same level rule');
});

// 0.6.205 (Nick's yes of 8 Dec 2026: "Build it now"): how far a rebuilt hut moves is the owner's number for the child's stage
// (Catapult range card: cat_hut_move_1 to _3, Learner 30, Steady 38, Sure Shot 45 metres)
test('0.6.205: the hut moves farther as the child\'s stage grows, by the owner\'s numbers', () => {
  defaults();
  assert.deepEqual([...W.CAT.hutMove], [30, 38, 45], 'starting numbers');
  W.setCatSettings({ cat_hut_move_1: 20, cat_hut_move_2: 35, cat_hut_move_3: 50 });
  assert.deepEqual([...W.CAT.hutMove], [20, 35, 50], 'the owner\'s numbers');
  defaults();
  W.initWorld(4242, 2);
  const R = W.castleNetwork().nodes.filter(c => c.kind !== 'tower').map(c => W.catRange(c)).find(R => R && W.catHutNext(R, 0, null));
  let s = W.catHutNext(R, 0, null), sum = [0, 0];
  for (let j = 0; j < 12; j++) { for (const [i, m] of [[0, 15], [1, 40]]) { const n = W.catHutNext(R, s.k, s, m); sum[i] += Math.hypot(n.x - s.x, n.z - s.z); } s = W.catHutNext(R, s.k, s); }
  assert.ok(sum[1] > sum[0], 'a bigger number moves it farther: ' + sum.map(x => x.toFixed(0)));
  for (const k of ['cat_hut_move_1', 'cat_hut_move_2', 'cat_hut_move_3']) { assert.match(game, new RegExp(`\\['${k}', 'catapult'`), k + ' in the game'); assert.match(admin, new RegExp(`\\['${k}', 'catapult'`), k + ' on the Catapult range card'); }
  assert.match(world, /catHutNext\(L\.R, H0\.k, H0\.spot, CAT\.hutMove\[catStage\(catHero\.hits\)\]/, 'the rebuild uses the child\'s stage');
});
