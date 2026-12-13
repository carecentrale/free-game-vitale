// Vital's first adventure (0.6.129, SPEC-041 version 4): the steps and lessons list, their words, what counts as done,
// when a first-time lesson may start, what the device remembers, the bar and the cards, and the privacy rules.
// The list and its rules are read from the game file and run for real. No browser needed (the browser tests play it).
// Run from the repository root:  node --test scripts/tests/first-adventure.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const A = '// ---- First adventure (0.6.129, SPEC-041) ----', B = '// ---- First adventure on screen ----', C = '// ---- end of first adventure ----';
const a = game.indexOf(A), b = game.indexOf(B), c = game.indexOf(C);
if (a < 0 || b < a || c < b) throw new Error('first adventure marks not found in the game file');
const rules = game.slice(a, b), screen = game.slice(b, c), plain = s => s.replace(/\/\/.*$/gm, '');
const names = '({ tutYieldsArrow, TUT_ROWS, TUT_MAX_STEPS, TUT_HINT_BIG, TUT_NEXT, TUT_SAFE, LESSON_GAP, LESSON_MAX, PAL_VISIT, PAL_FAR, CASTLE_ARROW_S, CASTLE_ARROW_NEAR, VITAL_FRIEND_AFTER, VITAL_KEY, VITAL_CARDS, VITAL_SAYS, tutSteps, tutLessons, tutLine, tutHint, tutSpoken, vitalFrom, tutLessonDue, tutBarHtml, vitalCardHtml, vitalCardSpoken })';
// SPEC-168: lock-on is on unless a test says so; no controller is used unless a test says so
const load = (src, ctx = {}) => vm.runInContext(src + '\n;' + names, vm.createContext({ txt, Math, Number, JSON, Array, String, isFinite, lockAllowed: () => true, ctlUsed: false, ...ctx }));
const V = load(rules);
const clean = v => JSON.parse(JSON.stringify(v));

