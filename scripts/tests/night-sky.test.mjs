// The night sky (SPEC-157, EPIC-20): stars round the Holdstill, the twelve star pictures from the PM's table, three moons
// on one sideways eight (33 nights a dance), real phases, the Morelings over the tundra and homesparks. The rules are run
// here with the world code; the same near sky in every world (no seed), from the shared clock only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const rules = cut('// ---- The night sky (SPEC-157, EPIC-20) ----', '// ---- end of night sky rules ----');
const screen = cut('// ---- The night sky on screen (SPEC-157, EPIC-20) ----', '// ---- end of the night sky on screen ----');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + ';\n' + rules + ';({ initWorld, rmSpot, rmNear, rmClear, decorAt, groundY, biomeIndexAt, BIOMES, CENTER, RM_R, bnAt, bnStep, BN_STEPS, staffDayAt, NS_PICS, NS_STAR_CSV, NSKY, nsCel, nsTurn, nsToWorld, nsMoonsAt, nsPhase, nsSparkAt, setNightSkySettings, setDayNightSettings, STAFF, dnAt })', ctx);
const MIN = 60e3, DAY = 20 * MIN, t0 = Date.UTC(2026, 11, 12) - (Date.UTC(2026, 11, 12) % DAY);

test('done when 2: all twelve star pictures and the Holdstill from the PM\'s table, the same in every world (no seed)', () => {
  assert.equal(W.NS_STAR_CSV, read('www/data/star-pictures.csv'), 'the game carries the PM\'s table as it is');
  const pics = new Set(W.NS_PICS.map(s => s.pic));
  assert.equal(W.NS_PICS.length, 70); assert.equal(pics.size, 12, 'twelve pictures, the Holdstill one of them');
  for (const p of ['The First Egg', 'The Skimstone Three', 'The Long Table', 'The Lanternmast', 'The Holdstill', 'The Umbrella', 'The Deepfoot', 'The Whenkle Shell', "The Imp's Hat", 'The Keeping Bell', 'The Climbing Lark', 'The Open Door']) assert.ok(pics.has(p), p);
  assert.ok(!/[,(]\s*seed\b/.test(rules.slice(0, rules.indexOf('// ---- Roundmere and Bead Night: the rules'))), 'nothing in the near sky uses the world\'s seed (Roundmere is the land\'s)');
  assert.match(screen, /for \(const s of NS_PICS\) \{   \/\/ the pictures' stars first, so Simple sky keeps all of them/);
});

test('done when 1: the stars turn round a fixed Holdstill in the north, about a quarter turn a night; 1,500 (300 with Simple sky); none by day', () => {
  W.setDayNightSettings({});
  const h = W.NS_PICS.find(s => s.pic === 'The Holdstill');
  for (const a of [0, 1, 2, 3]) { const v = W.nsToWorld(W.nsCel(h.ra, h.dec), a); assert.ok(v[2] < -0.6 && v[1] > 0.7, 'the Holdstill stays high in the north'); assert.ok(Math.abs(v[0]) < 1e-9); }
  const night = 8.5 * MIN;
  assert.ok(Math.abs(W.nsTurn(night) - Math.PI / 2) < 1e-9 || Math.abs((W.nsTurn(night) % (Math.PI * 2)) - Math.PI / 2) < 1e-6, 'a quarter turn in one night');
  assert.match(screen, /nsStarGeo\.setDrawRange\(0, NS_PIC_N \+ \(simple \? DN\.starsSimple : DN\.stars\)\);/);
  assert.match(screen, /const fade = Math\.max\(0, Math\.min\(1, night \* 1\.15 - 0\.05\)\) \* \(1 - 0\.7 \* rain\);\n  nsStars\.visible = fade > 0\.01;/, 'none by day, faint in rain');
  assert.match(screen, /twinkle\.value = calmMotion \? 0 : 1/, 'no twinkling with Calm motion');
  assert.match(screen, /stw > 1\.5[^\n]*vec3\(1\.0, 0\.4, 0\.4\)[^\n]*vec3\(0\.45, 1\.0, 0\.5\)[^\n]*vec3\(0\.5, 0\.65, 1\.0\)/, "the Imp's Hat twinkles red, green and blue");
});

test('done when 3 and 4: three moons on one eight, never overlapping, one step a night, the dance repeats after 33 nights; phases from the sun', () => {
  W.setDayNightSettings({}); W.setNightSkySettings({});
  for (let n = 0; n < 66; n++) {
    const M = W.nsMoonsAt(t0 + n * DAY + 15 * MIN);
    assert.equal(M.map(m => m.name).join(), 'Borda,Onda,Tinni');
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const a = M[i].dir, b = M[j].dir, ang = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])); assert.ok(ang > 0.3, 'never overlap: ' + ang); }
    for (const m of M) assert.ok(m.dir[1] > 0.1, 'up in the sky');
  }
  const a = W.nsMoonsAt(t0 + 15 * MIN), b = W.nsMoonsAt(t0 + 33 * DAY + 15 * MIN), c = W.nsMoonsAt(t0 + DAY + 15 * MIN);
  for (let k = 0; k < 3; k++) { for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[k].dir[i] - b[k].dir[i]) < 1e-9, 'the dance repeats after 33 nights'); }
  assert.ok(Math.abs(c[0].u - a[0].u - Math.PI * 2 / 33) < 1e-9, 'one step a night');
  assert.equal(W.nsPhase([0, 1, 0], [0, -1, 0]), 1, 'full when the sun is behind the land opposite');
  assert.equal(W.nsPhase([0, 1, 0], [0, 1, 0]), 0, 'new beside the sun');
  assert.match(screen, /float lit = smoothstep\(-0\.04, 0\.12, dot\(n, sunL\)\)/, 'each moon lit on the side facing the sun');
});

