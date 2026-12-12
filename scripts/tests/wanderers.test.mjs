// Wanderers (SPEC-140, EPIC-19): heroes run by the game. The rules block is cut out of the game file and run here. Who is in a
// world, their names and where they are come from the seed, the owner's numbers and the shared clock only, so two devices agree;
// lines are preset; nothing about a wanderer is sent; the grown-up's switches and the owner's rows are in every place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'block ' + a); return game.slice(i, j); };
const rules = cut('// ---- Wanderers: the rules (SPEC-140, EPIC-19) ----', '// ---- end of wanderers rules ----');
const world = cut('// ---- Wanderers in the world (SPEC-140, EPIC-19) ----', '// ---- end of wanderers in the world ----');
const hash3 = cut('function hash3(x, y, z, s) {', 'function noise3');
const W = vm.runInContext(hash3 + rules + ';({ WAN_LIST, WAN_LINES, WAN_LINE_SETS, WAN_ACTS, WAN_KINDS, wanName, wanCount, wanPick, wanWindow, wanPlaces, wanAt, wanActOf, wanRoute, wanWalkRoute })',
  vm.createContext({ Math, Number, Object, Array, JSON }));
const W2 = W;
const S = { share: 100, min: 2, max: 32, start: 15, hours: 8, restDay: 0, mix: {}, off: {}, kindOff: {}, seed: 4242, learnMix: 0.7, habit: null };

test('as many wanderers as the world has seats, at least 2 and at most 32 (owner numbers)', () => {
  assert.equal(W.wanCount(4, S), 4);
  assert.equal(W.wanCount(32, S), 32);
  assert.equal(W.wanCount(1, S), 2);
  assert.equal(W.wanCount(100, S), 32);
  assert.equal(W.wanCount(10, { ...S, share: 50 }), 5);
  assert.equal(W.wanCount(0, S), 0, 'no seats known yet: none');
});

test('the same wanderers in a world on every device, and the owner can take one or a kind out', () => {
  const a = W.wanPick(1234, 8, S), b = W.wanPick(1234, 8, S);
  assert.deepEqual(a.map(w => w.n), b.map(w => w.n));
  assert.equal(new Set(a.map(w => w.n)).size, 8);
  assert.notDeepEqual(W.wanPick(99, 8, S).map(w => w.n), a.map(w => w.n), 'another world, other wanderers');
  const off = W.wanPick(1234, 40, { ...S, off: { [a[0].n]: true }, kindOff: { angler: true } });
  assert.ok(!off.some(w => w.n === a[0].n || w.kind === 'angler'));
});

test('names are the wanderer style: never a number, never a player name or word piece', () => {
  const players = [...game.matchAll(/^const (?:names|titles|NAME_STARTS|NAME_ENDS) = \[([^\]]+)\]/gm)].flatMap(m => [...m[1].matchAll(/'([A-Za-z]+)'/g)].map(x => x[1]));
  assert.ok(players.length > 50, 'found the player name lists');
  assert.equal(W.WAN_LIST.length, 40);
  assert.equal(W.WAN_LIST.filter(w => w.kind in W.WAN_KINDS).length, 40);
  assert.equal(Object.keys(W.WAN_KINDS).length, 12);
  for (const w of W.WAN_LIST) {
    assert.match(W.wanName(w), /^Wanderer [A-Z][a-z]+$/);
    assert.ok(!players.includes(w.name), w.name + ' is a player name piece');
  }
  assert.equal(new Set(W.WAN_LIST.map(w => w.name)).size, 40);
});

test('playing hours: 8 hours a day from the owner start hour, rest days and the owner rest switch', () => {
  const at = (hour, ymd = 20261211) => W.wanWindow({ hour, min: 0, sec: 0, ymd }, S);
  assert.equal(at(15).on, true); assert.equal(at(22).on, true); assert.equal(at(23).on, false); assert.equal(at(9).on, false);
  assert.equal(W.wanWindow({ hour: 16, min: 0, sec: 0, ymd: 20261211 }, { ...S, restDay: 261211 }).on, false, 'All rest now');
  assert.equal(W.wanWindow({ hour: 2, min: 0, sec: 0, ymd: 20261211 }, { ...S, start: 22 }).on, true, 'over midnight');
});

test('where a wanderer is comes from the clock only, and they never stand near a player build', () => {
  const land = { seed: 4242, water: 20, center: 0, inPlay: () => true, covers: () => false, ground: (x, z) => 24 + ((x * 7 + z * 3) % 5 === 0 ? 3 : 0),
    tree: (x, z) => ((x + z) % 9 === 0 ? { x, z, age: 'old' } : null), anchors: [{ x: 0, z: 0 }], gates: [{ x: 20, z: 0 }, { x: -60, z: 40 }], stones: [{ x: 30, z: 30 }], masts: [] };
  const P = W.wanPlaces(land, { x: 0, z: 0 });
  const blocked = (x, z) => Math.hypot(x - 40, z - 40) < 6;
  for (const w of W.WAN_LIST.slice(0, 12)) for (let s = 0; s < 8 * 3600; s += 777) {
    const win = { on: true, into: s };
    const a = W.wanAt(P, w, win, S, blocked), b = W.wanAt(P, w, win, S, blocked);
    assert.deepEqual(a, b);
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z));
    assert.ok(a.act in W.WAN_ACTS);
    if (!a.walking) assert.ok(!blocked(a.x, a.z), 'stays away from what a player built');
  }
  const rest = W.wanAt(P, W.WAN_LIST[0], { on: false, into: 0 }, S, blocked);
  assert.equal(rest.act, 'rest');
});

