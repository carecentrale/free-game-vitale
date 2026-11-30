// The quest arrow (0.6.123): when the goal (Nell, Tilla, Stan, a marked monster or a glowing thing) is on the screen,
// the arrow floats just above it and points down at it. Before, it stayed at the top edge pointing up, which looked
// like it pointed at the sky. Off the screen it stays at the edge and turns toward the goal. Run:
//   node --test scripts/tests/quest-arrow.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Quest arrow place'), game.indexOf('// ---- end Quest arrow place'));
const place = new Function(block + '; return missionArrowPlace;')();
const W = 360, H = 780;

test('a goal on the screen gets the arrow just above it, pointing down at it', () => {
  const a = place(270, 180, true, 0.4, W, H, 0);
  assert.equal(a.over, true);
  assert.equal(a.x, 270);
  assert.ok(a.y < 180 && a.y > 140, 'just above the goal, not at the top edge');
  assert.equal(a.rot, Math.PI, 'pointing down');
});

test('a goal behind the camera or off the screen gets the edge arrow, turned toward it', () => {
  for (const [sx, sy, front] of [[270, 180, false], [-50, 300, true], [200, 30, true], [200, H - 50, true]]) {
    const a = place(sx, sy, front, Math.PI / 2, W, H, 0);
    assert.equal(a.over, false);
    assert.ok(a.x < W / 2, 'a goal to the left puts the arrow on the left');
    assert.equal(a.rot, -Math.PI / 2);
  }
});

test('the arrow aims above the goal\'s own ground height, not the child\'s, and the bob stays small', () => {
  assert.match(game, /missionScr\.set\(best\.t\[0\], ty \+ 1\.6, best\.t\[1\]\)\.project\(camera\)/);
  assert.match(game, /bm && bm\.y \? bm\.y : py/);
  const lo = place(200, 300, true, 0, W, H, 0), hi = place(200, 300, true, 0, W, H, 1);
  assert.ok(Math.abs(lo.y - hi.y) <= 8);
});