test('done when 5 and 6: the Morelings only over the tundra at night; homesparks about every 90 seconds, much more often 14 to 21 November; Calm motion: a slow fading line', () => {
  assert.match(screen, /nsMore\.visible = night > 0\.3 && land === 'tundra';/);
  W.setNightSkySettings({});
  const count = day => { let n = 0; for (let s = 0; s < 36000; s++) if (W.nsSparkAt(t0 + s * 1000, day)) n++; return n; };
  const usual = count('2026-12-12'), days = count('2026-11-17');
  assert.ok(usual > 300 && usual < 520, 'about one every 90 seconds: ' + usual);
  assert.ok(days > 3600 && days < 5400, 'one every 8 seconds: ' + days);
  assert.equal(count('2026-11-22') < 520, true);
  assert.match(screen, /const now = Math\.floor\(ms \/ 1000\), life = calmMotion \? 2\.5 : 0\.7;/); assert.match(screen, /along = calmMotion \? 0 :/);
  assert.match(rules, /spark: 'Did you see that\? Quick, hum one note and send it home!'/);
});

test('the owner\'s night sky numbers in the Sky and time card, the game and the owner tab alike; no new record, nothing sent; no star signs', () => {
  for (const k of ['sky_spark_every', 'sky_spark_from', 'sky_spark_to', 'moon_size', 'bead_every', 'bead_notice', 'bead_gems', 'roundmere_on']) {
    assert.match(game, new RegExp(`\\['${k}', 'skytime'`), k); assert.match(admin, new RegExp(`\\['${k}', 'skytime'`), k); assert.ok(rules.includes(`'${k}'`), k);
  }
  assert.ok(!/logEvent|logOnce|sb\.|channel\.send/.test(rules + screen));
  assert.ok(!/zodiac|horoscope|astrolog|star sign/i.test(rules + screen));
  assert.match(game, /langTable\('nightSky', NS_TEXT\);/);
});

const plain = o => JSON.parse(JSON.stringify(o));
const world = cut('// ---- Roundmere and Bead Night in the world (SPEC-157 parts E and F) ----', '// ---- end of Roundmere and Bead Night in the world ----');

