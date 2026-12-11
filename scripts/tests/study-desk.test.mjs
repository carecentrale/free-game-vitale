// SPEC-137 v2 (EPIC-18): Mirelo's study desk. Static checks of the game block, the server function's rules, the French word
// list, the migration, the grown-up controls and the records; deskNorm and deskSteps are run from the game's own code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as M from '../../docs/functions/mirelo-talk/logic.mjs';
import { frOnly, frWordsFile } from '../fr-words.mjs';

const root = new URL('../../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const game = read('build/prototype-3d-v7.html');
const sql = read('docs/migrations/0072_study_desk.sql');
const back = read('docs/migrations/0072_study_desk_rollback.sql');
const web = read('www/parents.mjs');
const portal = JSON.parse(read('www/data/portal.json'));
const help = JSON.parse(read('www/data/help.json'));
const START = "// ---- Mirelo's study desk (SPEC-137, EPIC-18) ----", END = "// ---- end of Mirelo's study desk ----";
const block = game.slice(game.indexOf(START), game.indexOf(END));
const fn = (src, name) => { const i = src.indexOf('create or replace function public.' + name + '('); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('$$;', i)); };
const cut = name => { const i = block.indexOf('function ' + name + '('); assert.ok(i >= 0, name); let d = 0, j = block.indexOf('{', i); for (; j < block.length; j++) { if (block[j] === '{') d++; else if (block[j] === '}' && !--d) break; } return block.slice(i, j + 1); };

test('the block is marked once, in the game and its deployed copy', () => {
  assert.equal(game.split(START).length, 2); assert.equal(game.split(END).length, 2);
  assert.ok(block.length > 5000);
  assert.equal(read('www/play/index.html'), game, 'www/play/index.html is the build file');
});