test('nine steps, in the spec\'s order and words, in touch wording and in computer wording; never more than ten', () => {
  assert.equal(V.TUT_MAX_STEPS, 10);
  assert.ok(V.tutSteps.length <= V.TUT_MAX_STEPS);
  assert.deepEqual(clean(V.tutSteps.map(r => r.id)), ['walk', 'turn', 'jump', 'dig', 'gem', 'build', 'bag', 'sword', 'finish']);
  const lines = ts => V.tutSteps.map(r => [V.tutLine(r, ts, {}), V.tutHint(r, ts, {})]);
  assert.deepEqual(clean(lines(true)), [
    ['Walk to the flag.', 'Push the thumb stick.'], ['Turn around to find me!', 'Drag sideways with a finger.'], ['Jump up on the block.', 'Tap JUMP.'],
    ['Dig the glowing block.', 'Choose the pickaxe. Hold a finger on the block.'], ['Something sparkles! Dig it to find a gem.', ''],
    ['Now build! Choose a block and tap the ground.', ''], ['Open your bag to see your things.', 'Tap Bag.'],
    ['Tap LOCK to lock on to a straw target, then hit it with your sword. Tap LOCK again for the next one!', 'Choose the sword. Tap LOCK, then tap.'], ['You did it! Here are 5 gems.', '']]);
  assert.deepEqual(clean(lines(false)), [
    ['Walk to the flag.', 'Use W A S D.'], ['Turn around to find me!', 'Drag sideways with the mouse.'], ['Jump up on the block.', 'Press Space.'],
    ['Dig the glowing block.', 'Choose the pickaxe. Hold the mouse button on the block.'], ['Something sparkles! Dig it to find a gem.', ''],
    ['Now build! Choose a block and click the ground.', ''], ['Open your bag to see your things.', 'Press B.'],
    ['Lock on to a straw target, then hit it with your sword. Press R again for the next one!', 'Choose the sword. Press R, then click.'], ['You did it! Here are 5 gems.', '']]);
  const bag = V.tutSteps[6], walk = V.tutSteps[0];
  assert.equal(V.tutLine(bag, true, { half: true }), 'Close it again.');
  assert.equal(V.tutHint(bag, true, { half: true }), '');
  assert.equal(V.tutLine(walk, false, { alt: true }), 'Walk to me!');
  for (const ts of [true, false]) for (const [line, hint] of lines(ts)) {
    assert.ok((line.split(/\s+/).length <= 11 || /lock on/i.test(line)) && hint.split(/\s+/).length <= 10, 'not short: ' + line + ' / ' + hint);   // SPEC-168's step 8 words are the spec's
    assert.ok(!/[<>&]/.test(line + hint));
    if (ts) assert.ok(!/\b(click|mouse|press [A-Z])\b/i.test(line + ' ' + hint), 'touch wording speaks of a mouse or key: ' + line + ' ' + hint);
    else assert.ok(!/\b(tap|finger|thumb stick)\b/i.test(line + ' ' + hint), 'computer wording speaks of touch: ' + line + ' ' + hint);
  }
  assert.deepEqual(clean(V.tutSteps.map(r => r.gems || 0)), [0, 0, 0, 0, 1, 0, 0, 0, 5], '1 gem at step 5 and 5 at the end');
  // SPEC-168: with a controller, the controller's words (no hint); with lock-on off, the straw targets without LOCK
  const P = load(rules, { ctlUsed: true }), sw = P.tutSteps[7];
  assert.equal(P.tutLine(sw, true, {}), 'Press R3 to lock on, then hit with R2. Press R3 again for the next one!');
  assert.equal(P.tutLine(sw, false, {}), 'Press R3 to lock on, then hit with R2. Press R3 again for the next one!');
  assert.equal(P.tutHint(sw, false, {}), '');
  assert.equal(P.tutLine(P.tutSteps[0], false, {}), 'Walk to the flag.', 'rows with no controller words keep theirs');
  const O = load(rules, { lockAllowed: () => false }), so = O.tutSteps[7];
  assert.deepEqual([O.tutLine(so, true, {}), O.tutHint(so, true, {}), O.tutHint(so, false, {})], ['Try your sword on the straw targets. Monsters never hurt you.', 'Choose the sword and tap a target.', 'Choose the sword and click a target.']);
  assert.equal(sw.glow, 'lock', 'the LOCK button glows (TUT_GLOW)');
  assert.equal(sw.mark, 'target');
  assert.deepEqual(clean(V.VITAL_SAYS), { done: 'Well done!', walk: 'I will walk with you!', bye: 'Have fun! Call me back any time.' });
});

test('a step is done only by doing it: its own action, never a tick of the clock, never another action', () => {
  const f = { at: () => false, on: () => false, vitalSeen: false, turned: 0 }, tick = { type: 'tick', f };
  const others = [{ type: 'dig', x: 9, y: 9, z: 9 }, { type: 'place' }, { type: 'bag', open: false }, { type: 'drop' }, { type: 'quiz' }, { type: 'seller' }];
  const mark = { x: 1, y: 2, z: 3 };
  const does = {
    walk: S => V.tutSteps[0].done(S, { type: 'tick', f: { ...f, at: (m, r) => m === S.mark && r === 1.6 } }),
    turn: S => V.tutSteps[1].done(S, { type: 'tick', f: { ...f, vitalSeen: true, turned: 0.4 } }),
    jump: S => V.tutSteps[2].done(S, { type: 'tick', f: { ...f, on: m => m === S.mark } }),
    dig: S => V.tutSteps[3].done(S, { type: 'dig', ...mark }),
    gem: S => V.tutSteps[4].done(S, { type: 'dig', ...mark }),
    build: S => V.tutSteps[5].done(S, { type: 'place' }),
    bag: S => V.tutSteps[6].done(S, { type: 'bag', open: true }) === false && S.half === true && V.tutSteps[6].done(S, { type: 'bag', open: false }),
    sword: S => [0, 0, 0, 1, 1].every(t => !V.tutSteps[7].done(S, { type: 'hit', t })) && V.tutSteps[7].done(S, { type: 'hit', t: 1 }),   // SPEC-168: both targets, 3 hits each
    finish: S => V.tutSteps[8].done(S, { type: 'ok' }),
  };
  for (const row of V.tutSteps) {
    const S = { mark };
    for (let k = 0; k < 500; k++) assert.equal(row.done(S, tick), false, row.id + ' was done by waiting');
    for (const ev of others) if (!(row.id === 'build' && ev.type === 'place')) assert.equal(row.done(S, ev), false, row.id + ' was done by ' + ev.type);
    assert.equal(does[row.id]({ mark }), true, row.id + ' is not done by its own action');
  }
  // SPEC-168: six hits on one straw target are not enough: both are hit 3 times
  { const S = {}; for (let k = 0; k < 6; k++) assert.equal(V.tutSteps[7].done(S, { type: 'hit', t: 0 }), false, 'one target hit ' + (k + 1) + ' times'); assert.equal(V.tutSteps[7].done(S, { type: 'hit', t: 1 }), false); assert.equal(V.tutSteps[7].done(S, { type: 'hit', t: 1 }), false); assert.equal(V.tutSteps[7].done(S, { type: 'hit', t: 1 }), true); }
  // Vital on the screen is not enough for step 2: the child has to have turned the view
  assert.equal(V.tutSteps[1].done({}, { type: 'tick', f: { ...f, vitalSeen: true, turned: 0.1 } }), false);
  // closing the bag without having opened it in this step does not count
  assert.equal(V.tutSteps[6].done({}, { type: 'bag', open: false }), false);
  // nothing in the feature runs on a timer or counts down
  assert.ok(!/setTimeout|setInterval|countdown/i.test(plain(rules + screen)), 'a timer in the first adventure');
  assert.deepEqual([V.TUT_HINT_BIG, V.TUT_NEXT], [60, 120], 'the larger hint after a minute, the Next button after two');
});

