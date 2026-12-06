// The camera's turn for each pixel of a drag (0.6.174, Nick: "the mouse sensitivity is a bit too fast on PC").
// A mouse follows the three.js camera controls' standard (one full turn for a drag the height of the screen);
// fingers keep 0.01 a pixel. Run: node --test scripts/tests/mouse-turn.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const src = game.slice(game.indexOf('function dragTurn('), game.indexOf('\n', game.indexOf('function dragTurn(')));
const dragTurn = new Function(src + '; return dragTurn;')();

test('a mouse drag the height of the screen is one full turn; slower than before on a PC screen', () => {
  assert.ok(Math.abs(dragTurn('mouse', 1080) * 1080 - 2 * Math.PI) < 1e-9);
  assert.ok(dragTurn('mouse', 1080) < 0.01 * 0.7, 'about 40% slower than before on a 1080-pixel screen');
  assert.ok(dragTurn('mouse', 100) <= 2 * Math.PI / 400, 'never faster than on a 400-pixel screen');
});
test('touch and pen keep the old turn', () => {
  assert.equal(dragTurn('touch', 400), 0.01);
  assert.equal(dragTurn('pen', 900), 0.01);
  assert.match(game, /const turn = dragTurn\(e\.pointerType, innerHeight\);/);
});
