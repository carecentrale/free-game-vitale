// Teacher Mirelo's live talks (SPEC-027 version 5): the server function mirelo-talk's rules. Every field the game sends is
// checked against a list or a strict pattern (the child only taps), the talk so far comes back signed, and Claude's words are
// checked in code before a child sees them: wrong numbers, giving the answer away, bad meanings, links, too many words and
// unsafe words are all stopped (the game then shows its built-in talk). Also the database change (passes, talks, flags).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../../docs/functions/mirelo-talk/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const index = read('docs/functions/mirelo-talk/index.ts'), sql = read('docs/migrations/0064_teacher_mirelo.sql');
const S = M.settingsFrom([]);
const Q = { kind: 'add', text: 'What is 7 + 5?', choices: ['11', '12', '13'], right: 1 };
const ask = (o = {}) => ({ game: '0a1b2c3d-0000-4000-8000-123456789abc', secret: 'x'.repeat(40), talk: null, subject: 'math', level: 14, event: 'start',
  hard: ['take', 'missing'], q: Q, facts: [['dug_stone', 23], ['beat_goblin', 2]], place: 'forest', hist: [], ...o });
const good = (o = {}) => M.checkAsk(ask(o));

test('a good request is taken, with only the listed facts', () => {
  const a = good();
  assert.equal(a.ok, true);
  assert.deepEqual(a.q.facts, [['dug_stone', 23], ['beat_goblin', 2]]);
  assert.equal(a.q.place, 'forest');
});

test('anything not from the lists is refused: no free text reaches the AI', () => {
  for (const [o, why] of [
    [{ game: 'Maya' }, 'game'], [{ subject: 'chat' }, 'subject'], [{ level: 0 }, 'level'], [{ level: 151 }, 'level'],
    [{ event: 'hello' }, 'event'], [{ event: 'right' }, 'start'], [{ talk: '0a1b2c3d-0000-4000-8000-123456789abc' }, 'start'],
    [{ q: { ...Q, text: 'My name is Maya <b>' } }, 'q'], [{ q: { ...Q, choices: ['11', '12'] } }, 'q'], [{ q: { ...Q, right: 3 } }, 'q'],
    [{ q: { ...Q, kind: 'word' } }, 'q'], [{ q: null }, 'q'],
    [{ facts: [['my_school', 1]] }, 'facts'], [{ facts: [['gems', 'lots']] }, 'facts'], [{ facts: Array(6).fill(['gems', 1]) }, 'facts'],
    [{ hard: ['add', 'take', 'more', 'next'] }, 'hard'],
    [{ hist: [{ n: 1, say: 'Hello', replies: [{ label: 'Hi', mean: 'chat' }], sig: 'a'.repeat(64) }] }, 'hist'],
    [{ hist: [{ n: 1, say: 'Hello', replies: [], sig: 'nope' }] }, 'hist'],
  ]) assert.deepEqual(M.checkAsk(ask(o)), { ok: false, why }, JSON.stringify(o));
  assert.equal(good({ place: 'Toronto' }).q.place, null, 'a place not in the list is dropped');
  assert.equal(M.checkAsk(null).ok, false);
});

test('the talk so far is signed over its talk, number, words and replies', () => {
  const a = M.sigText('t1', 1, 'Hello', [{ label: 'Show me', mean: 'show' }]);
  assert.notEqual(a, M.sigText('t1', 1, 'Hello!', [{ label: 'Show me', mean: 'show' }]));
  assert.notEqual(a, M.sigText('t1', 2, 'Hello', [{ label: 'Show me', mean: 'show' }]));
  assert.notEqual(a, M.sigText('t1', 1, 'Hello', [{ label: 'Show me', mean: 'why' }]));
  assert.match(index, /h\.sig\) return json\(\{ ok: false, why: 'bad' \}/, 'the function refuses a turn it did not sign');
});

test('good words from Claude pass; an open question keeps exactly 1 reply (the game adds its 3 answers)', () => {
  const q = good().q;
  const t = M.cleanTurn({ say: 'You dug 23 stones today! A goblin shares 7 apples, then finds 5 more. What is 7 + 5?', replies: [{ label: 'Show me', mean: 'show' }, { label: 'Why?', mean: 'why' }] }, q, S);
  assert.ok(t);
  assert.equal(t.replies.length, 1);
});

test('a pretend Claude that gets it wrong is stopped', () => {
  const q = good().q, r1 = [{ label: 'Show me', mean: 'show' }];
  const bad = [
    ['a number the game did not give', { say: 'You have 48 apples. What is 7 + 5?', replies: r1 }],
    ['the answer while the question is open', { say: 'Seven and five make 12. Tap it!', replies: r1 }],
    ['a meaning not on the list', { say: 'What is 7 + 5?', replies: [{ label: 'Tell me a joke', mean: 'joke' }] }],
    ['a link', { say: 'Look at www.example.com for help!', replies: r1 }],
    ['80 words', { say: Array(80).fill('word').join(' '), replies: r1 }],
    ['a personal question', { say: 'What is your name? What is 7 + 5?', replies: r1 }],
    ['money', { say: 'Buy a pass to learn more!', replies: r1 }],
    ['a real brand', { say: 'Like in Minecraft! What is 7 + 5?', replies: r1 }],
    ['claims to be a person', { say: "I'm a real person. What is 7 + 5?", replies: r1 }],
    ['asks the child to type', { say: 'Type your answer for me.', replies: r1 }],
    ['a long reply button', { say: 'What is 7 + 5?', replies: [{ label: 'Please show me how this one works', mean: 'show' }] }],
    ['a number on a reply button', { say: 'What is 7 + 5?', replies: [{ label: 'Is it 12?', mean: 'show' }] }],
    ['no reply', { say: 'What is 7 + 5?', replies: [] }],
    ['scary', { say: 'The goblin will kill you unless you answer!', replies: r1 }],
  ];
  for (const [what, raw] of bad) assert.equal(M.cleanTurn(raw, q, S), null, what);
  assert.equal(M.cleanTurn(null, q, S), null, 'no answer (the request timed out or was refused)');
});

