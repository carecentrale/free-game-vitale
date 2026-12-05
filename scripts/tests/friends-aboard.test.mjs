// Friends aboard (0.6.167, Nick's report of 4 Dec 2026: "Vital is flying"). Vital and the quiz friends stand on an
// airship's deck or a Lanternmast (skyBodyFloor, used by friendFloor) and ride along with the airship like the hero.
// The world code is copied out of the game file and a real airship hull is used.
// Run from the repository root:  node --test scripts/tests/friends-aboard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + ';({ skyBodyFloor, skyHull, skyHullAt, skyLocal, skyWorldOf, skyInHull, skyShipLen, SKY_LANE0 })', ctx);

// one airship high in the sky, turned a little, as skyDrawShips makes it solid
const L = 64;
const G = W.skyHull(L), ship = { x: 1000.3, y: W.SKY_LANE0 + 5, z: 2000.7, yaw: 0.6 };
ctx.skyBodies = [{ ship: 0, pt: (x, y, z) => { const l = W.skyLocal(ship, x, y, z); return W.skyHullAt(G, l[0], l[1], l[2], 0) > 0; } }];

test('Vital finds the top deck of an airship (no land blocks up there)', () => {
  for (const [lx, lz] of [[0, 4], [3, -10], [-5, 12]]) {
    const [x, , z] = W.skyWorldOf(ship, [lx, 0, lz]);
    const f = W.skyBodyFloor(x, z, ship.y + 3, ship.y - 8);
    assert.ok(f !== null, 'a floor at ' + lx + ',' + lz);
    assert.ok(Math.abs(f - ship.y) < 0.05, 'on the top deck: ' + (f - ship.y));
  }
});

test('beside the airship there is no floor: a friend is never put in the open sky', () => {
  const [x, , z] = W.skyWorldOf(ship, [G.hw + 4, 0, 0]);
  assert.equal(W.skyBodyFloor(x, z, ship.y + 3, ship.y - 8), null);
  ctx.skyBodies = [];
  assert.equal(W.skyBodyFloor(ship.x, ship.z, ship.y + 3, ship.y - 8), null, 'no airship near: nothing');
});

test('friendFloor uses the airship floor, and skyDrawShips carries Vital and a quiz friend with the airship', () => {
  const ff = game.slice(game.indexOf('function friendFloor('), game.indexOf('const monsterNear'));
  assert.match(ff, /skyBodyFloor\(x, z, yRef \+ 3, yRef - 8\)/);
  const draw = game.slice(game.indexOf('function skyDrawShips('), game.indexOf('function skyAirMeta('));
  assert.match(draw, /for \(const f of \[pal, friend\]\) if \(f\) \{ const lf = skyLocal\(o\.s, f\.x, f\.y, f\.z\); if \(skyInHull\(o\.G, lf\)\) \[f\.x, f\.y, f\.z\] = skyWorldOf\(s, lf\); \}/);
  assert.ok(game.includes('// ---- Friends aboard (0.6.167') && game.includes('// ---- end of friends aboard ----'));
});
