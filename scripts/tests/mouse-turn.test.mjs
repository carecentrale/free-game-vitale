// The camera's turn for each pixel of a drag, and the look speed sliders (0.6.185, Nick: his son "was struggling hard
// with the mouse sensitivity"; before, 0.6.174). A mouse starts at the block-building games' usual default of 0.15 degrees
// a pixel (Minecraft's 100%), whatever the screen size; fingers at 0.01 a pixel. Run: node --test scripts/tests/mouse-turn.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const a = game.indexOf('const LOOK_BASE'), b = game.indexOf('let lookSpeed', a);
const { dragTurn, LOOK_STEPS, LOOK_NORMAL } = new Function(game.slice(a, b) + '; return { dragTurn, LOOK_STEPS, LOOK_NORMAL };')();
const deg = r => r * 180 / Math.PI;

test('a mouse starts at 0.15 degrees a pixel, on every screen size, and is slower than in 0.6.174', () => {
  assert.ok(Math.abs(deg(dragTurn('mouse', LOOK_NORMAL)) - 0.15) < 1e-9);
  assert.ok(Math.abs(deg(dragTurn('mouse')) - 0.15) < 1e-9, 'no step given: the normal step');
  for (const h of [600, 768, 1080]) assert.ok(dragTurn('mouse', LOOK_NORMAL) < 2 * Math.PI / h * 0.5, `under half the 0.6.174 turn on a ${h}-pixel screen`);
  assert.ok(dragTurn('mouse', LOOK_NORMAL) < 2 * Math.PI / 1440, 'slower than 0.6.174 on a 1440-pixel screen too');
});
test('fingers and pens start at 0.01 a pixel, as before', () => {
  assert.equal(dragTurn('touch', LOOK_NORMAL), 0.01);
  assert.equal(dragTurn('pen', LOOK_NORMAL), 0.01);
});
test('ten steps, slow to fast, the normal step is 1', () => {
  assert.equal(LOOK_STEPS.length, 10);
  assert.equal(LOOK_STEPS[LOOK_NORMAL], 1);
  for (let i = 1; i < LOOK_STEPS.length; i++) assert.ok(LOOK_STEPS[i] > LOOK_STEPS[i - 1]);
  assert.ok(deg(dragTurn('mouse', 0)) < 0.05 && deg(dragTurn('mouse', 9)) > 0.35, 'room both ways');
});
test('the drag uses the slider of the pointer kind; the sliders are in Settings and kept on the device', () => {
  assert.match(game, /const turn = dragTurn\(e\.pointerType, lookSpeed\[lookKind\(e\.pointerType\)\]\);/);
  assert.match(game, /lookKinds\(\)\.map\(lookHtml\)/);
  assert.match(game, /localStorage\.setItem\('kidsgame\.look'/);
  assert.match(game, /logEvent\('look_speed_changed', k \+ ' ' \+ \(lookSpeed\[k\] \+ 1\)\)/);
});
