// EPIC-14 Learn French (0.6.274): SPEC-121 What to teach (a subject switch per child) and SPEC-122 French with Quiz Friends.
// The rules are copied out of the game file and run here; the website and the privacy rules are read as text.
// Run from the repository root:  node --test scripts/tests/learn-french.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), web = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i >= 0 && j > i, 'marks not found: ' + a); return game.slice(i, j); };
const questionCode = cut('// ---- Quiz questions (0.6.63', '// ---- Quiz Friends: the characters');
const teach = cut('// ---- What to teach (0.6.274, SPEC-121, EPIC-14) ----', '// ---- end of what to teach ----');
const frRules = cut('// ---- French with Quiz Friends: the questions (0.6.274, SPEC-122, EPIC-14) ----', '// ---- end of French with Quiz Friends: the questions ----');
const screen = cut('// ---- French with Quiz Friends on screen (0.6.274, SPEC-122, EPIC-14) ----', '// ---- end of French with Quiz Friends on screen ----');
const Q = vm.runInContext(questionCode + '\n;({ frQuestion, frSetLists, frKindsAt, frHeard, frSplit, subjClean, subjToggle, subjPick, subjActive, setSubjSettings, SUBJ_CFG, quizLevelsBlank, quizLevelsFrom, quizFirstAnswer, quizSetFrBand, quizFrRestart, levels: () => quizLevels, setLevels: v => { quizLevels = v; }, setSubjects: v => { subjects = v; }, nextQuestion, quizSubject })',
  vm.createContext({ txt, Math, Array, Object, String, Number, Set, Date }));
const lists = { words: read('www/quiz/fr/words-fr.tsv'), sentences: read('www/quiz/fr/sentences-fr.tsv'), readings: read('www/quiz/fr/readings-fr.tsv'), names: read('www/quiz/fr/world-names-fr.tsv') };
function stream(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

test('SPEC-121: subjects start Maths and English words on, French and Speaking practice off; the rules every set keeps', () => {
  const b = Q.subjClean(null);
  assert.deepEqual({ ...b }, { maths: true, words_en: true, fr: false, speak: false, at: 0 });
  assert.deepEqual({ ...Q.subjClean({ maths: false, words_en: false, fr: false, speak: true }) }, { maths: true, words_en: false, fr: false, speak: false, at: 0 }, 'at least one subject stays on; speaking needs French');
  assert.equal(Q.subjClean({ maths: 'yes', at: -4 }).maths, true);
  assert.equal(Q.subjToggle({ maths: true, words_en: false, fr: false, speak: false }, 'maths', false).why, 'last');
  assert.equal(Q.subjToggle(b, 'speak', true).why, 'fr');
  Q.setSubjSettings({ on: { fr: 1 } });
  const on = Q.subjToggle(b, 'fr', true, 5).next;
  assert.equal(on.fr, true); assert.equal(on.at, 5);
  const sp = Q.subjToggle(on, 'speak', true).next, off = Q.subjToggle(sp, 'fr', false).next;
  assert.equal(off.speak, false, 'turning French off turns Speaking practice off');
  Q.setSubjSettings({ on: { fr: 0 } });
});

test('SPEC-121 part F: subjects take turns by the owner\'s weights; a subject just turned on comes within 3 questions', () => {
  const ids = ['maths', 'words_en', 'fr'], got = [];
  for (let i = 0; i < 9; i++) got.push(Q.subjPick(ids));
  for (const id of ids) assert.equal(got.filter(x => x === id).length, 3, id);
  assert.ok(got.slice(0, 3).includes('fr'));
  Q.setSubjSettings({ weight: { maths: 2, words_en: 1, fr: 1 } });
  const w = []; for (let i = 0; i < 40; i++) w.push(Q.subjPick(ids));
  assert.equal(w.filter(x => x === 'maths').length, 20);
  Q.setSubjSettings({ weight: { maths: 1, words_en: 1, fr: 1 } });
});

test('SPEC-121: French is asked only when on for this child, offered by the owner and its lists are read', () => {
  Q.setSubjects(Q.subjClean({ fr: true }));
  assert.deepEqual([...Q.subjActive(true)], ['maths', 'words_en'], 'French not offered by the owner (subj_fr_on 0)');
  Q.setSubjSettings({ on: { fr: 1 } });
  assert.deepEqual([...Q.subjActive(true)], ['maths', 'words_en', 'fr']);
  assert.deepEqual([...Q.subjActive(false)], ['maths', 'words_en'], 'lists not read yet');
  Q.setSubjSettings({ on: { fr: 0 } });
  Q.setSubjects(Q.subjClean(null));
  assert.match(teach, /subjOffered = id => .*!\(s\.lang && s\.lang === subjGameLang\(\)\)/, 'a game in French is not offered French');
});

test('SPEC-122: the lists read, every row has a meaning in English and Spanish, every picture is shipped', () => {
  const L = Q.frSetLists(lists);
  assert.ok(L.words.length >= 400 && L.sentences.length >= 140 && L.readings.length >= 40, 'lists too short');
  for (const r of L.words) if (r.picture) assert.ok(fs.existsSync(path.join(root, 'www/quiz/pics', r.picture + '.svg')), r.picture);
  for (const r of L.sentences) assert.equal((r.french.match(/\{[^}]+\}/g) || []).length, 1, r.french);
  assert.deepEqual([...Q.frSplit("l'école")], ["l'", 'école']); assert.deepEqual([...Q.frSplit('une pomme')], ['une', 'pomme']);
});

