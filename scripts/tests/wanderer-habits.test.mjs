// Wanderers learn from how everyone plays (SPEC-142, EPIC-19): anonymous weekly counts of records already kept, only from
// groups of 50 or more different games, turned into how much wanderers like each activity. The rules block is cut out of
// the game file and run here; the database step and the owner card are checked by their text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'block ' + a); return game.slice(i, j); };
const rules = cut('// ---- Wanderers: the rules (SPEC-140, EPIC-19) ----', '// ---- end of wanderers rules ----');
const learn = cut('// ---- Wanderers learn from how everyone plays (SPEC-142, EPIC-19) ----', '// ---- end of wanderers learn ----');
const inGame = cut('// ---- Weekly habits in the game (SPEC-142, EPIC-19) ----', '// ---- end of weekly habits in the game ----');
const hash3 = cut('function hash3(x, y, z, s) {', 'function noise3');
const W = vm.runInContext(hash3 + rules + ';({ WAN_LIST, wanActOf, wanHabitsFrom, wanWindow })', vm.createContext({ Math, Number, Object, Array, JSON }));
const mig = read('docs/migrations/0074_wanderer_habits.sql');
const S = { share: 100, min: 2, max: 32, mix: {}, off: {}, kindOff: {}, seed: 4242, learnMix: 0.7, habit: null, longDive: null };
const week = (shares, extra = {}) => Object.entries({ ...shares, ...extra }).map(([h, value]) => ({ week: '2026-11-30', habit: h, value }));
const dives = (S2, kind = 'explorer') => { let n = 0, all = 0; for (const w of W.WAN_LIST.filter(x => x.kind === kind || kind === '*')) for (let k = 0; k < 400; k += 2) { all++; if (W.wanActOf(w, k, S2) === 'dive') n++; } return n / all; };

test('a week where dungeon records double makes wanderers dive about twice as often', () => {
  const base = W.wanHabitsFrom(week({ share_dive: 10 / 100, share_quest: 30 / 100, share_chop: 30 / 100, share_sky: 30 / 100 }));
  const twice = W.wanHabitsFrom(week({ share_dive: 20 / 110, share_quest: 30 / 110, share_chop: 30 / 110, share_sky: 30 / 110 }));
  const a = dives({ ...S, learnMix: 1, habit: base.habit }, '*'), b = dives({ ...S, learnMix: 1, habit: twice.habit }, '*');
  assert.ok(a > 0.01, 'some dives');
  assert.ok(b / a > 1.6 && b / a < 2.4, 'about twice: ' + (b / a).toFixed(2));
  const c = dives({ ...S, learnMix: 0.7, habit: twice.habit }, '*'), d = dives({ ...S, learnMix: 0.7, habit: base.habit }, '*');
  assert.ok(c > d, 'at 70 percent they still dive more');
});

test('Use built-in mix and no habits give the built-in mix; a missing habit keeps the week before', () => {
  assert.equal(W.wanHabitsFrom([]), null);
  assert.equal(dives({ ...S, habit: null }), dives({ ...S, learnMix: 0, habit: W.wanHabitsFrom(week({ share_dive: 0.9, share_chop: 0.1 })).habit }));
  const two = [...week({ share_dive: 0.5, busy_start: 14 }).map(r => ({ ...r, week: '2026-11-23' })), ...week({ share_chop: 0.4, share_dive: 0.2 })];
  const H = W.wanHabitsFrom(two);
  assert.equal(H.week, '2026-11-30');
  assert.equal(H.busy, 14, 'busiest hours kept from the week before');
  assert.ok(Math.abs(H.habit.dive - 0.2 * 2) < 1e-9, 'the newer week wins');
  assert.equal(H.habit.fish, undefined, 'no fishing count: the built-in mix');
  assert.match(game, /const H = WAN\.builtin \? null : wanHabitsFrom\(wanHabitRows\)/, 'the owner switch Use built-in mix');
});

