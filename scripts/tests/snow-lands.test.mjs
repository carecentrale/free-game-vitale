// The snow lands (0.6.137, Nick's photos of real snowy places, 1 Dec 2026): three kinds of place inside the snow
// (snowy woods with elk, rocky land with solid rock spires, an ice field with slabs and frozen pools), rare snowmen,
// and a fun-fact card for every snow thing. The world code is copied out of the game file, so the tests run the real code.
// Run:  node --test scripts/tests/snow-lands.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { WORD_LIMITS, wordCount, withinLimits } from '../../docs/functions/bird-facts/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Map, Set, JSON, Number, String, atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u8 => Buffer.from(u8).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + `
;({ decorAt, DECOR_KINDS, CENTER, WATER_Y, initWorld, groundY, get, setBlock, T, BIOMES, biomeIndexAt, snowZoneAt, spireSpot, spireCell, trunkCell, SPIRE_H, SNOW_THINGS })`, ctx);
const block = (a, b) => game.slice(game.indexOf(a), game.indexOf(b));
const facts = block('// ---- Snow lands fun facts (0.6.137) ----', '// ---- end of snow lands fun facts ----');
const SNOW_FACTS = new Function('return ' + facts.slice(facts.indexOf('const SNOW_FACTS = {') + 'const SNOW_FACTS = '.length, facts.indexOf('\n};', facts.indexOf('const SNOW_FACTS = {')) + 2))();

// Walk the playable land once (every 3rd block), noting what stands where
W.initWorld(4242);
const found = {}, zones = { woods: 0, rocks: 0, ice: 0 }, spires = [];
let snowCells = 0;
for (let x = W.CENTER - 1900; x < W.CENTER + 1900; x += 3) for (let z = W.CENTER - 1900; z < W.CENTER + 1900; z += 3) {
  const top = W.groundY(x, z), biome = W.BIOMES[W.biomeIndexAt(x, z)].name;
  if (biome === 'tundra' && top >= W.WATER_Y) { snowCells++; zones[W.snowZoneAt(x, z)]++; }
  const d = W.decorAt(x, top, z);
  if (!d) continue;
  (found[d.kind] = found[d.kind] || []).push({ x, z, top, biome, zone: biome === 'tundra' ? W.snowZoneAt(x, z) : null });
  if (d.kind === 'spire') spires.push({ x, z, top });
}

test('the snow land has snowy woods, rocky land and ice fields, all of good size', () => {
  for (const z of Object.keys(zones)) assert.ok(zones[z] / snowCells > 0.12, z + ' is only ' + (zones[z] / snowCells).toFixed(3) + ' of the snow land');
  const tundra = W.BIOMES.find(b => b.name === 'tundra');
  for (const [zone, shares] of Object.entries(tundra.zones)) {
    const total = Object.values(shares).reduce((s, v) => s + v, 0);
    assert.ok(total > 0 && total < 0.5, zone + ' shares add up to ' + total);
    for (const kind of Object.keys(shares)) assert.ok(W.DECOR_KINDS.some(d => d.kind === kind), zone + ' uses unknown scenery ' + kind);
  }
});

test('each snow thing grows only in the snow land, in its own kind of place', () => {
  const home = { snowpine: ['woods'], elk: ['woods'], spire: ['rocks'], iceslab: ['ice'], icepool: ['ice'] };
  for (const [kind, zs] of Object.entries(home)) {
    assert.ok((found[kind] || []).length > 0, 'no ' + kind + ' anywhere in the playable land');
    for (const f of found[kind]) { assert.equal(f.biome, 'tundra', kind + ' outside the snow at ' + f.x + ',' + f.z); assert.ok(zs.includes(f.zone), kind + ' in the ' + f.zone); }
  }
});

test('snowmen are rare now (Nick: "so many snowmen it\'s ridiculous"): at most one in 2,000 snow blocks, but still there to find', () => {
  const n = (found.snowman || []).length;
  assert.ok(n > 0, 'no snowman anywhere');
  assert.ok(n / snowCells < 1 / 2000, n + ' snowmen on ' + snowCells + ' snow blocks');
  assert.ok(Object.values(W.BIOMES.find(b => b.name === 'tundra').zones).every(z => z.snowman <= 0.0002));
});

test('rock spires stand where spireSpot says, are solid for their height only, and stop being solid when dug out', () => {
  assert.ok(spires.length > 5, 'only ' + spires.length + ' spires');
  // a spire found before its chunk was made may sit where a road is laid later (SPEC-150): the road takes its place
  for (const s of spires.slice(0, 40)) {
    if (W.get(s.x, s.top, s.z) !== W.T.SNOW) continue;
    const sp = W.spireSpot(s.x, s.z);
    assert.ok(sp && sp.gy === s.top, 'spire spot ' + s.x + ',' + s.z);
    assert.equal(W.trunkCell(s.x, s.top, s.z), false, 'the snow under it is a block, not the spire');
    for (let y = s.top + 1; y <= s.top + W.SPIRE_H; y++) assert.equal(W.trunkCell(s.x, y, s.z), true, 'solid at ' + y);
    assert.equal(W.trunkCell(s.x, s.top + W.SPIRE_H + 1, s.z), false, 'not above its height');
  }
  const s = spires[0];
  W.setBlock(s.x, s.top, s.z, W.T.AIR);
  assert.equal(W.spireCell(s.x, s.top + 2, s.z), false, 'dug out: no longer solid');
  W.initWorld(4242);
});

test('every snow thing has three fun facts in five reading versions, within the bird facts\' word limits, calm and plain', () => {
  assert.deepEqual(Object.keys(SNOW_FACTS).sort(), Object.keys(W.SNOW_THINGS).sort());
  const seen = new Set();
  for (const [kind, list] of Object.entries(SNOW_FACTS)) {
    assert.equal(list.length, 3, kind);
    for (const v of list) {
      assert.ok(withinLimits(v), kind + ': ' + v.find((s, i) => wordCount(s) > WORD_LIMITS[i]));
      for (const s of v) {
        assert.doesNotMatch(s, /\b(kill|killed|dead|die|dies|blood|hunt|hunts|hunting|prey|eaten|attack|scary|afraid|fear)\b/i, s);
        assert.doesNotMatch(s, /https?:|www\.|[0-9]{3,}/, s);
        assert.ok(!seen.has(s), 'the same sentence twice: ' + s); seen.add(s);
      }
    }
  }
});

test('a snow thing\'s card uses the bird card, carries the AI flag, records only game words, and a tap never digs', () => {
  assert.match(facts, /'s-' \+ kind \+ '-' \+ i/);
  assert.match(facts, /aiFlagHtml\(f\.id\)/);
  assert.match(facts, /logOnce\('animal_fact', kind \+ ' ' \+ \(f \? f\.id : 'none'\) \+ ' band' \+ birdCard\.band\)/);
  assert.match(facts, /const kind = 'snow_' \+ thing\.kind/);
  assert.match(game, /pendingSnow = snowTapAt\(e\.clientX, e\.clientY\);\n  if \(pendingTree && pendingSnow\) \{ if \(tapDist\.snow < tapDist\.tree\) pendingTree = null; else pendingSnow = null; \}\n  if \(pendingTree \|\| pendingSnow\) return;/);
  assert.match(game, /if \(press && press\.id === e\.pointerId && !press\.moved && pendingSnow\) openSnowCard\(pendingSnow\);/);
  assert.match(fs.readFileSync(path.join(root, 'docs', 'EVENTS.md'), 'utf8'), /snow_elk/);
});
