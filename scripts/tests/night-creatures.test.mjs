// Night creatures and sleepy monsters (SPEC-162, EPIC-20): every listed creature lives in its land, only at night (snowy
// owls by day too), at most 12 drawn (6 with Simple sky), placed from the seed and the shared clock so two devices see the
// same ones, never solid, stepping away within 3 blocks; tap cards with the Lore Keeper's line (SUP-023 part 9) and a true
// fact with its source, first sights in the Sky book; monsters are the same in number by day and night, sleepy when calm,
// woken by a hit. The world code runs as in sky-book.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const rules = cut('// ---- Night creatures: the rules (SPEC-162, EPIC-20) ----', '// ---- end of night creature rules ----');
const world = cut('// ---- Night creatures in the world (SPEC-162, EPIC-20) ----', '// ---- end of night creatures in the world ----');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ NC_KINDS, NC_BOOK, NC, setNightCreatureSettings, ncKind, ncNight, ncOut, ncKindFor, ncPose, ncAway, ncSparkDots, NC_SPARK_N, NC_SPARK_UP, ncMost, ncNearest, ncChirps, NC_WARM, NC_SLEEPY, ncSleepyAct, ncSleepyNow, sbThing, sbByNo, sbFindable, sbFrom, SB_THINGS })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const D = vm.runInContext(game.slice(start, end) + api, ctx);
const LINES = {   // SUP-023 part 9, word for word
  bat: 'A bat! It sings too high for us and listens for the echo.', owl: 'An owl floats by without a sound. Can you hear it? No!',
  snowyowl: 'A snowy owl on the ice. It\'s out in daylight too!', moth: 'Moths love the moon flowers. They follow the scent, like moonmotes.',
  fox: 'A fox at dusk, ears up. It can hear a mouse under the grass!', fennec: 'A fennec fox! The smallest fox with the biggest ears.',
  arcticfox: 'An arctic fox, white as snow. In summer its coat turns brown.', hedgehog: 'Snuffle, snuffle: a hedgehog hunting beetles in the dark.',
  cricket: 'Count the cricket\'s chirps. Faster means a warmer night!', treefrog: 'Hear the tree frogs? A whole rainforest choir, all night.',
  seasparkle: 'The waves are glittering! Tiny sea creatures glow when stirred.' };
const HOMES = { bat: ['desert', 'savanna', 'rainforest', 'grassland', 'forest', 'taiga', 'tundra'], owl: ['forest', 'taiga'], snowyowl: ['tundra'],
  fox: ['forest', 'grassland', 'taiga'], fennec: ['desert'], arcticfox: ['tundra'], hedgehog: ['grassland'], cricket: ['grassland', 'savanna'], treefrog: ['rainforest'] };
const rng = s => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };

test('SPEC-162: eleven creatures with the Lore Keeper\'s lines, a fact and a source; their own page in the Sky book', () => {
  assert.equal(D.NC_KINDS.length, 11);
  for (const k of D.NC_KINDS) {
    assert.equal(k.line, LINES[k.kind], k.kind);
    for (const f of ['name', 'line', 'short', 'full', 'src']) assert.ok(k[f] && k[f].length > 2, k.kind + ' ' + f);
    assert.ok(k.line.length < 80 && k.short.length < 100 && k.full.length < 130, k.kind);
    assert.ok(k.no > 100, 'numbers never clash with the sky things');
    const b = D.sbThing('nc_' + k.kind);
    assert.ok(b && b.kind === 'creature' && b.group === 'night' && D.sbByNo(k.no) === b, k.kind);
    assert.ok(D.sbFindable(b));
  }
  assert.deepEqual([...D.sbFrom([101, 111, 999])], [101, 111], 'saved finds keep the creatures');
  assert.ok(new Set(D.NC_KINDS.map(k => k.no)).size === 11 && !D.SB_THINGS.some(t => t.no > 100));
  assert.match(game, /langTable\('nightKind', NC_KINDS, \['name', 'line', 'short', 'full'\]\);/);
  assert.match(game, /langTable\('night', NC_TEXT\);/);
  assert.match(game, /places: \(\) => \[SB_TEXT\.near, SB_TEXT\.pics, SB_TEXT\.far, SB_TEXT\.night\]/);
  // the four sleepy lines, word for word (SUP-023 part 8)
  for (const l of ['Goblins hold up their shinies to the stars. Listen first!', "An imp is staring at the Imp\\'s Hat. It wants it back!", 'Shh. A Spike Beast asleep, curled up like a pincushion.', 'Hear that? A Brute humming its nest to sleep.']) assert.ok(world.includes(l), l);
});

