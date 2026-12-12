// Moon flowers, moonmotes and moon jars (SPEC-151). The rules block is cut out of the game file and run here with a small
// world; the world block is read for the spec's rules: a fixed pool of lights, moonmotes never caught, a gentle pulse,
// Calm motion, every word in a table, nothing new sent or recorded, the owner's rows in the game and the website.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const parents = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'block ' + a); return game.slice(i, j); };
const rules = cut('// ---- Moon flowers: the rules (SPEC-151) ----', '// ---- end of moon flowers rules ----');
const world = cut('// ---- Moon flowers in the world (SPEC-151) ----', '// ---- end of moon flowers in the world ----');
const hash3 = cut('function hash3(x, y, z, s) {', 'function noise3');
const T = { AIR: 0, WATER: 6, STONE: 3, MF_GOLD: 20, MF_PINK: 21, MF_BLUE: 22, JAR_GOLD: 23, JAR_PINK: 24, JAR_BLUE: 25 };

// A small world: stone floor at y 10, a roof at y 15 over the keep, air elsewhere
function make(blocks = new Map()) {
  const ctx = vm.createContext({ Math, Number, Object, Array, JSON, String, Map, Set,
    T, seed: 4242, gen: 2, CENTER: 0, MOUTH_CELL: 112, H: 96, WATER_Y: 8,
    STAFF: { parts: [2, 6, 4, 6, 3, 3], dayLen: 24 }, staffDayAt: ms => ({ num: Math.floor(ms / 86400000), part: 0 }),
    sharedNow: () => ctx.NOW, trustedNow: () => ctx.NOW, torontoDay: ms => new Date(ms).toISOString().slice(0, 10), NOW: Date.UTC(2026, 11, 12, 15),
    BIOMES: [{ name: 'forest' }], biomeIndexAt: () => 0, mouthInCell: () => null, groundY: () => 10, isWet: () => false, inPlay: () => true, castleCovers: () => false,
    cellToWorld: (c, a, b) => [c.sx + a, c.sz + b],
    get: (x, y, z) => blocks.has(x + ',' + y + ',' + z) ? blocks.get(x + ',' + y + ',' + z) : (y < 10 ? T.STONE : y === 15 ? T.STONE : T.AIR) });
  vm.runInContext('const solid = t => t !== T.AIR && t !== T.WATER && t < 20;\n' + hash3 + rules +
    ';this.R = { GLOW, MF_PRICE, MF_LIGHTS, MF_KINDS, MF_SHOP, MF_PRICE_KEY, mfIsGlow, mfIsJar, mfKindOf, mfBlock, mfItemOfT, setGlowSettings, mfBugsAt, mfCastleJars, mfFeastAfter, mfFactIndex, mfLimitWhy, mfLoad, mfSave, mfFresh, mfPatchFlowers, get hero() { return mfHero; } };', ctx);
  return ctx;
}
const castle = (kind, extra = {}) => ({ num: 7, sx: 100, sz: 100, kind, floorY: 10, keep: { a0: 0, a1: 30, b0: 0, b1: 30, floors: [], h: 5 }, towers: [], ...extra });

test('blocks 20 to 25 are the three flowers and their jars: never solid, saved and shared like any block', () => {
  const { R } = make();
  assert.match(game, /MF_GOLD: 20, MF_PINK: 21, MF_BLUE: 22, JAR_GOLD: 23, JAR_PINK: 24, JAR_BLUE: 25 \}/);
  assert.match(game, /const T_MAX = 25;/, 'a shared block of these kinds is accepted');
  assert.match(game, /const solid = t => t !== T\.AIR && t !== T\.WATER && t < 20;/, 'never solid, never stood on');
  assert.deepEqual([20, 21, 22, 23, 24, 25].map(R.mfKindOf), ['gold', 'pink', 'blue', 'gold', 'pink', 'blue']);
  assert.deepEqual([20, 23].map(R.mfIsJar), [false, true]);
  assert.equal(R.mfBlock('blue', true), 25);
  assert.equal(R.mfItemOfT(21), 'mf_pink'); assert.equal(R.mfItemOfT(24), 'jar_pink'); assert.equal(R.mfItemOfT(3), null);
  assert.match(game, /if \(t >= T\.MF_GOLD\) \{ glowCells\.push\(\[x, y, z, t\]\); continue; \}/, 'drawn by their own block, not as cubes');
});