test('done when 7: one Roundmere in every world, in the snow land near the start, level, from the seed; no trees or scenery on it, no monsters within 40 blocks', () => {
  W.setNightSkySettings({});
  for (const seed of [4242, 77, 9001, 31337]) {
    W.initWorld(seed, 2, 500);
    const R = W.rmSpot();
    assert.ok(R, 'seed ' + seed + ': a Roundmere');
    assert.deepEqual(plain(W.rmSpot()), plain(R), 'the same every time');
    assert.equal(W.BIOMES[W.biomeIndexAt(R.x, R.z)].name, 'tundra');
    let lo = Infinity, hi = -Infinity;
    for (let dz = -W.RM_R; dz <= W.RM_R; dz++) for (let dx = -W.RM_R; dx <= W.RM_R; dx++) if (dx * dx + dz * dz <= W.RM_R * W.RM_R) { const g = W.groundY(R.x + dx, R.z + dz); lo = Math.min(lo, g); hi = Math.max(hi, g); }
    assert.ok(hi - lo <= 4 && R.y >= hi + 1, 'nearly level, the ice on the highest block');
    assert.ok(Math.hypot(R.x - W.CENTER, R.z - W.CENTER) < 1500, 'near the start');
    for (let dz = -W.RM_R; dz <= W.RM_R; dz += 3) for (let dx = -W.RM_R; dx <= W.RM_R; dx += 3) assert.equal(W.decorAt(R.x + dx, W.groundY(R.x + dx, R.z + dz), R.z + dz), null, 'no scenery on the ice');
    assert.ok(W.rmNear(R.x + 39, R.z, 40) && !W.rmNear(R.x + 41, R.z, 40));
  }
  W.initWorld(4242, 2, 500); const a = W.rmSpot(); W.initWorld(77, 2, 500); assert.notDeepEqual(plain(W.rmSpot()), plain(a), 'each world its own');
  W.setNightSkySettings({ roundmere_on: 0 }); assert.equal(W.rmSpot(), null, 'the owner can turn it off'); W.setNightSkySettings({});
  assert.match(game, /if \(rmNear\(x, z, RM_SAFE\)\) continue;   \/\/ nor within 40 blocks of Roundmere/);
  assert.match(rules, /RM_SAFE = 40/);
  assert.match(world, /people3\(p, \{ r: 0\.157 \+ h\.k \* 0\.11, look: \{ w: \['dye_blue', null, null, null\] \} \}\)/, 'three Ringreaders, 3D heroes in blue');
  assert.match(world, /return \[200, 240, 280\]\.map/, 'three round huts');
  assert.match(world, /for \(let k = 0; k < 6; k\+\+\) \{\n    const a = k \* Math\.PI \/ 3 \+ 0\.3/, 'six lantern posts');
  assert.match(world, /mapPlaceHooks\.push\(\(tab, out\) => \{ const R = rmSpot\(\); if \(tab === 'places' && R && bn\.found\)/, 'on the world map once found');
  assert.match(game, /const rb = rmBodyNear\(\); if \(rb\) bodies\.push\(rb\);/, 'the ice and banks are solid');
  assert.ok(!/setBlock|shareBlock/.test(world), 'never a block written');
});

test('done when 8: Bead Night every 33 game nights in the Night Watch, from the shared clock; the quest row 3 days before; badge and 25 gems through the ledger once a night', () => {
  W.setDayNightSettings({}); W.setNightSkySettings({});
  const nights = [];
  for (let n = 0; n < 200; n++) { const B = W.bnAt(n * DAY + 19 * MIN); if (B.now) nights.push(n); }
  assert.ok(nights.length >= 6 && nights.every((n, i) => i === 0 || n - nights[i - 1] === 33), 'every 33 nights: ' + nights);
  const day = nights[1] * DAY;
  assert.equal(W.bnAt(day + 5 * MIN).now, false, 'only in the Night Watch');
  assert.equal(W.bnAt(day + 5 * MIN).left, 0);
  assert.equal(W.bnAt(day - 3 * DAY + MIN).left, 3);
  assert.equal(W.bnAt(day + DAY + MIN).prev, nights[1], 'the day after, the one just passed');
  assert.equal(W.BN_STEPS.map(s => s[0]).join(), 'low,count,bead,dragons,hum');
  assert.equal(W.bnStep(0.5), 'hum'); assert.equal(W.bnStep(0.07), 'count');
  assert.match(world, /grantOnce\('bead:' \+ badgeState\.hero \+ ':' \+ B\.num, NSKY\.beadGems, 'bead_night'\)/);
  assert.match(game, /const GEM_WORDS = \{ bead_night: 'Bead Night',/);
  assert.match(game, /\{ id: 'beadnight', nogems: true, levels: \(\) => \[1\], count: \(\) => \(bn && bn\.got\.length \? 1 : 0\)/);
  assert.match(game, /errHtml \+ bnQuestHtml\(\)/); assert.match(game, /if \(bnQuestClick\(b\)\) return;/);
  assert.match(game, /const ba = bnArrow\(\); if \(ba\) return \[ba\];/, 'Show me sets the one goal arrow');
  assert.match(game, /pwk: petWalkSave\(\), bn: bnSave\(\),/); assert.match(game, /bnLoad\(saved\.bn\);/); assert.match(game, /if \(!paused\) bnTick\(dt\);/);
  for (const k of ['coming', 'hear', 'arrived', 'count', 'bead', 'dragons', 'back', 'slide', 'missed']) assert.match(world, new RegExp(`\\b${k}: '|\\b${k}: "`), k);
  assert.match(world, /Bead Night is coming! Meet the Ringreaders at Roundmere\./);
  assert.match(world, /bnHumShow\(B\.now && at && step === 'hum' && !got\)/, 'the Hum button only on the banks, in the night, once');
  assert.match(world, /dragonMode !== 'off'/, 'the grown-up dragons switch wins');
  assert.ok(!/getUserMedia|logEvent|logOnce|channel\.send/.test(world), 'no microphone, no new record, nothing sent');
  assert.match(game, /langTable\('beadNight', BN_TEXT\);/);
});
