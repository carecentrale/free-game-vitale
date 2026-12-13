// Day and night (SPEC-156, EPIC-20): one 20-minute day on the shared clock for the sky and the castles, real dark nights,
// Night brightness and Simple sky on the device, and the grown-up's Daytime only switch. The rules block is copied out of
// the game file and run here with the world code, as in castle-staff.test.mjs.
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
const rules = cut('// ---- Day and night: the rules (SPEC-156, EPIC-20) ----', '// ---- end of day and night rules ----');
const screen = cut('// ---- Day and night in the world (SPEC-156, EPIC-20) ----', '// ---- end of day and night in the world ----');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + ';({ DN, STAFF, staffDayAt, dnAt, dnSunVec, dnNightOf, dnSimpleStart, dnDayOnly, setDayNightSettings, setStaffSettings })', ctx);
const MIN = 60e3, DAY = 20 * MIN, t0 = Date.UTC(2026, 11, 12) - (Date.UTC(2026, 11, 12) % DAY);
const plain = v => JSON.parse(JSON.stringify(v));

test('done when 1: one day lasts 20 minutes: 9 of full day (about 10 with the bright half of the twilights), 8.5 of night and two short twilights; the same clock on every device', () => {
  W.setDayNightSettings({});
  assert.equal(W.STAFF.dayLen, 20); assert.deepEqual(plain(W.STAFF.parts), [1, 3.5, 2, 3.5, 1.5, 8.5]);
  let full = 0, night = 0, twi = 0;
  for (let s = 0; s < 20 * 60; s++) { const S = W.dnAt(t0 + s * 1000); if (S.L === 1) full++; else if (S.L === 0) night++; else twi++; }
  assert.ok(Math.abs(full - 540) <= 2, 'full day ' + full); assert.ok(Math.abs(night - 510) <= 2, 'night ' + night); assert.ok(Math.abs(twi - 150) <= 2, 'twilights ' + twi);
  assert.deepEqual(plain(W.dnAt(t0 + 7 * MIN + 3)), plain(W.dnAt(t0 + DAY + 7 * MIN + 3)) && plain({ ...W.dnAt(t0 + DAY + 7 * MIN + 3), num: W.dnAt(t0 + 7 * MIN + 3).num }), 'the next day repeats');
  assert.match(screen, /const ms = dnTestMs !== null \? dnTestMs : sharedNow\(\);/, 'the shared clock (the leading device\'s), as the castle day');
});

