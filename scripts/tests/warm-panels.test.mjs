// 0.6.124: the warm panels (Nick's choice, 29 Nov 2026), gems outside the bag, the Blacksmith's grouped gear, the merchant's
// two columns, the trading post's (i) card and the lesson that shows the answer, and the calm new-version card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };

test('gems take no room in the bag; everything else still does', () => {
  const src = between('const bagN = ', '\n// A piece of gear by its uid');
  const make = (inv, gear) => new Function('inv', 'gear', src + '\nreturn { bagN, invTotal };')(inv, gear);
  const a = make({ dirt: 4, stone: 3, gem: 223 }, [{}, {}]);
  assert.equal(a.invTotal(), 9, '4 dirt + 3 stone + 2 gear; the 223 gems do not count');
  assert.equal(a.bagN('gem', 50), 0);
  assert.equal(a.bagN('dirt', 50), 50);
  assert.equal(a.bagN('sky_ticket', 3), 0, 'sky tickets take no room (0.6.140)'); assert.equal(a.bagN('umbrella', 1), 0);
  const terms = between('function tradeTerms(o) {', '// \'\' if the trade can be made now');
  assert.match(terms, /room: bagN\(o\.get\[0\], o\.get\[1\]\) - bagN\(id, n \* sellFactor\(id\)\)/, 'selling: the gems you get take no room');
  assert.match(terms, /bagN\(id, n\)/, 'buying: the gems you pay are not room set free either');
  assert.match(game, /if \(d\.id !== 'gem' && invTotal\(\) >= invCap\(\)\) \{ say\(txt\('Bag is full/, 'a gem on the ground is picked up even with a full bag');
  assert.match(game, /const bagFits = l => invTotal\(\) \+ \(l\.item\.startsWith\('gear_'\) \? 1 : bagN\(l\.item, l\.n\)\) <= invCap\(\);/);
});

test('the Blacksmith shows like-new gear of the same kind and level as one row with a count', () => {
  const src = between('function smithGroups() {', 'function smithBody(pic) {');
  const GEAR = { leather_armor: { kind: 'armor', dur: 50 }, wood_sword: { kind: 'weapon', dur: 40 }, spell: { kind: 'spell', dur: 1 } };
  const gearLv = g => g.lv || 0, maxDur = g => Math.round(GEAR[g.t].dur * (1 + 0.1 * gearLv(g)));
  const gear = [
    ...Array.from({ length: 8 }, (_, i) => ({ uid: 'a' + i, t: 'leather_armor', dur: 50 })),
    { uid: 'w1', t: 'leather_armor', dur: 22 },                 // worn: a row of its own
    { uid: 'u1', t: 'leather_armor', lv: 2, dur: 60 },          // upgraded: another kind of row
    { uid: 's1', t: 'wood_sword', dur: 40 }, { uid: 'm', t: 'spell', dur: 1 },
  ];
  const rows = new Function('gear', 'GEAR', 'gearLv', 'maxDur', src + '\nreturn smithGroups();')(gear, GEAR, gearLv, maxDur);
  assert.deepEqual(rows.map(r => [r.g.uid, r.n]), [['a0', 8], ['w1', 1], ['u1', 1], ['s1', 1]]);
  const body = between('function smithBody(pic) {', '// ---- Sky iron in the world');
  assert.match(body, /<span class="tcount">x\$\{n\}<\/span>/, 'the count shows as "x8"');
  assert.match(body, /data-vask="up:\$\{g\.uid\}"/, 'Upgrade on a group uses the first piece');
});

test('the merchant: your bag on one side, the shop on the other, and the trade said in words', () => {
  const src = between('// The merchant\'s panel (0.6.124)', 'function openTrade(m) {');
  assert.match(src, /col\('sell', 'Your bag', 'tap to sell'\)/);
  assert.match(src, /col\('buy', 'Shop', 'tap to buy'\)/);
  assert.match(src, /`Sell \$\{t\.give\[0\]\[1\]\} \$\{ITEMS\[t\.give\[0\]\[0\]\]\.name\} for/);
  assert.ok(!/Bag \$\{invTotal\(\)\}/.test(src), 'no bag count on the merchant panel');
  const side = new Function(src.match(/const tradeSide = [^\n]+/)[0] + '\nreturn tradeSide;')();
  assert.equal(side({ parts: true }), 'sell');
  assert.equal(side({ give: [['dirt', 8]], get: ['gem', 1] }), 'sell');
  assert.equal(side({ give: [['gem', 15]], gear: 'iron_sword' }), 'buy');
});

test('the trading post: no fee on the panel; the (i) card says it in words, with the % for grown-ups', () => {
  const render = between('function renderPost(note = \'\') {', 'async function postClick(e) {');
  assert.ok(!/Trading fee this week/.test(render), 'the fee line is gone');
  assert.match(render, /data-pinfo="1" aria-label="How this post works"/);
  assert.match(render, /the keeper keeps 1 gem out of every \{0\} this week\.', \[Math\.max\(1, Math\.round\(100 \/ fee\)\)\]/);
  assert.match(render, /Grown-ups: the fee is \{0\}% this week\. It can change from week to week\.', \[fee\]/);
  assert.equal(Math.round(100 / 5), 20, 'a 5% fee reads as 1 gem out of every 20');
});

test('the trader lesson shows the answer tapped and says why before going on', () => {
  const lesson = new Function(between('const LESSON = [', '// The posts in a world:') + '\nreturn LESSON;')();
  for (const L of lesson) { assert.ok(L.why && L.why.length > 10, 'each question explains the right answer'); assert.ok(L.hint); }
  const click = between('async function postClick(e) {', 'async function tradeBuy(l) {');
  assert.match(click, /P\.lpick = \{ i: \+d\.lans, ok: \+d\.lans === L\.right \}/, 'a tap marks the answer, it does not jump to the next question');
  assert.match(click, /if \(d\.lnext\) \{ P\.lpick = null; P\.li\+\+;/, 'Next question moves on');
  const render = between('function renderPost(note = \'\') {', 'async function postClick(e) {');
  assert.match(render, /k\.ok \? ' lok' : ' lno'/);
  assert.match(render, /txt\('Start trading'\) : txt\('Next question'\)/);
});

test('every panel is warm: one style block covers each panel the game has', () => {
  const css = between('/* ---- Warm panels (0.6.124)', '</style>');
  for (const sel of ['#powers', '#quit', '#settings', '#bag', '#chatLog', '#wiz .box', '#slots .box', '#tipPanel .tbox', '#quizPanel .qbox', '#tradePanel .qbox', '#jarPanel .qbox', '#teachPanel>div', '[style*="background:#1d2440"]', '[style*="background:#1e2236"]', '#updNeeded>div', '#mapBox', '#settings .row', '#bag .slot'])
    assert.ok(css.includes(sel), 'warm style for ' + sel);
  assert.match(css, /zoom:\.75/, 'panels are 25% smaller');
  const zoomed = css.slice(0, css.indexOf('{zoom:.75}')).split('\n').pop();
  assert.ok(!/quizPanel|tipPanel/.test(zoomed), 'quiz questions and Vital\'s tips keep their big buttons');
  assert.match(css, /--wp:#f6e3c6/, 'parchment');
  for (const m of css.matchAll(/min-height:(\d+)px/g)) assert.ok(+m[1] * 0.75 >= 30 || +m[1] >= 40, 'buttons stay big enough to tap');
});

test('the new-version card replaces the green button on top of the top row', () => {
  const src = between('// 0.6.124: a calm card under the top row', 'function updShowNeeded(text) {');
  assert.match(src, /New version ready!/);
  assert.match(src, /Your world is saved\. Restart when you like\./);
  assert.match(src, /updLater\.textContent = 'Later'/);
  assert.ok(!/top:6px/.test(src), 'nothing sits on top of the top row any more');
});

test('a new menu cannot slip in with an old dark box: every dark box colour the script uses is turned warm', () => {
  // Menus the script draws itself are made warm by their box colour. A new dark colour would stay dark, so it must be added
  // to the warm block first (CLAUDE.md, "Warm panels"). The splash's loading bar is not a menu.
  const script = game.slice(game.indexOf('<script type="module">'));
  const css = between('/* ---- Warm panels (0.6.124)', '</style>');
  const lum = c => [1, 3, 5].reduce((a, i) => a + parseInt(c.slice(i, i + 2), 16), 0) / 3;
  const dark = new Set([...script.matchAll(/background:(#[0-9a-fA-F]{6})\b/g)].map(m => m[1].toLowerCase()).filter(c => lum(c) < 60 && c !== '#2a1a0c'));
  for (const c of dark) assert.ok(css.includes(`[style*="background:${c}"]`), `${c} is a dark box colour in the script: add it to the warm panels block`);
  const sheet = game.slice(0, game.indexOf('/* ---- Warm panels (0.6.124)'));
  for (const id of [...sheet.matchAll(/\n  (#[a-zA-Z]+)\{position:fixed;[^}]*background:rgba\((?:10,12,25|20,20,35),\.9/g)].map(m => m[1]))
    assert.ok(css.includes(id), id + ' is a full panel in the old dark colour: add it to the warm panels block');
});