test('seven first-time lessons, in the spec\'s words, each starting only when its moment comes (lock-on: SPEC-168)', () => {
  assert.deepEqual(clean(V.tutLessons.map(r => r.id)), ['swim', 'bagfull', 'quiz', 'home', 'save', 'market', 'lockon']);
  assert.deepEqual(clean(V.tutLessons.map(r => V.tutLine(r, true, {}))), [
    'In water, hold JUMP to swim up.', 'Your bag is full! Open it and tap Drop to make room.', 'Look, a friend with a ?! Walk to it and tap it.',
    'Far from home? The purple Travel button takes you back to the start.', 'Your game saves by itself. Next time, tap Load my game.', 'This castle has a market! Walk to a seller and tap them.', 'Tap LOCK to lock on to a monster. Tap it again for the next one.']);
  assert.deepEqual(clean(V.tutLessons.map(r => V.tutLine(r, false, {}))), [
    'In water, hold Space to swim up.', 'Your bag is full! Open it and click Drop to make room.', 'Look, a friend with a ?! Walk to it and click it.',
    'Far from home? The purple Travel button takes you back to the start.', 'Your game saves by itself. Next time, tap Load my game.', 'This castle has a market! Walk to a seller and click them.', 'Press R to lock on to a monster. Press it again for the next one.']);
  assert.equal(load(rules, { ctlUsed: true }).tutLine(V.tutLessons[6], false, {}), 'Press R3 to lock on to a monster. Press it again for the next one.');
  const none = { deep: false, bagFull: false, quizFriend: false, fromStart: 150, played: 299, courtyard: false, lockNear: false };
  const when = { swim: { deep: true }, bagfull: { bagFull: true }, quiz: { quizFriend: true }, home: { fromStart: 150.5 }, save: { played: 300 }, market: { courtyard: true }, lockon: { lockNear: true } };
  for (const row of V.tutLessons) {
    assert.equal(!!row.starts(none), false, row.id + ' starts with nothing happening');
    assert.equal(!!row.starts({ ...none, ...when[row.id] }), true, row.id + ' does not start at its moment');
    for (const other of V.tutLessons) if (other !== row) assert.equal(!!row.starts({ ...none, ...when[other.id] }), false, row.id + ' starts at the moment of ' + other.id);
  }
  const L = id => V.tutLessons.find(r => r.id === id);
  // done when: rises 2 blocks in the water or leaves it; drops something; opens the friend's question; OK; OK; opens a seller's panel
  let S = {};
  assert.equal(L('swim').done(S, { type: 'tick', f: { water: true, y: 5 } }), false);
  assert.equal(L('swim').done(S, { type: 'tick', f: { water: true, y: 6.9 } }), false);
  assert.equal(L('swim').done(S, { type: 'tick', f: { water: true, y: 7 } }), true);
  assert.equal(L('swim').done({}, { type: 'tick', f: { water: false, y: 5 } }), true);
  assert.deepEqual(['bagfull', 'quiz', 'home', 'save', 'market'].map(id => ['drop', 'quiz', 'ok', 'ok', 'seller'].map(type => L(id).done({}, { type }))),
    [[true, false, false, false, false], [false, true, false, false, false], [false, false, true, true, false], [false, false, true, true, false], [false, false, false, false, true]]);
  for (const id of ['bagfull', 'quiz', 'home', 'save', 'market', 'lockon']) assert.equal(L(id).done({}, { type: 'tick', f: {} }), false, id + ' was done by waiting');
  assert.deepEqual([L('lockon').done({}, { type: 'lock' }), L('lockon').done({}, { type: 'hit' }), L('lockon').doneBy], [true, false, 'lock'], 'the lock-on lesson is done by the first lock, shown or not');
  assert.deepEqual(clean(V.tutLessons.filter(r => r.ok).map(r => r.id)), ['home', 'save'], 'only these two end with OK');
});