test('SPEC-122 parts A and B: kinds 1 to 3 from level 1, 4 from 21, 5 from 41, 7 from 81; 1 and 6 need a French voice; 6 needs speaking', () => {
  Q.frSetLists(lists);
  const all = { voice: true, speak: true };
  assert.deepEqual([...Q.frKindsAt(1, all)], [1, 2, 3, 6]);
  assert.deepEqual([...Q.frKindsAt(1, { voice: true })], [1, 2, 3]);
  assert.deepEqual([...Q.frKindsAt(1, {})], [2, 3], 'no French voice: kinds 1 and 6 are not asked');
  assert.deepEqual([...Q.frKindsAt(21, all)], [1, 2, 3, 4, 6]);
  assert.deepEqual([...Q.frKindsAt(41, all)], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...Q.frKindsAt(81, all)], [1, 2, 3, 4, 5, 6, 7]);
  Q.setSubjSettings({ fr: { kinds: [1, 0, 1, 1, 1, 1, 1] } });
  assert.ok(!Q.frKindsAt(1, all).includes(2), 'the owner turned kind 2 off');
  Q.setSubjSettings({ fr: { kinds: [1, 1, 1, 1, 1, 1, 1] } });
});

test('SPEC-122: every question has three different answers with exactly one right, from the lists; nothing to type', () => {
  Q.frSetLists(lists);
  const rnd = stream(122);
  for (let i = 0; i < 1500; i++) {
    const level = 1 + (i % 100), q = Q.frQuestion(rnd, level, { voice: true, speak: true });
    assert.ok(q && /^fr[1-7]$/.test(q.kind), 'no question');
    assert.equal(Q.quizSubject(q.kind), 'fr');
    if (q.kind === 'fr4') { assert.equal([...q.letters].sort().join(''), [...q.word].sort().join('')); assert.notEqual(q.letters.join(''), q.word); assert.ok(level >= 21); continue; }
    if (q.kind === 'fr6') { assert.ok(q.target && q.answers.length === 0); continue; }
    assert.equal(q.answers.length, 3, q.key);
    assert.ok(q.right >= 0 && q.right < 3);
    const sig = q.answers.map(a => a.pic || a.label);
    assert.equal(new Set(sig).size, 3, 'two answers are the same: ' + sig.join(', '));
    if (q.kind === 'fr5') assert.ok(level >= 41); if (q.kind === 'fr7') assert.ok(level >= 81);
  }
});

test('SPEC-122 part D: a spoken word matches in lower case, with accents and the article optional', () => {
  assert.ok(Q.frHeard('une pomme', ['Pomme']));
  assert.ok(Q.frHeard("l'école", ['ecole']));
  assert.ok(Q.frHeard('le café', ['un café s\'il vous plaît', 'le cafe']));
  assert.ok(!Q.frHeard('une pomme', ['banane']));
  assert.ok(!Q.frHeard('une pomme', []));
});

test('SPEC-122: French has its own level 1 to 100 on the same engine, and its own band', () => {
  Q.setLevels(Q.quizLevelsBlank());
  assert.deepEqual([1, 2].map(() => Q.quizFirstAnswer('fr', true)), [6, 11]);
  assert.equal(Q.levels().math.best, 1, 'French answers moved maths');
  Q.quizSetFrBand(3); assert.equal(Q.levels().fr.use, 41);
  Q.quizFrRestart(); assert.equal(Q.levels().fr.use, 41);
  const back = Q.quizLevelsFrom(JSON.parse(JSON.stringify(Q.levels())));
  assert.equal(back.frBand, 3); assert.equal(back.fr.use, 41);
  assert.equal(Q.quizLevelsFrom({ fr: { use: 900 } }).fr.use, 100);
});

