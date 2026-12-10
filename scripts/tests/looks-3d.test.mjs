// Looks on 3D heroes (0.6.192, Nick's request of 8 Dec 2026): capes, hats and earned looks on the 3D hero's bones.
// The browser test "0.6.192" wears them. Run:  node --test scripts/tests/looks-3d.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const game = fs.readFileSync(new URL('../../build/prototype-3d-v7.html', import.meta.url), 'utf8');
const a = game.indexOf("// ---- Looks on 3D heroes (0.6.192, Nick's request of 8 Dec 2026) ----"), b = game.indexOf('// ---- end of looks on 3D heroes ----');
const block = game.slice(a, b);

test('one set of pieces: dressAcc makes them for the box hero and again for the 3D hero, on its bones', () => {
  assert.ok(a > 0 && b > a);
  assert.match(game, /root\.userData\.accLook = look; hero3Dress\(root\);/, 'every change of look dresses the 3D hero too');
  assert.match(game, /group\.add\(b\.root\);\n[^\n]*look3Anim[^\n]*\n    hero3Dress\(group\);/, 'and a 3D hero dresses as soon as it has loaded');
  assert.match(block, /dressAcc\(tmp, look\);/);
  assert.match(block, /const H3_ACC = \{ hat: \['head',.*cape: \['chest',.*scarf: \['chest',.*backpack: \['chest',/);
  assert.doesNotMatch(game, /Market looks on 3D heroes: a later spec/, 'the old note that hid them is gone');
});

test('a worn hat hides the outfit\'s hat, helmet and mask; a worn cape or backpack its cape and quiver; a scarf hides nothing', () => {
  assert.match(block, /const H3_HIDE = \{ hat: \['Hat', 'Helmet', 'HelmetVisor', 'Mask'\], cape: \['Cape', 'Quiver'\], backpack: \['Cape', 'Quiver'\], scarf: \[\] \};/);
  assert.match(block, /o\.visible = o\.userData\.h3v && !hide\.has\(part\);/, 'taking a look off shows the outfit\'s own part again');
});

test('never on the first-person arms', () => {
  assert.match(block, /if \(!st \|\| !st\.ready \|\| st\.arms/);
  assert.match(game, /st = \{ key: '', want: '', on: false, retry: 0, arms \};/);
});
