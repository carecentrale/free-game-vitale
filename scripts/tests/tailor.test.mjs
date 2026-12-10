// SPEC-050 part G (0.6.116): the Tailor's capes, hats, pets and sparkle trails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- The Tailor: capes, hats, pets and sparkle trails (0.6.116'), game.indexOf('// Snapshot of the character, used to build the other players'));
const pure = block.slice(0, block.indexOf('// ---- The Tailor in the world ----'));
const api = new Function('catalog', 'catalogPrice', pure + '\nreturn { TAILOR_KINDS, TAILOR_STEPS, TAILOR_ITEMS, tailorUsual, tailorLocked };')(null, () => NaN);

test('G1: Cape, Hat, Pet and Sparkle trail, Plain to Legend, 3 choices each, at 25, 75, 250, 800 and 2,500 gems', () => {
  assert.deepEqual(api.TAILOR_KINDS, ['cape', 'hat', 'pet', 'trail']);
  assert.deepEqual(api.TAILOR_STEPS, ['plain', 'fine', 'grand', 'royal', 'legend']);
  for (const k of api.TAILOR_KINDS) api.TAILOR_STEPS.forEach((st, i) => {
    const ids = Object.keys(api.TAILOR_ITEMS).filter(id => id.startsWith(k + '_' + st + '_'));
    assert.equal(ids.length, 3, k + ' ' + st);
    for (const id of ids) assert.equal(api.tailorUsual(id), [25, 75, 250, 800, 2500][i]);
  });
  const kind = Object.keys(api.TAILOR_ITEMS).filter(id => id.startsWith('hat_') && !api.TAILOR_ITEMS[id].earned && !api.TAILOR_ITEMS[id].sky).reduce((a, id) => a + api.tailorUsual(id), 0);   // the leaf hat is earned, never sold (0.6.133); the sky goggles are sold at Ottie's workshop only (0.6.140)
  assert.equal(kind / 3, 3650, 'a whole kind, one of each step');
});

test('G2: a step opens only with one look of the step before in that kind; locked steps show their price', () => {
  const own = new Set();
  assert.equal(api.tailorLocked('hat_plain_2', own), '');
  assert.equal(api.tailorLocked('hat_grand_0', own), 'Get a Fine hat first');
  own.add('cape_fine_0');
  assert.equal(api.tailorLocked('hat_grand_0', own), 'Get a Fine hat first', 'a cape does not open hats');
  own.add('hat_fine_2');
  assert.equal(api.tailorLocked('hat_grand_0', own), '');
  assert.match(block, /Save for this/);
});

test('G3 and G4: buying takes exactly the price after Yes and is kept; looks never change strength, speed or gems', () => {
  assert.match(block, /gemChange\(-g\.price, 'tailor:' \+ g\.id\)/);
  assert.ok(game.includes("owned: [...looksOwned], earned: [...earnedLooks] })"));   // earned looks beside them (0.6.133)
  const code = block.replace(/\/\/[^\n]*/g, '');
  assert.ok(!/pw\.|dmg|hurtEnemy|addItem|invCap|PU_|puLeft/.test(code), 'looks touch nothing that makes a child stronger or faster');
  assert.ok(!/enemies|solid\(|hits\(/.test(block.slice(block.indexOf('function updatePets'), block.indexOf('// Sparkle trails'))), 'a pet never fights or blocks');
});

test('G5: other players see looks and pets; the Settings switch hides their pets and trails on this device', () => {
  assert.match(block, /if \(otherPetsOn\) for \(const \[key, o\] of others\)/);
  assert.match(game, /Show other players' pets and trails/);
  assert.match(game, /LOOK_EXTRA = \['cape', 'hat', 'pet', 'trail', 'capeC', 'hatC'\]/);
});

test('G7: the baby dragon comes after a Legend pet, at 20,000 gems, and never fights', () => {
  assert.equal(api.tailorUsual('pet_dragon'), 20000);
  assert.equal(api.tailorLocked('pet_dragon', new Set(['pet_royal_0'])), 'Get a Legend pet first');
  assert.equal(api.tailorLocked('pet_dragon', new Set(['pet_legend_1'])), '');
});

test('sparkle trails are soft and few, and stop with Calm motion or a low frame rate', () => {
  assert.match(block, /if \(calmMotion \|\| \(perfStats && perfStats\.fps && perfStats\.fps < 24\)\) return;/);
});

test('the guide and the release notes tell about the Tailor', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('Find the Tailor in any castle courtyard. Buy capes, hats, pets and sparkle trails with gems.'));
  assert.ok(notes.includes('New: the Tailor! Buy capes, hats, pets and sparkle trails with your gems.'));
});