test('done when 2: the castle parts follow sky_parts; the sun rises in the east, is highest in the south at the Long Table and touches the horizon as the Lantern Feast starts', () => {
  W.setDayNightSettings({});
  assert.deepEqual([0, 1, 4.5, 6.5, 10, 11.5].map(m => W.staffDayAt(t0 + m * MIN + 1000).part), [0, 1, 2, 3, 4, 5]);
  const rise = W.dnAt(t0 + 1), noon = W.dnAt(t0 + 5.5 * MIN), feast = W.dnAt(t0 + 10 * MIN + 1), set = W.dnAt(t0 + 11.5 * MIN - 1), mid = W.dnAt(t0 + 16 * MIN);
  const [ex, , ez] = W.dnSunVec(rise.theta), [nx, ny, nz] = W.dnSunVec(noon.theta), [wx] = W.dnSunVec(set.theta);
  assert.ok(ex > 0.99 && Math.abs(ez) < 0.01, 'rises in the east'); assert.ok(wx < -0.99, 'sets in the west');
  assert.ok(ny > 0.8 && nz > 0.5 && Math.abs(nx) < 0.05, 'highest in the south at the Long Table');
  assert.ok(feast.height > 0 && feast.height < 0.1, 'just touching the horizon as the Lantern Feast starts: ' + feast.height);
  assert.ok(mid.height < -0.5, 'below the land at night');
  W.setDayNightSettings({ sky_day_len: 40 });
  const t40 = t0 - (t0 % (40 * MIN));
  assert.equal(W.staffDayAt(t40 + 8 * MIN).part, 1, 'a 40-minute day: still Busy Morning at 8 minutes');
  assert.equal(W.staffDayAt(t40 + 25 * MIN).part, 5, 'and night at 25 minutes');
  W.setDayNightSettings({});
  assert.ok(!/\['staff_day_len'|\['staff_part_\d'/.test(admin), 'staff_day_len and staff_part_1 to 6 are gone from the owner tab');
  assert.ok(!/\['staff_day_len'|\['staff_part_\d'/.test(game));
  assert.match(game, /setStaffSettings\(v\); setDayNightSettings\(v\);/, 'the day is set after the staff card, so the castle day is the sky\'s');
});

test('done when 3 and 5: night light is sky_night_light of the day light; Moody, Normal and Bright on this device only; the change is smooth', () => {
  W.setDayNightSettings({});
  const S = W.dnAt(t0 + 16 * MIN);
  assert.equal(S.L, 0); assert.equal(S.mul, 0.36);   // 0.6.348: a little brighter (Nick)
  assert.equal(+W.dnNightOf('moody').toFixed(3), 0.24); assert.equal(W.dnNightOf('normal'), 0.36); assert.equal(+W.dnNightOf('bright').toFixed(3), 0.6);
  assert.equal(W.dnAt(t0 + 16 * MIN, W.dnNightOf('bright')).mul.toFixed(2), '0.60');
  let last = W.dnAt(t0).mul;
  for (let s = 1; s < 20 * 60; s++) { const m = W.dnAt(t0 + s * 1000).mul; assert.ok(Math.abs(m - last) < 0.02, 'no jump at ' + s + ' s'); last = m; }
  assert.match(screen, /kidsgame\.nightBright/); assert.ok(!/nightBright[^\n]*(logEvent|portalPush|sb\.)/.test(screen), 'never sent');
  W.setDayNightSettings({ sky_night_light: 0.4 });
  assert.equal(W.dnAt(t0 + 16 * MIN).mul, 0.4); W.setDayNightSettings({});
  assert.match(game, /dnLight\(\);   \/\/ SPEC-156/, 'applied after the cave light');
});

test('done when 3 and 4: moon flowers and jars glow at full strength from the Lantern Feast to the end of the Waking Bell; a cave at night is no brighter than by day', () => {
  W.setDayNightSettings({});
  assert.equal(W.dnAt(t0 + 15 * MIN).glowN, 1); assert.equal(W.dnAt(t0 + 5 * MIN).glowN, 0);
  assert.equal(W.dnAt(t0 + 10 * MIN + 20e3).glowN, 1); assert.ok(W.dnAt(t0 + 10 * MIN + 5e3).glowN < 1, 'eased in');
  assert.match(game, /GLOW\.day \+ \(1 - GLOW\.day\) \* dnGlowN/);
  assert.match(screen, /const k = Math\.min\(1 - 0\.5 \* caveDim, S\.mul\)/, 'the lower of the cave light and the sky light');
  const k = (cave, mul) => Math.min(1 - 0.5 * cave, mul);
  assert.ok(k(1, 0.27) <= k(1, 1), 'cave at night no brighter than by day');
});

test('done when 6: Daytime only, off by default and free, shows this child the day; the owner\'s sky_on 0 does the same for everyone', () => {
  W.setDayNightSettings({});
  assert.equal(W.dnDayOnly(null), false); assert.equal(W.dnDayOnly({ daytime_only: 'off' }), false); assert.equal(W.dnDayOnly({ daytime_only: 'on' }), true);
  W.setDayNightSettings({ sky_on: 0 }); assert.equal(W.dnDayOnly(null), true); W.setDayNightSettings({});
  assert.match(screen, /if \(dnDayOnly\(cfg\)\) Object\.assign\(S, \{ L: 1, dusk: 0, mul: 1, glowN: 0, dayOnly: true \}\);/);
  const portal = JSON.parse(read('www/data/portal.json')), r = portal.rows.find(x => x.id === 'daytime_only');
  assert.equal(r.group, 'time'); assert.equal(r.line, "Your child always plays in daylight. Night skies, stars and moons won't show.");
  assert.match(admin, /daytime_only: S => psSel\('daytime_only', \[\['off', 'Off'\], \['on', 'On'\]\], S\.daytime_only \|\| 'off'/);
  assert.match(game, /daytime_only: \['daytime_only', \[\['off', 'Off'\], \['on', 'On'\]\]\]/); assert.match(game, /daytime_only: 'off' \}\);/);
  const mig = read('docs/migrations/0079_daytime_only.sql');
  assert.match(mig, /add column if not exists daytime_only text check \(daytime_only in \('on', 'off'\)\)/);
  assert.match(mig, /'wanderers', 'companions', 'daytime_only'\] loop/, 'in the settings history (Undo)');
  assert.ok(fs.existsSync(path.join(root, 'docs/migrations/0079_daytime_only_rollback.sql')));
  assert.ok(!/daytime_only/.test(read('docs/functions/purchase-engine/logic.mjs')), 'never a paid feature');
});

test('done when 7: Simple sky starts on with 4 GB of memory or less, turning it off warns, and a slow full sky turns it on once', () => {
  W.setDayNightSettings({});
  assert.equal(W.dnSimpleStart(4), true); assert.equal(W.dnSimpleStart(2), true); assert.equal(W.dnSimpleStart(8), false); assert.equal(W.dnSimpleStart(NaN), false);
  W.setDayNightSettings({ sky_simple_mem_gb: 2 }); assert.equal(W.dnSimpleStart(4), false); W.setDayNightSettings({});
  assert.match(screen, /navigator\.deviceMemory/);
  assert.match(screen, /else if \(v === 'off'\) \{ if \(dnLowMem\(\)\) dnWarnOpen = true; else dnSetSimple\(false\); \}/);
  assert.match(screen, /warn: 'Full sky can make older phones slow or warm\. Turn it on again any time\.'/);
  assert.match(screen, /perfStats\.fps < 24\) dnSlowT \+= dt; else dnSlowT = 0;\n  if \(dnSlowT > 20\)/);
  assert.equal(W.DN.starsSimple, 300); assert.equal(W.DN.stars, 1500);
});

test('done when 8: the Sky and time card in the game and the owner tab, the same rows and ranges', () => {
  const keys = ['sky_on', 'sky_day_len', 'sky_part_1', 'sky_part_2', 'sky_part_3', 'sky_part_4', 'sky_part_5', 'sky_part_6', 'sky_night_light', 'sky_night_tint', 'sky_twilight_glow', 'sky_stars', 'sky_stars_simple', 'sky_simple_mem_gb'];
  for (const k of keys) { assert.match(game, new RegExp(`\\['${k}', 'skytime'`), k); assert.match(admin, new RegExp(`\\['${k}', 'skytime'`), k); assert.ok(rules.includes(`'${k}'`) || rules.includes("'sky_part_' + i"), k + ' is read'); }
  assert.match(admin, /\['skytime', 'Sky and time', \['bead_night'\]\]/); assert.match(admin, /skytime: 'tuning'/);   // SPEC-157: the chart marks Bead Night gems
});

test('done when 9: the dawn, dusk and first-night lines, once at their moments, never about bedtime', () => {
  assert.match(screen, /dawn: 'The land turns to the sun\. Good morning, Drenerics!'/);
  assert.match(screen, /dusk: 'The sun takes the long way home, and paints the sky gold\.'/);
  assert.match(screen, /first: 'Your first night! The day is resting\. Look up and say hello\.'/);
  assert.ok(!/bed|sleep|go to/i.test(screen.slice(screen.indexOf('const DN_TEXT'), screen.indexOf('var dnDayTop'))), 'no line tells a child to go to bed');
  assert.match(screen, /if \(m\.day !== day\) \{ m\.day = day; m\.dawn = m\.dusk = false; \}/);
  assert.match(game, /langTable\('dayNight', DN_TEXT\);/);
});

test('rules kept: no shadows up in the world, no new records, no monsters changed, nothing sent', () => {
  assert.ok(!/castShadow|logEvent|logOnce|sb\.|channel\.send|shareBlock/.test(rules + screen));
  assert.ok(!/castShadow\s*=\s*true/.test(screen));
});

test('done when 11: the guide, the help centre and the release notes show day and night', () => {
  const guide = read('www/how-to-play.html'), help = JSON.parse(read('www/data/help.json'));
  assert.match(guide, /<h3 id="daynight">Day and night<\/h3>/); assert.match(guide, /Daytime only/);
  assert.ok(help.articles.some(a => a.id === 'daytime-only' && !a.hidden));
  assert.match(game, /Day and night are here!/);
});
