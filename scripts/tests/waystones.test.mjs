// Waystones and fast travel (SPEC-132, EPIC-17): the rules are copied out of the game file and run here with the world code,
// as in castle-staff.test.mjs. Every castle has one waystone, from its plan and the seed only (old worlds too: nothing is a
// block); travel stands a hero on a dry, free spot: never in water, inside blocks or in the air (1,000 places checked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const rules = game.slice(game.indexOf('// ---- Waystones: the rules (SPEC-132, EPIC-17) ----'), game.indexOf('// ---- end of waystone rules ----'));
const world = game.slice(game.indexOf('// ---- Waystones and travel in the world (SPEC-132, EPIC-17) ----'), game.indexOf('// ---- end of waystones and travel in the world ----'));
const api = `;({ CENTER, T, H, PMIN, PMAX, get, initWorld, castlesIn, cellToWorld, courtyardSpots, waystoneOf, waystoneSpot, travelSpot, wsCellOpen, TRAVEL, setTravelSettings, TOWN_DEF, setTown: t => { townNext = t; } })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
const plain = v => JSON.parse(JSON.stringify(v));

// A spot is safe: solid ground under the feet (never water or air), the feet and the head in air
function safe(p) {
  if (!p) return false;
  const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]);
  return W.get(x, y, z) === W.T.AIR && W.get(x, y + 1, z) === W.T.AIR && W.get(x, y - 1, z) !== W.T.AIR && W.get(x, y - 1, z) !== W.T.WATER && p[1] - y < 0.05;
}
// Worlds of both kinds: before castle towns (no record) and with towns
const worlds = [[1, null], [2, null], [9001, 'town']];
const all = [];
for (const [s, town] of worlds) {
  W.setTown(town ? plain(W.TOWN_DEF) : null); W.initWorld(s);
  for (const c of W.castlesIn(W.CENTER - 2000, W.CENTER - 2000, W.CENTER + 2000, W.CENTER + 2000)) { const spot = W.waystoneSpot(c); all.push({ s, town, c, w: plain(W.waystoneOf(c)), spot, safe: safe(spot) }); }
}

test('SPEC-132: every castle has one waystone, inside on the courtyard path 4 to 8 blocks past the gatehouse, else outside the gate', () => {
  assert.ok(all.length > 60, 'castles found: ' + all.length);
  const kinds = new Set(all.map(a => a.c.kind));
  for (const k of ['castle', 'tower']) assert.ok(kinds.has(k), k);
  for (const { c, w } of all) {
    if (w.inside) {
      assert.ok(w.b >= 9 && w.b <= 13, 'past the gatehouse (b ' + w.b + ')');
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) assert.ok(Math.abs(w.a + i + 0.5 - c.A / 2) > 1.5, 'the ring never covers the path');
      for (const l of courtyardSpots(c)) assert.ok(Math.abs(l.a - w.a) > 3 || Math.abs(l.b - w.b) > 3, 'never on a stall or the well');
      assert.equal(w.y, c.floorY);
    } else assert.ok(w.b < 0, 'outside: in front of the gate');
    if (c.kind === 'tower') assert.equal(w.inside, false, 'a tower house has no courtyard');
  }
  assert.ok(all.some(a => a.w.inside), 'castles with a courtyard have it inside');
});
function courtyardSpots(c) { return W.courtyardSpots(c); }

test('SPEC-132: a waystone comes from the castle and the seed only: the same every time, and old worlds have theirs too', () => {
  const a = all.find(x => x.w.inside && !x.town);
  W.setTown(null); W.initWorld(a.s);
  const c = W.castlesIn(a.c.sx, a.c.sz, a.c.sx + 1, a.c.sz + 1).find(k => k.sx === a.c.sx && k.sz === a.c.sz);
  delete c.wsp;
  assert.deepEqual(plain(W.waystoneOf(c)), a.w);
  assert.ok(!/THREE\.|Math\.random|Date\.now|trustedNow/.test(rules), 'no THREE, no chance, no clock in the rules');
  assert.ok(!/setBlock|writeBlock/.test(rules + world), 'a waystone is never a block');
});

test('SPEC-132: no hero ever arrives in water, inside blocks or in the air (1,000 waystones, starts and places checked)', () => {
  let n = 0;
  for (const a of all) { assert.ok(a.safe, 'waystone of a ' + a.c.kind + ' in world ' + a.s); assert.ok(Math.hypot(a.spot[0] - a.w.x, a.spot[2] - a.w.z) <= 6.5); n++; }
  // Where you started in many worlds, and places all over the land (lakes, sea, mountains included)
  let s = 7;
  const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (const seed of [1, 2, 3, 4, 5]) {
    W.setTown(null); W.initWorld(seed);
    const p = W.travelSpot(W.CENTER, W.CENTER, W.H - 2, 12);
    assert.ok(safe(p), 'start of world ' + seed); n++;
  }
  W.setTown(null); W.initWorld(1);
  let none = 0;
  while (n < 1000) {
    const x = W.PMIN + 20 + Math.floor(r() * 3960), z = W.PMIN + 20 + Math.floor(r() * 3960), p = W.travelSpot(x, z);
    if (p) assert.ok(safe(p), 'place ' + x + ',' + z); else none++;
    n++;
  }
  assert.ok(n >= 1000 && none < 200, 'most places have dry land within 6 blocks (' + none + ' in open water)');
});

test('SPEC-132: the owner\'s six numbers, logged like every Market number; travel_gems marks the economy chart', () => {
  const rows = { waystone_wake: [15, 5, 40], travel_shimmer: [3, 1, 10], travel_cast: [10, 3, 60], travel_rest: [10, 0, 120], travel_cancel_move: [3, 1, 10], travel_gems: [0, 0, 100] };
  const admin = read('www/parents.mjs');
  for (const [k, [d, lo, hi]] of Object.entries(rows)) {
    assert.ok(game.includes(`['${k}', 'map', ${d}, ${lo}, ${hi}]`), 'game row ' + k);
    assert.ok(admin.includes(`['${k}', 'map', ${d}, ${lo}, ${hi}, false,`), 'admin row ' + k);
  }
  assert.match(admin, /CHART_MARK_KEYS = new Set\(\[[^\]]*'travel_gems'/);
  W.setTravelSettings({ waystone_wake: 20, travel_shimmer: 2, travel_cast: 12, travel_rest: 5, travel_cancel_move: 4, travel_gems: 0 });
  assert.deepEqual(plain(W.TRAVEL), { wake: 20, shimmer: 2, cast: 12, rest: 5, move: 4, gems: 0 });
  W.setTravelSettings({});
  assert.deepEqual(plain(W.TRAVEL), { wake: 15, shimmer: 3, cast: 10, rest: 10, move: 3, gems: 0 });
});

test('SPEC-132: one travel engine; the rest uses the server clock; the Travel button replaces Teleport; records carry no place', () => {
  assert.match(world, /function travelBegin\(place, from\)/);
  assert.match(world, /function travelArrive\(place, from\)/);
  assert.ok(game.includes('travelReadyAt = trustedNow() + TRAVEL.rest * 60000;'), 'rest by the server clock');
  assert.ok(!/travelReadyAt - Date\.now\(\)/.test(game));
  assert.ok(!/TELE_CAST|TELE_RECHARGE|teleCast/.test(game), 'the old teleport is gone');
  assert.match(game, /<div id="teleBtn" role="button" aria-label="Travel" title="Travel">/);
  for (const k of ['waystone_woken', 'travel', 'travel_stopped']) assert.ok(new RegExp('logEvent\\(\'' + k + '\'').test(world), k);
  assert.ok(world.includes("logEvent('travel', from + ' ' + place.kind)"));
  assert.ok(world.includes("logEvent('waystone_woken', 'castle ' + L.c.num)"));
  assert.ok(!/logEvent\([^)]*(px|pz|\.x\b|\.z\b|name)/.test(world), 'no position or name in a record');
  for (const w of ['below', 'quest', 'aboard', 'mast', 'fight', 'quiz', 'card']) assert.ok(world.includes(`['${w}', `), 'refusal ' + w);
  assert.ok(!/skyIsland|SKY_ISLANDS/.test(world), 'sky islands are never a travel place');
  assert.ok(!/channel\.send|sendSync|track\(/.test(world), 'nothing is sent: travel is a move like any other');
});

test('SPEC-132: words in a table, the guide, the help centre, the release notes and the records list', () => {
  assert.match(game, /langTable\('travel', TRAVEL_TEXT\)/);
  assert.ok(game.includes("awake: 'The waystone of {0} is awake!'") && game.includes("arrive: 'A shimmer, a hop, and here you are!'") && game.includes("faded: 'The shimmer faded. Try again.'"));
  const guide = read('www/how-to-play.html');
  assert.ok(guide.includes('Every castle has a waystone in its courtyard. Walk near it and it wakes up.'));
  const help = JSON.parse(read('www/data/help.json'));
  for (const t of ['Where did the Teleport button go?', "Why can't I travel right now?", 'Does travel cost gems?']) assert.ok(help.articles.some(a => a.title === t && !a.hidden), t);
  assert.ok(game.includes('Castles now have waystones! Wake one by walking near it, then travel between castles in a shimmer. The purple button is now Travel.'));
  const ev = read('docs/EVENTS.md');
  for (const k of ['waystone_woken', 'travel', 'travel_stopped']) assert.ok(ev.includes('| `' + k + '` |'), k);
});
