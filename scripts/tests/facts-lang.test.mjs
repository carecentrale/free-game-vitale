// SPEC-117 part G (0.6.281): facts and castle day plans in the player's language.
// Facts: the translate job adds the approved facts (keys sf.f<id>.v<band>) only for a language the owner turned on; the game
// reads them from the translations table (checked or approved only), once a day, and shows English when none is there yet.
// Day plans: the AI's own lines are English, so in French or Spanish the staff say their built-in (translated) lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { factLines, needWork } from '../../docs/functions/translate/logic.mjs';

const game = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const tr = fs.readFileSync(new URL('../../docs/functions/translate/index.ts', import.meta.url), 'utf8');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'block ' + a); return game.slice(i, j + b.length); };
const block = cut("// ---- Facts in the player's language (SPEC-117 part G) ----", '// ---- end of facts in the player\'s language ----');

test('SPEC-117 G: approved facts become lines sf.f<id>.v1..v5', () => {
  const out = factLines([{ id: 7, v1: 'A', v2: 'B', v3: '', v4: null, v5: 'E' }, { id: 'x', v1: 'no' }, null]);
  assert.deepEqual(out, { 'sf.f7.v1': 'A', 'sf.f7.v2': 'B', 'sf.f7.v5': 'E' });
  assert.deepEqual(needWork(out, [{ key: 'sf.f7.v1', en: 'A', state: 'checked' }]), ['sf.f7.v2', 'sf.f7.v5']);
});

test('SPEC-117 G: the translate job adds facts only for a language turned on for players', () => {
  assert.match(tr, /async function langsOn\(\)/);
  assert.match(tr, /'lang_' \+ l && Number\(r\.value\) === 1/);
  assert.match(tr, /server = on\.length \? await serverLines\(\) : \{\}/);
  assert.match(tr, /needWork\(on\.includes\(lang\) \? en : src\.en,/);
  assert.match(tr, /from\('bird_facts'\)\.select\('id,v1,v2,v3,v4,v5'\)\.eq\('status', 'approved'\)/);
});

function run(lang, rows) {
  const store = {};
  const ctx = {
    langNow: () => lang, sbReady: Promise.resolve(), sb: null, Date,
    readJSON: (k, d) => (k in store ? JSON.parse(store[k]) : d), writeJSON: (k, v) => { store[k] = JSON.stringify(v); },
    birdFacts: { 7: ['robin', 'e1', 'e2', 'e3', 'e4', 'e5'] }, asked: [],
  };
  vm.createContext(ctx);
  vm.runInContext(block + '\nthis.load = loadFactsLang; this.text = factText; this.hooks = factsLangHooks;', ctx);
  ctx.hooks.rpc = async (l, from) => { ctx.asked.push([l, from]); return { data: rows, error: null }; };
  return ctx;
}

test('SPEC-117 G: the game shows a translated fact in French, English otherwise', async () => {
  const fr = run('fr', [{ key: 'sf.f7.v2', text: 'Le rouge-gorge chante.' }, { key: 'p.bad', text: 'nope' }, { key: 'sf.f7.v3', text: 'x'.repeat(500) }]);
  assert.equal(await fr.load(), true);
  assert.equal(fr.text(7, 2), 'Le rouge-gorge chante.');
  assert.equal(fr.text(7, 3), 'e3', 'too long: English');
  assert.equal(fr.text(7, 1), 'e1', 'no translation yet: English');
  assert.deepEqual(fr.asked, [['fr', 0]]);
  await fr.load();
  assert.equal(fr.asked.length, 1, 'read at most once a day');
  const en = run('en', [{ key: 'sf.f7.v2', text: 'Le rouge-gorge chante.' }]);
  assert.equal(await en.load(), true);
  assert.equal(en.asked.length, 0, 'English never reads the table');
  assert.equal(en.text(7, 2), 'e2');
});

test('SPEC-117 G: the read asks only for checked or approved fact lines, and sends nothing else', () => {
  assert.match(block, /from\('translations'\)\.select\('key,text'\)\.eq\('lang', l\)\.like\('key', 'sf\.f%'\)\.in\('state', \['checked', 'approved'\]\)/);
  assert.doesNotMatch(block, /logEvent|sb\.rpc\(|\.insert\(|\.upsert\(/);
  assert.match(game, /const textOf = id => built \? built\[\+id\.split\('-'\)\[2\]\]\[factBand\(\) - 1\] : factText\(id, factBand\(\)\);/);
  assert.match(game, /langRedraw\.push\(\(\) => \{ loadFactsLang\(\)\.catch\(\(\) => \{\}\); \}\);/);
});

test('SPEC-117 G: castle day plans use their AI lines in English only', () => {
  assert.match(game, /if \(x\.l\.length && langNow\(\) === 'en'\) ad\.lines\[i\] = x\.l;/);
  assert.match(game, /c\.livesAd\.lang === langNow\(\)\) return c\.livesAd\.ad;/);
});