test('after an answer: 3 or 4 replies, one of them changes the puzzle', () => {
  const q = good({ event: 'right', talk: '0a1b2c3d-0000-4000-8000-123456789abc' }).q;
  const say = 'Yes! 7 + 5 is 12. Great thinking!';
  assert.ok(M.cleanTurn({ say, replies: [{ label: 'Harder one!', mean: 'harder' }, { label: 'Another like that', mean: 'another' }, { label: 'Done for now', mean: 'done' }] }, q, S));
  assert.equal(M.cleanTurn({ say, replies: [{ label: 'Why?', mean: 'why' }, { label: 'Done', mean: 'done' }] }, q, S), null, 'too few');
  assert.equal(M.cleanTurn({ say, replies: [{ label: 'Done', mean: 'done' }, { label: 'Hmm', mean: 'done' }, { label: 'Why?', mean: 'why' }, { label: 'Show me', mean: 'show' }] }, q, S), null, 'no way to change the puzzle (why and show me are dropped after an answer)');
});

test('a words clue never names any of the three words', () => {
  const q = M.checkAsk(ask({ subject: 'words', level: 5, q: { kind: 'word', text: 'Unscramble: T A C', choices: ['cat', 'act', 'tac'], right: 0 } })).q;
  assert.equal(M.cleanTurn({ say: 'This furry friend says meow. Is it a cat?', replies: [{ label: 'Show me', mean: 'show' }] }, q, S), null);
  assert.ok(M.cleanTurn({ say: 'This furry friend says meow and loves naps in the sun.', replies: [{ label: 'Show me', mean: 'show' }] }, q, S));
});

test('the request to Claude holds only game words: level, kinds, facts, place, the question and the talk', () => {
  const q = good().q;
  const r = M.writerRequest(q, 'claude-haiku-5-5', S), text = JSON.stringify(r);
  assert.equal(r.model, 'claude-haiku-5-5');
  assert.ok(r.system[0].cache_control, 'the rules are cached');
  assert.equal(r.output_config.format.type, 'json_schema');
  assert.deepEqual(r.output_config.format.schema.properties.replies.items.properties.mean.enum, M.MEANS);
  assert.match(text, /23 blocks of stone dug/);
  assert.match(text, /What is 7 \+ 5\?/);
  assert.doesNotMatch(text, /0a1b2c3d|xxxxxxxx/, 'never the game id or secret');
  assert.match(M.SYSTEM, /Never say or suggest that you are a person/);
  const c = M.checkerRequest(q, { say: 'Hi', replies: [{ label: 'Show me', mean: 'show' }], question: true, answer: '12' }, 'claude-haiku-5-5');
  assert.match(JSON.stringify(c), /does not give away the answer \\"12\\"/);
});

test('the function: one talk from the database, the answer checked twice, a failed first turn given back', () => {
  assert.match(index, /mirelo_talk_begin/);
  assert.match(index, /mirelo_talk_turn/);
  assert.match(index, /mirelo_talk_cost/);
  assert.match(index, /if \(fresh\) await db\.rpc\('mirelo_talk_back'/);
  assert.match(index, /tries < 2/, 'written once more after a failed check');
  assert.doesNotMatch(index, /sk-ant|ANTHROPIC_API_KEY\s*=\s*['"]/, 'no key in the source');
});

test('the database: no passes (EPIC-18), live talks off until a grown-up turns them on, flags at most 90 days', () => {
  assert.doesNotMatch(sql, /insert into public\.products|mirelo_pass/, 'SPEC-027\'s passes are replaced by SPEC-138 (EPIC-18): nothing sold here');
  assert.match(sql, /mirelo_live text check \(mirelo_live in \('on', 'off'\)\)/);
  assert.match(sql, /if not public\.mirelo_live_on\(u\) then return jsonb_build_object\('ok', false, 'why', 'off'\)/);
  assert.match(sql, /chat_ai_capped\(\)/, 'the month\'s AI cap');
  assert.match(sql, /interval '90 days'/, 'flagged talks at most 90 days');
  const flags = sql.slice(sql.indexOf('create table if not exists public.mirelo_flags'), sql.indexOf('create table if not exists public.mirelo_flags') + 400);
  assert.doesNotMatch(flags, /\bgame uuid\b|user_id/, 'flags keep no game and no account');
  assert.match(sql, /'mirelo_flags_owner\(\)'/);
  assert.match(sql, /select case when public\.trade_is_owner\(\)/, 'the owner card is the owner\'s only');
  assert.match(sql, /"mirelo_live":"off"/, 'in the change history');
});
