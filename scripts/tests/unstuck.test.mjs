// Never stuck in the ground (0.6.198, Nick's bug of 8 Dec 2026). The block is cut out of the game file by its marks and run
// on a small made-up world: the hero stands on the highest land under the whole body, and a hero inside blocks is lifted out.
// The browser test "0.6.198" plays the catapult range where it happened. Run:  node --test scripts/tests/unstuck.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const a = game.indexOf('// ---- Never stuck in the ground (0.6.198'), b = game.indexOf('// ---- end of never stuck in the ground ----');
const block = game.slice(a, b);
const hitsSrc = game.slice(game.indexOf('function hitsBlocks('), a);

// A world of columns: top(x, z) is the first air block of each column; nothing above
function make(top) {
  const ctx = vm.createContext({ Math, Error, HW: 0.3, HH: 1.6, FOOT: 0.01, heroLedge: null, errors: [],
    get: (x, y, z) => (y < top(x, z) ? 1 : 0), solid: t => t === 1, landTopNow: (x, z) => top(Math.floor(x), Math.floor(z)),
    topSpawnPoint: () => [0.5, 50, 0.5] });
  vm.runInContext('var px = 0, py = 0, pz = 0, vx = 0, vy = 0, vz = 0, onGround = true; function logError(e, w) { errors.push(w + " " + e.message); }\n' + hitsSrc + block +
    ';this.api = { heroStandTop, unstuckSpot, unstuckTick, hitsBlocks, set: (x, y, z) => { px = x; py = y; pz = z; }, at: () => [px, py, pz] };', ctx);
  return { ...ctx.api, errors: ctx.errors, ctx };
}
// The catapult range of the bug: land at 10, and one block higher from x = 5 on
const ledge = x => (x >= 5 ? 11 : 10);

test('the block is in the game, called every frame, and used by the catapult step-up', () => {
  assert.ok(a > 0 && b > a, 'the marks are there');
  assert.match(game, /unstuckTick\(dt\);/, 'the update calls the safety net');
  assert.match(game.slice(game.indexOf('function catStepUp('), game.indexOf('function catStepUp(') + 600), /heroStandTop\(px, pz\)/, 'the catapult stands the hero on the whole body\'s floor');
});

test('the floor under the whole body: a back edge on the higher cell stands the hero on it', () => {
  const W = make(x => ledge(x));
  assert.equal(W.heroStandTop(4.7, 0.5), 11, 'x 4.4 to 5.0 touches the cell at 5');
  assert.equal(W.heroStandTop(4.5, 0.5), 10);
  assert.equal(W.hitsBlocks(4.7, 10, 0.5), true, 'the old spot was inside the ground');
  assert.equal(W.hitsBlocks(4.7, W.heroStandTop(4.7, 0.5), 0.5), false);
});

test('a hero inside blocks for a quarter of a second is lifted onto the nearest free spot above', () => {
  const W = make(x => ledge(x));
  W.set(6.5, 9.5, 0.5);   // 1.5 blocks down in the ground
  assert.equal(W.unstuckTick(0.1), false, 'not at once: a moment first');
  assert.equal(W.unstuckTick(0.2), true);
  assert.deepEqual([...W.at()], [6.5, 11, 0.5]);
  assert.equal(W.hitsBlocks(...W.at()), false);
  assert.equal(W.errors.length, 1, 'recorded once as an error report');
  assert.equal(W.unstuckTick(1), false, 'free: nothing more');
});

test('deep in a wall: beside, then the start; never while pulling up a ledge', () => {
  const W = make((x, z) => (x === 0 && z === 0 ? 30 : 10));   // a pillar 20 blocks tall
  W.set(0.5, 10, 0.5);
  assert.deepEqual([...W.unstuckSpot(0.5, 10, 0.5)].map(Number), [-0.5, 10, -0.5], 'a free cell beside, on the ground');
  const S = make(() => 40);   // solid everywhere
  S.set(0.5, 10, 0.5); S.unstuckTick(0.3);
  assert.deepEqual([...S.at()], [0.5, 50, 0.5], 'nowhere free: the start of the world');
  const L = make(x => ledge(x));
  L.ctx.heroLedge = { t: 0 };
  L.set(6.5, 9.5, 0.5);
  assert.equal(L.unstuckTick(1), false, 'the pull-up moves the hero itself');
  L.ctx.heroLedge = null;
  assert.equal(L.unstuckTick(0.3), true);
});