test('lessons come only after the adventure, with the switch on, one every two minutes, three in a visit, never while the child is busy', () => {
  const f = { bagFull: true, deep: false, quizFriend: false, fromStart: 0, played: 0, courtyard: false, busy: false }, run = { count: 0, gap: 0 };
  const due = (v, ff = f, r = run) => { const row = V.tutLessonDue(V.vitalFrom(v), ff, r); return row ? row.id : null; };
  assert.deepEqual([V.LESSON_GAP, V.LESSON_MAX], [120, 3]);
  assert.equal(due({ adv: 'done' }), 'bagfull');
  assert.equal(due({ adv: 'stopped' }), 'bagfull');
  assert.equal(due({ adv: 'new' }), null);
  assert.equal(due({ adv: 'run', step: 4 }), null, 'a lesson during the first adventure');
  assert.equal(due({ adv: 'done', on: false }), null, 'a lesson with Tips from Vital off');
  assert.equal(due({ adv: 'done' }, { ...f, busy: true }), null, 'a lesson in a fight, a quiz or a menu');
  assert.equal(due({ adv: 'done' }, f, { count: 0, gap: 0.1 }), null, 'two lessons within two minutes');
  assert.equal(due({ adv: 'done' }, f, { count: 3, gap: 0 }), null, 'a fourth lesson in one visit');
  assert.equal(due({ adv: 'done', les: ['bagfull'] }), null, 'a lesson a second time');
  assert.equal(due({ adv: 'done', les: ['bagfull'] }, { ...f, deep: true, courtyard: true }), 'swim', 'one at a time, in the list\'s order');
  // busy means: a fight in the last 5 seconds, a quiz, any menu or panel, the Playing together card, a story card
  assert.match(screen, /busy: Date\.now\(\) - lastFightAt < 5000 \|\| !!fight \|\| !!quizPanel \|\| anyPanelOpen\(\) \|\| togetherCardOpen \|\| storyOpen\(\)/);
});

