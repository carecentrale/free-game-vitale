// Companions (SPEC-141, EPIC-19): hearts, gifts, the Companion book, a companion beside the hero and companions in team
// dungeons. The rules block is cut out of the game file and run here; the rest is checked in the code.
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
const wan = cut('// ---- Wanderers: the rules (SPEC-140, EPIC-19) ----', '// ---- end of wanderers rules ----');
const rules = cut('// ---- Hearts and companions: the rules (SPEC-141, EPIC-19) ----', '// ---- end of hearts and companions rules ----');
const world = cut('// ---- Companions (SPEC-141, EPIC-19) ----', '// ---- end of companions ----');
const hash3 = cut('function hash3(x, y, z, s) {', 'function noise3');
const R = vm.runInContext(hash3 + wan + rules + ';({ WAN_LIST, WAN_GIFTS, wanGiftOk, wanFriendOf, wanHeartTry, wanBook, wanCanAsk, wanHelpShare, wanTeamRoom })', vm.createContext({ Math, Number, Object, Array, JSON }));
const S = { heartsDay: 2, bookMax: 12, recruit: 3, helpCap: 10 };

test('hearts: a wave once a day, at most 2 a day for each wanderer, 5 at most, never down', () => {
  const wf = {};
  assert.equal(R.wanHeartTry(wf, 1, 'wave', 100, S).ok, true);
  assert.equal(R.wanHeartTry(wf, 1, 'wave', 100, S).why, 'waved', 'one wave a day');
  assert.equal(R.wanHeartTry(wf, 1, 'help', 100, S).ok, true);
  const third = R.wanHeartTry(wf, 1, 'gift', 100, S);
  assert.equal(third.ok, false); assert.equal(third.why, 'day', 'a third heart the same day is not given');
  assert.equal(R.wanFriendOf(wf, 1).h, 2);
  assert.equal(R.wanHeartTry(wf, 2, 'gift', 100, S).ok, true, 'another wanderer has their own count');
  for (let d = 101; d < 110; d++) { R.wanHeartTry(wf, 1, 'wave', d, S); R.wanHeartTry(wf, 1, 'help', d, S); }
  assert.equal(R.wanFriendOf(wf, 1).h, 5);
  assert.equal(R.wanHeartTry(wf, 1, 'gift', 200, S).why, 'full');
  assert.equal(R.wanFriendOf(wf, 1).h, 5, 'hearts never go down');
  assert.equal(R.wanCanAsk(wf, 1, S), true); assert.equal(R.wanCanAsk(wf, 2, S), false, 'Ask to come along at 3 hearts');
});

test('gifts are gathered things the kind likes: never gems, power-ups, tickets or gear', () => {
  for (const [kind, list] of Object.entries(R.WAN_GIFTS)) {
    assert.ok(list.length, kind);
    for (const bad of ['gem', 'spring_berries', 'quick_feet', 'sky_ticket', 'umbrella', 'iron_sword', 'castle_stone', 'fireball']) assert.equal(R.wanGiftOk(kind, bad), false, kind + ' ' + bad);
  }
  assert.equal(R.wanGiftOk('woodcutter', 'wood_17'), true);
  assert.equal(R.wanGiftOk('woodcutter', 'stone'), false);
  assert.equal(Object.keys(R.WAN_GIFTS).length, 12);
  for (const id of new Set(Object.values(R.WAN_GIFTS).flat())) if (id !== 'wood') assert.match(game, new RegExp('\\n  ' + id + ': +\\{ name'), id + ' is a real item');
});

test('the Companion book: most hearts first, at most the owner number; the same people in every world', () => {
  const wf = { 3: { h: 1 }, 7: { h: 4 }, 9: { h: 2 }, 50: { h: 5 } };
  assert.deepEqual(R.wanBook(wf, S).map(o => o.w.n), [7, 9, 3], 'unknown numbers are left out');
  assert.equal(R.wanBook(wf, { ...S, bookMax: 2 }).length, 2);
});

test('a companion chops a share: every second chop, within the hourly cap', () => {
  const st = {};
  const got = [];
  for (let i = 0; i < 30; i++) got.push(R.wanHelpShare(st, 2, 5, S));
  assert.equal(got.filter(Boolean).length, 5, 'half the chops, until 10 things');
  assert.equal(got.reduce((a, b) => a + b, 0), 10);
  assert.ok(R.wanHelpShare(st, 2, 6, S) === 0 && R.wanHelpShare(st, 2, 6, S) === 2, 'a new hour, a new cap');
});

test('team dungeons: friends first, a team of 4 at most, 3 companions at most', () => {
  assert.equal(R.wanTeamRoom(1, 3), 3); assert.equal(R.wanTeamRoom(2, 3), 2); assert.equal(R.wanTeamRoom(4, 3), 0); assert.equal(R.wanTeamRoom(1, 1), 1);
  assert.match(game, /for \(const h of cmpCells\(\)\) out\.push\(h\);/, 'companions stand on plates like heroes');
  assert.match(game, /DG\.cmp && DG\.cmp\.length \? WAN\.teamPts : DUN_PTS\.team/, 'points at the solo rate with a companion');
  assert.match(game, /dunBoardOn\(\) && !\(DG\.cmp && DG\.cmp\.length\)\) dunBoardSend/, 'no leaderboard entry with a companion');
  assert.match(game, /dunLog\('team_run_ended', how \+ ' ' \+ R\.team \+ ' ' \+ \(R\.cmp \? R\.cmp\.length : 0\)\)/);
});

test('a companion never answers, buys, trades, opens or builds; preset lines and pictures only; nothing typed', () => {
  assert.doesNotMatch(world, /<input|<textarea|contenteditable|prompt\(/i);
  assert.doesNotMatch(world, /setBlock\(|shareBlock\(|dunAct\(|dunTapChest|tradeRpc\(|sb\.(from|rpc)\(|sendSync\(|channel\.send|gemChange\(|grantOnce\(/);
  const split = world.slice(world.indexOf('function cmpSplitShow'), world.indexOf('// The companion bar'));
  assert.doesNotMatch(split, /(?<!\.)fillText\(|\btxt\(|fillWords\(/, 'the half is a picture, never words');
  assert.match(world, /logEvent\('wanderer_heart', v\.w\.kind \+ ' ' \+ r\.h\)/);
  assert.match(world, /logEvent\('companion_joined', 'open'\)/); assert.match(world, /logEvent\('companion_joined', 'team ' \+ pick\.length\)/);
  assert.match(world, /const cmpOn = \(\) => WAN\.on && wanParentOn\(\) && !\(parentCfg && parentCfg\.companions === 'off'\);/, 'the grown-up switch');
  assert.match(game, /cp: cmpMeta\(\), fb: catBootsMeta/, 'presence carries the companion');
});

test('every owner number is in the game and on the admin page', () => {
  const admin = read('www/parents.mjs');
  for (const k of ['wan_hearts_day', 'wan_book_max', 'wan_recruit_hearts', 'wan_help_cap', 'wan_help_secs', 'wan_dmg', 'wan_team_pts', 'wan_away_min', 'wan_l_k1', 'wan_l_j2']) {
    assert.match(game, new RegExp("\\['" + k + "', 'wanderers'"), k);
    assert.match(admin, new RegExp("\\['" + k + "', 'wanderers'"), k);
  }
});