test('the owner numbers: defaults of the spec, lights never above the fixed pool of 8, moonmotes 5 to 9', () => {
  const { R } = make();
  assert.equal(R.GLOW.radius, 6); assert.equal(R.GLOW.day, 0.15); assert.equal(R.GLOW.realMax, 8); assert.equal(R.GLOW.bugsMax, 200);
  assert.equal(R.GLOW.arriveS, 10); assert.equal(R.GLOW.worldMax, 400); assert.equal(R.GLOW.chunkMax, 24); assert.equal(R.GLOW.pickDay, 1);
  assert.deepEqual({ ...R.MF_PRICE }, { glow_gold: 5, glow_pink: 8, glow_blue: 8, glow_jar: 3 });
  R.setGlowSettings({ glow_real_max: 50, glow_bugs_max: 9999, glow_gold: 6 });
  assert.equal(R.GLOW.realMax, R.MF_LIGHTS, 'never more real lights than the pool');
  assert.equal(R.GLOW.bugsMax, 400);
  assert.equal(R.MF_PRICE.glow_gold, 6);
  R.setGlowSettings({});
  for (let i = 0; i < 300; i++) { const n = R.mfBugsAt(i, 11, i * 3); assert.ok(n >= 5 && n <= 9, 'moonmotes ' + n); }
});

test('limits for phones: 400 a world, 24 a chunk', () => {
  const { R } = make();
  assert.equal(R.mfLimitWhy(399, 23), '');
  assert.equal(R.mfLimitWhy(400, 0), 'limit');
  assert.equal(R.mfLimitWhy(0, 24), 'limit');
});

test('castle jars: 6 in a castle, 12 in a great castle, none in a tower house; the same on every device', () => {
  const a = make().R, b = make().R;
  assert.equal(a.mfCastleJars(castle('castle')).length, 6);
  assert.equal(a.mfCastleJars(castle('great', { num: 8 })).length, 12);
  assert.equal(a.mfCastleJars(castle('tower', { num: 9 })).length, 0);
  assert.equal(JSON.stringify(a.mfCastleJars(castle('castle', { num: 11 }))), JSON.stringify(b.mfCastleJars(castle('castle', { num: 11 }))));
  for (const j of a.mfCastleJars(castle('castle'))) { assert.equal(j.y, 15, 'hung from the ceiling'); assert.ok(a.MF_KINDS.includes(j.kind)); }
});

test('a taken castle jar is hung again at the next Lantern Feast', () => {
  const { R } = make();
  const day = 24 * 60 * 1000, t = Date.UTC(2026, 11, 12, 3);   // a castle day is 24 minutes (staff_day_len)
  const f = R.mfFeastAfter(t);
  assert.ok(f > t && f - t <= day, 'within a castle day');
  assert.equal(((f % day) / day).toFixed(4), (18 / 24).toFixed(4), 'the feast: the fifth part of the castle day');
  assert.equal(R.mfFeastAfter(f), f + day, 'just after a feast: the next one');
});

test('the saved game keeps only what the rules need, and refuses odd values', () => {
  const c = make(), { R } = c;
  R.mfLoad({ first: 1, jars: 1, pick: { day: '2026-12-12', ids: ['m:1:2', 5] }, ct: { '7:0': c.NOW - 1000, 'x': 3, '7:1': 'no' }, name: 'Sam' });
  const h = R.hero;
  assert.equal(h.first, 1); assert.equal(h.jars, 1);
  assert.deepEqual([...h.pick.ids], ['m:1:2']);
  assert.deepEqual(Object.keys(h.ct), ['7:0']);
  assert.ok(!('name' in h), 'no other field');
  c.NOW = R.mfFeastAfter(c.NOW) + 1;
  assert.deepEqual(Object.keys(R.mfSave().ct), [], 'a jar hung again needs no mark');
  R.mfLoad(null); assert.deepEqual(JSON.parse(JSON.stringify(R.hero)), JSON.parse(JSON.stringify(R.mfFresh())));
});

test('today\'s real fact turns each day and differs between heroes; 12 facts, short, true and kind', () => {
  const { R } = make();
  const days = new Set(Array.from({ length: 30 }, (_, i) => R.mfFactIndex('2026-12-' + (i + 1), 'hero1', 12)));
  assert.ok(days.size > 6);
  const facts = world.slice(world.indexOf('const MF_FACTS = ['), world.indexOf('];', world.indexOf('const MF_FACTS = [')));
  const lines = [...facts.matchAll(/^\s+(?:'(.+)'|"(.+)"),$/gm)].map(m => [m[0], m[1] || m[2]]).map(m => m[1]);
  assert.equal(lines.length, 12);
  for (const l of lines) assert.ok(l.length <= 100, l);
});