test('SPEC-162 done when 1: each creature can be found in its land, and only there; never by day except snowy owls', () => {
  const r = rng(7), seen = {};
  for (const land of ['desert', 'savanna', 'rainforest', 'grassland', 'forest', 'taiga', 'tundra']) for (let i = 0; i < 4000; i++) {
    const vals = [r(), r(), r(), r(), r()], R = n => vals[n % 5];
    const k = D.ncKindFor(land, R, {}); if (k) (seen[k] = seen[k] || new Set()).add(land);
  }
  for (const [k, homes] of Object.entries(HOMES)) assert.deepEqual([...seen[k]].sort(), homes.slice().sort(), k);
  // castles: owls and hedgehogs (castle gardens); the sea: sea sparkle; caves: more bats
  const castle = new Set(), cave = { bat: 0, n: 0 }, plain = { bat: 0, n: 0 };
  for (let i = 0; i < 4000; i++) {
    const vals = [r(), r(), r(), r(), r()], R = n => vals[n % 5];
    castle.add(D.ncKindFor('desert', R, { castle: true }));
    assert.ok([null, 'seasparkle'].includes(D.ncKindFor('forest', R, { water: true })));
    cave.n++; if (D.ncKindFor('grassland', R, { cave: true }) === 'bat') cave.bat++;
    plain.n++; if (D.ncKindFor('grassland', R, {}) === 'bat') plain.bat++;
  }
  assert.ok(castle.has('owl') && castle.has('hedgehog'));
  assert.ok(cave.bat > plain.bat * 2, 'more bats near caves');
  for (const k of D.NC_KINDS) {
    assert.equal(D.ncOut(k.kind, 5, false), true, k.kind + ' at the Night Watch');
    assert.equal(D.ncOut(k.kind, 4, false), true, k.kind + ' at the Lantern Feast');
    for (const part of [0, 1, 2, 3]) assert.equal(D.ncOut(k.kind, part, false), k.kind === 'snowyowl', k.kind + ' by day');
    assert.equal(D.ncOut(k.kind, 5, true), k.kind === 'snowyowl', 'Daytime only');
  }
  D.setNightCreatureSettings({ nc_on_bat: 0 }); assert.equal(D.ncOut('bat', 5, false), false); assert.equal(D.sbFindable(D.sbThing('nc_bat')), false);
  D.setNightCreatureSettings({});
});

