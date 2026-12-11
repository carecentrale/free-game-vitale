// Tap to go (0.6.185, Nick of 8 Dec 2026: "a click/tap to go option for younger children that is off by default").
// Run: node --test scripts/tests/tap-to-go.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// Tap to go (Nick, 8 Dec 2026'), game.indexOf('// ---- end of look speed and tap to go ----'));

// The block's rules, run with a small stand-in world
function load(store = {}) {
  const env = { px: 0, pz: 0, camYaw: 0, said: [], logs: [] };
  const f = new Function('env', 'localStorage', 'THREE', 'scene', `
    let px = 0, pz = 0, camYaw = 0, press = null, digging = null, armSwing = 0;
    const REACH = 7, say = t => env.said.push(t), logEvent = (k, d) => env.logs.push(k + ' ' + d), logOnce = (k, d) => env.logs.push(k + ' ' + d);
    const solid = () => true, get = () => 1, friendOn = () => false;
    ${block}
    return { get tapGoOn() { return tapGoOn; }, setTapGo, goTopFace, goStart, goStop, goSteer, get goTo() { return goTo; },
      at: (x, z, yaw = 0) => { px = x; pz = z; camYaw = yaw; } };`);
  const ring = { position: { set() {} }, rotation: {}, visible: false };
  return [f(env, { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    { Mesh: function () { return ring; }, RingGeometry: function () {}, MeshBasicMaterial: function () {}, DoubleSide: 2 }, { add() {} }), env, store];
}

test('off at first, and kept on the device when turned on', () => {
  const [g, env, store] = load();
  assert.equal(g.tapGoOn, false);
  g.setTapGo(true);
  assert.equal(store['kidsgame.tapGo'], '1');
  assert.deepEqual(env.logs, ['tap_go_changed on']);
  assert.equal(load(store)[0].tapGoOn, true);
});
test('only a tap on the top of a block walks; a side or a monster does not', () => {
  const [g] = load();
  assert.ok(g.goTopFace({ dig: [3, 4, 5], place: [3, 5, 5] }));
  assert.ok(!g.goTopFace({ dig: [3, 4, 5], place: [4, 4, 5] }));
  assert.ok(!g.goTopFace({ dig: [3, 4, 5], place: [3, 3, 5] }));
  assert.ok(!g.goTopFace({ enemy: {}, dig: [3, 4, 5], place: [3, 5, 5] }));
});
test('the hero is steered toward the spot, whichever way the camera looks, and stops there', () => {
  for (const yaw of [0, 1, -2.5, Math.PI]) {
    const [g] = load();
    g.at(0, 0, yaw);
    g.goStart([10, 2, 0]);   // the spot is at x 10.5, z 0.5
    const w = g.goSteer(0, 0, 0.016);
    // update() turns the stick back by the camera: wx = sx cos + sz sin, wz = -sx sin + sz cos
    const c = Math.cos(yaw), s = Math.sin(yaw), wx = w.sx * c + w.sz * s, wz = -w.sx * s + w.sz * c;
    assert.ok(wx > 0.99 && Math.abs(wz) < 0.06, `yaw ${yaw}: heads for the spot`);
    g.at(10.4, 0.45, yaw);
    assert.equal(g.goSteer(0, 0, 0.016), null);
    assert.equal(g.goTo, null, 'arrived');
  }
});
test('the keys or the stick stop the walk; a blocked way stops with a kind word', () => {
  const [g, env] = load();
  g.goStart([10, 2, 0]);
  assert.equal(g.goSteer(1, 0, 0.016), null);
  assert.equal(g.goTo, null);
  assert.ok(env.logs.includes('tap_go_walk own'));
  g.goStart([10, 2, 0]);
  for (let i = 0; i < 200 && g.goTo; i++) g.goSteer(0, 0, 0.016);   // never gets closer
  assert.equal(g.goTo, null);
  assert.match(env.said.join(), /can't get there/);
  assert.ok(env.logs.includes('tap_go_walk stuck'));
});
test('wired into the game: the press, the release, the walk, the hop and Settings', () => {
  assert.match(game, /if \(tapGoOn && goTopFace\(a\) && !\(held\(\) && ITEMS\[held\(\)\] && ITEMS\[held\(\)\]\.kind === 'block'\)\) \{ pendingGo = /);
  assert.match(game, /if \(pendingGo && press && press\.id === e\.pointerId && !press\.moved\) \{ goStart\(pendingGo\.a\.dig\);/);
  assert.match(game, /const goWay = goSteer\(sx, sz, dt\);/);
  assert.match(game, /const jd = !catAt && \(k\('Space'\) \|\| touch\.J \|\| pad\.J \|\| !!\(goWay && blocked && onGround\)\);/);   // 0.6.195: no jump while at a catapult (SPEC-103); pad.J: a game controller (SPEC-144)
  assert.match(game, /goTick\(\);/);
  assert.match(game, /id="tapGoSwitch"/);
  assert.match(block, /const GO_HOLD = 0\.3;/);
});