test('SPEC-122 part D: the microphone only while the button is held, recognised on the device only, nothing sent or kept', () => {
  const listen = screen.slice(screen.indexOf('async function frListenStart'), screen.indexOf('// One line of a quiz friend'));
  assert.doesNotMatch(listen, /fetch\(|sb\.|rpc\(|XMLHttpRequest|sendBeacon|localStorage|logEvent|indexedDB|MediaRecorder/, 'no network request and nothing kept while listening');
  assert.match(listen, /useOnDeviceRecognition: true/);
  assert.match(listen, /r\.processLocally = true/);
  assert.doesNotMatch(screen, /webkitSpeechRecognition\s*\(|new window\.webkitSpeech/, 'the prefixed recogniser sends the sound to a server');
  assert.match(screen, /SR\.available\(\{ langs: \[lang\], processLocally: true \}\)\) === 'available'/);
  assert.match(screen, /b\.addEventListener\('pointerdown', down\);/); assert.match(screen, /for \(const ev of \['pointerup', 'pointercancel', 'pointerleave'\]\) b\.addEventListener\(ev, up\);/);
  assert.match(screen, /const heard = frRec\.heard; frRec\.heard = \[\];/, 'the words heard are dropped once checked');
  assert.doesNotMatch(screen, /MediaRecorder|AudioContext|createMediaStreamSource/, 'no sound is recorded');
  // the microphone is asked only by a grown-up: in For grown-ups, or behind the grown-up check
  assert.match(screen, /async function frMicGrownup\(\) \{\n  if \(!\(await grownupCheck\('mic'\)\)\) return;/);
  assert.equal((game.match(/frMicAsk\(\)/g) || []).length, 4, 'defined once, asked only by a grown-up: For grown-ups (French, and Mirelo\'s Answer by voice, SPEC-137) and behind the grown-up check');
  // records: game words only
  for (const m of screen.matchAll(/logEvent\('([a-z_]+)', ([^)]*)\)/g)) assert.match(m[1], /^(french_mic|french_question|subject_changed)$/);
  // the plugin: the on-device recogniser for Android (MPL-2.0); its manifest adds RECORD_AUDIO
  assert.match(read('package.json'), /"@capgo\/capacitor-speech-recognition": "\^?8\.6\.0"/);
});

test('SPEC-122 part C: the French voice is fr-CA first, then fr-FR, then any French voice, at the owner\'s speed', () => {
  assert.match(screen, /vs\.find\(v => l\(v\) === 'fr-ca'\) \|\| vs\.find\(v => l\(v\) === 'fr-fr'\) \|\| vs\.find\(v => \/\^fr\\b\/\.test\(l\(v\)\)\)/);
  assert.match(screen, /u\.rate = SUBJ_CFG\.fr\.rate \|\| 0\.9/);
  assert.match(screen, /FR_LINES = \{\n  hello: \{ fr: 'Bonjour\u00a0! On joue\u00a0\?'/, 'no-break space before ! and ? (French typography)');
  assert.match(game, /langTable\('frLine', FR_LINES, \['en'\]\)/, 'the French stays French; only its meaning is a line');
});

test('SPEC-121: For grown-ups, the website sign-up step and the portal; the database rules', () => {
  assert.match(game, /<div id="subjCtl"/);
  assert.match(game, /if \(id === 'speak' && m === 'on'\) \{   \/\/ the microphone is asked here/);
  assert.match(web, /async function teachStep\(plan\)/);
  assert.match(web, /funnelRec\('done', 9\); await funnelGo\(7\);/);
  assert.match(web, /9: 'What to teach'/);
  assert.match(web, /subjects: 'What quiz friends teach'/);
  const sql = read('docs/migrations/0061_subjects.sql');
  assert.match(sql, /add column if not exists subjects jsonb/);
  assert.ok(fs.existsSync(path.join(root, 'docs/migrations/0061_subjects_rollback.sql')));
  // the owner's settings in both places
  for (const k of ['subj_fr_on', 'fr_voice_rate', 'fr_speak_tries', 'fr_band_below_share', 'fr_kind_7']) { assert.match(game, new RegExp(`\\['${k}', 'learning'`)); assert.match(web, new RegExp(`\\['${k}', 'learning'`)); }
  assert.match(game, /\['subj_fr_on', 'learning', 0, 0, 1\]/, 'French starts off until the owner offers it');
  // privacy page and help
  assert.match(read('www/privacy.html'), /Speaking practice \(off unless a grown-up turns it on\): the device listens only while your child holds the microphone button, recognises the word on the device and keeps no sound or words\. We receive nothing\./);
  assert.match(read('www/data/help.json'), /"id": "what-to-teach"/);
});
