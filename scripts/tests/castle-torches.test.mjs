// Castle wall torches (0.6.326, Nick's bug report of 12 Dec 2026: "Dark in the castle, no lanterns or torches"). The rules
// block is cut out of the game file and run with a small world; the drawing is read for the light-pool rule.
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
const rules = cut('// ---- Castle wall torches (0.6.326', '// ---- end of castle wall torches ----');
const hash3 = cut('function hash3(x, y, z, s) {', 'function noise3');
const T = { AIR: 0, WATER: 6, STONE: 3 };

// A castle square 100..140: stone floor below y 10, outer walls on its edge from y 10 to 14, a roof at y 15 over the
// west half only (x < 120), and an inner wall at x 110 with a door (z 118..119)
function world(extra = new Map()) {
  const at = (x, y, z) => {
    const k = x + ',' + y + ',' + z;
    if (extra.has(k)) return extra.get(k);
    if (y < 10) return T.STONE;
    if (x < 100 || x >= 140 || z < 100 || z >= 140) return T.AIR;
    if (y >= 10 && y <= 14 && (x === 100 || x === 139 || z === 100 || z === 139)) return T.STONE;
    if (y >= 10 && y <= 14 && x === 110 && !(z >= 118 && z <= 119 && y <= 12)) return T.STONE;
    if (y === 15 && x < 120) return T.STONE;
    return T.AIR;
  };
  const ctx = vm.createContext({ Math, Map, Set, Array, JSON, T, performance, H: 96, seed: 4242, get: at, castlesIn: () => [ctx.C] });
  vm.runInContext('const solid = t => t !== T.AIR && t !== T.WATER && t < 20;\n' + hash3 + rules + ';this.R = { castleTorchSpots, castleTorchesNear, ctWork, CT_GAP, CT_MAX, get jobs() { return ctJobs.size; } };', ctx);
  ctx.C = { num: 7, sx: 100, sz: 100, W: 40, D: 40, kind: 'castle', floorY: 10 };
  return ctx;
}

test('torches hang on the inside walls of roofed rooms, spaced apart, never outdoors', () => {
  const ctx = world(), { R } = ctx, spots = R.castleTorchSpots(ctx.C);
  assert.ok(spots.length >= 8, 'a roofed hall gets torches: ' + spots.length);
  assert.ok(spots.length <= R.CT_MAX.castle);
  for (const s of spots) {
    assert.ok(s.x < 120, 'only under the roof: ' + JSON.stringify(s));
    assert.equal(s.y, 10, 'on the floor of the room');
    assert.equal(ctx.get(s.x + s.dx, s.y + 1, s.z + s.dz), T.STONE, 'on a wall');
  }
  for (const a of spots) for (const b of spots) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= R.CT_GAP, 'spaced apart');
});

test('the same torches on every device, and a dug-out wall drops its torch', () => {
  const dug = new Map(), a = world(dug), b = world();
  const spots = a.R.castleTorchSpots(a.C);
  assert.deepEqual(JSON.parse(JSON.stringify(spots)), JSON.parse(JSON.stringify(b.R.castleTorchSpots(b.C))));
  assert.equal(a.R.castleTorchesNear(105, 120, 60).length, spots.length, 'all near');
  const s = spots[0], key = 't7:' + s.x + ':' + s.y + ':' + s.z;
  assert.ok(a.R.castleTorchesNear(105, 120, 60).some(t => t.key === key));
  dug.set((s.x + s.dx) + ',' + (s.y + 1) + ',' + (s.z + s.dz), T.AIR);   // a child digs the wall out after the castle was worked out
  assert.ok(!a.R.castleTorchesNear(105, 120, 60).some(t => t.key === key), 'no torch on a wall that is gone');
});

test('a castle is worked out a little at a time, so no frame stops, and ends with the same torches', () => {
  const a = world(), b = world(), all = a.R.castleTorchSpots(a.C);
  assert.equal(b.R.castleTorchSpots(b.C, 0), null, 'not finished in one tiny step');
  assert.equal(b.R.castleTorchesNear(105, 120, 60, 0).length, 0, 'no torches until worked out');
  let steps = 0;
  while (b.R.ctWork(0) && steps < 10000) steps++;
  assert.ok(steps > 1 && b.R.jobs === 0, 'finished over several frames: ' + steps);
  assert.deepEqual(JSON.parse(JSON.stringify(b.R.castleTorchSpots(b.C, 0))), JSON.parse(JSON.stringify(all)));
  assert.match(game, /if \(ctJobs\.size\) ctWork\(3\)/, 'at most 3 ms a frame in the game');
});

test('torches are drawn shapes lit from the one pool of lights: no new light, no block, nothing sent', () => {
  const draw = cut('// Castle wall torches (0.6.326): an iron bracket', 'function ctDraw');
  assert.doesNotMatch(rules + draw, /new THREE\.PointLight|scene\.add\(|setBlock|shareBlock|logEvent|logOnce|sendWorld/);
  assert.match(game, /ctSrc = castleTorchesNear\(px, pz, MF_NEAR, 3\)/, 'gathered with the moon lights');
  assert.match(game, /ctSrc\.forEach\(\(t, j\) => shine\.push/, 'torches take places in mfLights by distance');
  assert.match(game, /calmMotion \? 1 : 0\.9 \+ 0\.1 \* Math\.sin/, 'no flicker with Calm motion');
});
