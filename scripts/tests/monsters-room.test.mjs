// Monsters keep their room (0.6.228, Nick's report of 9 Dec 2026: monsters came close and piled up on the hero).
// The rules run here; the browser test "0.6.228 monsters keep their room" plays them in the game. Run:
//   node --test scripts/tests/monsters-room.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const A = '// ---- Monsters keep their room (0.6.228', B = '// ---- end of monsters keep their room ----';
const block = game.slice(game.indexOf(A), game.indexOf(B));
const R = vm.runInContext(block + ';({ monSpread, monLeaveWay, MON_GAP, MON_HERO_ROOM, MON_STAY, MON_LEAVE, MON_CALM })', vm.createContext({ Math }));

test('the block is in the game, with its marks, and pure (no THREE, no chance, no clock)', () => {
  assert.ok(game.indexOf(A) > 0 && game.indexOf(B) > game.indexOf(A));
  assert.doesNotMatch(block, /THREE|Math\.random|performance|Date\.now/);
});

// Runs the push alone on a group of monsters for a while (every frame each monster takes its push), like the game does.
const settle = (mons, heroes, secs = 4, dt = 1 / 30) => {
  for (let f = 0; f < secs / dt; f++) for (let i = 0; i < mons.length; i++) {
    const m = mons[i], near = mons.filter((o, j) => j !== i).map(o => ({ ...o, i: mons.indexOf(o) }));
    const [dx, dz] = R.monSpread(m.x, m.z, m.hw, i, near, heroes, dt); m.x += dx; m.z += dz;
  }
  return mons;
};

test('Nick\'s picture: five monsters in one spot on a standing hero spread out round the hero, none on the hero or on each other', () => {
  const mons = Array.from({ length: 5 }, () => ({ x: 10, z: 10, hw: 0.3 }));
  settle(mons, [[10, 10]]);
  for (let i = 0; i < mons.length; i++) {
    assert.ok(Math.hypot(mons[i].x - 10, mons[i].z - 10) >= R.MON_HERO_ROOM + 0.3 - 0.02, 'monster ' + i + ' keeps off the hero');
    for (let j = i + 1; j < mons.length; j++) assert.ok(Math.hypot(mons[i].x - mons[j].x, mons[i].z - mons[j].z) >= 0.6 + R.MON_GAP - 0.05, `monsters ${i} and ${j} do not overlap`);
  }
});

test('a push is gentle (at most 3 blocks a second), and monsters already apart are not moved', () => {
  const [dx, dz] = R.monSpread(0, 0, 0.3, 0, [{ x: 0, z: 0, hw: 0.3, i: 1 }], [[0, 0]], 1 / 30);
  assert.ok(Math.hypot(dx, dz) <= 0.1 + 1e-9);
  assert.deepEqual([...R.monSpread(0, 0, 0.3, 0, [{ x: 3, z: 0, hw: 0.3, i: 1 }], [[0, 5]], 1 / 30)], [0, 0]);
  // a big Brute (wider) keeps a wider gap
  const big = R.monSpread(0, 0, 0.4, 0, [{ x: 1.1, z: 0, hw: 0.4, i: 1 }], [], 1);
  assert.ok(big[0] < 0, 'pushed away from the other Brute');
});

test('losing interest: after 10 to 16 seconds of following, walk off for 5 seconds away from the hero, then leave heroes alone for 30', () => {
  assert.deepEqual([...R.MON_STAY], [10, 16]); assert.equal(R.MON_LEAVE, 5); assert.equal(R.MON_CALM, 30);
  const [ux, uz] = R.monLeaveWay(5, 0, 0, 0, 0);
  assert.ok(ux > 0.99 && Math.abs(uz) < 0.01, 'straight away from the hero');
  for (const turn of [-1, 1]) { const [a, b] = R.monLeaveWay(5, 0, 0, 0, turn); assert.ok(a > 0.7, 'turned a little, still away'); assert.ok(Math.abs(Math.hypot(a, b) - 1) < 1e-9); }
  const smart = game.slice(game.indexOf('function monSmart('), game.indexOf('// ---- end of smart monsters ----'));
  assert.match(smart, /en\.chaseT > en\.stayT/);
  assert.match(smart, /en\.calmT = MON_CALM/);
  assert.match(smart, /climbLog\('monster_left'\)/);
  assert.match(game, /if \(smart !== 2\) monKeepRoom\(en, dt\);/);
});

test('the record word is listed in docs/EVENTS.md under climb', () => {
  const ev = fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8');
  assert.match(ev.split('\n').find(l => l.startsWith('| `climb`')), /`monster_left`/);
});
