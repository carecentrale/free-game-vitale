// A sky for every world (SPEC-158, EPIC-20): each world's key from its seed (day colour, sunset, welcome picture, 0 to 2
// far worlds), the shares over many seeds, the sky by land, high up, the owner's numbers. Run with the world code.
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
const night = cut('// ---- The night sky (SPEC-157, EPIC-20) ----', '// ---- end of night sky rules ----');
const rules = cut('// ---- A sky for every world: the rules (SPEC-158, EPIC-20) ----', '// ---- end of a sky for every world rules ----');
const screen = cut('// ---- A sky for every world on screen (SPEC-158, EPIC-20) ----', '// ---- end of a sky for every world on screen ----');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + ';\n' + night + ';\n' + rules + ';({ wsKeyOf, setWorldSkySettings, WSKY, WS_KINDS, WS_LAND, wsLandMix, wsLandAt, wsHigh, wsRingOpen, wsGreen, initWorld, setDayNightSettings, NS_PICS })', ctx);
const plain = o => JSON.parse(JSON.stringify(o));

test('done when 1: the same key on every device (from the seed only); about 20% honey skies, 15% no far world, 10% two (within 8 points)', () => {
  W.setWorldSkySettings({});
  assert.deepEqual(plain(W.wsKeyOf(4242)), plain(W.wsKeyOf(4242)), 'the same seed gives the same sky');
  let dusky = 0, none = 0, two = 0;
  const N = 1000;
  for (let s = 1; s <= N; s++) { const K = W.wsKeyOf(s * 7919); if (K.dusky) dusky++; if (!K.overtones.length) none++; if (K.overtones.length === 2) two++;
    if (K.dusky) assert.equal(K.sunset, 'blue', 'honey skies always have blue sunsets');
    assert.ok(W.NS_PICS.some(p => p.pic === K.welcome) && K.welcome !== 'The Holdstill');
    assert.ok(K.note >= 1 && K.note <= 12); }
  assert.ok(Math.abs(dusky / N - 0.2) < 0.08, 'honey ' + dusky); assert.ok(Math.abs(none / N - 0.15) < 0.08, 'none ' + none); assert.ok(Math.abs(two / N - 0.1) < 0.08, 'two ' + two);
  assert.ok(!/localStorage/.test(rules) && !/logEvent|logOnce|channel\.send|sb\./.test(rules + screen), 'nothing saved, sent or recorded (the lines seen stay on the device)');
});

test('done when 2: each of the five far worlds in some seed, at a fixed place; never over the sun or a moon; no real planet named in the sky', () => {
  W.setWorldSkySettings({});
  const found = {};
  for (let s = 1; s < 400; s++) for (const o of W.wsKeyOf(s).overtones) found[o.kind] = found[o.kind] || s;
  assert.deepEqual(Object.keys(found).sort(), [...W.WS_KINDS].sort(), JSON.stringify(found));
  const a = W.wsKeyOf(found.circlet).overtones, b = W.wsKeyOf(found.circlet).overtones;
  assert.deepEqual(plain(a), plain(b), 'the same place every night');
  assert.match(screen, /const clear = o\.ot\.kind === 'harmony' \? 1 : Math\.max\(0, Math\.min\(1, \(wsClear\(d, moons\)/, 'fades out before covering the sun or a moon');
  assert.ok(!/Saturn|Jupiter|Mars|Pluto|Kepler|Charon|Pitterlay|Wenderics/.test(rules + screen.replace(/\/\/[^\n]*/g, '')), 'no real planet or Other Song named');
  // the owner turns a kind off: no world shows it
  W.setWorldSkySettings({ sky_ot_circlet: 0 });
  for (let s = 1; s < 400; s++) assert.ok(!W.wsKeyOf(s).overtones.some(o => o.kind === 'circlet'));
  W.setWorldSkySettings({});
  // the Circlet's rings turn edge-on once every 33 nights
  const DAY = 20 * 60e3; W.setDayNightSettings({});
  const open = []; for (let n = 0; n < 33; n++) open.push(W.wsRingOpen(n * DAY));
  assert.ok(Math.min(...open) < 0.12 && Math.max(...open) > 0.95);
});

test('done when 3: a Harmony Sun world draws a second faint shadow by day (not with Simple sky) and a twin sunset', () => {
  assert.match(screen, /const on = !!wsHarmony && !simple && !dunP && S\.L > 0\.6 && onGround && caveDim < 0\.3;/);
  assert.match(screen, /if \(wsHarmony && !S\.dayOnly\) u\.horizon\.value\.lerp\(dnSunset/);
});

test('done when 4: the sky by land, blended over about 40 blocks; the four land lines once each (this device)', () => {
  W.initWorld(4242, 2, 500);
  const m = W.wsLandMix(200000, 200000);
  assert.ok(Math.abs(Object.values(plain(m.mix)).reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.match(rules, /for \(const r of \[10, 20\]\)/, 'columns up to 20 blocks each side');
  assert.equal(W.WS_LAND.desert.stars, 1.3);
  for (const l of ['desert', 'tundra', 'rainforest', 'sea']) assert.equal(W.WS_LAND[l].line, l);
  assert.match(screen, /desert: 'Dry air, clear sky\. The desert has the most stars of all!'/);
  assert.match(screen, /m\.lands\[land\] = 1; try \{ localStorage\.setItem\(DN_SEEN_KEY/);
});

test('done when 5: high up more stars (1.5 times), the Gusterby halo by day, the Star Roads from Starstep at night; lines once a trip', () => {
  assert.equal(W.wsHigh(50), 0); assert.equal(W.wsHigh(80), 1);
  assert.match(screen, /\(1 \+ 0\.5 \* high\)/);
  assert.match(screen, /haloOn = t > 0 && clouds\.some/);
  assert.match(screen, /skyPlan\(\)\.islands\.find\(i => i\.id === 'starstep'\)/);
  for (const k of ['above', 'halo', 'twinkle', 'roads']) assert.match(screen, new RegExp(`once\\('${k}'`));
  let g = 0; for (let d = 0; d < 1000; d++) if (W.wsGreen(4242, d)) g++;
  assert.ok(g > 150 && g < 250, 'about 1 in 5 sunsets: ' + g);
});

test('done when 6: the owner\'s numbers in the Sky and time card, the game and the owner tab alike', () => {
  for (const k of ['sky_dusky_share', 'sky_none_share', 'sky_two_share', 'sky_ot_circlet', 'sky_ot_pale', 'sky_ot_banded', 'sky_ot_harmony', 'sky_ot_twostep', 'sky_ot_size', 'sky_land_tint', 'sky_green_flash']) {
    assert.match(game, new RegExp(`\\['${k}', 'skytime'`), k); assert.match(admin, new RegExp(`\\['${k}', 'skytime'`), k);
  }
  assert.match(admin, /This changes the sky of existing worlds\./);
  assert.match(game, /setNightSkySettings\(v\); setWorldSkySettings\(v\);/);
  assert.match(game, /langTable\('worldSky', WS_TEXT\);/);
});
