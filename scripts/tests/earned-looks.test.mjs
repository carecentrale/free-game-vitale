// Earned looks and the bag's two tabs (0.6.133, SPEC-066). The taps are checked in the browser tests.
// Run:  node --test scripts/tests/earned-looks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Earned looks (0.6.133, SPEC-066) ----'), game.indexOf('// ---- end of earned looks ----'));

test('one earned-looks list that any feature awards into, with how it was earned; the leaf hat is the first', () => {
  assert.ok(block.length > 100, 'the marked block is there');
  assert.match(block, /const EARNED_LOOKS = \[/);
  assert.match(block, /function awardLook\(id, how\)/);
  assert.match(block, /TAILOR_ITEMS\.hat_leaf = \{ kind: 'hat'.*earned: true \}/);
  assert.match(block, /'a birch leaf'.*'an oak leaf'.*'a red maple leaf'.*'a golden larch leaf'/s);
  assert.match(game, /name: 'Greenbrim', earned: true/, 'the leaf hat is the Greenbrim (SUP-005)');
});

test('earned looks are never sold, traded, dropped or kept in the chest, and are not a Tailor step', () => {
  assert.match(game, /function tailorGoods\(c\) \{ return Object\.keys\(TAILOR_ITEMS\)\.filter\(id => !TAILOR_ITEMS\[id\]\.toy && !TAILOR_ITEMS\[id\]\.earned/);
  assert.match(game, /looksOwned = new Set\(Array\.isArray\(g\.owned\) \? g\.owned\.filter\(d => TAILOR_ITEMS\[d\] && !TAILOR_ITEMS\[d\]\.earned\)/);
  assert.ok(!/awardLook\([^)]*\)[^;]*looksOwned\.add/.test(game));
  // the Tailor's step rule counts bought looks only (looksOwned), never earned ones
  assert.match(game, /const own = looksOwned\.has\(x\.id\), lock = own \? '' : tailorLocked\(x\.id, looksOwned\)/);
});

test('the leaf hat keeps its own colours and carries its leaf to friends', () => {
  assert.match(game, /if \(out\.hat === 'hat_leaf'\) \{ out\.hatC = '';/);
  assert.match(game, /'hat_leaf' \+ leafLevel\(\)/);
  assert.match(game, /\/\^hat_leaf\(\[0-4\]\)\$\//);
});

test('the bag opens on Things; both tabs are big enough to tap', () => {
  assert.match(game, /if \(bagOpen && !was\) bagTab = 'things';/);
  assert.match(game, /\[\['things', txt\('Things'\)\], \['looks', txt\('My looks'\)\]\]/);
  assert.match(game, /data-bagtab="\$\{id\}" style="[^"]*min-height:56px/);
});
