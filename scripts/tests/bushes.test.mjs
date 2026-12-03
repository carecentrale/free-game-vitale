// Real bushes and stumps in the Canadian lands (0.6.154). The browser test is in browser.test.mjs.
// Run:  node --test scripts/tests/bushes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const csv = read('www/data/bushes.csv');

test('the bush table: real Canadian bushes, at least 5 in each of the four homes, every row with a source, none already a tree', async () => {
  const { bushKindsFrom, treeKindsFrom } = await import(path.join(root, 'docs/functions/bird-facts/logic.mjs'));
  const kinds = Object.values(bushKindsFrom(csv)), trees = Object.values(treeKindsFrom(read('www/data/trees.csv'))).map(t => t.name.toLowerCase());
  assert.ok(kinds.length >= 18);
  for (const home of ['forest', 'taiga', 'grassland', 'cold edge']) assert.ok(kinds.filter(k => k.places.includes(home)).length >= 5, home);
  for (const k of kinds) assert.ok(!trees.includes(k.name.toLowerCase()), k.name + ' is already in the tree table');
  const rows = csv.trim().split('\n').slice(1);
  for (const r of rows) assert.match(r, /,https:\/\/[^,]+$/, 'a source on every row: ' + r.slice(0, 40));
  assert.doesNotMatch(csv, /edible|eat|taste|tasty/i, 'the table says nothing about eating');
});

test('no bush name, size or colour in the code; the table is read by its headings', () => {
  const code = game.slice(game.indexOf('// ---- Real bushes (0.6.154'), game.indexOf('// ---- end of real bushes ----')) + game.slice(game.indexOf('function drawBushParts'), game.indexOf("// One chunk's trees as one mesh"));
  assert.ok(code.length > 2000);
  for (const name of ['hazel', 'Labrador', 'bearberry', 'willow', 'rose', 'blueberry']) assert.ok(!code.includes(name), name + ' is not written in the bush code (the release notes may name them)');
  assert.match(game, /fetch\('\/data\/bushes\.csv'\)/);
  assert.match(game, /col\('bush'\), full: col\('full-grown height'\), wide: col\('width'\)/);
});

test('bushes grow on the old bush spots in the Canadian homes only, are walk-through and are never chopped', () => {
  assert.match(game, /if \(kind === 'bush' && bushTable\) \{ const b = bushSpot\(x, y, z\); if \(b\) return \{ kind: 'rbush', t: b/);
  assert.match(game, /const home = treeHomeAt\(x, z\), list = home \? bushKindsOf\(home\) : \[\];/);
  assert.match(game, /solid: false, two: false, fam: kind\.fam/);
  assert.match(game, /if \(pendingTree && !pendingTree\.bush && !pendingTree\.stump\) chopStart\(pendingTree\)/);
});

test('cards and facts never suggest eating a plant; bush facts share the pool and the tree switch', async () => {
  const i = game.indexOf('const BUSH_CARD_TEXT'), words = game.slice(i, game.indexOf('\n', game.indexOf('const STUMP_TEXT')));
  assert.doesNotMatch(words, /\beat|edible|taste|yum/i);
  assert.match(game, /\/\^\(tree\|bush\)_\\d\{1,4\}\$\//, 'the game reads bush facts');
  const L = await import(path.join(root, 'docs/functions/bird-facts/logic.mjs'));
  L.setTreeKinds(L.bushKindsFrom(csv));
  assert.ok(L.TREE_CHECKS.includes('noeat'));
  assert.match(L.writerRequest('bush_2', 'forest', [], 3, 'm').messages[0].content, /Never write that people can eat, taste or pick to eat/);
  assert.match(L.checkerRequest('bush_2', ['a', 'b', 'c', 'd', 'e'], [], 'm').messages[0].content, /"noeat"/);
  assert.equal(L.judge(['One.', 'One two.', 'One two three.', 'One two three four.', 'One two three four five.'], '{"true":true,"safe":true,"simple":true,"limits":true,"new":true,"same":true,"numbers":true}', L.TREE_CHECKS).ok, false, 'a missing noeat answer is not approved');
  const mig = read('docs/migrations/0039_bush_facts.sql');
  assert.match(mig, /\^\(tree\|bush\)_\[0-9\]\{1,4\}\$/);
});
