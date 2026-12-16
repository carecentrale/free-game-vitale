// Castle detail and life (0.6.254, SPEC-107): workplaces, animals, smoke, food at meals, sounds, the staff a finished
// restoration brings, and Light detail. The rules are copied out of the game file and run here, as in castle-staff.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'www', 'parents.mjs'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const rules = cut('// ---- Castle detail: the rules (0.6.254, SPEC-107) ----', '// ---- end of castle detail rules ----');
const world = cut('// ---- Castle detail in the world (0.6.254, SPEC-107) ----', '// ---- end of castle detail in the world ----');
const api = `;({ CENTER, initWorld, castlesIn, castleStaff, staffAt, staffDayAt, staffPlaces, staffCellOpen, staffChoresToday, castleWorkplaces, castleAnimals, animalAt,
  cdBusy, cdSmokeOn, cdFoodOn, castleSounds, cdGain, cdAutoStep, CDETAIL, setCastleDetailSettings, setDayNightSettings, CD_WORKPLACES, RESTORE_STAFF, STAFF_JOBS, STAFF_ACTS,
  setDone: f => { staffRestoreOf = f; } })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
W.setDayNightSettings({ sky_day_len: 24, sky_part_1: 2, sky_part_2: 6, sky_part_3: 4, sky_part_4: 6, sky_part_5: 3, sky_part_6: 3 });   // SPEC-156: the old 24-minute layout as the fixture
const plain = v => JSON.parse(JSON.stringify(v));
const MIN = 60e3;
const kinds = {};
for (const s of [1234, 4242, 77]) {
  W.initWorld(s, undefined, undefined, undefined, 1);   // land kind 1: the fixture castles were picked on it (0.6.358)
  for (const c of W.castlesIn(W.CENTER - 3000, W.CENTER - 3000, W.CENTER + 3000, W.CENTER + 3000)) if (!kinds[c.kind]) kinds[c.kind] = { seed: s, c };
}
const castleOf = kind => { const k = kinds[kind]; W.initWorld(k.seed, undefined, undefined, undefined, 1); return W.castlesIn(k.c.sx, k.c.sz, k.c.sx, k.c.sz).find(c => c.kind === kind); };
// the castle day of 24 minutes: dawn 0-2, morning 2-8, meal 8-12, afternoon 12-18, feast 18-21, night 21-24
const AT = { dawn: 1 * MIN, morning: 5 * MIN, meal: 10.5 * MIN, afternoon: 15 * MIN, feast: 19.5 * MIN, night: 22.5 * MIN };

test('every castle and great castle has the kitchen, oven, smithy, stable, training yard, library, laundry, perch and kennel; a tower house none', () => {
  for (const kind of ['castle', 'great']) {
    const c = castleOf(kind), ws = W.castleWorkplaces(c);
    assert.deepEqual(plain(ws.map(w => w.id)), ['kitchen', 'oven', 'smithy', 'stable', 'training', 'library', 'laundry', 'perch', 'kennel'], kind);
    for (const w of ws) {
      assert.equal(Math.abs(w.dir[0]) + Math.abs(w.dir[1]), 1, w.id + ' faces one way');
      if (w.id === 'kitchen') continue;
      assert.ok(W.staffCellOpen(c, Math.floor(w.wa), Math.floor(w.wb), 0), kind + ' ' + w.id + ' furniture on open floor');
      assert.ok(!(w.wb < c.keep.b0 && Math.abs(w.wa - c.A / 2) <= 4.5), w.id + ' clear of the way from the gate to the keep');
    }
    const P = W.staffPlaces(c);
    for (const W2 of W.CD_WORKPLACES) assert.ok(plain(P[W2.at][0].fdir), W2.id + ': whoever works there faces the furniture');
  }
  assert.equal(W.castleWorkplaces(castleOf('tower')).length, 0);
  assert.match(world, /if \(!spotFree\(x, y, z\)\) continue;   \/\/ a player built there/, 'nothing drawn where a player has built');
  assert.match(game, /if \(STAFF\.on\) cdFurniture\(c, bin\);/, 'drawn for every castle near, old worlds too (not only the new style)');
});

test('the forge glows only while the blacksmith hammers; smoke from Dawn to the Evening feast, none at night; food only at meals', () => {
  const c = castleOf('great');
  assert.equal(W.cdBusy(c, 'smithy', AT.morning, null), true);
  assert.equal(W.cdBusy(c, 'smithy', AT.afternoon + 20e3, null), true);
  for (const t of [AT.meal, AT.feast, AT.night]) assert.equal(W.cdBusy(c, 'smithy', t, null), false, 'not while everyone eats or sleeps');
  assert.equal(W.cdBusy(c, 'oven', AT.morning, null), true);
  for (const k of ['dawn', 'morning', 'meal', 'afternoon', 'feast']) assert.equal(W.cdSmokeOn(AT[k]), true, k);
  assert.equal(W.cdSmokeOn(AT.night), false);
  assert.deepEqual(Object.keys(AT).filter(k => W.cdFoodOn(AT[k])), ['meal', 'feast']);
  W.setCastleDetailSettings({ cd_smoke: 0 }); assert.equal(W.cdSmokeOn(AT.morning), false, 'the owner can turn smoke off'); W.setCastleDetailSettings({});
  assert.match(world, /fxAdd\(\{ kind: 'smoke'/); assert.match(world, /fxAdd\(\{ kind: 'spark'/);
  assert.ok(!/fxList\.push/.test(world), 'smoke and sparks go through fxAdd, so Calm motion turns them off');
});

test('animals: 4 hens (8 in a great castle), a cat, 2 dogs, 2 horses (4), a hawk that circles only in the Afternoon; the same on every device', () => {
  const count = (c, k) => W.castleAnimals(c).filter(a => a.kind === k).length;
  for (const [kind, hens, horses] of [['castle', 4, 2], ['great', 8, 4]]) {
    const c = castleOf(kind);
    assert.equal(count(c, 'hen'), hens); assert.equal(count(c, 'horse'), horses); assert.equal(count(c, 'cat'), 1); assert.equal(count(c, 'dog'), 2); assert.equal(count(c, 'hawk'), 1);
  }
  const c = castleOf('great'), list = W.castleAnimals(c);
  for (const an of list) for (let t = 0; t < 24 * MIN; t += 41e3) assert.deepEqual(plain(W.animalAt(c, an, t)), plain(W.animalAt(c, an, t)));
  const hawk = list.find(a => a.kind === 'hawk');
  for (const k of Object.keys(AT)) assert.equal(!!W.animalAt(c, hawk, AT[k]).fly, k === 'afternoon', 'the hawk flies in the ' + k + '?');
  for (const hen of list.filter(a => a.kind === 'hen')) {
    let prev = null;
    for (let t = 2 * MIN; t < 8 * MIN; t += 1000) {
      const p = W.animalAt(c, hen, t);
      assert.ok(W.staffCellOpen(c, Math.floor(p.a), Math.floor(p.b), 0), 'a hen stays on open floor');
      if (prev) assert.ok(Math.hypot(p.a - prev.a, p.b - prev.b) < 1.3, 'hens walk, never jump');
      prev = p;
    }
  }
  W.setCastleDetailSettings({ cd_chickens_great: 3, cd_horses_great: 1 });
  assert.equal(count(c, 'hen'), 3); assert.equal(count(c, 'horse'), 1);
  W.setCastleDetailSettings({});
  assert.match(world, /A\.g\.visible = !\(light && far > 20\) && far < 90;/, 'Light: no animals beyond 20 blocks');
  assert.ok(!/hits\(|solidBox|defeatEnemy|hurt/.test(world), 'animals are scenery: never solid, never hurt and cannot be hurt');
});

test('sounds: heard within the owner\'s 20 blocks and not beyond; the lute only at the Evening feast; anvil only while the smith works; Sound off silences them', () => {
  assert.ok(W.cdGain(0) === 1 && W.cdGain(10) > 0 && W.cdGain(19.9) > 0);
  assert.equal(W.cdGain(20), 0); assert.equal(W.cdGain(35), 0);
  const c = castleOf('castle'), kinds = t => W.castleSounds(c, t, null).map(s => s.kind);
  for (const k of Object.keys(AT)) assert.equal(kinds(AT[k]).includes('lute'), k === 'feast', 'lute at ' + k);
  assert.ok(kinds(AT.morning).includes('anvil')); assert.ok(!kinds(AT.meal).includes('anvil'));
  assert.ok(kinds(AT.meal).includes('murmur'));
  assert.equal(kinds(AT.night).length, 0, 'quiet at night');
  assert.match(world, /if \(!\(gain > 0\) \|\| !audioStarted \|\| audioQuit \|\| document\.hidden \|\| !vol\.sfx\) return;/, 'Sounds off: nothing plays');
  assert.ok(!/new Audio\(|\.mp3|speechSynthesis/.test(world), 'made by the device: no sound files, no words');
});

test('a finished restoration project brings new people for everyone at that castle; all five bring a parade at the Evening feast', () => {
  const c = castleOf('castle'), base = W.castleStaff(c).length, chores = plain(W.staffChoresToday(c, '2026-12-10'));
  W.setDone(() => ['towers']);
  const st = W.castleStaff(c);
  assert.equal(st.length, base + 1); assert.equal(st[st.length - 1].job, 'lamplighter');
  const lamp = st[st.length - 1];
  assert.equal(W.staffAt(c, lamp, AT.feast + 60e3, null).act, 'tower_lamps', 'the lamplighter lights the tower lanterns at the evening feast');
  assert.deepEqual(plain(W.staffChoresToday(c, '2026-12-10')), chores, 'nobody else\'s place or chore changes');
  W.setDone(() => ['bridge', 'towers', 'hall', 'garden', 'banners']);
  const all = W.castleStaff(c);
  assert.equal(all.length, base + 7);
  assert.deepEqual(plain(all.slice(base).map(s => s.job)), ['bridgekeeper', 'lamplighter', 'stallholder', 'stallholder', 'gardener', 'bannerbearer', 'minstrel']);
  for (const s of all.slice(base)) { assert.equal(W.staffAt(c, s, AT.feast, null).act, 'parade'); assert.notEqual(W.staffAt(c, s, AT.morning, null).act, 'parade'); }
  W.setCastleDetailSettings({ cd_restore_staff: 0 }); assert.equal(W.castleStaff(c).length, base, 'the owner can turn it off'); W.setCastleDetailSettings({});
  W.setDone(() => []);
  for (const id of Object.keys(W.RESTORE_STAFF)) for (const j of W.RESTORE_STAFF[id]) { assert.ok(W.STAFF_JOBS[j], j); for (const a of W.STAFF_JOBS[j].acts) assert.ok(W.STAFF_ACTS[a], j + ' ' + a); }
  assert.match(world, /staffRestoreOf = c => \{ const cid = castleId\(c\);/, 'from the restoration records every device in a shared world reads');
  assert.match(world, /castleStaff\(c\)\.length !== L\.staff\.length\) \{ staffDrop\(L\); dropGroup\(L\.group\); lifeGroups\.delete\(c\);/, 'drawn again when someone new moves in');
});

test('Light detail: under 25 frames a second for 10 seconds near a castle turns Light on, leaving the castle turns it off; the Settings choice', () => {
  let st = { slow: 0, light: false };
  for (let i = 0; i < 4; i++) { st = W.cdAutoStep(st, 20, true); assert.equal(st.light, false, 'not after ' + (i + 1) * 2 + ' seconds'); }
  st = W.cdAutoStep(st, 20, true); assert.equal(st.light, true, 'after 10 seconds');
  st = W.cdAutoStep(st, 40, true); assert.equal(st.light, true, 'stays Light near the castle');
  st = W.cdAutoStep(st, 40, false); assert.equal(st.light, false, 'Full again once the hero leaves');
  st = W.cdAutoStep({ slow: 8, light: false }, 30, true); assert.equal(st.slow, 0, 'a fast sample starts the count again');
  assert.match(game, /cdFps\(perfStats\.fps\);/, 'one step per 2-second sample of the frame-rate check');
  assert.match(world, /const CD_PREF_KEY = 'kidsgame\.castleDetail', CD_PREFS = \['auto', 'full', 'light'\];/);
  assert.match(game, /data-cdetail="\$\{u\}"/, 'the three buttons in Settings');
  assert.match(world, /D\.food\.forEach\(\(g, i\) => \{ g\.visible = food && !\(light && i === 1\); \}\);/, 'Light: half the food on the tables');
  assert.match(world, /if \(!light && heroD < 60 && cdSmokeOn\(now\)\)/, 'Light: no smoke');
});

test('owner settings: every cd_ number in the game and the admin page (Castle staff card), read by setCastleDetailSettings; no economy number', () => {
  const keys = [...game.matchAll(/\['(cd_[a-z_]+)', 'staff'/g)].map(m => m[1]), akeys = [...admin.matchAll(/\['(cd_[a-z_]+)', 'staff'/g)].map(m => m[1]);
  assert.equal(keys.length, 11); assert.deepEqual(akeys, keys);
  for (const k of keys) assert.ok(rules.includes("'" + k + "'"), k);
  assert.ok(!/grantOnce|gemChange|logEvent\('castle_chore/.test(rules + world), 'no gems here');
});

test('nothing new is sent or saved; one record kind; no model files added; models of the workplaces are shapes made in code', () => {
  assert.ok(!/sendSync|channel\.send|presence|localStorage\.setItem\((?!CD_PREF_KEY)/.test(world), 'only the device setting is kept, nothing is sent');
  const kinds = [...world.matchAll(/log(?:Event|Once)\('([a-z_]+)'/g)].map(m => m[1]);
  assert.deepEqual([...new Set(kinds)], ['castle_detail']);
  assert.ok(!/loadModel|\.glb/.test(rules + world), 'no model files');
  assert.ok(!/THREE|Math\.random/.test(rules.replace(/\/\/.*$/gm, '')), 'the rules: no THREE, no chance');
});
