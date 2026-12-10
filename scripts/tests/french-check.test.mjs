// SPEC-122 version 3 (EPIC-14): the French list check. The translate job translates every French entry back (blind) and checks
// it against the lists' meanings; flagged entries wait for the owner; French cannot be offered while any is flagged.
// Run from the repository root:  node --test scripts/tests/french-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { FR_CHECK_FILES, frCheckItems, frCheckNeed, frBackRequest, frMatchRequest, takeBack, takeMatch, applyFrDecisions } from '../../docs/functions/translate/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const texts = Object.fromEntries(Object.entries(FR_CHECK_FILES).map(([k, f]) => [k, read('www/quiz/fr/' + f)]));

test('SPEC-122 v3: every French entry of the lists and the quiz friends\' lines is checked', () => {
  const items = frCheckItems(texts);
  const n = f => items.filter(x => x.file === f).length;
  assert.ok(n('words') > 400 && n('sentences') > 140 && n('readings') >= 40 && n('questions') >= 40 && n('names') > 160, JSON.stringify({ w: n('words'), s: n('sentences'), r: n('readings'), q: n('questions'), n: n('names') }));
  assert.ok(n('lines') >= 19);
  for (const it of items) assert.ok(it.french && it.english, 'every entry has French and its meaning');
  assert.equal(new Set(items.map(x => x.file + '\t' + x.french)).size, items.length, 'no entry twice');
});

test('SPEC-122 v3: lines-fr.tsv is the game\'s FR_LINES and band names, word for word', () => {
  const g = read('build/prototype-3d-v7.html');
  const cut = (a, b) => { const i = g.indexOf(a); return g.slice(i, g.indexOf(b, i)); };
  const L = vm.runInNewContext(cut('const FR_LINES = {', 'const FRQ_TEXT') + ';FR_LINES');
  const B = vm.runInNewContext(cut('const FR_BANDS_SHOWN', 'const frRecHooks') + ';FR_BANDS_SHOWN');
  const want = [...Object.values(L).map(v => [v.fr, v.en]), ...B.map(b => [b.fr, b.name])];
  const got = frCheckItems({ lines: texts.lines }).map(x => [x.french, x.english]);
  assert.deepEqual(got, want, 'change FR_LINES and lines-fr.tsv together');
});

test('SPEC-122 v3: the back translation is blind; a mismatch is flagged; an unanswered entry waits', () => {
  const items = [{ file: 'words', french: 'une pomme', english: 'an apple', spanish: 'una manzana' }, { file: 'sentences', french: 'Je {mange}.', english: 'I eat.', spanish: 'Yo como.' }];
  const b = frBackRequest(items, 'm');
  const sent = b.messages[0].content;
  assert.doesNotMatch(sent, /apple|manzana|I eat/, 'the list\'s meaning is not shown to the back translation');
  assert.match(sent, /Je mange\./, 'the blank is filled in');
  const back = takeBack(items, { lines: [{ i: 0, en: 'an apple', es: 'una manzana' }] });
  assert.equal(back.length, 1);
  assert.match(frMatchRequest(back, 'm').messages[0].content, /list_en/);
  const rows = takeMatch([...back, { ...items[1], back_en: 'I eat', back_es: 'como' }], { lines: [{ i: 0, ok: true, why: '' }, { i: 1, ok: false, why: 'wrong verb' }] });
  assert.deepEqual(rows.map(r => [r.state, r.why]), [['checked', ''], ['flagged', 'wrong verb']]);
  assert.equal(takeMatch(back, { lines: [] }).length, 0);
  assert.deepEqual(frCheckNeed(items, [{ file: 'words', french: 'une pomme', english: 'an apple', spanish: 'una manzana' }]).map(x => x.file), ['sentences']);
  assert.equal(frCheckNeed(items, [{ file: 'words', french: 'une pomme', english: 'apple', spanish: 'una manzana' }]).length, 2, 'a changed meaning is checked again');
});

test('SPEC-122 v3: the owner\'s fixes and drops go into the lists (fr-pull); a sentence fix keeps one blank', () => {
  const tsv = 'band\tfrench\twrong_1\twrong_2\tenglish\tspanish\n41-60\t{Bonjour}, Léa.\ta\tb\tHello, Léa.\tHola, Léa.\n41-60\tJe {suis} ici.\ta\tb\tI am here.\tEstoy aquí.\n41-60\tIl {va}.\ta\tb\tHe goes.\tVa.';
  const r = applyFrDecisions('sentences', tsv, [
    { file: 'sentences', french: '{Bonjour}, Léa.', state: 'fixed', fix: '{Salut}, Léa.' },
    { file: 'sentences', french: 'Je {suis} ici.', state: 'dropped' },
    { file: 'sentences', french: 'Il {va}.', state: 'fixed', fix: 'Il va.' },
  ]);
  assert.equal(r.fixed, 1); assert.equal(r.dropped, 1); assert.equal(r.skipped, 1);
  assert.match(r.text, /\{Salut\}, Léa\./); assert.doesNotMatch(r.text, /Je \{suis\}/); assert.match(r.text, /Il \{va\}\./);
  const q = applyFrDecisions('questions', texts.readings, [{ file: 'questions', french: 'Où est allé Sam ?', state: 'fixed', fix: 'Où va Sam ?' }]);
  assert.equal(q.target, 'readings'); assert.equal(q.fixed, 1);
});

test('SPEC-122 v3: migration 0067 keeps French off while an entry is flagged; the owner card and the job are wired', () => {
  const m = read('docs/migrations/0067_fr_checks.sql'), rb = read('docs/migrations/0067_fr_checks_rollback.sql');
  assert.match(m, /create table if not exists public\.fr_checks/);
  assert.match(m, /enable row level security/);
  assert.match(m, /new\.key = 'subj_fr_on' and new\.value = 1 and not public\.fr_check_ready\(\)/);
  assert.match(m, /not exists \(select 1 from public\.fr_checks where state = 'flagged'\)/);
  assert.match(m, /for select to anon using \(state in \('fixed', 'dropped'\)\)/, 'the public key reads only fixes and drops');
  assert.match(rb, /drop table if exists public\.fr_checks/);
  const idx = read('docs/functions/translate/index.ts');
  assert.match(idx, /await frCheckTick\(S\)/);
  assert.match(idx, /await room\(S\) < 0\.05/, 'stops at the monthly limits');
  const web = read('www/parents.mjs'), page = read('www/owner-admin.html');
  assert.match(web, /sb\.rpc\('fr_check_decide'/);
  assert.match(page, /id="frChkTable"/);
  const help = JSON.parse(read('www/data/help.json')).articles.find(a => a.id === 'french-checked');
  assert.equal(help.title, 'Who checked the French?');
  assert.match(help.text.join(' '), /checked automatically by translating them back/);
});
