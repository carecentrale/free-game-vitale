// Click away closes every box (0.6.345, Nick's report of 13 Dec 2026: "triple check all boxes have this function when clicking away")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const game = readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const a = game.indexOf('// ---- Click away closes every box'), b = game.indexOf('// ---- end of click away ----');
const block = game.slice(a, b);
const ids = re => [...block.matchAll(re)].map(m => m[1]);
const listed = name => { const s = block.slice(block.indexOf('const ' + name)); return s.slice(0, s.indexOf('];') + 2); };
const BOXES = ids(/\['([A-Za-z]+)', \(\) =>/g);
const OWN = [...listed('AWAY_OWN').matchAll(/'([A-Za-z]+)'/g)].map(m => m[1]);
const staysTxt = block.slice(block.indexOf('const AWAY_STAYS'), block.indexOf('};', block.indexOf('const AWAY_STAYS')));
const STAYS = [...staysTxt.matchAll(/(?:^|[\s,{])([A-Za-z]+): ['"]/g)].map(m => m[1]);

// Every full-screen box in the game: CSS rules and boxes made in code with position:fixed;inset:0 and an id
function fullScreenIds() {
  const out = new Set();
  for (const m of game.matchAll(/#([A-Za-z]+)\{position:fixed;inset:0[;}]/g)) out.add(m[1]);
  for (const m of game.matchAll(/(\w+)\.id = '([A-Za-z]+)';\s*\n?[^\n]*?\n?\s*\1\.style\.cssText = '[^']*position:fixed;inset:0[;']/g)) out.add(m[2]);
  for (const m of game.matchAll(/(\w+)\.id = '([A-Za-z]+)';[^\n]*\n(?:[^\n]*\n)?\s*\1\.style\.cssText = 'position:fixed;inset:0/g)) out.add(m[2]);
  return [...out].sort();
}

test('the block is there with its marks', () => {
  assert.ok(a > 0 && b > a);
  assert.ok(BOXES.includes('tradePanel'), 'the Lanternmast card and every card on the trade panel');
  assert.ok(BOXES.includes('bookPanel'), 'the Ringbook');
});

test('every full-screen box closes on a click away, closes itself, or has a reason to stay', () => {
  const all = fullScreenIds();
  assert.ok(all.length >= 25, 'found ' + all.length + ': ' + all.join(', '));
  for (const id of all) assert.ok(BOXES.includes(id) || OWN.includes(id) || STAYS.includes(id), id + ' is in no list: add it to AWAY_BOXES (with how it closes), AWAY_OWN or AWAY_STAYS');
});

test('the boxes in AWAY_OWN really close themselves on a tap outside', () => {
  const own = {
    mapBox: /mapEl\.addEventListener\('click', e => \{ if \(e\.target === mapEl\) toggleMap\(false\)/,
    parentArea: /if \(e\.target === panel\) \{ panel\.style\.display = 'none'/,
    rateCard: /rateCard/, wlCard: /if \(e\.target === wlCard\) return close\(\)/, askBox: /if \(e\.target === bg\) return end\(false\)/,
    ageCard: /else if \(e\.target === bg\) end\(null\)/, wtCard: /else if \(e\.target === bg\) end\(-1\)/,
    birdCard: /A tap anywhere else closes the card/, settings: /quitOpen \|\| settingsOpen \|\| bagOpen/, bag: /toggleBag\(false\)/,
    quit: /A tap outside the question means keep playing/, powers: /if \(!powersOpen \|\| powersEl\.contains\(e\.target\)\) return;/, chatLog: /const logTapAway = /,
  };
  for (const id of OWN) { assert.ok(own[id], id + ' needs a check here'); assert.match(game, own[id], id); }
});

test('a click away is used up: it never digs, builds or fights behind the box', () => {
  assert.match(block, /if \(box\) \{ awayDown = box\[0\]; e\.stopImmediatePropagation\(\); e\.preventDefault\(\); return; \}/);
  assert.match(block, /document\.addEventListener\('pointerdown', e => \{[\s\S]*\}, true\);/);
  assert.match(game, /const mseBusy = \(\) => [^\n]*awayOpen\(\) \|\| !!birdCard \|\| awayShown\(\);/, 'mouse look gives the pointer back while a box, a fun fact card or any other card is open');
});
