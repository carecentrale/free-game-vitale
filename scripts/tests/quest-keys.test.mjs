// Quest keys (0.6.346, Nick's request of 13 Dec 2026): Q opens Quests, C Companions, 1 to 9 pick a numbered quest
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const game = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const A = "// ---- Quest keys (0.6.346, Nick's request of 13 Dec 2026) ----", Z = '// ---- end of quest keys ----';
const block = game.slice(game.indexOf(A), game.indexOf(Z));

test('0.6.346: the quest keys block is marked and wired into the game keys', () => {
  assert.ok(game.includes(A) && game.includes(Z) && game.indexOf(A) < game.indexOf(Z), 'block marks');
  const input = game.slice(game.indexOf('// ---- Input ----'), game.indexOf('// ---- Input ----') + 1500);
  assert.match(input, /e\.code === 'KeyQ' \|\| e\.code === 'KeyC'\) && qkTab\(e\)/, 'Q and C go to the tabs');
  assert.match(input, /\/\^Digit\[1-9\]\$\/\.test\(e\.code\) && qkPick\(e\)/, 'digits go to the quest list first');
  assert.ok(input.indexOf('qkPick(e)') < input.indexOf('catKey(e)') && input.indexOf('qkPick(e)') < input.indexOf('selectSlot('), 'before the catapult keys and the quick bar');
  assert.match(input, /INPUT\|TEXTAREA\|SELECT/, 'never while typing in a box');
});

test('0.6.346: Q and C stay out of the way of cards, the map and the grown-up check', () => {
  assert.match(block, /if \(anyPanelOpen\(\) \|\| mapOpen \|\| gate\) return false;/);
  assert.match(block, /t === 'comp' && !cmpOn\(\)\) return false/, 'no Companions tab while a grown-up turned companions off');
  assert.match(block, /logOpen && logTab === t\) \{ toggleLog\(false\)/, 'the same key closes it');
});

test('0.6.346: numbers pick the main button of a row, never Shuffle, Yes, No or Walk out', () => {
  assert.match(block, /button:not\(\[disabled\]\):not\(\[data-qshuf\]\):not\(\[data-qyes\]\):not\(\[data-qno\]\)/);
  assert.match(block, /classList\.contains\('qnow'\)\) continue/);
  assert.match(block, /out\.length >= 9/);
  assert.match(game, /el\.innerHTML = dunQuestsHtml\(\); qkNumbers\(\);/, 'numbers drawn with the list');
  assert.match(block, /if \(!qkKeys\) return;/, 'numbers only once a key was pressed (not on phones and tablets)');
  assert.doesNotMatch(block, /localStorage|sendPresence|shareBlock/, 'nothing kept or sent but the record');
});

test('0.6.346: the record and the Controls key list', () => {
  for (const d of ['quests', 'companions', 'pick']) assert.ok(block.includes(`'${d}'`), d);
  assert.match(block, /logOnce\('key_shortcut'/);
  assert.match(fs.readFileSync(new URL('../../docs/EVENTS.md', import.meta.url), 'utf8'), /\| `key_shortcut` \|/);
  assert.match(game, /\{ act: 'quests', col: '#[0-9a-f]{6}', keys: \['KeyQ'\] \}/);
  assert.match(game, /\{ act: 'comp', col: '#[0-9a-f]{6}', keys: \['KeyC'\] \}/);
  assert.match(game, /quests: 'Quests \(then 1 to 9 picks a quest\)', comp: 'Companions'/);
});

test('0.6.351: a number keeps the list open and shows the quest picked (Nick, 14 Dec 2026)', () => {
  assert.match(block, /row\.b\.click\(\);\n  if \(!logOpen && !anyPanelOpen\(\) && !mapOpen\) \{ logTab = 'quests'; toggleLog\(true\); \}/);
  assert.match(block, /classList\.add\('qpick'\)/);
  assert.match(game, /#questList \.qrow\.qpick\{animation:qkPick/);
});