test('a fixed pool of 8 lights, made once at start: no light is added or taken away while playing', () => {
  assert.match(world, /const mfLights = Array\.from\(\{ length: MF_LIGHTS \}, \(\) => \{ const l = new THREE\.PointLight\(0xffffff, 0, 10, 1\.2\); scene\.add\(l\); return l; \}\);/);
  assert.equal(world.split('new THREE.PointLight').length, 2, 'one place makes lights');
  assert.ok(!/scene\.remove\(/.test(world) && !/\.add\(mfLights/.test(world));
  const pu = cut('function updatePowerups', '\n}\n');
  assert.ok(!/new THREE\.PointLight/.test(pu), 'the Glow Drink uses the pool too');
});

test('moonmotes: a gentle pulse of 2 to 4 seconds, no pulse with Calm motion, never caught or kept', () => {
  assert.match(world, /mfBugPh\[n \* 2 \+ 1\] = 2 \+ 2 \* h3;/);
  assert.match(world, /uCalm > 0\.5 \? 0\.85 : 0\.6 \+ 0\.4 \* sin\(6\.2831853 \* uT \/ aPh\.y/);
  assert.ok(!/addItem\(['"]moonmote|moonmote_|catchMote/i.test(game), 'no moonmote item');
  assert.match(world, /function mfBugTapped/);
});

test('nothing new is sent or recorded: gems only through the gem ledger, no typed text', () => {
  for (const b of [rules, world]) {
    assert.ok(!/logEvent\(|logOnce\(|\.rpc\(|fetch\(|channel\.send|<input|<textarea/.test(b), 'no records, calls or text boxes');
  }
  assert.match(world, /gemChange\(-p, 'moon:' \+ id\)/);
  assert.match(game, /moon: 'Moon flowers', winter_lights/, 'My gems says Moon flowers');
  assert.match(world, /askGrownUp\('moon:' \+ id/, 'the grown-up\'s gem limits apply');
});

test('every word is in a table (SPEC-117)', () => {
  assert.match(game, /langTable\('mf', MF_TEXT\);   \/\/ SPEC-151\nlangTable\('mfFact', MF_FACTS\);/);
  assert.ok(!/MF_SHOP_EN/.test(game));
});

test('the owner rows are the same in the game and the website, with their groups and sections', () => {
  const keys = ['glow_gold', 'glow_pink', 'glow_blue', 'glow_jar', 'glow_radius', 'glow_power', 'glow_day', 'glow_real_max', 'glow_bugs', 'glow_bugs_max', 'glow_arrive_s',
    'glow_world_max', 'glow_chunk_max', 'glow_pick_day', 'glow_patch_gap_min', 'glow_patch_gap_max', 'castle_jars', 'castle_jars_great', 'castle_jar_take'];
  for (const k of keys) {
    assert.ok(game.includes(`['${k}', '`), 'game ' + k);
    assert.ok(parents.includes(`['${k}', '`), 'website ' + k);
  }
  assert.match(parents, /\['moonshop', 'Moon flowers at the Merchant', \['moon'\]\], \['glow', 'Glow lights', \[\]\]/);
  assert.match(parents, /moonshop: 'gems'/); assert.match(parents, /glow: 'tuning'/);
  assert.match(game, /setGlowSettings\(v\);/);
});

test('hooks: placing, digging, tapping, the Merchant, saving and the Underhum', () => {
  assert.match(game, /if \(item\.mf \|\| item\.mfJar\) \{ const why = mfPlaceWhy\(/);
  assert.match(game, /mfSupportCheck\(x, y, z\);/);
  assert.match(game, /if \(m\.mf\) \{ mfTap\(m\); return; \}/);
  assert.match(game, /if \(mfTradeClick\(e\)\) return;/);
  assert.match(game, /mf: mfSave\(\),/); assert.match(game, /mfLoad\(saved\.mf\);/);
  assert.match(game, /try \{ mfFrame\(dt\); \} catch \(e\) \{ logError\(e, 'moon flowers'\); \}/);
  assert.match(game, /try \{ mfBelow\(\); \} catch \(e\) \{\}/);
});
