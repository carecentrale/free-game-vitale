// Play time (0.6.262, SPEC-092): the rules are cut out of the game file by their marks and run here; the rest is checked
// in the game's, the website's and the migration's text. The browser test "SPEC-092" plays it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b); assert.ok(i > 0 && j > i, 'marks ' + a); return s.slice(i, j + b.length); };
const RULES = cut(game, '// ---- Play time: the rules (0.6.262, SPEC-092) ----', '// ---- end of play time rules ----');
const INGAME = cut(game, '// ---- Play time in the game (0.6.262, SPEC-092) ----', '// ---- end of play time in the game ----');
const R = new Function(RULES + '\nreturn { playCfg, playOn, playDaysOf, playMinsSet, playModeSet, playNow, playWhen, playLeft, playUsed, playAddedNow, playWarnDue, playMinsLessSafe, playClock, playMinWords, PLAY_ADDS };')();
const at = (dow, h, m = 0) => ({ day: 'd', dow, mod: h * 60 + m });

test('off to start: no settings means no limit and no bedtime (Nick: no default)', () => {
  const P = R.playCfg(null);
  assert.deepEqual(P, { mode: 'same', mins: [0, 0, 0, 0, 0, 0, 0], bed: 0, scope: 'all' });
  assert.equal(R.playOn(P), false);
  assert.deepEqual(R.playLeft(P, at(3, 23), 500, 0), { left: Infinity, why: null });
  assert.deepEqual(R.playCfg({ play_mins: [7, 0, 0, 0, 0, 0, 0], play_bedtime: 1000, play_scope: 'x', play_mode: 'x' }).mins, [0, 0, 0, 0, 0, 0, 0], 'bad values are no limit');
});

test('any minutes in 5-minute steps, every day, weekdays and weekends, or each day', () => {
  const z = [0, 0, 0, 0, 0, 0, 0];
  assert.deepEqual(R.playMinsSet(z, 'same', null, 45), [45, 45, 45, 45, 45, 45, 45]);
  assert.deepEqual(R.playMinsSet(z, 'weekend', 'wd', 30), [0, 30, 30, 30, 30, 30, 0]);
  assert.deepEqual(R.playMinsSet(z, 'weekend', 'we', 90), [90, 0, 0, 0, 0, 0, 90]);
  assert.deepEqual(R.playMinsSet(z, 'days', '3', 62), [0, 0, 0, 60, 0, 0, 0], 'rounded to 5 minutes');
  assert.equal(R.playMinsSet(z, 'same', null, 5000)[0], 720);
  assert.deepEqual(R.playModeSet([90, 30, 30, 30, 30, 30, 120], 'same'), Array(7).fill(30));
  assert.deepEqual(R.playModeSet([0, 30, 40, 30, 30, 30, 120], 'weekend'), [120, 30, 30, 30, 30, 30, 120]);
});

test('time left: the day limit plus minutes added, and bedtime until 6 in the morning', () => {
  const P = R.playCfg({ play_mins: [0, 60, 60, 60, 60, 60, 0], play_bedtime: 1200 });
  assert.deepEqual(R.playLeft(P, at(1, 15), 50, 0), { left: 10, why: 'limit' });
  assert.deepEqual(R.playLeft(P, at(1, 15), 70, 1), { left: 5, why: 'limit' }, '15 minutes added');
  assert.deepEqual(R.playLeft(P, at(0, 19, 50), 500, 0), { left: 10, why: 'bedtime' }, 'Sunday: no limit, but bedtime');
  assert.ok(R.playLeft(P, at(0, 21), 0, 0).left <= 0, 'after bedtime');
  assert.ok(R.playLeft(P, at(0, 3), 0, 0).left <= 0, 'still bedtime at 3 am');
  assert.ok(R.playLeft(P, at(0, 7), 0, 0).left > 0, 'morning');
  assert.equal(R.PLAY_ADDS, 4);
});

test('heads-ups at 5 minutes and 1 minute, once each', () => {
  assert.equal(R.playWarnDue(4.5, []), 5);
  assert.equal(R.playWarnDue(4.5, [5]), null);
  assert.equal(R.playWarnDue(0.8, [5]), 1);
  assert.equal(R.playWarnDue(0.8, []), 1, 'only the last one when both are due');
  assert.equal(R.playWarnDue(20, []), null);
});

test('all devices adds the server total; each device counts itself', () => {
  const rec = { day: 'd', secs: 600, sent: 300, added: 0 }, srv = { day: 'd', secs: 1800, added: 1 };
  assert.equal(R.playUsed(rec, srv, 'all'), 35);
  assert.equal(R.playUsed(rec, srv, 'each'), 10);
  assert.equal(R.playUsed(rec, { ...srv, day: 'x' }, 'all'), 10, 'yesterday\'s total is not used');
  assert.equal(R.playAddedNow(rec, srv, 'all'), 1);
});

test('the device clock is used unless it is more than two hours from the trusted clock', () => {
  assert.equal(R.playNow(1000, null), 1000);
  assert.equal(R.playNow(1000 + 3600e3, 1000), 1000 + 3600e3);
  assert.equal(R.playNow(1000 + 3 * 3600e3, 1000), 1000);
});

test('less safe: more minutes on any day, and No limit is the most', () => {
  assert.equal(R.playMinsLessSafe([60, 60, 60, 60, 60, 60, 60], [60, 60, 90, 60, 60, 60, 60]), true);
  assert.equal(R.playMinsLessSafe([60, 60, 60, 60, 60, 60, 60], [60, 0, 60, 60, 60, 60, 60]), true);
  assert.equal(R.playMinsLessSafe([60, 60, 60, 60, 60, 60, 60], [30, 30, 30, 30, 30, 30, 30]), false);
  assert.equal(R.playMinsLessSafe([0, 0, 0, 0, 0, 0, 0], [30, 30, 30, 30, 30, 30, 30]), false);
  assert.equal(R.playClock(1200), '8:00 pm');
  assert.equal(R.playMinWords(90), '1 h 30 min');
});

test('in the game: the grown-up PIN adds time, records are game words, no text box', () => {
  assert.match(INGAME, /grownupCheck\('playtime'\)/);
  assert.doesNotMatch(INGAME, /<input|<textarea|contenteditable/);
  for (const k of ['play_time_up', 'play_time_added']) assert.match(INGAME, new RegExp("'" + k + "'"));
  assert.match(game, /logEvent\('play_time_set'/);
  assert.match(INGAME, /tradeRpc\('play_time_add'/);
  assert.match(game, /play_time_forget/, 'Delete my data forgets play time');
  assert.match(INGAME, /dunExit\('sealed'\)/, 'a dungeon keeps the bag');
});

test('the database: counts only, 90 days, stored only while a linked grown-up turned it on', () => {
  const sql = read('docs/migrations/0058_play_time.sql');
  assert.match(sql, /create table if not exists public\.play_days/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /90/);
  assert.match(sql, /play_on\(/);
  assert.match(sql, /signin_less_safe/);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /\b(name|email|device_model|ip)\s+text/i);
  const portal = JSON.parse(read('www/data/portal.json'));
  const rows = JSON.stringify(portal);
  for (const k of ['play_mins', 'play_bedtime', 'play_scope']) assert.ok(rows.includes('"' + k + '"'), k);
  assert.match(read('www/parents.mjs'), /play_days_parent/);
  assert.match(read('www/privacy.html'), /Play time \(since 0\.6\.262\)/);
});
