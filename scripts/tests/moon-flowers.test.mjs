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
    ';this.R = { GLOW, MF_PRICE, MF_LIGHTS, MF_KINDS, MF_SHOP, MF_PRICE_KEY, mfIsGlow, mfIsJar, mfKindOf, mfBlock, mfItemOfT, setGlowSettings, mfBugsAt, mfLightOf, mfCastleJars, mfFeastAfter, mfFactIndex, mfLimitWhy, mfLoad, mfSave, mfFresh, mfPatchFlowers, get hero() { return mfHero; } };', ctx);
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
    'glow_world_max', 'glow_chunk_max', 'glow_pick_day', 'glow_patch_gap_min', 'glow_patch_gap_max', 'castle_jars', 'castle_jars_great', 'castle_jar_take',
    'glow_jar_radius', 'glow_jar_power', 'glow_jar_bugs', 'glow_shine'];   // SPEC-155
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

// ---- SPEC-155: brighter moon jars ----
test('SPEC-155: a jar lights 1.5 times as far and as bright as a flower and draws 10 to 14 moonmotes; never runs out', () => {
  const { R } = make();
  assert.equal(R.GLOW.jarRadius, 9); assert.equal(R.GLOW.jarPower, 3); assert.equal(R.GLOW.jarBugs, 12); assert.equal(R.GLOW.shine, 1);
  const j = R.mfLightOf(true), f = R.mfLightOf(false);
  assert.ok(Math.abs(j.distance - 9 * 1.6) < 1e-9 && Math.abs(f.distance - 6 * 1.6) < 1e-9);
  assert.ok(Math.abs(j.power / f.power - 1.5) < 1e-9 && Math.abs(j.distance / f.distance - 1.5) < 1e-9);
  for (let i = 0; i < 300; i++) { const n = R.mfBugsAt(i, 11, i * 3, true); assert.ok(n >= 10 && n <= 14, 'jar moonmotes ' + n); }
  R.setGlowSettings({ glow_jar_radius: 12, glow_jar_power: 5, glow_jar_bugs: 20, glow_shine: 9 });
  assert.equal(R.mfLightOf(true).power, 5); assert.ok(Math.abs(R.mfLightOf(true).distance - 19.2) < 1e-9); assert.equal(R.GLOW.shine, 3, 'shine at most 3');
  assert.equal(R.mfLightOf(false).power, 2, 'a flower stays as it is');
  R.setGlowSettings({});
  // every jar uses the jar numbers: placed, castle and carried; no fuel, no timer, no fading (only daylight and the Underhum)
  assert.match(world, /n: mfBugsAt\(x, y, z, jar\)/); assert.match(world, /n: mfBugsAt\(Math\.floor\(j\.x\), j\.y, Math\.floor\(j\.z\), true\)/);
  assert.match(world, /kind: carry\.slice\(4\), jar: true,/); assert.match(world, /jar: s\.type === 'jar' \|\| s\.type === 'castle'/);
  assert.match(world, /for \(let j = 0; j < GLOW\.jarBugs; j\+\+\) put\(\{ key: 'held'/);
  assert.ok(!/fuel|burn|expire/i.test(rules + world), 'nothing runs out');
});

test('SPEC-155: glow_shine changes how things glow to the eye, never the light on blocks', () => {
  const fn = world.slice(world.indexOf('function mfShineApply'), world.indexOf('// The keeping bell'));
  assert.match(fn, /mfPetalMat\.color\.setScalar\(k\)/); assert.match(fn, /mfCore\.material\.color\.setScalar\(k\)/); assert.match(fn, /mfGlass\.material/);
  assert.ok(!/intensity|distance/.test(fn));
  assert.match(world, /const strong = \(s\.roof \? 1 : 0\.45\) \* GLOW\.shine \* MF_MOTE_GLOW;/); assert.match(world, /mfBugSize\[n\] = \(s\.roof \? MF_MOTE_SIZE\.roof : MF_MOTE_SIZE\.day\) \* GLOW\.shine;/); assert.match(world, /mfHaloSize\[hn\] = \(roof \? MF_HALO_SIZE\.roof : MF_HALO_SIZE\.day\) \* GLOW\.shine;/);
  assert.match(rules, /const mfLightOf = jar => \(\{ power: jar \? GLOW\.jarPower : GLOW\.power, distance: \(jar \? GLOW\.jarRadius : GLOW\.radius\) \* 1\.6 \}\);/, 'the light on blocks has no shine in it');
});

test('SPEC-155: a carried jar is the jar model in the free hand, never the chosen block\'s cube', () => {
  assert.match(game, /heldCube\.visible = \(kind === 'block' && !d\.mfJar\)/);
  assert.match(game, /cube\.visible = \(kind === 'block' && !d\.mfJar\)/);
  assert.match(game, /\(\(kind === 'block' && !d\.mfJar\) \|\| kind === 'gem'\) \? 'cube'/);
  assert.match(game, /mfHoldJar\(me, eyes\);/);
  assert.match(world, /me\.bones\.handslotl/, 'on the 3D hero\'s left hand');
  assert.ok(!/!handViewOn/.test(world), 'handViewOn is true once the hand exists: it hid the jar (the cube in Nick\'s picture)');
});

test('SPEC-155 part E: the Lore Keeper\'s lines (SUP-022), the lamplighter and the bell-blink', () => {
  const txt = world.slice(world.indexOf('const MF_TEXT'), world.indexOf('const MF_FACTS'));
  for (const w of ['Under a roof? No matter. Your flower brought its moon along!', 'A quiet cave! The moonmotes will love it here.', 'Your first moon jar! Lid off, lights on. Hold it up!',
    'Amberhush jar! Hold it up and light your way in gold.', 'Rosewick jar! Hold it up and light your way in pink.', 'Moonlilt jar! Hold it up and light your way in blue.',
    'Back in your bag. The jar will wait for another flower.', 'Too much humming down here. Your moonmotes have flown home.', 'Back up top! Your moonmotes found you again.',
    "Take it, friend! I'll hang a new one at the Lantern Feast.", 'Lanterns on the walls, moon jars up in the rafters!', 'Ding! Did you see? Every jar blinked with the bell!',
    'The glass holds the scent and sends it up. More moonmotes come!']) assert.ok(txt.includes(w), w);
  assert.ok(!/no moon reaches/i.test(txt), 'the Underhum reason is Old Hum\'s humming now');
  assert.match(game, /if \(typeof mfBellBlink === 'function'\) mfBellBlink\(c, heroD\);/, 'at each keeping bell');
  const bell = world.slice(world.indexOf('function mfBellBlink'), world.indexOf('function mfJarMore'));
  assert.match(bell, /if \(calmMotion \|\| !c\) return false;/, 'no blink with Calm motion');
  assert.match(bell, /mfScatter\.set\('c' \+ j\.c \+ ':' \+ j\.i, now\)/, 'the moonmotes scatter; the petals are not touched');
  assert.match(world, /nowMs - sc < 2500/, 'back within 3 seconds');
  assert.match(bell, /heroD === 0 && mfHero\.bb !== day/, 'the line once a castle day, inside');
  assert.match(game, /s\.job === 'lamplighter' && line0 === STAFF_JOBS\.lamplighter\.line && mfCastleJars\(c\)\.length \? MF_TEXT\.lampHello/);
  const { R } = make();
  R.mfLoad({ fj: 1, jb: 1, ro: 1, cv: 0, bb: 4 });
  assert.deepEqual([R.hero.fj, R.hero.jb, R.hero.ro, R.hero.cv, R.hero.bb], [1, 1, 1, 0, 4], 'kept with the saved game');
  R.mfLoad({}); assert.deepEqual([R.hero.fj, R.hero.jb, R.hero.bb], [0, 0, -1]);
});

test('the flower is the light, its moonmotes small sparks (Nick, 14 Dec 2026: "the fireflies glow more than the flower")', () => {
  const sz = world.match(/const MF_HALO_SIZE = \{ roof: ([\d.]+), day: ([\d.]+) \}, MF_MOTE_SIZE = \{ roof: ([\d.]+), day: ([\d.]+) \}, MF_MOTE_GLOW = ([\d.]+);/);
  assert.ok(sz, 'the sizes are in one place');
  const [hr, hd, mr, md, glow] = sz.slice(1).map(Number);
  assert.ok(hr >= mr * 8 && hd >= md * 8, 'a halo is many times a moonmote');
  assert.ok(glow < 1, 'moonmotes glow less than before');
  assert.match(world, /const strong = \(s\.roof \? 1 : 0\.45\) \* GLOW\.shine \* MF_MOTE_GLOW;/);
  assert.match(world, /mfHaloGeo\.setDrawRange\(0, hn\);/, 'one draw for every halo');
  assert.match(world, /if \(!s\.rested\) s\.flowers\.forEach/, 'a picked patch (green stubs) has no halo');
  assert.match(world, /function mfBelow\(\) \{\n  mfLights\.forEach\(l => \{ l\.intensity = 0; \}\);\n  mfHaloGeo\.setDrawRange\(0, 0\);/, 'nothing glows below');
});
