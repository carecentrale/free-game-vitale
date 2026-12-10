// The world map (SPEC-131, EPIC-17): the land the hero has explored, kept per world in the saved game, never sent.
// The rules block is cut out of the game by its marks and run on its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const rules = between('// ---- World map: the rules (SPEC-131, EPIC-17) ----', '// ---- end of world map rules ----');
const R = new Function(rules + '\nreturn { MAP_KINDS, MAP_SAVE_MAX, MAP_WORLDS_MAX, mapSquares, mapKind, mapKindSeed, mapSquaresNear, mapRle, mapUnRle, mapPack, mapUnpack, mapTrim, mapZoomRadii, mapFar };')();
const T = { AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, GEM: 4, WATER: 5, SAND: 6, SNOW: 7, CSTONE: 8, ROOF: 9, WOOD: 10, ROOFB: 11, PALE: 12, SANDST: 13, DARK: 14, SLATE: 15, WINDOW: 16, IRON: 17, COBBLE: 18, EARTH: 19 };

test('SPEC-131: the kind of land of a square comes from the top block (blocks players changed count) or the seed', () => {
  assert.equal(R.mapKind(T.WATER, 'forest', T), 'w');
  assert.equal(R.mapKind(T.GRASS, 'forest', T), 'f');
  assert.equal(R.mapKind(T.GRASS, 'taiga', T), 'f');
  assert.equal(R.mapKind(T.GRASS, 'grassland', T), 'g');
  assert.equal(R.mapKind(T.SAND, 'grassland', T), 's');
  assert.equal(R.mapKind(T.SNOW, 'tundra', T), 'n');
  assert.equal(R.mapKind(T.STONE, 'grassland', T), 'r');
  assert.equal(R.mapKind(T.CSTONE, 'grassland', T), 'c');
  assert.equal(R.mapKind(T.COBBLE, 'grassland', T), 'd', 'roads');
  assert.equal(R.mapKind(T.WOOD, 'grassland', T), 'b', 'a player\'s build');
  assert.equal(R.mapKindSeed(5, 9, 'forest', 46), 'w');
  assert.equal(R.mapKindSeed(50, 9, 'forest', 46), 'r');
  assert.equal(R.mapKindSeed(14, 9, 'desert', 46), 's');
  for (const k of Object.values(T)) assert.ok(R.MAP_KINDS.includes(R.mapKind(k, 'grassland', T)));
});

test('SPEC-131: a square counts as explored when the hero has been within map_reveal blocks of it (48, the old map\'s reach)', () => {
  const n = R.mapSquares(2000, 16);
  assert.equal(n, 250);
  const lo = 198000, x = 200000.5, z = 200000.5;
  const near = R.mapSquaresNear(x, z, 48, lo, 16, n);
  for (const i of near) {
    const cx = i % n, cz = Math.floor(i / n), bx = lo + cx * 16, bz = lo + cz * 16;
    const dx = Math.max(bx - x, 0, x - (bx + 16)), dz = Math.max(bz - z, 0, z - (bz + 16));
    assert.ok(Math.hypot(dx, dz) <= 48, 'only squares within reach');
  }
  assert.ok(near.length > 20 && near.length < 60, near.length + ' squares');
  assert.ok(R.mapSquaresNear(x, z, 96, lo, 16, n).length > near.length * 3, 'a longer reach explores more');
  assert.deepEqual(R.mapSquaresNear(lo - 500, lo - 500, 48, lo, 16, n), [], 'nothing outside the playable land');
});

test('SPEC-131: explored squares are packed small for the saved game and come back the same', () => {
  assert.equal(R.mapRle('....ggg.f'), '.4g3.f');
  assert.equal(R.mapUnRle('.4g3.f', 12), '....ggg.f...');
  const n = 250, cells = new Map();
  for (let cz = 100; cz < 160; cz++) for (let cx = 90; cx < 170; cx++) if ((cx + cz) % 7) cells.set(cz * n + cx, 'gfswnrcdb'[(cx * 3 + cz) % 9]);
  const packed = R.mapPack(cells, n);
  const back = R.mapUnpack(packed, n);
  assert.equal(back.size, cells.size);
  for (const [i, k] of cells) assert.equal(back.get(i), k);
  // a walk across the whole land (a band 7 squares wide) still fits easily in a saved game
  const walk = new Map();
  for (let cx = 0; cx < n; cx++) for (let d = -3; d <= 3; d++) walk.set((125 + d) * n + cx, cx % 40 < 20 ? 'g' : 'f');
  assert.ok(JSON.stringify(R.mapPack(walk, n)).length < 8000, 'a long walk packs small');
  assert.equal(R.mapUnpack({ 'x,y': 'g9', '1,1': 'Z!' }, n).size, 0, 'broken lines are left out');
});

