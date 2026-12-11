// Languages (SPEC-117 v2, EPIC-13): the language system, the Language setting, hero titles, the translation job's rules and
// the files the game reads. Run: node --test scripts/tests/languages.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enJson, gameLines, inlineLines, ENGLISH_ONLY } from '../lang-tables.mjs';
import { nameLines, langFile } from '../lang-pull.mjs';
import * as L from '../../docs/functions/translate/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const i0 = game.indexOf('// ---- Languages (0.6.263, SPEC-117) ----'), i1 = game.indexOf('// ---- end of languages ----');
const block = game.slice(i0, i1);
const names = JSON.parse(read('www/lang/names.json'));

// The block on its own, with a stand-in device: its language list, storage, the address, records and the files
function load({ langs = ['en-CA'], store = {}, search = '', files = {} } = {}) {
  const logs = [], said = [];
  const f = new Function('localStorage', 'navigator', 'location', 'logEvent', 'fetch', 'document', 'say', 'playerName', 'profile', 'heroOf', 'window', 'setTimeout', block +
    '; return { LANGS, LANG_ON, LANG_TITLE, langMatch, langNow, langTable, tx, langNum, langUse, langLoad, setLang, langChoices, langSwitches, nameIn, titleIn, langRedraw, get pref() { return langPref; }, get loaded() { return langLoaded; } };');
  const api = f({ getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } }, { languages: langs, language: langs[0] }, { search },
    (k, d) => logs.push(k + ' ' + d), async u => { const l = /lang\/(\w+)\.json/.exec(u)[1]; if (!files[l]) return { ok: false }; return { ok: true, json: async () => files[l] }; },
    { documentElement: {} }, t => said.push(t), 'Sir Bram 2', null, () => ({}), {}, () => 0);
  return { api, logs, store, said };
}
const frFile = { v: 't', lines: { 'sky.intro': 'Le tour du ciel.', 'title.Sir': 'Chevalier', 'title.Scout': 'Éclaireur', 'title.Scout.f': 'Éclaireuse', 'gem.n.one': '{n} gemme', 'gem.n.other': '{n} gemmes' } };

