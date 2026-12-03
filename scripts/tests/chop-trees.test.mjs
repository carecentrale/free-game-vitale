// Chopping trees (0.6.153, Nick's idea of 2 Dec 2026): the rules in the game file. The browser test "Chopping trees" plays it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const game = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const events = fs.readFileSync(new URL('../../docs/EVENTS.md', import.meta.url), 'utf8');
const a = game.indexOf("// ---- Chopping trees (0.6.153, Nick's idea of 2 Dec 2026) ----"), b = game.indexOf('// ---- end of chopping trees ----');
const block = game.slice(a, b);

test('the chopping block is marked and recorded the same way as everything else', () => {
  assert.ok(a > 0 && b > a, 'the marks are there');
  assert.match(block, /logEvent\('tree_chopped', treeKindName\(t\) \+ ' ' \+ how\);/, 'one record, game words only');
  assert.match(events, /\| `tree_chopped` \|/);
  assert.match(events, /\| `chop` \| A tree chopped/);
  assert.match(block, /sendSync\('chop', \{ x: t\.x, z: t\.z \}\);/, 'only the place is sent');
});
test('a short tap still opens the card; holding chops; by hand is slower than with an axe', () => {
  assert.match(block, /const CHOP_HAND = 6, CHOP_AXE = 1\.6, CHOP_HOLD = 0\.35;/);
  assert.match(block, /if \(chopping\.s < CHOP_HOLD\) return;\n  pendingTree = null;/);
  assert.match(game, /if \(pendingTree && !pendingTree\.bush && !pendingTree\.stump\) chopStart\(pendingTree\);/);
  assert.match(game, /pendingTree = null; chopping = null;/, 'letting go stops chopping');
});
test('the tree grows back (the dragons\' list) and the wood is the tree\'s own kind; any wood counts for the captain', () => {
  assert.match(block, /eatTree\(t\.x, t\.z\);/);
  assert.match(game, /for \(let no = 1; no <= 200; no\+\+\) ITEMS\['wood_' \+ no\] = \{ name: 'Wood', kind: 'block', color: 0xa0703f, block: T\.WOOD, wood: no \};/);
  assert.match(block, /it\.name = k\.name\.charAt\(0\)\.toUpperCase\(\) \+ k\.name\.slice\(1\) \+ ' wood'/, 'named from the tree table, never in code');
  assert.match(game, /const skyChoreHave = c => c\.id === 'wood_floor' \? woodCount\(\) : inv\[c\.id\] \|\| 0;/);
  assert.match(game, /axe: +\{ name: 'Axe', +kind: 'tool'/);
  assert.match(game, /\{ give: \[\['gem', 4\]\], gear: 'axe' \}/, 'merchants sell axes');
});