test('SPEC-131: a saved game keeps the newest worlds\' maps, never more than its share of the cloud save, and always this world\'s', () => {
  const w = {};
  for (let i = 0; i < 12; i++) w['W' + i] = { at: i, seed: 1, x: { '0,0': 'g256' }, k: [], ws: [] };
  const t = R.mapTrim(w, 'W0');
  assert.equal(Object.keys(t).length, R.MAP_WORLDS_MAX);
  assert.ok(t.W0, 'the world being played stays even when it is the oldest');
  assert.ok(t.W11 && !t.W1);
  const big = {};
  for (let i = 0; i < 8; i++) big['B' + i] = { at: i, seed: 1, x: Object.fromEntries(Array.from({ length: 60 }, (_, j) => [j + ',0', 'gf'.repeat(80)])), k: [], ws: [] };
  const tb = R.mapTrim(big, 'B0');
  assert.ok(JSON.stringify(tb).length <= R.MAP_SAVE_MAX, 'within the maps\' share');
  assert.ok(tb.B0 && tb.B7);
  assert.ok(R.MAP_SAVE_MAX <= 200000 * 0.25, 'the maps take at most a quarter of the cloud save');
});

test('SPEC-131: zoom goes from the hero\'s 48 blocks to everything explored in map_zoom_steps steps', () => {
  const z = R.mapZoomRadii(4, 1200);
  assert.equal(z.length, 5); assert.equal(z[0], 48); assert.equal(z[4], 1200);
  for (let i = 1; i < z.length; i++) assert.ok(z[i] > z[i - 1]);
  assert.equal(R.mapZoomRadii(4, 30)[4], 72, 'with little explored the last step still shows more');
  const cells = new Map([[125 * 250 + 125, 'g'], [125 * 250 + 200, 'g']]);
  assert.ok(R.mapFar(cells, 250, 198000, 16, 200000, 200000) >= 75 * 16);
});

test('SPEC-131: the map in the game: full size, the Travel list, Show the way with the one goal arrow, owner settings, nothing sent', () => {
  const ui = between('// ---- The map (0.6.87; the world map since SPEC-131', '// ---- end of the world map ----');
  assert.match(ui, /mx: mapSave\(\)|function mapSave\(\)/);
  assert.match(game, /wt: wtSave\(\), mx: mapSave\(\),/, 'kept in the saved game (and so in the cloud save)');
  assert.doesNotMatch(ui, /channel\.send|sb\.rpc|fetch\(/, 'the map never sends anything');
  assert.match(ui, /logEvent\('map_place_tapped', kind\)/, 'the kind of place only');
  assert.match(ui, /if \(document\.body\.classList\.contains\('dunIn'\)/, 'nothing under ground');
  assert.match(ui, /if \(mapGoal && mapGoal\.world !== key\) mapGoal = null;/, 'a world switch drops the chosen place (LESSONS)');
  assert.match(game, /const ma = mapArrow\(\); if \(ma\) return \[ma\];/, 'the one goal arrow');
  assert.match(ui, /quizPanel \|\| tipPanel \|\| tradePanel \|\| teachPanel \|\| fight/, 'a quiz, a card or a fight closes it');
  assert.match(ui, /mapEl\.addEventListener\('click', e => \{ if \(e\.target === mapEl\) toggleMap\(false\); \}\)/, 'a tap outside closes it');
  assert.match(game, /langTable\('map', MAP_TEXT\);/);
  for (const k of ['map_cell', 'map_reveal', 'map_zoom_steps']) assert.match(game, new RegExp("\\['" + k + "', 'map', "));
  assert.match(read('docs/EVENTS.md'), /\| `map_place_tapped` \|/);
  assert.match(read('www/parents.mjs'), /\['map_cell', 'map', 16, 8, 64, false,/);
});