test('SPEC-162 done when 2 and 3: at most 12 (6 with Simple sky), the same on two devices, stepping away within 3 blocks', () => {
  assert.equal(D.ncMost(false), 12); assert.equal(D.ncMost(true), 6);
  D.setNightCreatureSettings({ nc_max: 9, nc_max_simple: 20 }); assert.equal(D.ncMost(false), 9); assert.equal(D.ncMost(true), 9, 'never more with Simple sky');
  D.setNightCreatureSettings({});
  const list = Array.from({ length: 30 }, (_, i) => ({ id: 'c' + i, d: (i * 7) % 30 }));
  const near = D.ncNearest(list, 12); assert.equal(near.length, 12); assert.ok(near.every((c, i) => !i || near[i - 1].d <= c.d));
  // the same moment gives the same place on every device (seed and shared clock only)
  for (const k of D.NC_KINDS) for (const t of [0, 13.7, 999.25]) assert.deepEqual({ ...D.ncPose(k.kind, { x: 10, z: 20 }, 1, t, 321.5) }, { ...D.ncPose(k.kind, { x: 10, z: 20 }, 1, t, 321.5) });
  // walkers stay near home, bats loop round
  for (let t = 0; t < 200; t += 3.3) { const p = D.ncPose('fox', { x: 0, z: 0 }, 0, t, 77); assert.ok(Math.hypot(p.x, p.z) <= 5.01); const b = D.ncPose('bat', { x: 0, z: 0 }, 1, t, 5); assert.ok(Math.hypot(b.x, b.z) < 9 && b.up > 2); }
  // step away: from within 3 blocks to 4 blocks away; nothing to do beyond 3
  for (const [x, z] of [[1, 0], [0, -2.5], [0.001, 0.001], [-2, 2]]) { const [dx, dz] = D.ncAway(x, z, 0, 0); assert.ok(Math.abs(Math.hypot(x + dx, z + dz) - 4) < 0.01, x + ',' + z); }
  assert.deepEqual([...D.ncAway(3.2, 0, 0, 0)], [0, 0]);
  // never solid, never hit: the world block adds nothing to the blocks, the hit tests or the monsters
  assert.doesNotMatch(world, /setBlock|solidBox|enemies\.push|skyBodies|hurtEnemy\(/);
  assert.doesNotMatch(rules.replace(/^\s*\/\/.*$/gm, ''), /THREE|Math\.random|Date\.now|performance/);
  assert.doesNotMatch(world, /logEvent|logOnce|sendWorld|broadcast|track\(/, 'nothing is sent or recorded');
});

test('SPEC-162: crickets chirp faster when warm (Dolbear, 1897), sounds fade in and follow the sound settings', () => {
  assert.ok(D.ncChirps(D.NC_WARM.savanna) > D.ncChirps(D.NC_WARM.grassland));
  assert.ok(Math.abs(D.ncChirps(20) - (40 + 4 * (68 - 50))) < 1e-9, '20 C = 68 F: 112 chirps a minute');
  assert.match(world, /if \(!\(gain > 0\.01\) \|\| !audioStarted \|\| audioQuit \|\| document\.hidden \|\| !vol\.sfx\) return;/);
  assert.match(world, /const step = dt \/ 4/, 'four seconds to fade in or out, never sudden');
});

test('SPEC-162 done when 5: monster numbers do not change at night; sleepy acts; a hit wakes', () => {
  const spawns = cut('function updateSpawns(dt) {', '\n}\n');
  assert.doesNotMatch(spawns, /dnNow|ncNight|night|sleepy/i);
  assert.deepEqual(Object.values(D.NC_SLEEPY).sort(), ['curl', 'hum', 'shiny', 'shiny', 'stare', 'stare']);
  assert.equal(D.ncSleepyAct('goblin'), 'shiny'); assert.equal(D.ncSleepyAct('imp'), 'stare'); assert.equal(D.ncSleepyAct('spike'), 'curl'); assert.equal(D.ncSleepyAct('brute'), 'hum');
  assert.equal(D.ncSleepyNow('goblin', 5, false, undefined, 40), true);
  assert.equal(D.ncSleepyNow('goblin', 2, false, undefined, 40), false, 'not by day');
  assert.equal(D.ncSleepyNow('goblin', 5, true, undefined, 40), false, 'Daytime only');
  assert.equal(D.ncSleepyNow('goblin', 5, false, 40, 40), false, 'woken this night');
  assert.equal(D.ncSleepyNow('goblin', 5, false, 39, 40), true, 'sleepy again the next night');
  D.setNightCreatureSettings({ nc_sleepy: 0 }); assert.equal(D.ncSleepyNow('goblin', 5, false, undefined, 40), false); D.setNightCreatureSettings({});
  assert.match(game, /function hurtEnemy\(en, amount\) \{\n  lastFightAt = Date\.now\(\);\n  if \(dnNow\) en\.wokeN = dnNow\.num;/);
  assert.match(game, /const smart = !sleepy && CLIMB\.monOn \? monSmart\(en, dt\) : 0;/);
});

test('SPEC-162 part D: the owner\'s Night creatures card, the same rows in the game and the admin page', () => {
  const keys = ['bat', 'owl', 'snowyowl', 'moth', 'fox', 'fennec', 'arcticfox', 'hedgehog', 'cricket', 'treefrog', 'seasparkle'].map(k => 'nc_on_' + k).concat(['nc_max', 'nc_max_simple', 'nc_sleepy']);
  for (const k of keys) { assert.ok(game.includes(`['${k}', 'night',`), k); assert.ok(admin.includes(`['${k}', 'night',`), k); }
  assert.match(admin, /\['night', 'Night creatures', \[\]\]/); assert.match(admin, /night: 'tuning'/);
  assert.match(game, /setNightCreatureSettings\(v\);/);
});

test('SPEC-162 (0.6.336): the PM\'s bat, fox and owl models, each at most 300 KB, with their rows, licence copies and the owl\'s credit', () => {
  const assets = read('docs/ASSETS.md'), terms = read('www/terms.html');
  for (const f of ['bat', 'fox', 'owl']) {
    const p = 'www/models/night/' + f + '.glb', size = fs.statSync(path.join(root, p)).size;
    assert.ok(size <= 300 * 1024, p + ' ' + size);
    assert.equal(fs.readFileSync(path.join(root, p)).subarray(0, 4).toString(), 'glTF');
    const row = assets.split('\n').find(l => l.startsWith('| ' + p + ' |'));
    assert.ok(row, p); assert.match(row, f === 'owl' ? /CC BY 3\.0/ : /CC0 1\.0/); assert.match(row, /SHA-256 [0-9a-f]{64}/);
  }
  for (const l of ['CC-BY-3.0.txt', 'CC0-1.0.txt']) assert.ok(fs.existsSync(path.join(root, 'docs/licences', l)), l);
  assert.match(terms, /<p id="owl-credit">Night owls: &quot;Flying Owl&quot; by Google Data Arts Team .*CC BY 3\.0/);
  assert.match(terms, /Last updated: 11 December 2026/);
  // loaded only from the game's own folder, the first night one of their kinds is near (never at start)
  assert.match(world, /loadMonsterFile\('\/models\/night\/' \+ M\.file \+ '\.glb'\)/);
  const calls = (game.match(/ncModelFor\(/g) || []).length;
  assert.equal(calls, 3, 'defined once, used in ncModelBody and in the night list only');
  assert.match(world, /ncList = ncGather\(ms\); for \(const c of ncList\) ncModelFor\(c\.kind\);/);
});

test("Nick's bug of 13 Dec 2026: sea sparkle lies on the water as soft round dots, never over the beach or stone", () => {
  const home = { x: 100.5, z: 200.5 };
  assert.equal(D.ncSparkDots(home, () => true).length, D.NC_SPARK_N, 'all dots on open water');
  assert.equal(D.ncSparkDots(home, () => false).length, 0, 'none over land');
  const half = D.ncSparkDots(home, x => x < home.x);   // water to the west, beach to the east
  assert.ok(half.length > 10 && half.length < D.NC_SPARK_N && half.every(([dx]) => dx < 0), 'only the dots over the water stay');
  assert.ok(D.NC_SPARK_UP > 0 && D.NC_SPARK_UP < 0.2, 'just above the surface, not floating a block up');
  const p = D.ncPose('seasparkle', home, 0, 5, 1);
  assert.ok(p.still && p.x === home.x && p.z === home.z, 'it never steps away from the hero onto the land');
  assert.match(world, /seasparkle[\s\S]{0,400}map: ncDotTex\(\)/, 'round soft dots, not square points');
  assert.match(world, /if \(U\.pts && P\.g\) ncSparkLay\(o, P\.g\)/);
  assert.match(world, /const ncWet = [^\n]*T\.WATER/);
  assert.ok(!/WATER_Y \+ 0\.9 :/.test(world));
});