test('the block is there once, with its end mark, before the first table', () => {
  assert.ok(i0 > 0 && i1 > i0);
  assert.equal(game.split('// ---- Languages (0.6.263, SPEC-117) ----').length, 2);
  assert.ok(i0 < game.indexOf("langTable('sky', SKY_TEXT)"), 'tables are registered after the block');
});
test('starting language: the device list only, by language, and only languages that are on', () => {
  const { api } = load({ langs: ['fr-CA', 'en'] });
  assert.equal(api.langNow(), 'en', 'French is off for players until the owner turns it on');
  api.LANG_ON.fr = 1; api.LANG_ON.es = 1;
  for (const [list, want] of [[['fr-CA'], 'fr'], [['fr-FR'], 'fr'], [['fr-BE'], 'fr'], [['es-MX'], 'es'], [['es-US'], 'es'], [['es-ES'], 'es'], [['de-DE'], 'en'], [['de-DE', 'es-419'], 'es'], [[], 'en'], [['en-US', 'fr'], 'en']])
    assert.equal(api.langMatch(list), want, list.join(','));
  assert.doesNotMatch(block, /x-vercel|geo|ipinfo|ip-api|timezone/i, 'no location of any kind');
  assert.doesNotMatch(block, /logEvent\([^)]*navigator/, 'the device language is never sent');
});
test('the owner switches come from market_settings rows: 1 on, anything else off', () => {
  const { api } = load({ langs: ['es-MX'] });
  api.langSwitches([{ key: 'lang_es', value: 1 }, { key: 'lang_fr', value: 3 }]);
  assert.equal(api.LANG_ON.es, 1); assert.equal(api.LANG_ON.fr, 0);
  assert.deepEqual(api.langChoices(), ['en', 'es']);
  assert.equal(api.langNow(), 'es');
});
test('Settings choice: kept on the device, records the choice only, and only languages that are on', () => {
  const { api, logs, store } = load({ langs: ['en-CA'] });
  assert.ok(!api.setLang('fr'), 'French is off: not offered');
  api.LANG_ON.fr = 1;
  assert.ok(api.setLang('fr'));
  assert.equal(store['kidsgame.lang'], 'fr');
  assert.equal(api.langNow(), 'fr');
  assert.ok(!api.setLang('fr')); assert.ok(!api.setLang('de')); assert.ok(!api.setLang('fr-CA'));
  assert.ok(api.setLang('auto'));
  assert.deepEqual(logs, ['language_changed fr', 'language_changed auto']);
  assert.equal(load({ store: { 'kidsgame.lang': 'nonsense' } }).api.pref, 'auto');
  assert.match(api.LANG_TITLE, /^Language · Langue · Idioma$/);
});
test('the owner can look at a language that is off with ?lang= on this device only (never kept)', () => {
  const { api, store } = load({ search: '?lang=es' });
  assert.equal(api.langNow(), 'es');
  assert.equal(store['kidsgame.lang'], undefined);
});
test('tables: lines swap in place, a missing line shows English (never the key), and back to English', () => {
  const { api } = load();
  const T = api.langTable('sky', { intro: 'The Skyround visits every island.', howTo: 'Walk off at any stop.', id: 'wood_floor', list: ['One', 'Two'] });
  api.langUse('fr', frFile.lines);
  assert.equal(T.intro, 'Le tour du ciel.');
  assert.equal(T.howTo, 'Walk off at any stop.', 'missing in French: the English line');
  assert.equal(T.id, 'wood_floor', 'ids are never lines');
  assert.equal(api.tx('sky.intro'), 'Le tour du ciel.');
  assert.equal(api.tx('sky.list.1'), 'Two');
  assert.equal(api.tx('no.such.key'), '', 'never the key');
  const later = api.langTable('later', { a: 'Later table' });
  assert.equal(later.a, 'Later table');
  api.langUse('en');
  assert.equal(T.intro, 'The Skyround visits every island.');
});
test('plural forms and numbers follow the language', () => {
  const { api } = load();
  api.langTable('gem', { n: { one: '{n} gem', other: '{n} gems' } });
  assert.equal(api.tx('gem.n', { n: 1 }), '1 gem'); assert.equal(api.tx('gem.n', { n: 1234 }), '1,234 gems');
  api.langUse('fr', frFile.lines);
  assert.equal(api.tx('gem.n', { n: 1 }), '1 gemme'); assert.equal(api.tx('gem.n', { n: 2 }), '2 gemmes');
  assert.match(api.langNum(1234.5), /^1\s234,5$/, 'French: 1 234,5');
});
test('loading: the copy kept on the device first, then the file; offline keeps English', async () => {
  const { api, store } = load({ langs: ['fr-CA'], files: { fr: frFile } });
  api.LANG_ON.fr = 1;
  await api.langLoad();
  assert.equal(api.loaded, 'fr');
  assert.ok(JSON.parse(store['kidsgame.langTable']).lines['sky.intro']);
  const off = load({ langs: ['fr-CA'] }); off.api.LANG_ON.fr = 1; await off.api.langLoad();
  assert.equal(off.api.loaded, 'en');
  const kept = load({ langs: ['fr-CA'], store: { 'kidsgame.langTable': JSON.stringify({ lang: 'fr', lines: frFile.lines }) } }); kept.api.LANG_ON.fr = 1; await kept.api.langLoad();
  assert.equal(kept.api.loaded, 'fr', 'offline: the kept copy');
});
test('hero titles: only the title is translated, with the hero\'s own form; never a title alone', () => {
  const { api } = load();
  api.langUse('fr', frFile.lines);
  assert.equal(api.nameIn('Sir Bram 2'), 'Chevalier Bram 2');
  assert.equal(api.nameIn('Scout Isla 7', 'girl'), 'Éclaireuse Isla 7');
  assert.equal(api.nameIn('Scout Isla 7', 'boy'), 'Éclaireur Isla 7');
  assert.equal(api.nameIn('Scout Isla 7', 'neither'), 'Éclaireur Isla 7');
  assert.equal(api.nameIn('Warden Lark 9'), 'Warden Lark 9', 'missing in this table: English');
  assert.equal(api.nameIn('Brightfern'), 'Brightfern', 'word-piece names stay');
  assert.equal(api.nameIn('Sir'), 'Sir');
});
test('the name table has the 12 titles of SUP-014 with their forms, and every title the game rolls', () => {
  const t = Object.fromEntries(names.titles.map(x => [x.en, x]));
  assert.equal(names.titles.length, 12);
  const want = { Lord: ['Seigneur', 'Señor'], Lady: ['Dame', 'Señora'], Sir: ['Chevalier', 'Caballero'], Dame: ['Chevalière', 'Dama'], Master: ['Maître', 'Maestro'], Mistress: ['Maître', 'Maestra'],
    Captain: ['Capitaine', 'Capitán'], Ranger: ['Garde-forêt', 'Guardabosques'], Scout: ['Éclaireur', 'Explorador'], Keeper: ['Gardien', 'Guardián'], Seeker: ['Chercheur', 'Buscador'], Warden: ['Sentinelle', 'Centinela'] };
  for (const [en, [fr, es]] of Object.entries(want)) { assert.equal(t[en].fr, fr, en); assert.equal(t[en].es, es, en); }
  assert.equal(t.Captain.es_f, 'Capitana'); assert.equal(t.Scout.fr_f, 'Éclaireuse'); assert.equal(t.Keeper.es_f, 'Guardiana'); assert.equal(t.Seeker.fr_f, 'Chercheuse');
  assert.ok(!names.titles.some(x => /Maîtresse|rôdeur|Revenant/i.test(JSON.stringify(x))), 'words the Lore Keeper left out');
  const rolled = JSON.parse('[' + /const titles = \[([^\]]+)\]/.exec(game)[1].replace(/'/g, '"') + ']');
  for (const r of rolled) assert.ok(t[r], r + ' is in the name table');
  assert.match(game, /const TITLES_SAME = \{ fr: \['Captain', 'Ranger', 'Warden', 'Master'\], es: \['Ranger', 'Warden'\] \};/, 'Neither: the same-for-everyone titles first');
  assert.equal(names.lines.find(l => l.key === 'vital.borrow').fr, 'Le chant n\'a pas de mots à lui. Alors il emprunte les tiens.');
});
test('www/lang/en.json is made from the game and up to date', () => {
  assert.equal(read('www/lang/en.json'), enJson(game), 'run node scripts/lang-tables.mjs');
  const { lines, prefixes } = gameLines(game);
  assert.ok(Object.keys(lines).length > 500);
  for (const p of ['sky', 'gate', 'buy', 'title', 'lang', 'vital', 'story']) assert.ok(prefixes.includes(p), p);
  assert.equal(new Set(prefixes).size, prefixes.length, 'every prefix once');
  assert.ok(!Object.values(lines).some(v => /^[a-z0-9]*_[a-z0-9_]*$/.test(v)), 'no ids (one plain word in a named line field, like moonflower, is a line)');
});
test('fr.json and es.json: only keys the game has, the name table\'s titles, and nothing from an old English line', () => {
  const en = JSON.parse(read('www/lang/en.json'));
  for (const l of ['fr', 'es']) {
    const f = JSON.parse(read(`www/lang/${l}.json`));
    assert.equal(f.lang, l);
    for (const k of Object.keys(f.lines)) assert.ok(en.lines[k] || /^title\.\w+(\.f)?$/.test(k), l + ' ' + k);
    assert.equal(f.lines['title.Sir'], l === 'fr' ? 'Chevalier' : 'Caballero');
  }
  const rows = [{ key: 'sky.intro', en: en.lines['sky.intro'], text: 'Bonjour', state: 'checked' }, { key: 'sky.howTo', en: en.lines['sky.howTo'], text: 'x', state: 'ai' },
    { key: 'sky.here', en: 'an old line', text: 'vieux', state: 'checked' }, { key: 'sky.greet', en: 'an old line', text: 'Bon vent !', state: 'approved' }, { key: 'sky.tabTour', en: en.lines['sky.tabTour'], text: 'Tour', state: 'held' }];
  const out = JSON.parse(langFile('fr', en, rows, names)).lines;
  assert.equal(out['sky.intro'], 'Bonjour');
  assert.equal(out['sky.greet'], 'Bon vent !', 'approved by a person: kept');
  for (const k of ['sky.howTo', 'sky.here', 'sky.tabTour']) assert.equal(out[k], undefined, k + ' is not shipped');
  assert.equal(nameLines(names, 'es')['title.Captain.f'], 'Capitana');
});
test('the translation job: what needs work, the check in code, and what the answers become', () => {
  const en = { 'a.b': 'Bring me {n} wood', 'a.c': 'Hello', 'a.d': 'Same' };
  assert.deepEqual(L.needWork(en, [{ key: 'a.c', en: 'Hi', state: 'checked' }, { key: 'a.d', en: 'Same', state: 'ai' }]), ['a.b', 'a.c']);
  assert.deepEqual(L.needWork(en, [{ key: 'a.c', en: 'Hi', state: 'approved' }]), ['a.b', 'a.c', 'a.d'], 'approved with changed English: asked again, the database only marks it');
  assert.deepEqual(L.needWork(en, [{ key: 'a.c', en: 'Hi', en_now: 'Hello', state: 'approved' }]).includes('a.c'), false, 'already marked');
  assert.equal(L.codeCheck('Bring me {n} wood', 'Apporte-moi {n} bois'), '');
  assert.equal(L.codeCheck('Bring me {n} wood', 'Apporte-moi du bois'), 'placeholders differ');
  assert.equal(L.codeCheck('<b>Hi</b>', 'Salut'), 'HTML tags differ');
  assert.equal(L.codeCheck('Level 5', 'Niveau 6'), 'numbers differ');
  assert.equal(L.codeCheck('Hi', 'Visite www.example.com'), 'a link or address was added');
  assert.equal(L.codeCheck('Go now please', 'x'.repeat(80)), 'much longer than the English');
  const w = L.takeWritten('fr', ['a.b', 'a.c', 'a.d'], en, { lines: [{ key: 'a.b', text: 'Apporte-moi du bois' }, { key: 'a.c', text: 'Bonjour' }] });
  assert.deepEqual(w.rows.map(r => [r.key, r.state]), [['a.b', 'held'], ['a.c', 'ai']]);
  assert.deepEqual(w.toCheck.map(r => r.key), ['a.c']);
  const c = L.takeChecked([...w.toCheck, { key: 'a.d', lang: 'fr', en: 'Same', text: 'Pareil', state: 'ai' }], { lines: [{ key: 'a.c', ok: true, why: '' }, { key: 'a.d', ok: false, why: 'too formal' }] });
  assert.deepEqual(c.map(r => [r.key, r.state, r.note]), [['a.c', 'checked', ''], ['a.d', 'held', 'too formal']]);
  const r = L.writerRequest('fr', ['a.c'], en, names, 'claude-sonnet-5-5');
  assert.match(r.system[0].text, /"tu"/); assert.match(r.system[0].text, /Chevalier/); assert.match(r.system[0].text, /le Livre des arbres/);
  assert.ok(!/navigator|player|email/i.test(JSON.stringify(r.messages)), 'only game lines are sent');
  assert.match(L.writerRequest('es', ['a.c'], en, names, 'm').system[0].text, /Latin American/);
  assert.deepEqual(L.fromCustomId(L.customId('w', 'es', 12)), { kind: 'w', lang: 'es', i: 12 });
  const S = L.settingsFrom([{ key: 'tr_cap_month', value: 5 }, { key: 'tr_chunk', value: 9999 }], [{ key: 'tr_model', value: 'Bad Model!' }]);
  assert.equal(S.tr_cap_month, 5); assert.equal(S.tr_chunk, 150); assert.equal(S.model, 'claude-sonnet-5-5'); assert.equal(S.checkModel, 'claude-haiku-5-5');
  assert.ok(Math.abs(L.usageUsd({ input_tokens: 1e6, output_tokens: 1e6 }, 2, 10, true) - 6) < 1e-9);
  for (const k of ['gate.pin', 'buy.x', 'help.y', 'deleteData.z', 'age.ask']) assert.ok(L.SAFETY_KEYS.test(k), k);
  assert.ok(!L.SAFETY_KEYS.test('sky.intro'));
});
test('the function: key in Supabase only, the owner or the schedule only, and the monthly limit', () => {
  const f = read('docs/functions/translate/index.ts');
  assert.match(f, /Deno\.env\.get\('ANTHROPIC_API_KEY'\)/);
  assert.doesNotMatch(f + read('docs/functions/translate/logic.mjs'), /sk-ant-/);
  assert.match(f, /tr_cron_ok/); assert.match(f, /data\.user\.email === OWNER/);
  assert.match(f, /tr_month_usd/); assert.match(f, /ai_cap_now/);
  assert.match(f, /tr_put/, 'writes go through tr_put, which never changes an approved line');
});
test('migration 0059: public read, owner and job writes, the language guard and the log', () => {
  const m = read('docs/migrations/0059_translations.sql');
  assert.match(m, /grant select on public\.translations to anon, authenticated;/);
  assert.doesNotMatch(m, /grant (insert|update|delete)[^;]*on public\.translations/);
  assert.match(m, /if found and cur\.state = 'approved' then/);
  assert.match(m, /raise exception 'not ready: every safety line must be approved by a person first'/);
  assert.match(m, /create trigger market_settings_lang_guard before insert or update on public\.market_settings/);
  assert.match(m, /'lang_fr', 0\), \('lang_es', 0\)/, 'off to start');
  assert.match(m, /\('tr_cap_month', 20\)/);
  assert.match(m, /'lives_model', 'chat_model', 'tr_model', 'tr_check_model'/, 'every earlier text key repeated');
  // 0060 (0.6.266) adds g. (txtG lines in the game's safety parts); the newest tr_safety and the job agree
  const m60 = read('docs/migrations/0068_translations_person_check.sql');   // the newest tr_safety (0068, SPEC-118 part B)
  const safety = /select p_key ~ '([^']+)'/.exec(m60)[1];
  assert.equal(safety, L.SAFETY_KEYS.source, 'the database and the job agree on the safety lines');
  assert.ok(L.SAFETY_KEYS.test('g.abc') && L.GROWN_KEYS.test('g.abc') && !L.SAFETY_KEYS.test('p.abc'));
  assert.match(read('docs/migrations/0060_translations_safety_g_rollback.sql'), /\|parent\)\\\.'/);
  const en = JSON.parse(read('www/lang/en.json')).lines;
  assert.ok(Object.keys(en).filter(k => k.startsWith('g.')).length > 40, 'the safety parts\' lines are g. lines');
  assert.match(read('docs/migrations/README.md'), /0059_translations\.sql/);
});
test('the owner card, the record, the privacy line and Android\'s language list', () => {
  const card = read('www/owner-admin.html'), page = read('www/parents.mjs');
  assert.match(card, /id="langCard"/); assert.match(page, /sb\.rpc\('tr_owner'\)/); assert.match(page, /sb\.rpc\('tr_undo'/); assert.match(page, /sb\.rpc\('tr_set'/);
  assert.match(page, /\$\('langCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(read('docs/EVENTS.md'), /\| `language_changed` \|/);
  assert.match(read('www/privacy.html'), /The game reads your device's language on your device to choose its language\. We do not use location for this\./);
  const hook = JSON.parse(read('package.json')).scripts['capacitor:sync:after'];
  assert.match(hook, /www\/lang\/android-res/); assert.match(hook, /android:localeConfig=/);
  const xml = read('www/lang/android-res/xml/locales_config.xml');
  for (const l of ['en', 'fr', 'es']) assert.match(xml, new RegExp(`<locale android:name="${l}"/>`));
  assert.match(game, /data-lang="\$\{u\}"/, 'the Settings row');
  assert.match(game, /const shownName = \(name, key\) => \(key && ownNameCache\.get\(key\)\) \|\| nameIn\(safeName\(name\)\);/);
});

// Step 2 (0.6.264): words still written in code may only go down. Lower INLINE_MAX in the release that moves words into
// tables; it is 0 when every line a player reads comes from a table (SPEC-117 done-when 4).
const INLINE_MAX = 0;
test('words written in code never grow (tables of data are registered with their line fields)', () => {
  const left = inlineLines(game);
  assert.ok(left.length <= INLINE_MAX, left.length + ' lines written in code, more than ' + INLINE_MAX + ': put new words in a table. Newest: ' + left.slice(-3).map(x => x.line + ' ' + x.text.slice(0, 50)).join(' | '));
  assert.deepEqual(ENGLISH_ONLY, ['GAME_HISTORY', 'MIRELO_LESSONS', 'PZ_THINGS', 'QUIZ_TEEN_WORDS', 'QUIZ_WORD_ROWS']);   // QUIZ_WORD_ROWS: the word quiz's English words (SPEC-118 writes them per language)   // QUIZ_TEEN_WORDS: SPEC-126's word lists, written per language by the PM
  const lines = gameLines(game).lines;
  // data tables: ids and names that stay are not lines, their line fields are
  assert.equal(lines['staffJob.cook.dept'], undefined);
  assert.equal(lines['staffJob.cook.line'], 'Stew for sixty! Who stole a carrot?');
  assert.equal(lines['skyIsland.0.name'], undefined, 'island names stay (SUP-014)');
  assert.equal(lines['dungeon.0.name'], undefined, 'dungeon names stay (SUP-014)');
  assert.equal(lines['asker.tilla.name'], undefined, 'characters keep their names');
  assert.equal(lines['tut.0.id'], undefined);
  assert.ok(lines['tut.0.touch'] && lines['puzzle.0.goal'] && lines['item.dirt.name']);
});

test('a data table with line fields is translated in place, and only those fields', () => {
  const g = load({ langs: ['fr-FR'], store: { 'kidsgame.lang': 'fr' } }).api;
  const T = { a: { id: 'x', name: 'Big Rock', line: 'Hello there' }, list: [{ id: 'y', line: 'Good day' }] };
  g.langTable('zz', T, ['line']);
  g.langUse('fr', { 'zz.a.line': 'Bonjour', 'zz.list.0.line': 'Bonne journée', 'zz.a.name': 'Gros rocher' });
  assert.equal(T.a.line, 'Bonjour');
  assert.equal(T.list[0].line, 'Bonne journée');
  assert.equal(T.a.name, 'Big Rock', 'a field that is not named stays as it is');
  assert.equal(T.a.id, 'x');
  g.langUse('en');
  assert.equal(T.a.line, 'Hello there');
});

test('txt(): a line written in code reads the same in English, takes its translation by the hash of the English, and falls back', () => {
  const i = game.indexOf('function langHash(s) {'), j = game.indexOf('// A line by its key, with {names}');
  const f = new Function('let langLines = null;\n' + game.slice(i, j) + '\nreturn { txt, langHash, set: l => { langLines = l; } };')();
  assert.equal(f.txt('Repair {0} for {1} gems?', ['Iron sword', 4]), 'Repair Iron sword for 4 gems?');
  assert.equal(f.txt('<div class="qmsg">Looking at the shelf...</div>'), '<div class="qmsg">Looking at the shelf...</div>');
  f.set({ ['p.' + f.langHash('Repair {0} for {1} gems?')]: 'Réparer {0} pour {1} gemmes ?' });
  assert.equal(f.txt('Repair {0} for {1} gems?', ['Épée', 4]), 'Réparer Épée pour 4 gemmes ?');
  assert.equal(f.txt('Not here yet.'), 'Not here yet.', 'no translation: the English');
  // the same hash as scripts/lang-tables.mjs, so en.json has every txt line under its key
  const en = JSON.parse(read('www/lang/en.json')).lines;
  assert.equal(en['p.' + f.langHash('Not enough gems yet.')], 'Not enough gems yet.');
  const calls = [...game.matchAll(/\btxt\((['"])((?:(?!\1)[^\\]|\\.)*)\1/g)].length;
  assert.ok(calls > 600, calls + ' lines written with txt()');
  // HTML in a line keeps its attributes: the job's check refuses a changed class or data- field
  assert.equal(L.codeCheck('<button class="tbuy" data-vyes="1">Yes</button>', '<button class="tbuy" data-vyes="1">Oui</button>'), '');
  assert.equal(L.codeCheck('<button class="tbuy" data-vyes="1">Yes</button>', '<button class="tachat" data-vyes="1">Oui</button>'), 'HTML tags differ');
});

test('step 2d (0.6.268): the last lines written in code are in tables or txt; castle chat questions are translated on screen but still sent by number', () => {
  const g = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
  for (const t of ['CHAT_QUESTIONS', 'SKILLS', 'PZ_SUBJECT', 'VENDOR_NAMES', 'REPORT_CATS', 'TOY_BADGE_TEXT', 'JAR_TEXT', 'MISSION_WORDS', 'TOGETHER_TEXT', 'REPORT_WORDS', 'CODE_LINES'])
    assert.match(g, new RegExp("langTable\\('\\w+', " + t + '\\);'), t);
  assert.match(g, /question: q, hero:/, 'the server gets the question number, never its words');
  assert.ok(!/JAR_WHERE|MP_STOP_MSG|REPORT_THANKS|TOGETHER_OFF\b/.test(g), 'an old constant is still used');
});

// ---- SPEC-117 part H (0.6.287): longer words, and the words the checker had missed ----
test('part H: words between tags and the values put into a line count as lines; the checker finds them', () => {
  const page = s => '<html><script type="module">' + s + '</script></html>';
  assert.equal(inlineLines(page("const a = '<span>empty</span>';")).length, 1, 'one word between tags is a line');
  assert.equal(inlineLines(page("const a = `<button class=\"x\">${y}</button>`;")).length, 0, 'tags and a value only: no line');
  assert.equal(inlineLines(page("const a = txt('Hi {0}', [ok ? 'all is well here' : '']);")).length, 1, 'a value put into a line is checked too');
  assert.equal(inlineLines(page("const a = txt('Hi <b>{0}</b>', [n]);")).length, 0, 'the line itself is in the table');
  assert.equal(inlineLines(game).length, 0);
});

test('part H: the words written in the page\'s HTML come from the page table and follow a change of language', () => {
  const b = game.indexOf('<body'), e = game.indexOf('<script type="module">');
  const body = game.slice(b, e).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '');
  const block = game.slice(game.indexOf('// ---- Words written in the page itself (SPEC-117 part H'), game.indexOf('// ---- end of words written in the page itself ----'));
  assert.ok(block.length > 500, 'the block is there');
  const lines = [...block.matchAll(/^\s*\w+: '([^']+)'/gm), ...block.matchAll(/, \w+: '([^']+)'/g)].map(m => m[1]);
  const norm = t => t.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  // the splash is drawn before any language is known; the game's name stays; the Bag and Controls buttons are written by code
  const set = new Set(['Adventurers of Drenerics', 'Loading...', 'Bag (B)', 'Controls']);
  for (const m of body.matchAll(/>([^<>]*[A-Za-z]{2,}[^<>]*)</g)) {
    const t = norm(m[1]);
    if (!set.has(t)) assert.ok(lines.map(norm).includes(t), 'in the page table: ' + t);
  }
  for (const m of body.matchAll(/(?:aria-label|title|placeholder)="([^"]*[A-Za-z]{2,}[^"]*)"/g)) assert.ok(lines.includes(m[1]), 'attribute in the page table: ' + m[1]);
  assert.match(block, /langRedraw\.push\(\(\) => \{ pageWords\(\); applyPad\(\); renderUI\(\); if \(powersOpen\) renderPowers\(\); \}\);/);
});

test('part H: nothing a player reads is cut with "..." and buttons break a long word with a hyphen', () => {
  const css = game.slice(0, game.indexOf('<script type="module">'));
  assert.doesNotMatch(css, /text-overflow:\s*ellipsis/, 'no ... in the game\'s styles');
  assert.match(css, /button,\.btn,\[role="button"\],\.tbuy,\.drop,\.prow,\.title\{overflow-wrap:break-word;hyphens:auto;-webkit-hyphens:auto\}/);
  assert.match(game, /document\.documentElement\.lang = lang/, 'hyphens follow the page\'s language');
});

// ---- SPEC-118 part B (0.6.288): the lines a person checks before a language is turned on ----
test('SPEC-118 B: the start wizard, Settings, the first dive and the quiz panel are k. lines a person approves; children\'s register', () => {
  const en = JSON.parse(read('www/lang/en.json')).lines;
  assert.ok(Object.keys(en).filter(k => k.startsWith('k.')).length >= 40, 'k. lines are in the English table');
  for (const k of ['k.x', 'story.hero.welcome', 'quizTeen.clue', 'frQ.level', 'g.x']) assert.ok(L.SAFETY_KEYS.test(k), k);
  assert.ok(!L.GROWN_KEYS.test('k.x'), 'k. lines are read by children: tu / tú');
  assert.ok(!L.SAFETY_KEYS.test('p.x'));
  const cut = (a, b) => { const i = game.indexOf(a); return game.slice(i, game.indexOf(b, i + a.length)); };
  for (const [name, part] of [['Settings', cut('function renderSettings', '\n}\n')], ['start wizard', cut('// ---- Start wizard (0.6.125)', '\n// ---- ')],
    ['quiz panel', cut('// ---- Quiz Friends: the question panel', '\n// ---- ')]]) {
    assert.ok(/txtK\(/.test(part), name + ' uses txtK');
    assert.ok(!/(?<![\w.$])txt\(/.test(part), name + ' has no plain txt line left');
  }
  assert.match(read('docs/migrations/0068_translations_person_check_rollback.sql'), /\|parent\|g\)\\\.'/);
  assert.match(read('docs/migrations/README.md'), /0068_translations_person_check\.sql/);
});