test('the busiest hours set the playing window, and dives last as long as players’ runs', () => {
  const H = W.wanHabitsFrom(week({ busy_start: 18, run_min_dive: 18 }));
  assert.equal(H.busy, 18);
  assert.equal(W.wanWindow({ hour: 19, min: 0, sec: 0, ymd: 20261211 }, { start: H.busy, hours: 8, restDay: 0 }).on, true);
  assert.equal(W.wanWindow({ hour: 15, min: 0, sec: 0, ymd: 20261211 }, { start: H.busy, hours: 8, restDay: 0 }).on, false);
  assert.ok(Math.abs(H.longDive - 0.9) < 1e-9);
  assert.equal(W.wanHabitsFrom(week({ busy_start: 30 })).busy, null, 'a wrong hour is not used');
  assert.match(game, /const wanStartHour = \(\) => WAN\.follow && Number\.isFinite\(WAN\.busy\) \? WAN\.busy : WAN\.start;/);
});

test('every device uses the same week: it changes at Monday 06:00 Toronto on the shared clock, one cached read', () => {
  assert.match(inGame, /wanHabitWeek\(sharedNow\(\)\)/);
  assert.match(inGame, /wanTor\(ms - 6 \* 3600e3\)/);
  assert.match(inGame, /localStorage\.setItem\(WAN_HABIT_KEY/);
  assert.match(inGame, /if \(!force && c && c\.for === want\) return/, 'no read while the week is the same');
  assert.equal((inGame.match(/fetch\(/g) || []).length, 1, 'one call');
  assert.match(inGame, /used=eq\.true&week=lte\./);
  assert.ok(!/logEvent|dunLog|channel|\.send\(/.test(inGame + learn), 'nothing is sent or recorded');
});

test('the weekly count: only groups of 50 or more games, only records already kept, no game, child or world column', () => {
  const table = mig.slice(mig.indexOf('create table'), mig.indexOf(');', mig.indexOf('create table')));
  assert.ok(!/player|world|game_id|child|place|name|look|build/.test(table.replace(/games int/, '')), 'no column names a game, child or world');
  assert.match(mig, /where games >= mn/);
  assert.match(mig, /key = 'wan_learn_min'\), 50\)/);
  const kinds = [...mig.matchAll(/kind (?:=|in) \(?'([a-z_]+)'(?:, '([a-z_]+)')*/g)].length;
  assert.ok(kinds > 3);
  const events = read('docs/EVENTS.md');
  for (const k of new Set([...mig.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).filter(k => /^(dungeon_entered|mission_taken|castle_chore|tree_chopped|raft_built|tour_boarded|island_visited|catapult|quest_started|run_ended|dungeon_setting_picked)$/.test(k))))
    assert.ok(events.includes('| `' + k + '`'), k + ' is a record already kept');
  assert.match(mig, /cron\.schedule\('wanderer-habits-weekly', '5 7,8 \* \* 1'/);
  assert.match(mig, /revoke all on function public\.wanderer_habits_count\(date\) from public, anon, authenticated/);
  assert.ok(!/http_post|anthropic|functions\/v1/i.test(mig), 'nothing leaves the database, no AI');
  assert.match(read('docs/migrations/README.md'), /0074_wanderer_habits\.sql/);
});

test('owner card: the four numbers in the game and the website, both weeks shown, privacy line', () => {
  const site = read('www/parents.mjs');
  for (const [k, d] of [['wan_learn', 1], ['wan_learn_min', 50], ['wan_learn_mix', 70], ['wan_learn_builtin', 0]]) {
    assert.ok(game.includes(`['${k}', 'wanderers', ${d},`), k + ' in the game');
    assert.ok(site.includes(`['${k}', 'wanderers', ${d},`), k + ' on the website');
  }
  assert.match(site, /'This week' : 'Last week'|i \? 'Last week' : 'This week'/);
  assert.match(site, /from\('wanderer_habits'\)/);
  assert.match(read('www/privacy.html'), /Wanderers use anonymous weekly counts of all players' gameplay records; never one child's\./);
});
