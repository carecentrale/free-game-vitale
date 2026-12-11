// The First dive (0.6.183, SPEC-099): a guided first quest you can skip. Who gets the Start here row and the step bar,
// the five steps (rows of TUT_ROWS) and what finishes each one, the First dive's own run (2 Toe-deep floors of hidden number
// code and arrow lock rooms, no lava, no rattlers, no try, no daily slot), the owner's First dive card, the badge, the
// records and the website. The rules are copied out of the game file and run for real, as in dungeons.test.mjs.
// The browser tests "SPEC-099" play it through in the game.   Run:  node --test scripts/tests/first-dive.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';
import { portalPage } from './portal-page.mjs';

const eq = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a === undefined ? null : a)), JSON.parse(JSON.stringify(b === undefined ? null : b)), m);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), guide = read('www/how-to-play.html'), events = read('docs/EVENTS.md');
const plain = s => s.replace(/\/\/.*$/gm, '');
// the world and the dungeon rules
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Intl, Date,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const D = vm.runInContext(game.slice(start, end) + `;({ initWorld, FD, DUN, setDunSettings, dunFloorPlan, dunFloorWalkable, dunFloorKinds, diveOffer, diveStepNow, dunFinished, diveDoneToday, DIVE_KEY,
  dunHeroFrom, dunHeroNew, dunNewDay, dunPoints, PUZZLE_KINDS, DUN_TEXT, DUN_BAND_NAMES })`, ctx);
D.setDunSettings({});
D.initWorld(777);
// the first adventure's rows (the five steps are rows of TUT_ROWS)
const A0 = game.indexOf('// ---- First adventure (0.6.129, SPEC-041) ----'), B0 = game.indexOf('// ---- First adventure on screen ----'), C0 = game.indexOf('// ---- end of first adventure ----');
const rules = game.slice(A0, B0), screen = game.slice(B0, C0);
const V = vm.runInContext(rules + ';({ TUT_ROWS, tutSteps, tutDive, tutLine, tutHint, vitalFrom, VITAL_CARDS, tutBarHtml, tutDunnaFace })', vm.createContext({ Math, Number, JSON, Array, String, isFinite, txt }));
const clean = v => JSON.parse(JSON.stringify(v));

test('who gets it: after Vital\'s adventure, a hero with no finished dungeon run, Dungeons on; a tick for the rest of the day once done', () => {
  const v = o => V.vitalFrom({ adv: 'done', ...o }), f = o => ({ dungeons: true, finished: false, doneToday: false, ...o });
  assert.equal(D.diveOffer(v({}), f()), 'offer');
  assert.equal(D.diveOffer(v({ adv: 'stopped' }), f()), 'offer', 'Vital\'s adventure stopped counts as done');
  assert.equal(D.diveOffer(v({ adv: 'run' }), f()), '', 'not during Vital\'s adventure');
  assert.equal(D.diveOffer(v({ adv: 'new' }), f()), '');
  assert.equal(D.diveOffer(v({}), f({ finished: true })), '', 'a hero who has finished a run never sees it');
  assert.equal(D.diveOffer(v({ dive: 'again' }), f({ finished: true })), 'offer', 'Play the first dive again: any hero');
  assert.equal(D.diveOffer(v({ dive: 'stopped' }), f()), '', 'skipped: the row goes away');
  assert.equal(D.diveOffer(v({}), f({ dungeons: false })), '', 'Dungeons Off: no First dive');
  assert.equal(D.diveOffer(v({}), f({ doneToday: true, finished: true })), 'done', 'finished today: the row shows its tick');
  // finished: points (only a finished run gives them), a team run or a First dive
  assert.equal(D.dunFinished(D.dunHeroNew()), false);
  for (const k of ['points', 'teamRuns', 'fd']) assert.equal(D.dunFinished({ ...D.dunHeroNew(), [k]: 1 }), true, k);
  // the tick goes at the next reset (a new day clears the done list)
  const h = D.dunHeroNew(); h.day = '2026-12-07'; h.done[D.DIVE_KEY + ':clinkety'] = { min: 4 };
  assert.equal(D.diveDoneToday(h), true);
  D.dunNewDay(h, '2026-12-08');
  assert.equal(D.diveDoneToday(h), false);
  // the owner's switch
  D.setDunSettings({ fd_on: 0 }); assert.equal(D.diveOffer(v({}), f()), ''); D.setDunSettings({});
});