test('the desk is offered only with tutoring on, talks left and study time left', () => {
  assert.match(block, /const deskAvail = \(\) => deskSt\.on && mlState\.teacher && mlState\.left > 0 && deskMinsLeft\(\) > 0;/);
  assert.match(block, /function deskBtnShow\(\) \{\s*const show = deskAvail\(\)/);
  assert.match(game, /Study with me/);
  for (const k of ['rest', 'oneMore', 'timeUp']) assert.match(block, new RegExp('\\b' + k + ':'), k);
  assert.ok(block.includes("My lantern needs rest. Let's study again tomorrow!"));
  assert.ok(block.includes('One more minute of study magic today.'));
  assert.ok(block.includes('Our study time is done for today. You worked hard!'));
});

test('the AI lesson: three fixed cards, the question, and the Wise about AI badge once', () => {
  for (const s of ['My teaching magic is a thinking spell made by a computer program called an AI. I am not a person, even though I talk like one.',
    'AI can make mistakes. If something I say seems wrong, think it through yourself, and tap Something wrong?',
    'I never need your name, your school or where you live. Keep those for the people who know you.',
    "Is Mirelo's teaching magic a person?", "Good guess! It's a computer program, an AI. That's why I can make mistakes."]) assert.ok(block.includes(s), s);
  assert.match(game, /id: 'wiseai'/);
  assert.match(cut('deskLessonAnswer'), /mir\.teach\.ai/);
  assert.ok(!/mlRpc|fetch\(/.test(cut('deskLessonAnswer')), 'no AI call in the lesson');
});

test('voice: only the Android plugin on the device, only while the desk is open, heard words never kept or sent', () => {
  assert.match(cut('deskRecOk'), /frRecPlugin\(\)/);
  assert.match(cut('deskRecOk'), /isOnDeviceRecognitionAvailable/);
  assert.ok(!/webkitSpeechRecognition/.test(block), 'never the browser recogniser that sends sound away');
  assert.match(cut('deskListenMaybe'), /if \(!deskOpen \|\| !deskSt\.voice\)/);
  const heard = cut('deskHeard');
  assert.ok(!/logEvent|localStorage|mlRpc|fetch|console/.test(heard), 'heard words are compared in memory only');
  assert.ok(!/logEvent\([^)]*heard/i.test(block));
  for (const p of ['hello mirelo', 'hello tutor', 'bonjour mirelo', 'bonjour tuteur', 'hola mirelo', 'hola tutor']) assert.ok(block.includes("'" + p + "'"), p);
});

test('deskNorm turns spoken numbers into digits so "twenty" matches the button 20', () => {
  const ctx = {}; vm.createContext(ctx);
  const num = block.slice(block.indexOf('const DESK_NUM'), block.indexOf('\n', block.indexOf('const DESK_NUM')));
  vm.runInContext(num.replace('const ', 'var ') + '\n' + cut('deskNorm'), ctx);
  assert.equal(ctx.deskNorm('Twenty'), ' 20 ');
  assert.equal(ctx.deskNorm('twenty two'), ' 22 ');
  assert.equal(ctx.deskNorm('Le chat!'), ' le chat ');
  assert.equal(ctx.deskNorm('Hélène'), ' helene ');
  assert.ok(ctx.deskNorm('I think twenty').includes(ctx.deskNorm('20')));
  assert.ok(!ctx.deskNorm('twenty two').includes(ctx.deskNorm('20')), '"twenty-two" is not the button 20');
});

test('steps: an add that crosses ten is asked to ten first, then the rest', () => {
  const ctx = { deskSt: { steps: 2 }, txt: (s, v = []) => s.replace(/\{(\d)\}/g, (m, i) => v[i]),
    quizSum: (kind, rnd, key, text, right, wrong) => ({ kind, key, text, right, wrong }) };
  vm.createContext(ctx); vm.runInContext(cut('deskSteps'), ctx);
  const s = ctx.deskSteps({ key: 'add:12:9' });
  assert.equal(s.length, 2); assert.equal(s[0].text, 'What is 12 + 8?'); assert.equal(s[0].right, 20); assert.equal(s[1].text, 'What is 20 + 1?'); assert.equal(s[1].right, 21);
  assert.equal(ctx.deskSteps({ key: 'add:12:5' }), null, 'no crossing, one step');
  ctx.deskSt.steps = 1; assert.equal(ctx.deskSteps({ key: 'add:12:9' }), null, 'the owner can turn steps off');
});

test('the answer is shown only after two tries at a step', () => {
  assert.match(game, /t\.tries >= 1 \? 'shown' : 'wrong'/);
});

test('the server function: desk, step and chose are checked; a step only at the desk', () => {
  const Q = { kind: 'add', text: 'What is 12 + 9?', choices: ['21', '20', '22'], right: 0 };
  const ask = (o = {}) => ({ game: '0a1b2c3d-0000-4000-8000-123456789abc', secret: 'x'.repeat(40), talk: null, subject: 'math', level: 14, event: 'start', hard: [], q: Q, facts: [], place: 'forest', hist: [], ...o });
  assert.equal(M.checkAsk(ask({ desk: true, step: { n: 1, m: 2, whole: 'What is 12 + 9?' }, event: 'step', talk: '1a2b3c4d-0000-4000-8000-123456789abc' })).ok, true);
  assert.equal(M.checkAsk(ask({ desk: true, step: { n: 1, m: 2, whole: 'What is 12 + 9?' } })).ok, true);
  assert.equal(M.checkAsk(ask({ step: { n: 1, m: 2, whole: 'What is 12 + 9?' } })).why, 'step', 'a step only at the desk');
  assert.equal(M.checkAsk(ask({ desk: true, step: { n: 3, m: 2, whole: 'What is 12 + 9?' } })).why, 'step');
  assert.equal(M.checkAsk(ask({ chose: { mean: 'right', pick: 0, via: 'voice' } })).ok, true);
  for (const c of [{ mean: 'right', pick: 0, via: 'shout' }, { mean: 'hello', pick: 0, via: 'tap' }, { mean: 'right', pick: 5, via: 'tap' }, { mean: 'right', pick: 0, via: 'tap', heard: 'twenty' }])
    assert.equal(M.checkAsk(ask({ chose: c })).ok, c.heard ? true : false, JSON.stringify(c));
  const a = M.checkAsk(ask({ chose: { mean: 'right', pick: 0, via: 'tap', heard: 'twenty' } }));
  assert.deepEqual(Object.keys(a.q.chose).sort(), ['mean', 'pick', 'via'], 'nothing heard reaches the server function');
});

test('French: Claude may write no French the game did not give', () => {
  const q = { lang: 'en', subject: 'fr', question: { text: 'What does "le chat" mean?', choices: ['the cat', 'the dog', 'the bird'], right: 0 } };
  assert.equal(M.frWordsOk('Think of a pet that says meow. What does le chat mean?', q), true);
  assert.equal(M.frWordsOk('Le chien says woof!', q), false, 'a French word the game did not give');
  assert.equal(M.frWordsOk('Le chien', { ...q, lang: 'fr' }), true, 'a game shown in French talks French');
  assert.equal(read('docs/functions/_shared/fr-words.mjs'), frWordsFile(frOnly()), 'run node scripts/fr-words.mjs');
  assert.match(read('docs/functions/mirelo-talk/logic.mjs'), /from '\.\.\/_shared\/fr-words\.mjs'/);
});

test('every live turn is kept for the grown-ups; a failed turn is marked', () => {
  const idx = read('docs/functions/mirelo-talk/index.ts');
  assert.match(idx, /tutor_turn_save/); assert.match(idx, /tutor_turn_fail/);
});

test('migration 0072: tables, 30 days, grants, rollback', () => {
  assert.match(sql, /create table if not exists public\.tutor_transcripts/);
  assert.match(sql, /create table if not exists public\.tutor_days/);
  assert.match(sql, /tutor_mins smallint/); assert.match(sql, /tutor_voice jsonb/);
  assert.match(fn(sql, 'tutor_purge'), /interval '30 days'/);
  assert.match(sql, /cron\.schedule\('tutor_purge_daily'/);
  assert.match(fn(sql, 'tutor_parent'), /t\.parent = auth\.uid\(\)/);
  assert.match(fn(sql, 'tutor_parent_delete'), /t\.parent = auth\.uid\(\)/);
  for (const k of ['tutor_mins_start', 'tutor_listen_secs', 'tutor_steps_max']) assert.ok(sql.includes("'" + k + "'"), k);
  assert.ok(sql.includes("' from public, anon, authenticated'"), 'server-only functions are closed to the app');
  assert.match(sql, /'tutor_turn_save\(/);
  for (const t of ['tutor_transcripts', 'tutor_days']) assert.match(back, new RegExp('drop table if exists public\\.' + t), t);
  assert.match(read('docs/migrations/README.md'), /0072_study_desk/);
});

test('grown-ups: the group, the website controls and Delete my data', () => {
  const rows = portal.rows.filter(r => r.group === 'tutor').map(r => r.id);
  assert.deepEqual(rows, ['mirelo_live', 'tutor_subjects', 'tutor_mins', 'tutor_voice', 'tutor_talks', 'tutor_history']);
  for (const id of rows) assert.match(web, new RegExp('\\n  ' + id + ': '), id + ' on the website');
  assert.deepEqual(portal.rows.find(r => r.id === 'tutor_history').where, ['web']);
  assert.match(web, /tutor_voice_set', \{ p_device: b\.dataset\.tvoff, p_on: false, p_from: 'website' \}/, 'the website can only turn voice off');
  assert.ok(!/tutor_voice_set[^\n]*p_on: true/.test(web), 'no On button on the website');
  assert.ok(web.includes("Delete all of this child's talks now")); assert.ok(web.includes('Mirelo lost his words once'));
  assert.match(game, /tutor_voice_set', \{ p_device: deskDevice\(\), p_on: !!on, p_from: 'game' \}/);
  assert.match(game, /if \(on && \(await frMicAsk\(\)\) !== 'granted'\)/, 'the microphone is asked before voice is turned on');
  assert.match(game, /sb\.rpc\('tutor_forget'/);
});

test('records hold counts and yes or no only; listed in EVENTS.md', () => {
  const ev = read('docs/EVENTS.md');
  for (const k of ['tutor_desk', 'tutor_talk', 'tutor_voice', 'tutor_status', 'tutor_tap', 'tutor_forget']) assert.ok(ev.includes('`' + k + '`'), k);
  assert.match(block, /logEvent\('tutor_voice', deskVoiceUsed \? 'yes' : 'no'\)/);
});

test('help, guide, privacy and release note', () => {
  const a = help.articles.find(x => x.id === 'ai-in-the-game');
  assert.ok(a && a.section === 'grownups');
  for (const q of ["What is Mirelo's study desk?", 'Is it always listening?', 'Can my child ask it anything?', 'Does Mirelo give the answers?', 'Can I see what was said?', 'How do I limit it?', 'What does it cost?'])
    assert.ok(a.text.join(' ').includes(q), q);
  assert.ok(!/tutor/i.test(a.title + ' ' + a.desc), 'SPEC-102: no "tutor" in titles and descriptions');
  const guide = read('www/how-to-play.html');
  assert.match(guide, /<h3 id="studydesk">Mirelo's study desk<\/h3>/);
  assert.ok(guide.includes('Voice is heard on the device only and never recorded or sent.'));
  assert.match(read('www/privacy.html'), /Tutoring with Mirelo \(since 0\.6\.293\)/);
  assert.ok(game.includes("Mirelo\\'s study desk: with a grown-up\\'s OK, sit down with Mirelo and learn maths, words and French one step at a time. Say Hello Mirelo to start!"));
});
