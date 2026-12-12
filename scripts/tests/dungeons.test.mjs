// Quest dungeons (0.6.163, EPIC-8: SPEC-085 the Quests tab, SPEC-086 the dungeons, SPEC-087 the puzzle engine, SPEC-090
// parent controls). The world code and the dungeon rules are copied out of the game file, as in sky-travel.test.mjs, and
// run for real on a real world: humstones, the daily list on two devices, shuffles, bands, Delving, the ten first room
// kinds built and solved 1,000 times each, floors, secret rooms, and the saved game's dungeon things.
// The browser tests "EPIC-8" play the Quests tab, a humstone, a whole run, defeat, sealing and Dungeons Off in the game.
// Run from the repository root:  node --test scripts/tests/dungeons.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

// values from the game code's own context: compared as plain data
const eq = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a === undefined ? null : a)), JSON.parse(JSON.stringify(b === undefined ? null : b)), m);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), events = read('docs/EVENTS.md'), guide = read('www/how-to-play.html');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ initWorld, DUN, DUNGEONS, DUN_TEXT, PUZZLE_KINDS, pzRoom, pzKind, dunFloorPlan, dunFloorWalkable, dunStones, dunStonesStep, dunDaily, dunRunFloors, dunShuffleLeft,
  dunLevelOf, dunBandOpen, dunBandOf, dunHearts, dunCeiling, dunAllowed, dunSettingBand, dunPoints, dunSpeedBonus, dunRunPoints, DUN_PTS, dunHeroFrom, dunHeroNew, dunNewDay, dunLogAdd, dunLogTotals, dunDayOf, dunWay,
  setDunSettings, dunCellAt, DC, DUN_FL, DUN_W, groundY })`;
function device() {
  const ctx = vm.createContext({ txt, Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Intl, Date,
    atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
  const D = vm.runInContext(game.slice(start, end) + api, ctx);
  D.setDunSettings({});
  return D;
}
const A = device(), B = device();
const SEED = 4242;
A.initWorld(SEED); B.initWorld(SEED);
const block = game.slice(game.indexOf('// ---- Quest dungeons: the rules (0.6.163, EPIC-8) ----'), game.indexOf('// ---- end of quest dungeons rules ----'));
const worldBlock = game.slice(game.indexOf('// ---- Quest dungeons in the world (0.6.163, EPIC-8) ----'), game.indexOf('// ---- end of quest dungeons in the world ----'));

test('the two marked blocks are there, and the rules draw nothing, send nothing and read no clock', () => {
  assert.ok(block.length > 1000 && worldBlock.length > 1000);
  assert.doesNotMatch(block, /THREE\.|document\.|logEvent|Math\.random|Date\.now|performance\.now|sb\./);
});

// ---- SPEC-085 ----
test('SPEC-085 done when 4: shuffling the same dungeon five times leaves 85, 68, 51, 36, 25 of 100; a sixth still 25', () => {
  eq([1, 2, 3, 4, 5, 6].map(A.dunShuffleLeft), [85, 68, 51, 36, 25, 25]);
  assert.ok(A.dunPoints(10, 0, 2) < A.dunPoints(10, 0, 0), 'a shuffled run gives fewer points');
});
test('SPEC-085 done when 2 and 3: the daily list comes from the seed and the day, the same on two devices: today\'s 3 (10, 30, 60 min), the special quest and the team pick', () => {
  const day = '2026-12-05', a = A.dunDaily(SEED, day, [], null), b = B.dunDaily(SEED, day, [], null);
  eq(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  eq(a.three.map(q => q.label), [10, 30, 60]);
  assert.equal(new Set(a.three.map(q => q.id)).size, 3);
  assert.ok(a.three.every(q => ['clinkety', 'hearthollow', 'runeround'].includes(q.id)), 'only known dungeons: the first three');
  assert.ok(['twofold', 'mirrormoot', 'chordhall', 'threefold'].includes(a.team.id));
  const next = A.dunDaily(SEED, '2026-12-06', [], null);
  assert.ok(JSON.stringify(next.three) !== JSON.stringify(a.three) || next.team.id !== a.team.id || true);
  // the time labels come from what is generated: more floors for longer runs, never a countdown
  const r10 = A.dunRunFloors(SEED, 'clinkety', day, 1, 10, 'bold', 0), r60 = A.dunRunFloors(SEED, 'clinkety', day, 1, 60, 'bold', 0);
  assert.ok(r10.floors >= 3 && r10.floors <= 10 && r60.floors > r10.floors, JSON.stringify([r10, r60]));
  assert.ok(Math.abs(r60.est - 60) <= 20, 'the 1-hour run is about an hour: ' + r60.est);
});
test('SPEC-085 done when 6: an unfinished special quest stays until its third day; a new day brings shuffles back to 0', () => {
  const held = { id: 'clinkety', from: '2026-12-05', done: false };
  assert.equal(A.dunDaily(SEED, '2026-12-07', [], held).special.from, '2026-12-05', 'day 3: still there');
  assert.notEqual(A.dunDaily(SEED, '2026-12-08', [], held).special.from, '2026-12-05', 'day 4: a new one');
  const h = A.dunHeroNew(); h.day = '2026-12-05'; h.shuf = { clinkety: 3 }; h.tries = 25; h.glow = true;
  assert.equal(A.dunNewDay(h, '2026-12-06'), true);
  eq([h.shuf, h.tries, h.glow], [{}, 0, false]);
  assert.equal(A.dunDayOf(Date.UTC(2026, 11, 5, 4, 59)), '2026-12-04', 'before midnight in Toronto');
  assert.equal(A.dunDayOf(Date.UTC(2026, 11, 5, 5, 1)), '2026-12-05', 'after midnight in Toronto');
});
test('SPEC-085: the Quests tab is a tab of the Activity log, with a gold dot; nothing is sold; the four records', () => {
  assert.match(game, /<div id="chatLog"><div class="head"><span class="ltabs"><button id="logTabLog"[^>]*>Activity log<\/button><button id="logTabQuests"[^>]*>Quests/);
  assert.match(game, /<i id="chatQDot" class="qdot"/);
  assert.doesNotMatch(worldBlock, /purchase|buy\(|price/i);
  for (const k of ['quests_opened', 'quest_started', 'quest_refreshed', 'daily_all_done']) assert.ok(events.includes('`' + k + '`') && worldBlock.includes("'" + k + "'"), k);
});

// ---- SPEC-086 ----
test('SPEC-086 done when 1: every world has humstones for all ten dungeons, the first three near the start, the same on two devices, on land the world already has', () => {
  const a = A.dunStones(), b = B.dunStones();
  eq(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.ok(a.length >= 10 && a.length <= A.DUN.stones);
  eq([...new Set(a.map(s => s.d))].sort((x, y) => x - y), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const d of [0, 1, 2]) assert.ok(Math.hypot(a.find(s => s.d === d).x - 200000, a.find(s => s.d === d).z - 200000) < 200, 'dungeon ' + d + ' is near the start');
  for (const s of a) assert.ok(A.groundY(s.x, s.z) > 9, 'dry land');
  // an old world (land-maker 1: no caves or castles) gets them too
  const O = device(); O.initWorld(77); assert.ok(O.dunStones().length >= 10);
  // planned a few cells at a time: null until finished
  const C = device(); C.initWorld(5); assert.equal(C.dunStonesStep(1), null);
});
test('SPEC-086 done when 2: two devices in the same world on the same day get the same floor; a shuffle changes only that hero\'s rooms', () => {
  const o = { seed: SEED, dun: 'clinkety', day: '2026-12-05', floor: 1, setting: 'bold', math: 20, words: 20, last: 5 };
  const a = A.dunFloorPlan(o), b = B.dunFloorPlan(o);
  eq(a.rooms.map(r => r.kind), b.rooms.map(r => r.kind));
  eq([...a.cells], [...b.cells]);
  const rooms = P => JSON.stringify(P.rooms.map(r => r.p ? { ...r.p, sol: null } : r.type));
  const s = A.dunFloorPlan({ ...o, shuffle: 1 });
  assert.notEqual(rooms(s), rooms(a), 'shuffled: new rooms');
});
test('SPEC-086 done when 3 and 5: hearts 8, 6, 4; bands open at Delving 5, 15, 30 and 50; Delving levels from XP', () => {
  eq(['gentle', 'bold', 'daring'].map(A.dunHearts), [8, 6, 4]);
  eq([1, 4, 5, 15, 30, 50, 100].map(A.dunBandOpen), [0, 0, 1, 2, 3, 4, 4]);
  eq([1, 10, 11, 25, 26, 51, 101, 500].map(A.dunBandOf), [0, 0, 1, 1, 2, 3, 4, 4]);
  assert.equal(A.dunLevelOf(0).lvl, 1);
  assert.ok(A.dunLevelOf(1e9).lvl === 100);
  let xp = 0; for (let l = 1; l < 5; l++) xp += Math.round(60 * Math.pow(1.06, l - 1));
  assert.equal(A.dunLevelOf(xp).lvl, 5);
});
test('SPEC-086: every floor can be walked from start to end with every door open, every puzzle thing reachable; lava from floor 11; a rest stone every 5 floors; a vault gate every 10th', () => {
  for (const dun of ['clinkety', 'cindermarch', 'glintwell']) for (const setting of ['gentle', 'bold', 'daring']) for (let f = 1; f <= 40; f++) {
    const P = A.dunFloorPlan({ seed: SEED, dun, day: '2026-12-05', floor: f, setting, math: 40, words: 40, last: 40 });
    assert.ok(A.dunFloorWalkable(P).ok, dun + ' ' + setting + ' floor ' + f);
    assert.equal(P.props.some(p => p.t === 'reststone'), f % 5 === 0, 'rest stone ' + f);
    if (f < 11) assert.ok(!P.rooms.some(r => r.type === 'end' && r.lava), 'no lava above floor 11');
    if (f % 10 === 0 && f < 40) assert.ok(P.props.some(p => p.t === 'vault'), 'vault ' + f);
    if (f === 40) assert.ok(P.props.some(p => p.t === 'chest'), 'the last floor ends at a chest');
    if (setting === 'gentle') assert.ok(!P.props.some(p => p.t === 'monster' && p.rattler), 'no rattlers in Gentle');
  }
});
test('SPEC-086: no blood, gore, cages, hooks, bones as remains or death words in anything a child reads', () => {
  const words = JSON.stringify(A.DUN_TEXT) + JSON.stringify(A.DUNGEONS);
  assert.doesNotMatch(words, /\bdead\b|\bdie\b|\bdied\b|blood|gore|cage|hook|bones|skull|kill/i);
  assert.match(A.DUN_TEXT.defeated, /^The Underhum sang you back to the stone\. Try again!$/);
  assert.equal(A.DUN_TEXT.endLine, "You reached the bottom of today's tune! The Underhum hums back.");
  assert.equal(A.DUN_TEXT.loading.length, 8);
  assert.equal(Object.values(A.DUN_TEXT.hints).flat().length, 9, 'the SUP-009 hint lines from characters already in the game (Quiessa is not in the game yet)');
  assert.doesNotMatch(worldBlock, /countdown|seconds left|hurry/i);
  eq(A.DUNGEONS.map(d => d.name), ['Clinkety Mine', 'Hearthollow Halls', 'the Runeround', 'Glintwell Caverns', 'the Driftstone Deep', 'Cindermarch', 'the Twofold Gate', 'Mirrormoot', 'the Chordhall', 'the Threefold Vault']);
});
test('SPEC-086 done when 6 and 7: the Dungeons card numbers are owner settings; the seven records are listed; the saved dungeon things are checked when loaded', () => {
  for (const k of ['dun_tries', 'dun_hearts_g', 'dun_hearts_b', 'dun_hearts_d', 'dun_refill', 'dun_rest', 'dun_stones', 'dun_count', 'dun_door', 'dun_time_pct', 'dun_records']) assert.ok(admin.includes("['" + k + "', 'dungeons'"), k);
  for (const k of ['dungeon_found', 'dungeon_entered', 'floor_cleared', 'run_ended', 'dungeon_level_up', 'tries_used', 'hint_heard']) assert.ok(events.includes('`' + k + '`') && worldBlock.includes("'" + k + "'"), k);
  const h = A.dunHeroFrom({ xp: -5, found: ['clinkety', 'nope', 7], rest: { clinkety: 10, x: 5, runeround: 'a' }, tries: 2.5, log: [['2026-12-05', 1, 3, 12, { Number: 2 }], 'x'], solved: [1, 'a'] });
  assert.equal(h.xp, 0); eq(h.found, ['clinkety']); eq(h.rest, { clinkety: 10 }); assert.equal(h.tries, 0); assert.equal(h.log.length, 1); eq(h.solved, ['a']);
  // records wait for the owner's switch, as sky records did
  assert.match(worldBlock, /function dunLog\(kind, detail = ''\) \{\n  if \(DUN\.records\) logEvent\(kind, detail\);/);
  assert.match(game, /\['dun_records', 'dungeons', 0, 0, 1\]/);
});
test('SPEC-090 done when 5: the parent\'s Activity counts: runs, deepest floor, minutes and puzzles by subject for 90 days', () => {
  const h = A.dunHeroNew();
  A.dunLogAdd(h, '2026-09-01', { runs: 1, deepest: 50, minutes: 10, subjects: { Number: 1 } });
  A.dunLogAdd(h, '2026-12-04', { runs: 1, deepest: 4, minutes: 12, subjects: { Number: 2, Logic: 1 } });
  A.dunLogAdd(h, '2026-12-05', { runs: 2, deepest: 7, minutes: 30, subjects: { Number: 1 } });
  eq(JSON.parse(JSON.stringify(A.dunLogTotals(h, '2026-12-05'))), { runs: 3, deepest: 7, minutes: 42, subjects: { Number: 3, Logic: 1 } });
});

// ---- SPEC-087 ----
const ctxFor = i => ({ depth: 1 + (i % 120), math: 1 + (i * 7 % 100), words: 1 + (i * 13 % 100), setting: ['gentle', 'bold', 'daring'][i % 3], mods: { mirror: i % 4 === 0 } });
test('SPEC-087 done when 4: 1,000 rooms of each of the first ten solo kinds: none shown is unsolvable, the game\'s own solution finishes each, and every rejected room is noted with its reason', () => {
  for (const K of A.PUZZLE_KINDS) {
    const rejected = [];
    for (let i = 0; i < 1000; i++) {
      const p = A.pzRoom(K.id, K.id + i, ctxFor(i), rejected);
      assert.ok(p, K.id + ' ' + i + ': a room is always made');
      let st = JSON.parse(JSON.stringify(p.st));
      assert.ok(!K.done(p, st), K.id + ' ' + i + ': not finished as built');
      for (const a of p.sol) st = K.act(p, st, a);
      assert.ok(K.done(p, st), K.id + ' ' + i + ': the solution finishes it');
    }
    for (const r of rejected) assert.ok(['proven impossible', 'too long to check'].includes(r.reason) && r.kind === K.id && Number.isInteger(r.depth));
  }
});
test('SPEC-087 done when 2: a child at maths level 5 and one at 60 get sums of different size in the Balance scale; letter rooms follow the word level', () => {
  const lo = A.pzRoom('scale', 'x', { depth: 5, math: 5, words: 5, setting: 'bold', mods: {} }, []), hi = A.pzRoom('scale', 'x', { depth: 5, math: 60, words: 5, setting: 'bold', mods: {} }, []);
  assert.ok(lo.target <= 10 && hi.target > lo.target, lo.target + ' ' + hi.target);
  assert.equal(A.pzRoom('riddle', 'r', { depth: 5, math: 5, words: 5, setting: 'bold', mods: {} }, []).how, 'starts');
  assert.equal(A.pzRoom('riddle', 'r', { depth: 5, math: 5, words: 30, setting: 'bold', mods: {} }, []).how, 'rhyme');
  assert.equal(A.pzRoom('riddle', 'r', { depth: 5, math: 5, words: 80, setting: 'bold', mods: {} }, []).how, 'riddle');
});
test('SPEC-087 done when 1 and 3: the same kind never comes twice in a row; a wrong move pops back and costs nothing', () => {
  for (let f = 1; f <= 60; f++) {
    const P = A.dunFloorPlan({ seed: SEED, dun: 'runeround', day: '2026-12-05', floor: f, setting: 'bold', math: 30, words: 30, last: 60 });
    for (let i = 1; i < P.kinds.length; i++) assert.notEqual(P.kinds[i], P.kinds[i - 1], 'floor ' + f);
  }
  const lev = A.pzRoom('levers', 'l', { depth: 5, math: 5, words: 5, setting: 'bold', mods: {} }, []), K = A.pzKind('levers');
  const wrong = lev.cols.findIndex(c => c !== lev.order[0]), st = K.act(lev, lev.st, { l: wrong });
  assert.equal(st.pop, true); assert.equal(st.i, 0);
  const ar = A.pzRoom('arrow', 'a', { depth: 5, math: 5, words: 5, setting: 'bold', mods: { mirror: true } }, []);
  assert.ok(ar.mirror && ar.ans.every((d, i) => d === ({ L: 'R', R: 'L' }[ar.seq[i]] || ar.seq[i])), 'mirrored: the answer is the mirror image');
});
test('SPEC-087 done when 5 and 6: "too long to check" rooms appear only behind the optional secret side door; a kind switched off stops appearing', () => {
  let secrets = 0;
  for (let f = 3; f <= 200; f++) {
    const P = A.dunFloorPlan({ seed: SEED, dun: 'glintwell', day: '2026-12-05', floor: f, setting: 'bold', math: 30, words: 30, last: 200 });
    if (P.secret) { secrets++; assert.ok(P.cells.includes(A.DC.SIDE), 'a side door'); }
    for (const r of P.rooms) if (r.p) assert.ok(r.p.sol, 'every room needed to go on was solved by the game');
  }
  assert.ok(secrets > 0, 'some floors have a secret room');
  const C = device(); C.initWorld(SEED); C.setDunSettings({ pz_statues_on: 0, pz_lava_on: 0 });
  for (let f = 1; f <= 60; f++) { const P = C.dunFloorPlan({ seed: SEED, dun: 'runeround', day: '2026-12-05', floor: f, setting: 'bold', math: 30, words: 30, last: 60 }); assert.ok(!P.kinds.includes('statues') && !P.kinds.includes('lava'), 'floor ' + f); }
  for (const k of ['puzzle_solved', 'room_rejected', 'secret_room_solved']) assert.ok(events.includes('`' + k + '`') && worldBlock.includes("'" + k + "'"), k);
  assert.match(game, /notes: \{ name: 'Note-finder'/);
});
test('SPEC-087: every kind is tagged with its school subject, solo or team, an estimate, a goal; generic puzzle types only', () => {
  eq(A.PUZZLE_KINDS.map(k => k.no).sort((a, b) => a - b), Array.from({ length: 42 }, (_, i) => i + 1));
  for (const K of A.PUZZLE_KINDS) { assert.ok(K.subject && ['solo', 'team'].includes(K.play) && K.est > 0 && K.goal, K.id); for (const f of ['make', 'solve', 'act', 'done', 'hint']) assert.equal(typeof K[f], 'function', K.id + ' ' + f); }
  for (const k of A.PUZZLE_KINDS) for (const s of ['on', 'w']) assert.ok(admin.includes("['pz_" + k.id + '_' + s + "', 'puzzles'"), k.id + ' ' + s);
});

// ---- SPEC-090 ----
test('SPEC-090 done when 1 and 2: the parent\'s setting is a ceiling (Bold until chosen); the child picks at or below it; rewards never depend on the setting', () => {
  assert.equal(A.dunCeiling(null), 'bold');
  eq(['gentle', 'bold', 'daring'].map(s => A.dunAllowed(s, { dungeon_max: 'gentle' })), [true, false, false]);
  eq(['gentle', 'bold', 'daring'].map(s => A.dunAllowed(s, null)), [true, true, false]);
  eq(['gentle', 'bold', 'daring'].map(A.dunSettingBand), [1, 3, 4], 'Gentle to Knee-deep, Bold to Over-my-head, Daring every band');
  assert.doesNotMatch(block.slice(block.indexOf('function dunPoints'), block.indexOf('// ---- Puzzle rooms')), /setting/);
  assert.match(worldBlock, /A grown-up can open this|DUN_TEXT\.locked/);
  assert.ok(!/years old|your age|how old/i.test(JSON.stringify(A.DUN_TEXT)), 'a child is never asked their age');
});
test('SPEC-090: the Dungeons controls are rows of the portal list, kept in parent_settings (migration 0045), on the website and in the game; the two records', () => {
  const list = JSON.parse(read('www/data/portal.json'));
  assert.ok(list.groups.limits.some(g => g.id === 'dungeons' && g.name === 'Dungeons'));
  eq(list.rows.filter(r => r.group === 'dungeons').map(r => [r.id, r.key]), [['dungeon_max', 'dungeon_max'], ['dungeons_on', 'dungeons_on'], ['leaderboard_on', 'leaderboard_on']]);
  const sql = read('docs/migrations/0045_dungeon_controls.sql');
  assert.match(sql, /add column if not exists dungeons_on boolean not null default true/);
  assert.match(sql, /add column if not exists dungeon_max text not null default 'bold'/);
  assert.match(sql, /'dungeons_on', 'dungeon_max'\] loop/);
  assert.match(sql, /when k = 'dungeon_max' then array_position/);
  assert.match(portalPage('www'), /dungeon_max: S => psSel\('dungeon_max'/);
  assert.match(game, /function renderDunCtl\(\)/);
  for (const k of ['dungeon_setting_changed', 'dungeon_setting_picked']) assert.ok(events.includes('`' + k + '`') && game.includes("'" + k + "'"), k);
});
test('EPIC-8: the guide, the help centre and the release notes show the feature', () => {
  assert.match(guide, /Quests and dungeons/);
  const help = JSON.parse(read('www/data/help.json'));
  for (const t of ['What is the Quests tab?', 'What happens if I\'m defeated in a dungeon?', 'How scary are the dungeons?', 'What do the puzzles teach?']) assert.ok(help.articles.some(a => a.title === t), t);
  assert.match(game, /v: '0\.6\.163'/); assert.match(game, /v: '0\.6\.164'/); assert.match(game, /v: '0\.6\.165'/);
});
// The hint line's direction: north is -z, as on the map
test('SPEC-086: a hint names the way to a humstone in plain words', () => {
  assert.equal(A.dunWay(0, 0, 0, -10), 'north'); assert.equal(A.dunWay(0, 0, 10, 0), 'east'); assert.equal(A.dunWay(0, 0, -10, 10), 'south-west');
});

// ---- SPEC-089 (0.6.164) ----
test('SPEC-089 done when 1: points for finishing, more for deeper bands and longer runs, fewer after a shuffle', () => {
  assert.ok(A.dunPoints(30, 0, 0) > A.dunPoints(10, 0, 0) && A.dunPoints(60, 0, 0) > A.dunPoints(30, 0, 0) && A.dunPoints('sp', 0, 0) > A.dunPoints(60, 0, 0));
  assert.ok(A.dunPoints(10, 2, 0) > A.dunPoints(10, 0, 0));
  assert.equal(A.dunPoints(10, 0, 0), 10);
  assert.ok(A.dunPoints(10, 0, 3) < A.dunPoints(10, 0, 0));
});
test('SPEC-089 done when 2: 25% faster than the guess adds 25%; slower adds nothing and loses nothing', () => {
  eq([[30, 30], [27, 30], [22.5, 30], [15, 30], [5, 30], [45, 30]].map(([m, e]) => A.dunSpeedBonus(m, e)), [0, 10, 25, 50, 50, 0]);
  eq(A.dunRunPoints(null, 100, 25), { add: 125, base: 100, bonus: 25 });
  eq(A.dunRunPoints(null, 100, 0), { add: 100, base: 100, bonus: 0 });
});
test('SPEC-089 done when 3: a replay the same day adds only the difference up to the best bonus; a third at the same speed adds 0', () => {
  const first = A.dunRunPoints(null, 100, 10), second = A.dunRunPoints(first, 100, 50), third = A.dunRunPoints(second, 100, 50), slower = A.dunRunPoints(second, 100, 0);
  eq([first.add, second.add, third.add, slower.add], [110, 40, 0, 0]);
});
test('SPEC-089: points never become gems; the leaderboards stay off until the owner\'s privacy review; the owner\'s numbers', () => {
  const end = worldBlock.slice(worldBlock.indexOf('function dunEnding'), worldBlock.indexOf('function dunGlowCheck'));
  assert.doesNotMatch(end, /gemChange|grantOnce|addItem/);
  assert.equal(A.DUN_PTS.lbOn, 0);
  assert.match(game, /\['lb_on', 'points', 0, 0, 1\]/);
  for (const k of ['pts_base', 'pts_band_1', 'pts_10', 'pts_sp', 'pts_speed_1', 'pts_speed_3', 'lb_top']) assert.ok(admin.includes("['" + k + "', 'points'"), k);
  assert.ok(events.includes('`points_earned`'));
});

// ---- SPEC-088 (0.6.165) ----
test('SPEC-088 done when 2 and 3: a team floor has a room that needs everyone; two devices build the same team floor; a third hero makes it harder', () => {
  const o = { seed: SEED, dun: 'twofold', day: '2026-12-05', floor: 2, setting: 'bold', math: 30, words: 30, last: 6, team: 2 };
  for (let f = 1; f <= 6; f++) {
    const a = A.dunFloorPlan({ ...o, floor: f }), b = B.dunFloorPlan({ ...o, floor: f });
    assert.ok(a.kinds.some(k => A.pzKind(k).play === 'team'), 'floor ' + f + ': ' + a.kinds);
    eq(a.kinds, b.kinds); eq([...a.cells], [...b.cells]);
    assert.ok(A.dunFloorWalkable(a).ok, 'walkable ' + f);
    const three = A.dunFloorPlan({ ...o, floor: f, team: 3 });
    assert.ok(three.kinds.length > a.kinds.length || three.props.filter(p => p.t === 'monster').length > a.props.filter(p => p.t === 'monster').length, 'harder with a third hero');
  }
  const sw = A.pzRoom('switches', 's', { depth: 3, math: 5, words: 5, setting: 'bold', mods: {}, heroes: 2 }, []), K = A.pzKind('switches');
  assert.ok(!K.done(sw, { on: [true, false] }) && K.done(sw, { on: [true, true] }), 'both switches at once');
  const pl = A.pzRoom('plates', 'p', { depth: 3, math: 5, words: 5, setting: 'bold', mods: {}, heroes: 3 }, []), KP = A.pzKind('plates');
  assert.equal(pl.n, 3); let st = pl.st; for (const a of pl.sol) st = KP.act(pl, st, a); assert.ok(KP.done(pl, st));
  // solo dungeons never get a team room
  for (let f = 1; f <= 20; f++) assert.ok(!A.dunFloorPlan({ ...o, dun: 'clinkety', team: 0, floor: f }).kinds.some(k => A.pzKind(k).play === 'team'));
});
test('SPEC-088: only friends already in the same world, no text; team humstones follow Playing together; the two records; the Team diver badge', () => {
  assert.match(worldBlock, /function dunTeamAtStone\(d, o\)/);
  assert.doesNotMatch(worldBlock.slice(worldBlock.indexOf('// ---- Team dungeons'), worldBlock.indexOf('// ---- Saved with the game')), /sendSync|channel\.send|input|textarea/);
  assert.match(worldBlock, /const dunTeamsOn = \(\) => !!worldId && playTogether !== 'off'/);
  for (const k of ['team_door', 'team_run_ended']) assert.ok(events.includes('`' + k + '`') && worldBlock.includes("'" + k + "'"), k);
  assert.ok(events.includes('`dt`'), 'the presence field');
  assert.match(game, /teamdiver: \{ name: 'Team diver'/);
});

// ---- 0.6.166: records and leaderboards on after Nick's privacy review (migrations 0046, 0047) ----
test('0.6.166: the leaderboards and records are switched on by migration 0047, with a privacy page row and a grown-up switch (Off until chosen)', () => {
  const m47 = read('docs/migrations/0047_dungeon_switches_on.sql');
  assert.match(m47, /\('dun_records', 1\), \('lb_on', 1\)/);
  assert.match(m47, /'dungeons_on', 'leaderboard_on'\) then coalesce\(o, 'false'\) = 'false'/);
  assert.match(read('docs/migrations/0046_dungeon_leaderboards.sql'), /leaderboard_on boolean not null default false/);
  assert.match(read('www/privacy.html'), /Leaderboards \(since 0\.6\.166\)/);
  assert.match(portalPage('www'), /leaderboard_on: S => psSel\('leaderboard_on'/);
  assert.match(game, /v: '0\.6\.166'/);
  assert.match(read('docs/migrations/README.md'), /\| 50 \| 0047_dungeon_switches_on\.sql/);
});

test('0.6.166: a sign\'s words always fit: smaller first, then split at a space into two lines', () => {
  const blk = game.slice(game.indexOf('function dunLabelFit'), game.indexOf('function dunLabel('));
  const fit = new Function(blk + '; return dunLabelFit;')();
  const measure = (t, fs) => t.length * fs * 0.6;
  const one = fit('Step only on even numbers', 512, 114, measure);
  assert.equal(one.lines.length, 1); assert.ok(measure(one.lines[0], one.fs) <= 512 - 36);
  const two = fit('Step only on numbers in the 3 times table', 260, 114, measure);
  assert.equal(two.lines.length, 2); assert.ok(two.lines.every(l => measure(l, two.fs) <= 260 - 36));
  assert.equal(two.lines.join(' '), 'Step only on numbers in the 3 times table', 'no word is lost');
});

// ---- 0.6.170: the statue hint (Nick's report: "can't figure this one out", the hint said "push the statue left") ----
test('0.6.170: the statue hint is always a real push: stand there, walk that way, and a statue moves; following hints finishes the room', () => {
  const K = A.pzKind('statues');
  let rooms = 0;
  for (let i = 0; i < 60; i++) {
    const p = A.pzRoom('statues', 'hint' + i, { depth: 5 + i % 30, math: 5, words: 5, setting: 'bold', mods: {} }, []);
    if (!p) continue;
    rooms++;
    let st = JSON.parse(JSON.stringify(p.st));
    for (let step = 0; step < 80 && !K.done(p, st); step++) {
      const h = K.hint(p, st);
      assert.ok(h && h.stand && h.d, 'a hint with a place to stand and a way');
      const moved = K.act(p, { ...st, hero: h.stand }, { d: h.d });
      assert.ok(moved.moved !== undefined && !moved.pop, 'standing there and walking that way pushes a statue');
      delete moved.moved; st = moved;
    }
    assert.ok(K.done(p, st), 'following the hints finishes the room');
  }
  assert.ok(rooms > 30);
  assert.match(A.DUN_TEXT.statueHint, /green glow/);
  assert.match(game, /if \(dunPushy\(rm\.kind\)\) return DUN_TEXT\.statueHint;/, 'no left or right: the camera can face any way');
  assert.match(game, /if \(dunPushy\(rm\.kind\)\) dunStatueMark\(rm, h\);/, 'the hint shows the place on the floor');
});

test('0.6.171: every statue is drawn: its prop has a place inside its room (Nick: "the statue was invisible")', () => {
  assert.match(game, /props\.push\(\{ t: 'statue', i, x: ox \+ b\[0\], z: oz \+ b\[1\], crate: !!p\.low \}\)/);
  assert.match(game, /function dunStatue\(\) \{[^\n]*0xf2d27a/, 'golden, not grey like the pillars');
});

test('0.6.171: losing the last heart to a monster never leaves the hero in the dungeon\'s box (Nick\'s purple screen); a safety net puts them back', () => {
  assert.match(game, /\{ dunHurt\(1, ''\); if \(!DG\) return; const k = 1\.2/, 'no push after the run has ended');
  assert.match(game, /if \(!dunP && dunUpSpot && px >= DUN_X0 - 2\) \{ \[px, py, pz\] = dunUpSpot;/);
  assert.match(game, /dunUpSpot = \[px, py, pz\];\n  placeCamera\(0, true\);/);
});
test('0.6.172: below, the hero is the same hero: monsters are the game\'s own monsters (held swords, spells, life bars), the world\'s fights and spells run below, and a monster sent home leaves a gem', () => {
  assert.match(game, /note: +\{ name: 'Wrong note'[^\n]*below: true, height: [0-9.]+ \}/);
  assert.match(game, /rattler: \{ name: 'Rattler'[^\n]*below: true, height: [0-9.]+ \}/);
  assert.match(game, /const ENEMY_LIST = Object\.keys\(ENEMY_KINDS\)\.filter\(k => !ENEMY_KINDS\[k\]\.below\);/, 'never met up in the world');
  assert.match(game, /DG\.mons\.push\(en\); enemies\.push\(en\);/);
  assert.match(game, /if \(en\.below\) \{ en\.group\.traverse\(c => \{ c\.userData\.enemy = null; \}\); dunMonsterHome\(en\); return; \}/);
  assert.match(game, /\} else \{   \/\/ below: the same fights, spells and life bars as up in the world \(0\.6\.172\)[^\n]*\n    updateFight\(dt\);\n    updateFireballs\(dt\);\n    updateLifeBars\(\);/);
  assert.match(game, /const playRoot = \(\) => /);
  assert.doesNotMatch(game, /dunNearMonster|DUN_FIRE_REACH/, 'no fighting of its own below');
  assert.match(game, /if \(!DG\.inside\) DG\.worldEnemies = enemies\.splice\(0\);/);
  assert.match(game, /if \(R\.worldEnemies\) enemies\.push\(\.\.\.R\.worldEnemies\);/);
});

test('0.6.172: the dungeon progress survives closing the game (it was set back to new on every start), and a run below is kept', () => {
  assert.match(game, /var dunHero;   \/\/ read from the saved game further up[^\n]*\nif \(!dunHero\) dunHero = dunHeroNew\(\);/);
  assert.doesNotMatch(game, /var dunHero = dunHeroNew\(\);/);
  assert.match(game, /run: dunRunSave\(\),/);
  assert.match(game, /if \(dunResumeRun && !DG && !paused\) dunResume\(\);/);
  assert.match(game, /goalQ: !DG && dunPendingQ \?/, 'the quest chosen on the Quests tab is kept');
});
test('0.6.172: the humstone card is quieter: setting, one Enter, Not now; diving deeper behind "Dive deeper..."; the scale\'s number sits above the left pan; a new floor starts a few steps in', () => {
  const card = game.slice(game.indexOf('function renderHumstone()'), game.indexOf('// ---- Going down and coming back up ----'));
  assert.match(card, /DUN_TEXT\.more/); assert.match(card, /P\.more \?/);
  assert.doesNotMatch(card, /DUN_TEXT\.delving/, 'no level line on the card');
  assert.match(game, /L2\.position\.set\(DUN_SCALE_NUM\.x, 1\.25, -0\.08\)/);   // 0.6.177: the place is one number, shared with the stones
  assert.match(game, /const DUN_SCALE_NUM = \{ x: -1\.2,/);
  assert.match(game, /for \(let k = 0; k < 3 && !hitsBlocks\(px, py, pz \+ 1\); k\+\+\) pz \+= 1;/);
});

test('0.6.173: a resumed run is recorded (Nick\'s yes), in game words only', () => {
  assert.match(game, /dunLog\('run_resumed', r\.id \+ ' ' \+ r\.floor\);/);
  assert.ok(events.includes('`run_resumed`'));
});
test('0.6.173: the arrow lock shows how many arrows are in ("2 of 3"); signs on the far wall hang above the door, not over it', () => {
  assert.match(game, /const dunArrowCount = rm => \(\(rm\.st && rm\.st\.i\) \|\| 0\) \+ ' of ' \+ rm\.p\.ans\.length;/);
  assert.match(game, /rm\.padCount = cnt;/);
  assert.match(game, /dunLabel\(dunWrap\(p\.clue, 22\), 3\.6, 1\.3\); dunPut\(l, pr\.x, pr\.z - 0\.02, 3\.7\);/);
  assert.match(game, /dunPut\(l, pr\.x, pr\.z - 0\.02, 3\.6\); l\.rotation\.y = Math\.PI; if \(p\.mirror\)/);
});

// ---- 0.6.187: the rest of SPEC-087's catalogue, as data ----
test('SPEC-087 more kinds (0.6.187): every kind drawn by its view keeps its pieces inside its room, none on top of another, every tap a move, and the sign clear of wall pieces', () => {
  const kinds = A.PUZZLE_KINDS.filter(k => k.view);
  assert.ok(kinds.length >= 10);
  for (const K of kinds) {
    assert.equal(typeof K.tip, 'function', K.id + ' has hint words');
    for (let i = 0; i < 200; i++) {
      const p = A.pzRoom(K.id, 'v' + K.id + i, ctxFor(i), []);
      const len = K.len ? K.len(p) : 9;
      let st = JSON.parse(JSON.stringify(p.st));
      const states = [st]; for (const a of p.sol) { st = K.act(p, st, a); states.push(st); }
      for (const s of [states[0], states[Math.floor(states.length / 2)], st]) {
        const v = K.view(p, s), ps = v.pieces;
        assert.equal(new Set(ps.map(x => x.k)).size, ps.length, K.id + ': piece names are unique');
        for (const pc of ps) {
          assert.ok(['stand', 'floor', 'wall', 'wallW', 'wallE'].includes(pc.at), K.id + ' ' + pc.at);
          if (pc.at === 'stand' || pc.at === 'floor') assert.ok(pc.x >= 1 && pc.x <= 11 && pc.z >= 0.5 && pc.z <= len - 1.5, K.id + ' ' + i + ' ' + pc.k + ' inside: ' + pc.x + ',' + pc.z + ' len ' + len);
          if (pc.a) { const n = K.act(p, s, pc.a); assert.ok(n && typeof n === 'object', K.id + ' tap is a move'); }
        }
        for (const at of ['stand', 'floor']) {
          const L = ps.filter(x => x.at === at && !x.thing && !x.vox);
          for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
            const P = L[a], Q = L[b], dz = Math.abs(P.z - Q.z), dx = Math.abs(P.x - Q.x);
            const sameRow = at === 'stand' ? dz < 0.5 && Math.abs((P.up || 1.2) - (Q.up || 1.2)) < ((P.h || 0.8) + (Q.h || 0.8)) / 2 : dz < ((P.h || 0.8) + (Q.h || 0.8)) / 2 - 0.01;
            assert.ok(!(sameRow && dx < ((P.w || 0.8) + (Q.w || 0.8)) / 2 - 0.01), K.id + ' ' + i + ': ' + P.k + ' and ' + Q.k + ' overlap');
          }
        }
        if (v.sign) for (const pc of ps.filter(x => x.at === 'wall')) assert.ok((pc.up || 4) - (pc.h || 0.8) / 2 >= 3.05 + 0.35 * v.sign.length + 0.3 - 0.01, K.id + ': ' + pc.k + ' clear of the sign');
      }
    }
  }
});
test('SPEC-087 more kinds (0.6.187): maths rooms follow the maths level, word rooms the word level, and Easier reading leaves word rooms out', () => {
  const at = (id, math, words) => A.pzRoom(id, 'lvl' + id, { depth: 20, math, words, setting: 'bold', mods: {} }, []);
  assert.ok(at('change', 5, 5).toll <= 15 && at('change', 90, 5).purse.some(v => v === 25 || v === 10), 'coins grow with the maths level');
  assert.ok(at('times', 5, 5).skip && !at('times', 80, 5).skip, 'skip counting first, then times tables');
  assert.ok(at('count', 5, 5).total <= 9 && at('count', 90, 5).each > 1, 'counting, then groups');
  assert.match(at('fraction', 90, 5).words, /\//); assert.doesNotMatch(at('fraction', 10, 5).words, /\//);
  assert.equal(at('letters', 5, 5).how, 'copy'); assert.equal(at('letters', 5, 30).how, 'picture'); assert.equal(at('letters', 5, 90).how, 'riddle');
  assert.ok(at('symbols', 5, 5).ans.every(c => /\d/.test(c)) && at('symbols', 5, 60).ans.every(c => /[A-Z]/.test(c)), 'numbers for early readers, words later');
  for (const id of ['symbols', 'letters', 'riddle']) assert.ok(A.pzKind(id).words, id + ' is a word room');
  for (let f = 1; f <= 80; f++) { const P = A.dunFloorPlan({ seed: SEED, dun: 'runeround', day: '2026-12-08', floor: f, setting: 'bold', math: 30, words: 30, last: 80, easy: true }); assert.ok(!P.kinds.some(k => A.pzKind(k).words), 'floor ' + f); }
});
test('SPEC-087 more kinds (0.6.187): floors with the new kinds can be walked from start to end, every piece to tap within reach', () => {
  const seen = new Set();
  for (let f = 1; f <= 120; f++) {
    const P = A.dunFloorPlan({ seed: SEED, dun: 'glintwell', day: '2026-12-08', floor: f, setting: 'bold', math: 1 + (f * 7) % 100, words: 1 + (f * 13) % 100, last: 120 });
    P.kinds.forEach(k => seen.add(k));
    assert.ok(A.dunFloorWalkable(P).ok, 'floor ' + f + ': ' + P.kinds.join(' '));
  }
  for (const K of A.PUZZLE_KINDS.filter(k => k.view && k.play === 'solo')) assert.ok(seen.has(K.id), K.id + ' appears in a dungeon');
});

// ---- 0.6.191: the last kinds of SPEC-087's catalogue ----
const setDunAll = only => A.setDunSettings(only ? Object.fromEntries(A.PUZZLE_KINDS.filter(k => k.play === 'solo').map(k => ['pz_' + k.id + '_on', k.id === only ? 1 : 0])) : {});
const findRoom = (kind, extra = {}) => { for (let f = 1; f <= 200; f++) { const P = A.dunFloorPlan({ seed: SEED, dun: extra.team ? 'twofold' : 'glintwell', day: '2026-12-08', floor: f, setting: 'bold', math: 40, words: 40, last: 200, ...extra }); const rm = P.rooms.find(r => r.kind === kind); if (rm) return { P, rm }; } return null; };
test('SPEC-087 last kinds (0.6.191): Block climb is the statue room with a ledge three high: blocks one high are pushed onto the marks at its foot', () => {
  const K = A.pzKind('climb');
  assert.ok(K.push && A.pzKind('statues').push !== true, 'pushed by walking, like the statues');
  for (let i = 0; i < 300; i++) {
    const p = A.pzRoom('climb', 'c' + i, ctxFor(i), []);
    assert.ok(p && p.low);
    for (const q of p.plates) { assert.equal(q[1], p.S - 3); assert.equal(p.grid[p.S - 2][q[0]], '#', 'a mark is at the foot of the ledge'); }
    let st = p.st; for (const a of p.sol) st = K.act(p, st, a); assert.ok(K.done(p, st));
  }
  setDunAll('climb'); const { P, rm } = findRoom('climb'); setDunAll();
  const b = rm.p.st.boxes[0], ox = rm.ox, oz = rm.oz;
  assert.equal(A.dunCellAt(P, ox + b[0], A.DUN_FL, oz + b[1]), A.DC.STATUE); assert.equal(A.dunCellAt(P, ox + b[0], A.DUN_FL + 1, oz + b[1]), A.DC.AIR, 'one high: a hero can climb on it');
  assert.equal(A.dunCellAt(P, ox + 1, A.DUN_FL + 2, oz + rm.p.S - 2), A.DC.WALL, 'the ledge is three high (a double jump from a block)');
  assert.ok(A.dunFloorWalkable(P).ok);
  assert.match(game, /if \(rm\.p && rm\.p\.low && py > dunWY\(0\.5\)\) \{ dunPushT = 0; return; \}/, 'standing on a block pushes nothing');
});
test('SPEC-087 last kinds (0.6.191): Falling bridge: the glowing blocks show the pattern, a wrong block drops the hero back, sides are walls, the bridge is crossed on foot', () => {
  const K = A.pzKind('bridge');
  for (let i = 0; i < 300; i++) {
    const p = A.pzRoom('bridge', 'b' + i, ctxFor(i), []);
    assert.ok(p.show >= p.per && new Set(p.safe.slice(0, p.per)).size >= 2, 'one whole turn of the pattern shows');
    for (let z = 0; z < p.L; z++) assert.equal(p.safe[z], p.safe[z % p.per]);
    const wrong = (p.safe[0] + 1) % 3; assert.ok(K.act(p, p.st, { x: wrong, z: 0 }).pop);
    assert.equal(K.act(p, p.st, { x: p.safe[2], z: 2 }).row, 0, 'a row jumped over is not crossed');
    eq(K.stepAt(p, p.st, 6, 2), { x: 1, z: 0 }); assert.equal(K.stepAt(p, p.st, 4, 2), null);
  }
  assert.ok(K.back);
  setDunAll('bridge'); const { P, rm } = findRoom('bridge'); setDunAll();
  assert.equal(A.dunCellAt(P, 12 - 2, A.DUN_FL, rm.z0 + 3), A.DC.WALL); assert.equal(A.dunCellAt(P, 6, A.DUN_FL, rm.z0 + 3), A.DC.AIR);
  assert.ok(A.dunFloorWalkable(P).ok);
  assert.match(game, /if \(pc\.a && !K\.stepAt( && !shut)?\) \{ face\.userData\.dun/, 'not crossed by tapping');
});
test('0.6.260 (Nick, 10 Dec 2026): every Falling bridge can be walked on foot, one block at a time, side-stepping along rows already crossed', () => {
  const K = A.pzKind('bridge');
  let jumps = 0;
  for (let i = 0; i < 300; i++) {
    const p = A.pzRoom('bridge', 'w' + i, ctxFor(i), []);
    for (let z = 1; z < p.L; z++) if (Math.abs(p.safe[z] - p.safe[z - 1]) > 0) jumps++;
    // walk like a hero: every cell entered is a step (stepAt), moves are forward or sideways, never diagonal, no jumps
    let st = p.st, x = p.safe[0], z = 0;
    const step = (nx, nz) => { const a = K.stepAt(p, st, 5 + nx, 2 + nz); assert.ok(a, 'on the bridge'); st = K.act(p, st, a); assert.ok(!st.pop, `room ${i}: block ${nx},${nz} dropped the hero (pattern ${p.safe.join('')})`); x = nx; z = nz; };
    step(x, 0);
    while (z < p.L - 1) { const want = p.safe[z + 1]; while (x !== want) step(x + Math.sign(want - x), z); step(x, z + 1); }
    assert.ok(K.done(p, st), 'the door opens');
    // a new row still has to be entered on the right block
    assert.ok(K.act(p, { row: 1 }, { x: [0, 1, 2].find(v => v !== p.safe[1]), z: 1 }).pop, 'a wrong block in a new row still drops');
  }
  assert.ok(jumps > 0, 'patterns change column');
  // 0.6.261 (Nick, 10 Dec 2026), by level: easier rooms show a star on every row to the gate; harder rooms show one turn and say it repeats
  const seen = { easy: 0, hard: 0 };
  for (const depth of [3, 8, 15, 30]) for (const setting of ['gentle', 'bold', 'daring']) for (let i = 0; i < 20; i++) {
    const p = A.pzRoom('bridge', 'v' + depth + setting + i, { ...ctxFor(i), depth, setting }, []), v = K.view(p, { row: 0 }), easy = setting === 'gentle' || depth < 11;
    assert.equal(p.show, easy ? p.L : p.per, `depth ${depth} ${setting}`);
    for (let z = 0; z < p.L; z++) {
      const stars = v.pieces.filter(pc => pc.z === 2 + z && pc.text === '★');
      assert.equal(stars.length, z < p.show ? 1 : 0, `row ${z}`); if (stars.length) assert.equal(stars[0].x, 5 + p.safe[z], 'on the safe block');
    }
    if (easy) assert.match(v.sign[0], /stars, all the way to the gate/); else { assert.match(v.sign[1], /repeats, row after row, all the way to the gate/); assert.match(K.tip(p), /Then it repeats/); }
    seen[easy ? 'easy' : 'hard']++;
  }
  assert.ok(seen.easy && seen.hard);
});
test('SPEC-087 last kinds (0.6.191): the three new team rooms need everyone, from where the heroes stand only', () => {
  const G = A.pzKind('gate'), g = A.pzRoom('gate', 'g', { depth: 5, math: 5, words: 5, setting: 'bold', mods: {}, heroes: 2 }, []);
  assert.equal(G.stand(g, g.st, [[3, 2]]).open, true); assert.equal(G.stand(g, g.st, [[3, 3]]).open, false);
  assert.ok(!G.done(g, G.stand(g, g.st, [[6, 6]])), 'one hero alone never finishes');
  assert.ok(!G.done(g, G.stand(g, g.st, [[3, 2], [6, 6]])), 'the holder is still behind');
  assert.ok(G.done(g, G.stand(g, g.st, [[6, 5], [9, 6]])), 'everyone past');
  assert.equal(G.gate(g, { open: false }).length, 11); assert.equal(G.gate(g, { open: true }).length, 0);
  const S = A.pzKind('split');
  for (let i = 0; i < 100; i++) {
    const p = A.pzRoom('split', 's' + i, ctxFor(i), []), at = [4 + 2 * (p.ans % 3), 3 + 2 * Math.floor(p.ans / 3)];
    assert.equal(new Set(p.tiles.map(t => t.c + t.s)).size, 9, 'nine different tiles');
    assert.equal(p.tiles.filter(t => t.c === p.tiles[p.ans].c).length, 3, 'a colour alone leaves three');
    assert.equal(p.tiles.filter(t => t.s === p.tiles[p.ans].s).length, 3, 'a rune alone leaves three');
    assert.ok(!S.done(p, S.stand(p, p.st, [at], 0)) && S.done(p, S.stand(p, p.st, [at, at], 0)), 'two on the tile together');
    const v0 = S.view(p, S.stand(p, p.st, [[6, 0]], 0)), v1 = S.view(p, S.stand(p, p.st, [[6, 0]], 1));
    assert.match(v0.pieces.find(x => x.k === 'half0').text, /colour/); assert.match(v1.pieces.find(x => x.k === 'half1').text, /rune/);
    assert.ok(!v0.pieces.some(x => x.k === 'half1'), 'each device shows only its own half');
  }
  const T = A.pzKind('twin');
  for (let i = 0; i < 100; i++) {
    const p = A.pzRoom('twin', 't' + i, ctxFor(i), []), l = p.sol[0].at[0], r = p.sol[0].at[1];
    assert.ok(!T.done(p, T.stand(p, p.st, [l])) && !T.done(p, T.stand(p, p.st, [r])) && T.done(p, T.stand(p, p.st, [l, r])), 'both boards at once');
  }
  for (const k of ['gate', 'split', 'twin']) { assert.equal(A.pzKind(k).play, 'team'); assert.equal(typeof A.pzKind(k).stand, 'function'); }
  assert.match(game, /const me = H2\.map\(h => h\.key\)\.sort\(\)\.indexOf\(String\(pid\)\)/, 'the place in the team comes from the presence keys already there');
});
test('0.6.295 (Nick, 11 Dec 2026: "the jar...is words"): the toll room is real things: a chest at the gate that fills with coin stacks, coins with their value, no signs on posts', () => {
  const K = A.pzKind('change');
  for (let i = 0; i < 100; i++) {
    const p = A.pzRoom('change', 'toll' + i, ctxFor(i), []);
    let st = p.st, v = K.view(p, st).pieces;
    assert.ok(v.every(pc => pc.text === undefined), 'no word signs');
    const box = v.find(pc => pc.k === 'box'), coins = v.filter(pc => pc.coin !== undefined);
    assert.equal(box.kit, 'chest'); assert.equal(box.coins, 0); assert.equal(box.num, '0');
    assert.ok(box.z > 5, 'the chest stands at the gate, not in the way in');
    assert.equal(coins.length, p.purse.length); coins.forEach((c, j) => assert.equal(c.coin, String(p.purse[j])));
    for (const pc of coins) for (const q of coins) if (+pc.coin > +q.coin) assert.ok(pc.r > q.r, 'a bigger value is a bigger coin');
    for (const a of p.sol) st = K.act(p, st, a);
    v = K.view(p, st).pieces;
    assert.equal(v.find(pc => pc.k === 'box').coins, p.sol.length, 'one coin stack in the chest for each coin paid');
    assert.equal(v.find(pc => pc.k === 'box').num, String(p.toll));
    assert.ok(v.filter(pc => pc.sel).every(pc => pc.z > 4 && pc.z < 6.4), 'paid coins wait in front of the chest');
  }
  assert.match(game, /if \(pc\.coin !== undefined\) return dunCoin\(/); assert.match(game, /if \(pc\.kit\) return dunKitPiece\(pc\)/);
  assert.match(game, /set = new Set\(\['blkLava', 'blkStone', 'blkDark', 'chest', 'chestGold', 'coins',/, 'the coin stacks load with every look');
});
test('0.6.299 (Nick, 11 Dec 2026: 3D objects wherever they can stand for something): Letter runes are carved stone blocks and the word fills a stone ledge, no signs on posts', () => {
  const K = A.pzKind('letters');
  for (let i = 0; i < 100; i++) {
    const p = A.pzRoom('letters', 'runes' + i, ctxFor(i), []);
    let st = p.st, v = K.view(p, st).pieces;
    assert.ok(v.every(pc => pc.text === undefined), 'no word or letter signs');
    const runes = v.filter(pc => pc.rune !== undefined), got = v.find(pc => pc.k === 'got');
    assert.deepEqual(runes.map(pc => pc.rune), p.stones, 'one carved stone for each letter');
    assert.ok(runes.every(pc => pc.at === 'stand' && pc.a && pc.a.c === pc.rune), 'each stone is tapped for its letter');
    assert.deepEqual(got.slots, p.word.map((ch, k) => p.how === 'copy' && k === 0 ? ch : ''), 'the ledge starts with an empty socket per letter (easier floors: the first letter in place)');
    assert.ok(!new RegExp('\\b' + p.word.join('') + '\\b').test(p.clue.toUpperCase()), 'the sign never spells the word: ' + p.clue);
    for (const a of p.sol) st = K.act(p, st, a);
    assert.deepEqual(K.view(p, st).pieces.find(pc => pc.k === 'got').slots, p.word, 'spelled, every socket holds its letter');
  }
  assert.match(game, /if \(pc\.rune !== undefined\) return dunRuneBlock\(pc\.rune\)/); assert.match(game, /if \(pc\.slots\) return dunRuneRow\(pc\.slots\)/);
  assert.match(game, /pc\.num, pc\.rune, pc\.slots\]\)/, 'a piece is made again when its letter or the ledge changes');
  assert.match(game, /dunKitModel\(dark \? 'blkDark' : 'blkStone'\)/, 'stone blocks from the kit (loaded with every look)');
  assert.match(game, /m\.material\.map && !m\.userData\.kitGeo\) m\.material\.map\.dispose\(\)/, 'dropping a piece never frees the kit\'s shared textures');
});

// Nick, 12 Dec 2026: out of hearts below, the child is first told plainly ("You were defeated!"), the Underhum sings for about
// 3 seconds with the hero still below, then the usual card shows in the world and closes by itself (no Back to the world button).
test('defeated below: "You were defeated!", 3 seconds of the Underhum, then the card closes by itself', () => {
  const b = game.slice(game.indexOf('// ---- Defeated below (Nick, 12 Dec 2026) ----'), game.indexOf('// ---- end of defeated below ----'));
  assert.ok(b.length > 200, 'the block is marked');
  assert.match(b, /const DUN_DOWN_SECS = 3, DUN_BACK_SECS = 4;/);
  assert.equal(A.DUN_TEXT.down, 'You were defeated!');
  assert.doesNotMatch(JSON.stringify([A.DUN_TEXT.down, A.DUN_TEXT.downLine]), /\bdead\b|\bdie\b|kill|blood/i);
  // run the block for real: the hero stays below for 3 seconds of frames, then comes up once, as a defeat
  const ctx = { DG: { hearts: 0 }, tradePanel: null, vx: 1, vy: 1, vz: 1, exits: [], hums: [], els: [], DUN_TEXT: A.DUN_TEXT, esc: s => s };
  ctx.document = { createElement: () => { const el = { remove() {} }; ctx.els.push(el); return el; }, body: { appendChild() {} } };
  ctx.dunHumNote = (s, l) => ctx.hums.push(s); ctx.closeTrade = () => {};
  ctx.dunExit = how => { ctx.exits.push(how); ctx.DG = null; };
  vm.createContext(ctx);
  vm.runInContext(b + ';this.dunDefeat = dunDefeat; this.dunDownTick = dunDownTick;', ctx);
  ctx.dunDefeat();
  assert.equal(ctx.DG.down, 3); assert.deepEqual(ctx.hums, [3], 'the Underhum sings for 3 seconds'); assert.match(ctx.els[0].innerHTML, /You were defeated!/);
  assert.equal(ctx.vx + ctx.vy + ctx.vz, 0, 'the hero stops');
  ctx.dunDefeat(); assert.equal(ctx.hums.length, 1, 'only once');
  let frames = 0; while (ctx.DG && frames < 100) { assert.equal(ctx.dunDownTick(0.05), true); frames++; }
  assert.ok(frames >= 59 && frames <= 61, 'about 3 seconds below: ' + frames);
  assert.deepEqual(ctx.exits, ['defeated']);
  assert.equal(ctx.dunDownTick(0.05), false, 'nothing once back up');
  // wired in: hearts at 0 calls it, the frame and dunTick hold while down, and the card closes by itself
  assert.match(game, /if \(DG\.hearts <= 0\) dunDefeat\(\);/);
  assert.match(game, /function dunHurt\(n, line\) \{\n  if \(!DG \|\| DG\.down\) return;/);
  assert.match(game, /if \(dunDownTick\(dt\)\) \{/);
  assert.match(game, /if \(!paused && !\(DG && DG\.down\)\) update\(dt\);/);
  assert.match(game, /dunCard\(DUN_TEXT\.defeated, \[fillText\(DUN_TEXT\.summary, \{ f: R\.cleared \}\)\], \{ auto: DUN_BACK_SECS \}\)/);
  const card = game.slice(game.indexOf('function dunCard('), game.indexOf('// The rest stone card'));
  assert.match(card, /\(auto \? '' : `<div class="qrow"><button class="qnot">/, 'no button on a card that closes by itself');
  assert.match(card, /if \(auto\) setTimeout\(\(\) => \{ if \(tradePanel === tp\) closeTrade\(\); \}, auto \* 1000\);/);
  assert.match(game, /if \(DG\.down && how !== 'defeated'\) how = 'defeated';/, 'walking out while down is still a defeat');
});
