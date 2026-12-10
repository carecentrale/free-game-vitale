// SPEC-123 French names in the world (0.6.277, EPIC-14). The block is copied out of the game file and run here with the
// real list (www/quiz/fr/world-names-fr.tsv); the places that show the names are read as text.
// Run from the repository root:  node --test scripts/tests/french-names.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i >= 0 && j > i, 'marks not found: ' + a); return game.slice(i, j); };
const block = cut('// ---- French names in the world (0.6.277, SPEC-123, EPIC-14) ----', '// ---- end of French names in the world ----');
const frRules = cut('// ---- French with Quiz Friends: the questions (0.6.274, SPEC-122, EPIC-14) ----', '// ---- end of French with Quiz Friends: the questions ----');
const tsvParse = vm.runInContext(frRules.slice(frRules.indexOf('function frParseTsv'), frRules.indexOf('// Splits a French entry')) + ';frParseTsv', vm.createContext({ String }));
const names = tsvParse(read('www/quiz/fr/world-names-fr.tsv')).filter(r => r.french && r.english);

function world({ fr = true, offered = true, gameLang = 'en', setting = 1, voice = true } = {}) {
  const els = {}, said = [];
  const el = id => ({ id, innerHTML: '', style: {} });
  const ctx = vm.createContext({
    Date, Map, String, setTimeout: () => 0, clearTimeout: () => {},
    SUBJ_CFG: { fr: { names: setting } }, subjects: { fr }, subjOffered: id => id === 'fr' && offered && gameLang !== 'fr',
    frLists: { names }, LANG_EN: { 'item.stone.name': 'Stone', 'enemy.goblin.name': 'Goblin' },
    ITEMS: { stone: { name: gameLang === 'es' ? 'Piedra' : 'Stone' }, traders_charm: { name: "Trader's Charm" }, wood_3: { name: 'Wood' } },
    BIRD_NAMES: { songbird: 'Songbird', geese: 'Goose' }, ENEMY_KINDS: { goblin: { name: 'Goblin' } },
    esc: s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    frVoice: () => voice, frSay: t => { said.push(t); return true; }, labelOf: id => ctx.ITEMS[id].name + ' x1',
    document: { addEventListener: () => {}, head: { append: () => {} }, body: { append: e => { els[e.id] = e; } }, getElementById: id => els[id] || null,
      createElement: () => el('') },
    Object,
  });
  vm.runInContext(block + ';this.F = { frNamesOn, frNameOf, frItemName, frBirdName, frTreeName, frEnemyName, frNameHtml, frLabel, frPickItem, frPickEnemy, frPickShow, FRW_GAP_MS };', ctx);
  return { F: ctx.F, els, said };
}

test('SPEC-123: every tree and bush in the game and every name in the list is found by its English name', () => {
  const { F } = world();
  const csv = f => read(f).split('\n').slice(1).filter(Boolean).map(l => l.split(',')[1]);
  for (const t of csv('www/data/trees.csv')) assert.ok(F.frTreeName({ kind: { name: t } }), 'tree ' + t);
  for (const b of csv('www/data/bushes.csv')) assert.ok(F.frTreeName({ bush: true, kind: { name: b } }), 'bush ' + b);
  assert.equal(F.frItemName('stone'), 'de la pierre');
  assert.equal(F.frBirdName('geese'), 'une oie');
  assert.equal(F.frEnemyName('goblin'), 'un gobelin');
  assert.equal(F.frTreeName({ stump: true, kind: { name: 'sugar maple' } }), '', 'a stump shows no tree name');
  for (const r of names) assert.match(r.french, /^(de la |de l'|du |des |un |une |le |la |les |l')/, 'every name has its article: ' + r.french);
});

test('SPEC-123: things with no French entry show only their name, as before', () => {
  const { F } = world();
  assert.equal(F.frItemName('traders_charm'), '');
  assert.equal(F.frItemName('wood_3'), '');
  assert.equal(F.frLabel('traders_charm'), "Trader's Charm x1", 'the bag label is unchanged');
  assert.equal(F.frNameHtml(''), '');
  assert.equal(F.frPickShow('+1 Wood', ''), false);
});

test('SPEC-123: off when French is off for the child, not offered, the game is in French, or fr_world_names is 0', () => {
  for (const o of [{ fr: false }, { offered: false }, { gameLang: 'fr' }, { setting: 0 }]) {
    const { F } = world(o);
    assert.equal(F.frNamesOn(), false, JSON.stringify(o));
    assert.equal(F.frItemName('stone'), '');
    assert.equal(F.frLabel('stone'), 'Stone x1');
  }
  const es = world({ gameLang: 'es' }).F;
  assert.equal(es.frItemName('stone'), 'de la pierre', 'a game in Spanish finds the name by the English kept in LANG_EN');
});

test('SPEC-123: the pick-up card shows the line, the French name and a speaker button; no button without a French voice', () => {
  const w = world();
  w.F.frPickItem('stone', 1);
  assert.match(w.els.frPick.innerHTML, /\+1 Stone/);
  assert.match(w.els.frPick.innerHTML, /lang="fr">de la pierre<button class="frSay" data-frsay="de la pierre"/);
  assert.equal(w.els.frPick.style.display, 'block');
  w.els.frPick.innerHTML = '';
  w.F.frPickItem('stone', 1);
  assert.equal(w.els.frPick.innerHTML, '', 'the same thing shows again only after the gap');
  w.F.frPickEnemy('goblin');
  assert.match(w.els.frPick.innerHTML, /un gobelin/);
  const quiet = world({ voice: false });
  assert.doesNotMatch(quiet.F.frNameHtml('une oie'), /frSay/);
  assert.match(quiet.F.frNameHtml('une oie'), /une oie/, 'the text stays');
  assert.match(world().F.frLabel('stone'), /^<span>Stone x1<span class="frn" lang="fr">de la pierre/);
});

test('SPEC-123: the names are shown in the pick-up, the bag and the bird, tree and bush cards; no AI, nothing sent', () => {
  assert.match(game, /frPickItem\(id, n\);   \/\/ its French name/);
  assert.match(game, /frPickEnemy\(en\.kind\);/);
  assert.equal((game.match(/\$\{frLabel\(id\)\}/g) || []).length, 2, 'both lists of the bag');
  assert.match(game, /'<\/div>' \+ frNameHtml\(frBirdName\(kind\)\)/);
  assert.match(game, /'<\/div>' \+ frNameHtml\(frTreeName\(t\)\)/);
  assert.doesNotMatch(block, /fetch\(|logEvent|logOnce|sendSync|tradeRpc|localStorage/, 'nothing kept or sent');
  assert.match(game, /langTable\('frWorld', FRW_TEXT\)/);
});