test('the step on the bar: one at a time, never while busy; above ground the steps below wait at step 3; below only in the First dive\'s own run', () => {
  const o = x => ({ dungeons: true, finished: false, doneToday: false, busy: false, below: false, fdRun: false, ...x });
  const at = (dstep, x) => D.diveStepNow(V.vitalFrom({ adv: 'done', dstep }), o(x));
  assert.deepEqual([0, 1, 2, 3, 4].map(s => at(s, {})), [0, 1, 2, 2, 2]);
  assert.deepEqual([0, 1, 2, 3, 4].map(s => at(s, { below: true, fdRun: true })), [3, 3, 3, 3, 4]);
  assert.equal(at(3, { below: true }), -1, 'another run below: no bar');
  assert.equal(at(0, { busy: true }), -1, 'a menu or a fight: it waits');
  assert.equal(at(0, { doneToday: true }), -1, 'done: no bar');
});

test('five steps of their own on the same bar, in the spec\'s words; Vital speaks above and Dunna below; each done only by doing it', () => {
  eq(V.tutDive.map(r => r.id), ['first_dive_1', 'first_dive_2', 'first_dive_3', 'first_dive_4', 'first_dive_5']);
  assert.equal(V.tutSteps.length, 9, 'Vital\'s first adventure keeps its nine steps');
  eq(V.tutDive.map(r => [V.tutLine(r, true, {}), V.tutHint(r, true, {})]), [
    ['Something new! Tap the chat button, then Quests.', 'The chat button is glowing.'], ['Tap Go on First dive.', "It's the gold one at the top."],
    ['Walk to the glowing humstone, then tap Enter.', 'Follow the yellow arrow.'], ['Every room is a puzzle. Find the clue and open the door!', 'Look at the walls. Stuck? Tap Hint.'],
    ['Find the chest at the bottom and open it!', 'Take the stairs down.']]);
  assert.equal(V.tutLine(V.tutDive[0], false, {}), 'Something new! Click the chat button, then Quests.');
  for (const r of V.tutDive) assert.ok(!/\b(tap|finger)\b/i.test(V.tutLine(r, false, {}) + ' ' + V.tutHint(r, false, {})), 'computer wording speaks of touch: ' + r.id);
  eq(V.tutDive.map(r => r.speaker || 'vital'), ['vital', 'vital', 'vital', 'dunna', 'dunna']);
  eq(V.tutDive.map(r => !!r.below), [false, false, false, true, true]);
  eq(V.tutDive.map(r => !!r.noNext), [false, false, true, false, true], 'no Next on the way down or the chest');
  const does = { first_dive_1: { type: 'quests' }, first_dive_2: { type: 'firstdive' }, first_dive_3: { type: 'below', fd: true }, first_dive_4: { type: 'door', fd: true }, first_dive_5: { type: 'chest', fd: true } };
  const all = Object.values(does);
  for (const r of V.tutDive) {
    for (let k = 0; k < 300; k++) assert.equal(r.done({}, { type: 'tick', f: {} }), false, r.id + ' was done by waiting');
    for (const ev of all) assert.equal(r.done({}, ev), ev === does[r.id], r.id + ' and ' + ev.type);
    if (does[r.id].fd) assert.equal(r.done({}, { ...does[r.id], fd: false }), false, r.id + ' in another run');
  }
  assert.match(V.tutBarHtml({ face: V.tutDunnaFace(), line: 'x', hint: '', i: 3, n: 5 }), /aria-label="Step 4 of 5"[\s\S]*4 of 5/);
  assert.match(screen, /const TUT_SPEAKERS = \{ vital: \{ name: 'Vital', face: tutFace \}, dunna: \{ name: 'Dunna Deepwick', face: tutDunnaFace \} \}/, 'a speaker field, Vital by default');
  eq(clean(V.VITAL_CARDS.dive), { text: 'Your first dive! New quests wait here every day.', big: ['OK', 'ok'] });
  // the same engine: no step picked by its id, no timer
  assert.ok(!/\.id [!=]== '/.test(plain(screen)));
  assert.ok(!/setTimeout|setInterval/.test(plain(screen)));
});

test('the device keeps the step reached and whether it was skipped, nothing else; the records are the existing four kinds with ids first_dive_1 to 5', () => {
  eq(V.vitalFrom({ adv: 'done', dive: 'again', dstep: 2 }), { ...V.vitalFrom(null), adv: 'done', dive: 'again', dstep: 2 });
  for (const bad of [{ dive: 'x' }, { dive: 7, dstep: 'a' }]) { const r = V.vitalFrom(bad); eq([r.dive, r.dstep], ['new', 0]); }
  const dive = screen.slice(screen.indexOf('// ---- The First dive\'s steps'), screen.indexOf('// What to do next: the goal arrow'));
  const kinds = [...new Set([...plain(dive).matchAll(/logEvent\('([a-z_]+)'/g)].map(m => m[1]))].sort();
  eq(kinds, ['tutorial_again', 'tutorial_done', 'tutorial_skipped', 'tutorial_step'], 'no new record kind');
  for (const k of kinds) assert.match(events, new RegExp('\\| `' + k + '` \\|[^\\n]*first_dive'), k + ' lists the First dive ids in docs/EVENTS.md');
  assert.ok(!/localStorage|fetch\(|sb\.|<input|<textarea|href=/.test(plain(dive)), 'kept under kidsgame.vital only, nothing sent or typed');
});

test('the First dive\'s run: 2 Toe-deep floors, only hidden number code and arrow lock rooms, no lava, no rattlers, no secret room, plain rooms; every floor can be walked', () => {
  let kinds = new Set(), floors = 0;
  for (let n = 0; n < 60; n++) for (const floor of [1, 2]) {
    for (const setting of ['gentle', 'bold', 'daring']) {
      const P = D.dunFloorPlan({ seed: 777 + n, dun: ['clinkety', 'hearthollow', 'runeround'][n % 3], day: '2026-12-08', floor, setting, math: 20, words: 5, last: 2, fd: true });
      floors++;
      for (const rm of P.rooms) if (rm.type === 'puzzle') { kinds.add(rm.kind); assert.deepEqual(Object.keys(rm.mods), [], 'a plain room'); }
      assert.ok(!P.props.some(p => p.t === 'monster' && p.rattler), 'a rattler in ' + setting);
      assert.ok(!P.rooms.some(r => r.kind === 'lava' || r.lava), 'lava');
      assert.equal(P.secret, null);
      assert.equal(P.props.some(p => p.t === 'chest'), floor === 2, 'the chest on the last floor');
      assert.ok(D.dunFloorWalkable(P).ok);
    }
  }
  eq([...kinds].sort(), ['arrow', 'code']);
  assert.ok(floors > 300);
  // the same seed and day give the same rooms (every device decides the same); not the same as a normal run's
  const o = { seed: 9, dun: 'clinkety', day: '2026-12-08', floor: 1, setting: 'bold', math: 20, words: 5, last: 2, fd: true };
  eq(D.dunFloorPlan(o).kinds, D.dunFloorPlan(o).kinds);
  // the owner's room kinds
  D.setDunSettings({ fd_arrow: 0 }); eq(D.FD.kinds, ['code']);
  D.setDunSettings({ fd_arrow: 0, fd_code: 0 }); eq(D.FD.kinds, ['code'], 'both off: the hidden number code');
  D.setDunSettings({ fd_floors: 3, fd_band: 2, fd_hint: 90, fd_badge: 0 }); eq([D.FD.floors, D.FD.band, D.FD.hint, D.FD.badge], [3, 1, 90, 0]);
  D.setDunSettings({}); eq([D.FD.on, D.FD.floors, D.FD.band, D.FD.kinds, D.FD.hint, D.FD.badge], [1, 2, 0, ['code', 'arrow'], 60, 1]);
  // the reward: a 10-minute run's points from the band it starts in
  assert.equal(D.dunPoints(10, 0, 0), 10);
});

test('wired into the game: no try, no daily slot, no Golden glow; the hint after 60 seconds; the steps\' events; the badge without gems; Settings', () => {
  const world = game.slice(game.indexOf('// ---- Quest dungeons in the world (0.6.163, EPIC-8) ----'), game.indexOf('// ---- end of quest dungeons in the world ----'));
  assert.match(world, /if \(dunHero\.tries >= DUN\.tries && !fd\)/);
  assert.match(world, /if \(!fd\) \{ dunHero\.tries\+\+; if \(!dunHero\.entered\.includes\(id\)\) dunHero\.entered\.push\(id\); \}/);
  assert.match(world, /if \(!fd\) dunLog\('tries_used'/);
  assert.match(world, /DG\.fd \? FD\.hint : DUN\.hintSec/);
  assert.match(world, /if \(DG\.q\) \{ if \(DG\.q\.label === 'sp'/, 'only a quest of the list counts toward the Golden glow (the First dive has no q)');
  assert.match(world, /if \(fd\) \{ first = DUN\.bandFloors\[Math\.min\(FD\.band, dunSettingBand\(setting\)\)\]; last = first \+ FD\.floors - 1; q = null; \}/, 'the grown-up\'s ceiling applies');
  for (const ev of ["tutEvent('quests')", "tutEvent('below', { fd: !!DG.fd })", "tutEvent('door', { fd: !!DG.fd })", "tutEvent('chest', { fd: !!DG.fd })"]) assert.ok(game.includes(ev), ev);
  assert.match(screen, /tutEvent\('firstdive'\)/);
  assert.match(world, /if \(DG\.fd\) dunHero\.fd = \(dunHero\.fd \|\| 0\) \+ 1;/);
  assert.match(game, /\{ id: 'firstdive', nogems: true, levels: \(\) => \[1\]/);
  assert.match(game, /const badgeGems = \(s, i\) => s\.counter \? 0 : s\.nogems \? 0 :/);
  assert.match(game, /id="diveAgainBtn"[^>]*>\$\{txtK?\('Play the first dive again'\)\}</);
  assert.match(game, /try \{ diveBelowTick\(dt\); \}/, 'the steps go on below');
  // the row: Start here above Today's quests, gold, Go, the skip link, the tick
  assert.match(world, /return dunNowHtml\(\) \+ fdHtml \+ `<div class="qh">\$\{DUN_TEXT\.today3\}<\/div>`/);
  eq([D.DUN_TEXT.startHere, D.DUN_TEXT.fdTitle, D.DUN_TEXT.fdSkip], ['Start here', '⭐ First dive', 'I know how. Skip the first dive']);
  assert.equal(D.DUN_TEXT.fdLine.replace('{band}', D.DUN_BAND_NAMES[0]).replace('{n}', 2), 'Vital and Dunna show you how. Toe-deep, 2 floors, about 10 min');
  assert.ok(!/\b(error|fail)/i.test(Object.values(D.DUN_TEXT).filter(t => typeof t === 'string').join(' ')), 'no "error" or "fail" in the words');
});

test('the owner\'s First dive card: the same rows in the game and the admin page, logged like the other cards', () => {
  for (const k of ['fd_on', 'fd_floors', 'fd_band', 'fd_code', 'fd_arrow', 'fd_hint', 'fd_badge']) {
    assert.match(game, new RegExp("\\['" + k + "', 'firstdive'")); assert.match(admin, new RegExp("\\['" + k + "', 'firstdive'"));
  }
  assert.match(admin, /\['firstdive', 'First dive \(owner only\)', \[\]\]/);
});

test('the guide (part 23 box, part 2 pointer, part 28 Settings line), the help centre and What is new show the First dive', () => {
  assert.match(guide, /<h3>Your first dive in 5 steps<\/h3>/);
  for (const t of ['New to dungeons? Tap &#11088; <strong>First dive</strong> on the Quests tab and Vital and Dunna will show you.', 'Open your quests:', 'Pick one and tap Go.', 'Step in:', 'Solve the rooms:', 'Find the chest:',
    'Want to stop early? Tap Walk out and keep your dungeon bag.', 'Finish today\'s quests and the special quest to glow gold until midnight.', 'Nothing in the dungeons can be bought. More in',
    '<h3>More about dungeons</h3>', '<h4>The Quests tab</h4>', '<h4>Finding humstones</h4>', '<h4>Hearts, the bag and rest stones</h4>', '<h4>The puzzles</h4>', '<h4>Team dungeons</h4>', '<h4>Dungeon points and leaderboards</h4>',
    'After the adventure, try &#11088; First dive on the Quests tab', '<strong>Play the first dive again</strong>'])
    assert.ok(guide.includes(t), 'the guide does not say: ' + t);
  const help = JSON.parse(read('www/data/help.json')).articles;
  const t = help.find(a => a.title === 'How do I start my first dungeon?'), u = help.find(a => a.title === 'I skipped the First dive. Can I get it back?');
  assert.ok(t && u && !t.hidden && !u.hidden);
  assert.match(u.text.join(' '), /Settings, Play the first dive again/);
  assert.match(read('www/release-notes.html'), /New: First dive! Vital and Dunna show you your first dungeon, step by step\. Already know how\? Skip it\./);
});