test('a walking wanderer moves at walking speed, never slides slowly with walking legs (0.6.312, Nick\'s report)', () => {
  const land = { seed: 4242, water: 20, center: 0, inPlay: () => true, covers: () => false, ground: () => 24, tree: () => null, anchors: [{ x: 0, z: 0 }], gates: [], stones: [], masts: [] };
  const P = W.wanPlaces(land, { x: 0, z: 0 });
  let walks = 0, stops = 0;
  for (const w of W.WAN_LIST.slice(0, 20)) for (let s = 0; s < 4 * 3600; s += 0.7) {
    const a = W.wanAt(P, w, { on: true, into: s }, S, null), b = W.wanAt(P, w, { on: true, into: s + 0.1 }, S, null);
    if (a.act !== 'explore' || b.act !== 'explore' || a.leg !== b.leg) continue;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const turn = a.dir && b.dir && (a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1]) < 0.99 * Math.hypot(...a.dir) * Math.hypot(...b.dir);   // a corner in the 0.1 second
    if (a.pose === 'walk' && b.pose === 'walk' && !turn) { walks++; assert.ok(d > 0.08 && d < 0.17, 'walking speed: ' + d.toFixed(3)); }   // 1.6 blocks a second (a corner can shorten one step)
    if (a.pose !== 'walk' && b.pose !== 'walk') { stops++; assert.ok(d < 1e-9, 'standing still while not walking'); }
  }
  assert.ok(walks > 50 && stops > 50, walks + ' ' + stops);
  const g = read('build/prototype-3d-v7.html');
  assert.match(g, /G = gyAt\(v\.x, v\.z\)/, 'the ground under where the wanderer is drawn');
});

test('walks go round castle walls and steps of more than one block, the same way on every device (0.6.312)', () => {
  const castle = (x, z) => x >= 40 && x < 60 && z >= -10 && z < 10;   // a castle and its edge
  const cliff = (x, z) => x >= 100 && x < 104 && z > -15 && z < 15;
  const W = { water: 20, inPlay: () => true, covers: castle, ground: (x, z) => 24 + (cliff(x, z) ? 6 : 0) };
  const P = { W, routes: new Map() }, a = { x: 20, z: 0 }, b = { x: 80, z: 0 };
  const r = W2.wanRoute(P, a, b);
  assert.ok(r.length > 2, 'goes round');
  for (let t = 0; t < 120; t += 0.25) { const g = W2.wanWalkRoute(r, t); assert.ok(!(g.x > 41 && g.x < 59 && g.z > -9 && g.z < 9), 'never inside the castle (its 2-block edge may be brushed) at ' + g.x.toFixed(1) + ',' + g.z.toFixed(1)); }
  assert.deepEqual(W2.wanRoute({ W, routes: new Map() }, a, b), r, 'the same way on every device');
  const r2 = W2.wanRoute(P, { x: 90, z: 0 }, { x: 115, z: 0 });
  for (let t = 0; t < 120; t += 0.25) { const g = W2.wanWalkRoute(r2, t); assert.ok(!cliff(Math.floor(g.x), Math.floor(g.z)), 'round the high ground'); }
  assert.equal(JSON.stringify(W2.wanRoute(P, { x: 0, z: 0 }, { x: 30, z: 5 })), '[{"x":0,"z":0},{"x":30,"z":5}]', 'open land: straight');
});

test('preset lines only: no text box, no typed words, nothing about a wanderer is sent', () => {
  for (const ids of Object.values(W.WAN_LINE_SETS)) for (const id of ids) assert.ok(W.WAN_LINES[id], id);
  assert.ok(!/<input|<textarea|contenteditable/i.test(rules + world));
  assert.ok(!/sendSync\(|channel\.send|sb\.(from|rpc)\(/.test(rules + world), 'nothing sent');
  assert.ok(!/Math\.random/.test(rules), 'no chance in the rules');
  assert.ok(!/setBlock\(|shareBlock\(/.test(rules + world), 'a wanderer never changes a block');
  assert.match(world, /logEvent\('wanderer_met', ''\)/);
});

test('grown-up switches Wanderers and Companions are in the portal, the website, the game and the database', () => {
  const portal = JSON.parse(read('www/data/portal.json')), rows = JSON.stringify(portal);
  for (const k of ['wanderers', 'companions']) {
    assert.ok(rows.includes('"' + k + '"'), 'portal.json ' + k);
    assert.ok(read('www/parents.mjs').includes(k + ':'), 'parents.mjs ' + k);
    assert.ok(read('docs/functions/parent-signin/logic.mjs').includes(k + ':'), 'security email label ' + k);
    assert.match(game, new RegExp(k + ": \\['" + k + "'"), 'game P_SET ' + k);
  }
  const mig = read('docs/migrations/0073_wanderers.sql');
  assert.match(mig, /add column if not exists wanderers/);
  assert.match(mig, /'share_spots', 'wanderers', 'companions'\) then coalesce\(o, 'on'\) = 'off'/);
  assert.match(game, /select\('wanderers,companions(,daytime_only)?'\)/);
});