test('grows with the game: a new row works with no other change', () => {
  const more = rules.replace("    starts: f => f.courtyard, gone: f => !f.courtyard, done: (S, ev) => ev.type === 'seller' },\n",
    "    starts: f => f.courtyard, gone: f => !f.courtyard, done: (S, ev) => ev.type === 'seller' },\n" +
    "  { id: 'torch', kind: 'lesson', touch: 'It is dark! Tap your torch.', keys: 'It is dark! Press T.', ok: true, starts: f => f.dark, done: (S, ev) => ev.type === 'ok' },\n");
  assert.notEqual(more, rules, 'the end of the list was not found');
  const W = load(more), v = W.vitalFrom({ adv: 'done', les: ['torch', 'nonsense'] });
  assert.equal(W.tutLessons.length, 8);
  assert.deepEqual(clean(v.les), ['torch'], 'the device remembers the new lesson');
  const row = W.tutLessonDue(W.vitalFrom({ adv: 'done' }), { dark: true }, { count: 0, gap: 0 });
  assert.equal(row.id, 'torch');
  assert.equal(W.tutLine(row, false, {}), 'It is dark! Press T.');
  assert.match(W.tutBarHtml({ line: W.tutLine(row, true, {}), hint: '', i: -1, n: 9, ok: true }), /It is dark! Tap your torch\..*data-tut="ok"/s);
  // on screen, a row's glow and mark are looked up by key, and its done() is asked: no step or lesson is named in the code
  assert.ok(!/\.id [!=]== '/.test(plain(screen)), 'a step or lesson is picked out by its id in the code that runs the list');
  assert.match(screen, /TUT_GLOW\[tut\.row\.glow\]\(\)/); assert.match(screen, /TUT_MARK\[tut\.row\.mark\]\(tut\.S\)/);
});

test('what the device remembers is read safely, and nothing else is kept', () => {
  const blank = { on: true, adv: 'new', step: 0, les: [], pal: 'rest', asked: false, paid: false, t: 0, dive: 'new', dstep: 0 };   // dive, dstep: the First dive (0.6.183, SPEC-099)
  for (const bad of [undefined, null, 'x', 7, []]) assert.deepEqual(clean(V.vitalFrom(bad)), blank);
  assert.deepEqual(clean(V.vitalFrom({ on: false, adv: 'run', step: 4, les: ['save', 'swim', 'x'], pal: 'with', asked: true, paid: true, t: 61.4, name: 'Sam', seen: 7 })),
    { on: false, adv: 'run', step: 4, les: ['swim', 'save'], pal: 'with', asked: true, paid: true, t: 61, dive: 'new', dstep: 0 });
  assert.deepEqual(clean(V.vitalFrom({ dive: 'again', dstep: 3 })), { ...blank, dive: 'again', dstep: 3 });
  assert.deepEqual(clean(V.vitalFrom({ dive: 'stopped', dstep: 99 })), { ...blank, dive: 'stopped', dstep: 4 });
  assert.deepEqual(clean(V.vitalFrom({ dive: 'run', dstep: -1 })), blank);
  assert.deepEqual(clean(V.vitalFrom({ adv: 'gone', step: 99, pal: 'x', t: -5 })), { ...blank, step: 8 });
  // a child who had the old tips keeps the switch setting; the tips themselves are gone
  assert.deepEqual(clean(V.vitalFrom({ on: false, seen: 12, ask: true, skip: 2 })), { ...blank, on: false });
  assert.ok(!/VITAL_TIPS|vitalTipText|tipNoMore|vitalVisit/.test(game), 'the 12 tips are retired');
  assert.equal(V.VITAL_KEY, 'kidsgame.vital');
  const keys = [...plain(rules + screen).matchAll(/localStorage\.(?:get|set)Item\(([^,)]+)/g)].map(m => m[1]);
  assert.deepEqual([...new Set(keys)], ['VITAL_KEY'], 'kept on the device under one key only');
  // not in the saved game or the cloud save, nothing sent, nothing typed, no link out
  const save = game.slice(game.indexOf('function saveGame() {'), game.indexOf('function startSlot() {'));
  assert.ok(!/\bvital\b/.test(save), 'the adventure\'s progress is in the saved game');
  assert.ok(!/fetch\(|sb\.|sendSync|channel\.send|XMLHttpRequest|<input|<textarea|contenteditable|href=|window\.open/.test(plain(rules + screen)), 'the first adventure sends, asks to type or links out');
});

test('the seven record kinds hold ids only and are listed in docs/EVENTS.md', () => {
  const events = read('docs/EVENTS.md');
  const kinds = [...new Set([...plain(screen).matchAll(/log(?:Event|Once)\('([a-z_]+)'/g)].map(m => m[1]))].sort();
  assert.deepEqual(kinds, ['lesson_done', 'tutorial_again', 'tutorial_done', 'tutorial_read', 'tutorial_skipped', 'tutorial_step', 'vital_away']);
  for (const k of kinds) assert.match(events, new RegExp('\\| `' + k + '` \\|[^\\n]*SPEC-041[^\\n]*"Gameplay records" \\|'), k + ' is not listed with its privacy row');
  const details = [...plain(screen).matchAll(/log(?:Event|Once)\('[a-z_]+', ([^)]*)\)/g)].map(m => m[1]);
  for (const d of details) assert.ok(/^(''|'away'|'back'|'offer'|id|row\.id \+ \(how \? ' ' \+ how : ''|tut\.row\.id|kind === 'next' \? 'next card' : kind \+ ' card')$/.test(d), 'a record holds more than an id: ' + d);
});

test('the bar: one line and a hint, dots and stars, Read to me only where the device has a voice, Skip on steps, OK and Next when due', () => {
  const bar = o => V.tutBarHtml({ line: 'Dig the glowing block.', hint: 'Choose the pickaxe.', i: 3, n: 9, ...o });
  let h = bar({});
  assert.match(h, /class="tline">Dig the glowing block\.</); assert.match(h, /class="thint">Choose the pickaxe\.</);
  assert.equal((h.match(/class="star"/g) || []).length, 3, 'a star for each step done');
  assert.equal((h.match(/<i[ >]/g) || []).length, 9); assert.match(h, /aria-label="Step 4 of 9"/); assert.match(h, />4 of 9</);
  assert.match(h, /data-tut="skip">Skip</);
  assert.ok(!/data-tut="(read|next|ok)"/.test(h));
  assert.match(bar({ voice: true }), /data-tut="read">[^<]*Read to me</);
  assert.match(bar({ next: true }), /data-tut="next">Next</);
  assert.match(bar({ big: true }), /class="thint big"/);
  h = bar({ i: -1, ok: true });
  assert.match(h, /data-tut="ok">OK</); assert.ok(!/data-tut="skip"|class="star"|<i[ >]/.test(h), 'a lesson has no dots and no Skip');
  assert.match(V.tutBarHtml({ line: 'a <b> & c', hint: '', i: 0, n: 9 }), /a &lt;b&gt; &amp; c/);
  assert.match(screen, /if \(what === 'read'\) \{ if \(storyRead\(tut\.spoken\)\) logOnce\('tutorial_read', tut\.row\.id\); \}/, 'Read to me reads only on a tap');
  assert.match(screen, /voice: storyVoice\(\)/, 'the button is hidden on a device with no voice');
});

test('the cards: start, Stop the help adventure? with its tick box, Shall I go and rest, What to do next, and the one-time offer', () => {
  const C = clean(V.VITAL_CARDS);
  assert.deepEqual([C.start.text, C.start.big[0], C.start.small[0]], ["Hi! I am Vital. Let's go on your first adventure!", "Let's go", 'Skip']);
  assert.deepEqual([C.stop.text, C.stop.tick, C.stop.big[0], C.stop.small[0]], ['Stop the help adventure?', 'I know how to play. Skip the rest.', 'Keep going', 'Stop']);
  assert.deepEqual([C.rest.text, C.rest.big[0], C.rest.small[0], C.rest.note], ['Shall I go and rest for a while?', 'Stay with me', 'Go and rest', 'You can call Vital back in Settings.']);
  assert.deepEqual([C.offer.text, C.offer.big[0], C.offer.small[0]], ['Want to try the first adventure?', 'Yes', 'Not now']);
  assert.deepEqual([C.next.text, C.next.big[0], ...C.next.goals.map(g => g[1])], ['Here is what adventurers do:', 'OK', 'Find a castle. Follow the arrow! Castles have a market and missions.',
    'Answer a quiz friend. A friend with a ? gives gems for a right answer.', 'Dig for gems and get stronger. The more you dig and fight, the more your powers grow.',
    'Visit Captain Gusterby at a Lanternmast for your free first sky ticket.']);   // SPEC-073 (0.6.140): a card goal, not a tenth step
  let h = V.vitalCardHtml('stop', {});
  assert.match(h, /role="checkbox" aria-checked="false"/); assert.match(h, /class="tsmall off" data-vc="stop" aria-disabled="true">Stop</);
  h = V.vitalCardHtml('stop', { ticked: true });
  assert.match(h, /aria-checked="true"/); assert.match(h, /class="tsmall" data-vc="stop">Stop</);
  assert.match(screen, /if \(what === 'stop' && !tutRun\.ticked\) return;/, 'Stop works only when the box is ticked');
  assert.ok(!/data-vc="read"/.test(V.vitalCardHtml('next', {}))); assert.match(V.vitalCardHtml('next', { voice: true }), /data-vc="read"/);
  assert.equal(V.vitalCardSpoken('rest'), 'Shall I go and rest for a while? You can call Vital back in Settings.');
  for (const k of Object.keys(C)) assert.ok(!/<input|<textarea|<select|href=/.test(V.vitalCardHtml(k, { voice: true, ticked: true })), k + ' card: somewhere to type or a link');
});

test('wired into the game: one start, the safe start, the one arrow, Esc, Settings, the Activity log, the warm look', () => {
  // one start, not two: the arrival cards mark the start; the start card shows only when there were none
  assert.match(game, /tutNewGame\(wiz\.mode\);[^\n]*\n  paused = false;\n  saveGame\(\);\n  await storyArrival\(/);
  assert.match(game, /tutRun\.arrived = true;/);
  assert.match(screen, /else if \(vital\.adv === 'run'\) tutRun\.hold = tutRun\.fresh && !tutRun\.arrived && vital\.step === 0;/);
  assert.match(screen, /if \(!tutRun\.joined && vital\.adv === 'new'\) \{ vital\.adv = 'run';/, 'a joined friend\'s world does not start it');
  assert.match(screen, /if \(!alone\) \{ if \(tutRunning\(\)\) \{ tutMarkClear\(\); tut = null; tutBarDraw\(\); \} \}/, 'in a shared world the adventure waits');
  // a device that already had saved games is asked once
  assert.match(screen, /if \(vital\.adv === 'new' && !tutRun\.fresh\) tutRun\.offer = 3;/);
  assert.match(screen, /vital\.asked = true; vitalSave\(\); palNeed\('come'\); vitalCard\('offer'\);/);
  // the safe start: no monster within 20 blocks, no quiz friend, the first one 20 seconds after the end
  assert.deepEqual([V.TUT_SAFE, V.VITAL_FRIEND_AFTER], [20, 20]);
  assert.match(game, /< \(tutSafe\(\) \? TUT_SAFE \+ 2 : 6\)/);
  assert.match(screen, /if \(Math\.hypot\(en\.x - px, en\.z - pz\) < TUT_SAFE \+ 1\)/);
  assert.match(game, /if \(tutSafe\(\) \|\| tutRun\.hold \|\| \(vital\.adv === 'run' && !sharedOn\(\)\)\) \{ friendWait = Math\.max\(friendWait, VITAL_FRIEND_AFTER\); return; \}/);
  assert.match(screen, /friendWait = VITAL_FRIEND_AFTER; friendOnMove = false;/);
  // one arrow: the game's own goal arrow, no second one
  assert.match(game, /const tg = tutGoal\(\);[^\n]*\n(?:  \/\/[^\n]*\n)*  if \(tg && !tutYieldsArrow\([^\n]*\) return \[tg\];/);
  assert.ok(!/missionArrowEl|createElement\('div'\)[^;]*arrow/i.test(screen), 'a second arrow');
  assert.deepEqual([V.CASTLE_ARROW_S, V.CASTLE_ARROW_NEAR], [300, 30]);
  // Vital: follows, appears beside the child after 30 blocks, a minute's walk after a lesson when he was sent away; never in the way
  assert.deepEqual([V.PAL_FAR, V.PAL_VISIT], [30, 60]);
  assert.ok(!/\bpal\b/.test(game.slice(game.indexOf('const friendOn = '), game.indexOf('function updateFriend'))), 'Vital blocks digging or building where he stands');
  // Esc and Back during a step open the card; with a card open they are its big button
  assert.match(game, /else if \(tipPanel\) vitalCardBack\(\);/);
  assert.match(game, /else if \(tutRunning\(\)\) vitalCard\('stop'\);[^\n]*\n  else toggleQuit\(true\);/);
  // Settings
  for (const [id, word] of [['tutAgainBtn', 'Play the help adventure again'], ['tutNextBtn', 'What to do next'], ['vitalBackBtn', 'Call Vital back']]) assert.match(game, new RegExp('id="' + id + '"[^>]*>\\$\\{txtK?\\(\'' + word + '\'\\)\\}<'));
  assert.match(game, /vital\.pal === 'rest' && vital\.adv !== 'run' && vital\.adv !== 'new' \? `<button id="vitalBackBtn"/, 'Call Vital back shows when he has been sent away');
  // the Activity log: lines go through say(), which never raises the red unread count
  for (const line of ["say('Vital: ' + tutLine(row, isTouch, tut.S), 3000)", "say(`Step ${i + 1} of ${tutSteps.length} done! \u2605`, 2500)", "say(txt('Adventure finished!'), 3000)", "say(txt('Help adventure stopped. You can play it again in Settings.'), 4000)", "say(txt('Lesson done!'), 2500)", "say(txt('Vital is walking with you.'), 3000)", "say(txt('Vital waves goodbye.'), 3000)"])
    assert.ok(screen.includes(line), 'not said: ' + line);
  assert.match(game, /if \(logReady\) addNote\(text, \{ hint: true, ms \}\)/);
  assert.ok(!/addNote\(/.test(screen), 'a line that could raise the unread count');
  // the warm look, at full size; Calm motion: a steady ring
  const css = game.slice(game.indexOf('/* The first adventure (0.6.129, SPEC-041)'), game.indexOf('.hlooks{'));
  assert.match(css, /#tutBar\{[^}]*background:var\(--wp\);color:var\(--wt\);border:4px solid var\(--wb\)/);
  assert.match(css, /#tutBar button\{[^}]*min-height:48px/);
  assert.ok(!/zoom:/.test(css), 'the bar or a card is shrunk');
  assert.match(css, /\.tutPulse\.tutStill\{animation:none\}/); assert.match(screen, /classList\.toggle\('tutStill', calmMotion\)/);
  assert.match(game, /gemChange\(row\.gems, 'adventure'\)/); assert.match(game, /adventure: 'First adventure'/);
});

test('the privacy page says what Read to me reads and what the device keeps', () => {
  const privacy = read('www/privacy.html');
  assert.match(privacy, /id="read-to-me">[^\n]*On a story card, and on the steps, tips and cards of Vital the elephant's first adventure/);
  assert.match(privacy, /<td>First adventure progress \(since 0\.6\.129\)<\/td>[^\n]*On the device only\. Not in the saved game, not in the cloud save, never sent to us/);
});

test('the guide (part 2) and What is new show the feature', () => {
  const guide = read('www/how-to-play.html'), news = read('www/release-notes.html');
  assert.match(guide, /<h2 id="vital">2\. Vital and your first adventure<\/h2>/);
  for (const part of ['When your world opens, Vital the elephant is waiting.', 'Do each thing and you get a star.', 'tick the box and tap', 'your first castle market', 'There is no timer.'])
    assert.ok(guide.includes(part), 'the guide does not say: ' + part);
  assert.ok(!/twelve tips|No more tips/.test(guide), 'the guide still explains the old tips');
  assert.match(news, /Vital takes new players on a first adventure and shows you how to play, one step at a time\. He stays with you until you send him away\./);
});

// 0.6.238 (Nick's report of 10 Dec 2026): following Catapult practice, the arrow led to a market seller (Vital's lesson)
test('a first-time lesson never takes the arrow from a quest chosen with Go; the adventure\'s steps still do', () => {
  const lesson = V.TUT_ROWS.find(r => r.id === 'market'), step = V.TUT_ROWS.find(r => r.kind === 'step');
  assert.equal(lesson.kind, 'lesson');
  assert.equal(V.tutYieldsArrow(lesson, true), true);
  assert.equal(V.tutYieldsArrow(lesson, false), false);
  assert.equal(V.tutYieldsArrow(step, true), false);
  assert.equal(V.tutYieldsArrow(null, true), false);
  assert.match(game, /if \(tg && !tutYieldsArrow\(/, 'missionTargets asks it');
});
