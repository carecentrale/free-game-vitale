// Dunna in 3D (0.6.329, Nick's bug report of 12 Dec 2026: "looks like a person"). Dunna Deepwick below was a ball on a purple
// cylinder with no face, arms or legs, which read as a head on a stand. The block is read here; the browser test "0.6.329"
// checks her body in the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const a = game.indexOf('// ---- Dunna in 3D (0.6.329'), b = game.indexOf('// ---- end of Dunna in 3D ----');
const block = game.slice(a, b);

test('the block is marked, and the old body-less shape is gone', () => {
  assert.ok(a > 0 && b > a, 'block marks');
  assert.doesNotMatch(game, /b\.cyl\(0\.32, 0\.8, 0x6b5a7a, 0, 0\.45, 0\); b\.ball\(0\.26, 0xe8c7a0/, 'the old cylinder and ball');
});

test('a box body with a face, arms and legs at once, then the 3D Dwarf hero body with her helmet and lamp', () => {
  const box = block.slice(block.indexOf('function dunDunnaBox'), block.indexOf('function dunDunna()'));
  for (const k of ['armL', 'armR', 'legL', 'legR', 'eyes', 'head', 'dunDunnaHelmet']) assert.ok(box.includes(k), 'box body: ' + k);
  assert.match(block, /const DUNNA_LOOK = \{ o: 3, [^}]*race: 'dwarf'/);
  assert.match(block, /hero3Build\(DUNNA_LOOK, \{ bare: true \}\), hero3Moves\(\)/);
  assert.match(block, /b\.bones\.head\.add\(h\)/, 'the helmet on the 3D head');
  assert.match(block, /box\.visible = false/, 'box parts hidden once the 3D body is in');
  assert.match(block, /lifeMat\(DUNNA_LAMP, true\)/, 'the blue lamp glows');
});

test('below has its own scene: the dungeon ticks her body every frame and gives it back before a floor is thrown away', () => {
  assert.match(game, /if \(out\(\)\) dunHeroBack\('below'\);\n  try \{ dunDunnaTick\(dt\); \}/, 'ticked in dunFrame, also while a card is open');
  assert.match(game, /dunDunnaFree\(\);   \/\/ 0\.6\.329[^\n]*\n  if \(dunGroup\) \{ dunScene\.remove\(dunGroup\);/, 'freed before a new floor');
  assert.match(game, /dunDunnaFree\(\); if \(dunGroup\) \{ dunScene\.remove\(dunGroup\); dunGroup = null; \}/, 'freed when leaving');
  assert.match(block, /o\.userData\.kitGeo = true/, 'the floor clean-up leaves the shared hero shapes alone');
  assert.match(block, /if \(st\.gone \|\| dunDunnaSt !== st\) \{ staff3Free\(b\.root\); return; \}/, 'a body that loads after she is gone goes back');
});
