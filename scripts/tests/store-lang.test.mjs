// SPEC-120: the Google Play page and the release note in French and Spanish.
// Lines are ps. keys in www/lang/site-en.json; lang-pull writes a page only when every line is approved by a person.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { storeWords, storeLines, storeIn, noteIn, noteLines, storeKey, LIMITS, STORE_LOCALES } from '../store-lang.mjs';
import { GROWN_KEYS } from '../../docs/functions/translate/logic.mjs';

const site = JSON.parse(fs.readFileSync(new URL('../../www/lang/site-en.json', import.meta.url), 'utf8'));
const siteLines = site.lines || site;

test('SPEC-120: every store and release-note line is a ps. line of the website file', () => {
  const lines = storeLines();
  assert.ok(Object.keys(lines).length > 10);
  for (const [k, v] of Object.entries(lines)) { assert.match(k, /^ps\./); assert.equal(siteLines[k], v); }
});

test('SPEC-120: the game\'s name is never translated, and the English page fits Google\'s limits', () => {
  const w = storeWords(), lines = storeLines();
  assert.ok(!Object.values(lines).includes(w.title));
  const en = storeIn(lines);
  assert.ok(en.page, en.why);
  assert.equal(en.page.title, w.title);
  for (const k of ['title', 'short', 'full']) assert.ok(en.page[k].length <= LIMITS[k]);
});

test('SPEC-120: a page is made only when every line is there', () => {
  const lines = storeLines(), some = { ...lines };
  delete some[Object.keys(some)[0]];
  assert.ok(storeIn(some).why);
  const fr = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, 'Ç' + v.slice(1)]));
  const p = storeIn(fr);
  assert.ok(p.page && p.page.short.startsWith('Ç'), p.why);
});

test('SPEC-120: a page longer than Google allows is refused', () => {
  const lines = storeLines(), long = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v + ' ' + 'x'.repeat(200)]));
  assert.match(storeIn(long).why, /longer than Google allows/);
});

test('SPEC-120: the release note is translated line by line', () => {
  const note = noteLines(), lines = storeLines();
  const fr = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, 'FR ' + v]));
  const n = noteIn(fr);
  assert.ok(n.note); assert.equal(n.note.split('\n').length, note.length);
  assert.ok(noteIn({}).why);
  assert.equal(storeKey('a'), storeKey('a'));
});

test('SPEC-120: store lines are grown-up lines, approved by a person before use', () => {
  assert.ok(GROWN_KEYS.test('ps.abc'));
  const pull = fs.readFileSync(new URL('../lang-pull.mjs', import.meta.url), 'utf8');
  assert.match(pull, /\(wp\|ps\)/);
  assert.deepEqual(Object.keys(STORE_LOCALES), ['fr', 'es']);
  // The tool only writes files; sending to Google Play stays on the laptop, on Nick's word.
  assert.doesNotMatch(fs.readFileSync(new URL('../store-lang.mjs', import.meta.url), 'utf8'), /googleapis|androidpublisher|fetch\(/);
});
