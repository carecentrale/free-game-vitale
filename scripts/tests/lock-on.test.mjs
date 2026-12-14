// Lock on to a target (SPEC-168). The "Lock on to a target" block is cut out of the game file and run on its own with a small
// stand-in world: what R, Tab, LOCK and R3 lock, the next target and the wrap, letting go (16 blocks, 2 seconds out of sight),
// taps out of reach, the fireball, the hero's turn, the camera with Calm motion and the setting, the ring. The rest checks
// that it is wired into the game (keys, controller, taps, Settings, Controls, the owner's card, records, words).
// The first adventure's two straw targets are checked in first-adventure.test.mjs, in play by the browser test "SPEC-168".
// Run from the repository root:  node --test scripts/tests/lock-on.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), en = JSON.parse(read('www/lang/en.json')).lines;
const A = '// ---- Lock on to a target (SPEC-168) ----', Z = '// ---- end of lock on to a target ----';
const block = game.slice(game.indexOf(A), game.indexOf(Z));
const plain = s => s.replace(/\/\/.*$/gm, '');

// A small stand-in for three.js: only what the block uses
class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } lengthSq() { return this.x ** 2 + this.y ** 2 + this.z ** 2; } }
class Color { constructor(c) { this.h = 0; this.s = 0; this.l = 0; this.hex = c; } setHSL(h, s, l) { Object.assign(this, { h, s, l }); return this; } copy(c) { Object.assign(this, { h: c.h, s: c.s, l: c.l }); return this; } getHSL(t) { return Object.assign(t, { h: this.h, s: this.s, l: this.l }); } }
const THREE = {
  Vector3: V3, Color, DoubleSide: 2, RingGeometry: class {},
  MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); this.color = new Color(o.color); } },
  Mesh: class { constructor(g, m) { this.material = m; this.position = new V3(); this.rotation = {}; this.scale = { x: 1, setScalar(v) { this.x = v; } }; this.visible = true; this.parent = null; } },
};
function world(o = {}) {
  const said = [], events = [], casts = [], tut = [], hits = [];
  const scene = { add(g) { g.parent = scene; } };
  const ctx = {
    THREE, Math, Number, JSON, Array, String, Object, Set, Map, Infinity, isFinite,
    px: 0, py: 10, pz: 0, HH: 1.9, camYaw: 0, calmMotion: false, avatar: { rotation: { y: 0 } }, swingT: 0, fight: null, digging: null,
    enemies: [], ENEMY_KINDS: { goblin: {}, imp: {} }, dunInside: () => false, walls: new Set(), solid: t => t === 1,
    get: (x, y, z) => ctx.walls.has(x + ',' + y + ',' + z) ? 1 : 0, playRoot: () => scene,
    vendorsNear: () => ctx.vendors || [], friend: null, humObjs: new Map(), worldN: 0, lifeGroups: new Map(), CAT: { on: 1 }, catAt: null, catNear: new Map(), catBusy: () => false,
    tut: null, DG: null, sfx: () => {}, logEvent: (k, d) => events.push(k + ' ' + d), tutEvent: (t, d) => tut.push(t + ' ' + (d && d.what)), say: t => said.push(t),
    anyPanelOpen: () => false, mapOpen: false, logOpen: false, gate: null, paused: false, spellArmed: false, defOf: () => null, held: () => null,
    aim: () => null, SWORD_REACH: 2, swordGap: e => Math.max(0, Math.hypot(e.x - ctx.px, e.z - ctx.pz) - 0.45),
    castFireball: (d, t) => casts.push(t), raftOn: false, raftRide: null, skyRide: null,
    angDiff: (a, b) => { let d = (a - b) % (Math.PI * 2); if (d < -Math.PI) d += Math.PI * 2; if (d > Math.PI) d -= Math.PI * 2; return d; },
    localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = v; } },
    document: { getElementById: () => null }, txt: t => t, esc: t => String(t), marketValues: () => ({}),
    tapFriend: () => hits.push('quiz'), dunTapChest: () => hits.push('chest'), tutTargetTap: t => hits.push('target ' + t.i), tapMerchant: m => hits.push(m.vendor ? 'seller' : m.cat ? 'catapult' : m.staff ? 'staff' : 'humstone'),
    performance: { t: 100000, now() { return this.t; } }, setTimeout: () => 0, clearTimeout: () => {},
    said, events, casts, tutEvents: tut, hits, ...o,
  };
  vm.createContext(ctx);
  vm.runInContext(block + '\n;globalThis.L = { LOCK, setLockSettings, lockPick, lockNextOf, lockSees, lockChoices, lockPress, lockKey, lockLetGo, lockTick, lockTap, lockAimed, lockCast, lockFace, lockCamTurn, lockUse, lockRingLook, lockColour, lockPad, lockRowsHtml, lockMonsterNear, setLockMine, lockMine, get t() { return lockT; }, ring: () => lockRingMesh() };', ctx);
  return ctx;
}
const mon = (x, z, kind = 'goblin', more = {}) => ({ kind, x, y: 10, z, hp: 5, base: 1, ...more });
const marketRows = () => [...game.matchAll(/\['(lock_\w+)', 'lock', ([\d.]+), ([\d.]+), ([\d.]+)/g)].map(m => [m[1], +m[2], +m[3], +m[4]]);

test('SPEC-168: the block is marked once; the lock lives on this device only (nothing sent, nothing saved but the two switches)', () => {
  for (const m of [A, Z]) assert.equal(game.split(m).length, 2, m);
  assert.doesNotMatch(plain(block), /sendSync|sendHit|channel\.|presence|sb\.|fetch\(|saveGame/, 'nothing about the lock leaves the device');
  assert.match(block, /const LOCK_KEY = 'kidsgame\.lock';/);
  assert.match(block, /logEvent\('lock_on', how \+ ' ' \+ \(lockT\.kind === 'monster' \? 'monster' : 'thing'\)\)/, 'the one record: how and what kind, once a visit');
  assert.equal((plain(block).match(/logEvent\(|logOnce\(/g) || []).length, 1, 'no other record');
});

test('SPEC-168: R locks the nearest monster within 12 blocks it can see, never one at 13; again moves to the next nearest and wraps', () => {
  const w = world(); const a = mon(5, 0), b = mon(0, 8), c = mon(13, 0), d = mon(-11, 0);
  w.enemies.push(a, b, c, d);
  assert.equal(w.L.lockPress('keys'), true);
  assert.equal(w.L.t.ref, a, 'the nearest');
  w.L.lockPress('keys'); assert.equal(w.L.t.ref, b, 'the next nearest');
  w.L.lockPress('keys'); assert.equal(w.L.t.ref, d);
  w.L.lockPress('keys'); assert.equal(w.L.t.ref, a, 'back to the first after the last; the one 13 blocks away never');
  assert.deepEqual(w.events, ['lock_on keys monster'], 'one record a visit');
  assert.deepEqual(w.tutEvents.slice(0, 1), ['lock goblin'], 'the adventure and the lesson hear of each lock');
  // a wall between: not seen, not locked
  const v = world(); v.enemies.push(mon(6, 0)); for (let y = 9; y <= 13; y++) v.walls.add('3,' + y + ',0');
  v.L.lockPress('keys'); assert.equal(v.L.t, null); assert.deepEqual(v.said, ['Nothing to lock on to nearby.']);
  // the owner's range
  const r = world(); r.enemies.push(mon(13, 0)); r.L.setLockSettings({ lock_range: 14 }); r.L.lockPress('keys'); assert.equal(r.L.t.kind, 'monster');
});

test('SPEC-168: only monsters and things in the world: never another player, a night creature or a block; below only the monsters below', () => {
  assert.doesNotMatch(plain(block.slice(block.indexOf('function lockMonsters'), block.indexOf('function lockChoices'))), /others|players|ncCells|nightCreature|chunk|setBlock/, 'the lists hold monsters and usable things only');
  const w = world(); w.enemies.push(mon(3, 0, 'goblin', { below: true }), mon(4, 0, 'dragonling_not_a_monster'));
  w.L.lockPress('keys'); assert.equal(w.L.t, null, 'a monster below while up in the world, or a kind that is not a monster');
  const b = world({ dunInside: () => true }); b.enemies.push(mon(3, 0, 'imp', { below: true }), mon(2, 0));
  b.L.lockPress('keys'); assert.equal(b.L.t.ref.below, true, 'below, only the Underhum\'s monsters');
  // going below or back up lets go
  const u = world(); u.enemies.push(mon(3, 0)); u.L.lockPress('keys'); u.dunInside = () => true; u.L.lockTick(0.05); assert.equal(u.L.t, null);
});

test('SPEC-168: with no monster near, the nearest usable thing (gold ring); E uses it as a tap does; the owner can turn friendly things off', () => {
  const seller = { vendor: true, group: { visible: true, getWorldPosition: v => v.set(6, 10, 0) } };
  const w = world({ vendors: [seller] });
  w.humObjs.set(1, { x: 4, y: 10, z: 3, w: 0, group: { visible: true } });
  w.L.lockPress('touch');
  assert.deepEqual([w.L.t.kind, w.L.t.what], ['friend', 'humstone'], 'the nearest one');
  w.L.lockPress('touch'); assert.equal(w.L.t.what, 'seller');
  assert.equal(w.L.lockUse(), true); assert.deepEqual(w.hits, ['seller']);
  assert.deepEqual(w.events, ['lock_on touch thing']);
  w.enemies.push(mon(9, 0)); w.L.lockPress('touch'); assert.equal(w.L.t.kind, 'monster', 'a monster comes first');
  assert.equal(w.L.lockUse(), false, 'E with a monster locked: as before');
  const g = world({ vendors: [seller] }); g.L.setLockSettings({ lock_friendly: 0 }); g.L.lockPress('keys'); assert.equal(g.L.t, null);
  const hsl = c => w.L.lockColour(c).h * 360;
  assert.equal(Math.round(hsl('monster')), 30); assert.equal(Math.round(hsl('friend')), 46);
});

test('SPEC-168: the lock lets go at 16 blocks, after 2 seconds out of sight, with Esc or a panel; a beaten monster passes the lock on', () => {
  const w = world(), a = mon(10, 0); w.enemies.push(a); w.L.lockPress('keys');
  a.x = 15.9; w.L.lockTick(0.05); assert.equal(w.L.t.ref, a, 'still at 15.9');
  a.x = 16.1; w.L.lockTick(0.05); assert.equal(w.L.t, null, 'let go past 16');
  const s = world(), b = mon(6, 0); s.enemies.push(b); s.L.lockPress('keys');
  for (let y = 9; y <= 13; y++) s.walls.add('3,' + y + ',0');
  for (let k = 0; k < 7; k++) s.L.lockTick(0.25); assert.equal(s.L.t.ref, b, 'under 2 seconds hidden');
  for (let k = 0; k < 3; k++) s.L.lockTick(0.25); assert.equal(s.L.t, null, 'hidden 2 seconds');
  const p = world(); p.enemies.push(mon(4, 0)); p.L.lockPress('keys'); p.mapOpen = true; p.L.lockTick(0.05); assert.equal(p.L.t, null, 'the map opened');
  for (const k of ['catAt', 'raftOn']) { const q = world(); q.enemies.push(mon(4, 0)); q.L.lockPress('keys'); q[k] = k === 'catAt' ? {} : true; q.L.lockTick(0.05); assert.equal(q.L.t, null, k); }
  const d = world(), m1 = mon(3, 0), m2 = mon(7, 0); d.enemies.push(m1, m2); d.L.lockPress('keys');
  d.enemies.splice(0, 1); d.L.lockTick(0.05); assert.equal(d.L.t.ref, m2, 'beaten: the next monster within 12');
  d.enemies.splice(0, 1); d.L.lockTick(0.05); assert.equal(d.L.t, null, 'none left: the ring goes');
  assert.match(game, /else if \(lockT\) lockLetGo\('esc'\);   \/\/ locked on \(SPEC-168\): Esc lets go\n  else if \(tutRunning\(\)\)/, 'Esc lets go before anything else on an empty screen');
});

test('SPEC-168: a tap while locked out of reach does not hit and says "Get closer!" at most every 5 seconds; within reach the usual fight path hits it', () => {
  const w = world(), a = mon(6, 0); w.enemies.push(a); w.L.lockPress('keys');
  const e1 = { clientX: 1, clientY: 1 };
  assert.equal(w.L.lockTap(e1), true, 'used up: no dig, no build');
  assert.equal(w.L.lockAimed(e1), null, 'no hit');
  w.performance.t += 2000; w.L.lockTap({}); w.performance.t += 3100; w.L.lockTap({});
  assert.deepEqual(w.said.filter(s => s === 'Get closer!').length, 2, 'twice in 5.1 seconds, not three times');
  a.x = 2; const e2 = {};
  assert.equal(w.L.lockTap(e2), false, 'within reach: the game\'s own fight path goes on');
  assert.equal(w.L.lockAimed(e2).enemy, a, 'and hits the locked monster, wherever the tap landed');
  assert.equal(w.L.lockAimed(e2), null, 'only for that one tap');
  // a tap on another monster locks that one
  const b = mon(1, 1); w.enemies.push(b); w.aim = () => ({ enemy: b });
  assert.equal(w.L.lockTap({}), false); assert.equal(w.L.t.ref, b);
  // with the fireball chosen the tap casts (fireAt), never a sword hit
  w.spellArmed = true; assert.equal(w.L.lockTap({}), false);
  assert.match(game, /if \(lockTap\(e\)\) return;   \/\/ locked on \(SPEC-168\)/);
  assert.match(game, /const a = lockAimed\(e\) \|\| aim\(e\);/);
  assert.doesNotMatch(plain(block), /hurtEnemy|hitDamage|swingCool =|SWORD_REACH =/, 'never a stronger, faster or longer hit');
});

test('SPEC-168: a fireball cast while locked follows the locked monster (castFireball with the target), from F, right-click, FIRE and R2', () => {
  const w = world(), a = mon(8, 3); w.enemies.push(a); w.L.lockPress('keys');
  assert.equal(w.L.lockCast(), true); assert.equal(w.casts[0], a, 'the fireball homes on the locked monster');
  w.L.lockLetGo(); assert.equal(w.L.lockCast(), false, 'not locked: aimed as before');
  assert.match(game, /if \(lt\) return castFireball[^\n]*\n  if \(lockCast\(\)\) return;/, 'fireAt: every cast path (F, right-click with the fireball, FIRE, R3 with lock-on off)');
  assert.match(game, /if \(hit\(7\)\) \{ if \(!\(lockT && lockT\.kind === 'monster' && enemies\.includes\(lockT\.ref\) && swordGap\(lockT\.ref\) > SWORD_REACH && skills\.includes\('fireball'\) && lockCast\(\)\)\) ctlDigStart\(\); \}/, 'R2: a hit in reach, the fireball when far');
});

test('SPEC-168: the hero faces the target standing or fighting; walking stays free; the camera turns gently, never tilts, never with Calm motion or the setting off', () => {
  const w = world(), a = mon(0, 6); w.enemies.push(a); w.L.lockPress('keys');
  w.avatar.rotation.y = 2; w.L.lockFace(false); assert.ok(Math.abs(w.avatar.rotation.y - 0) < 1e-9, 'faces the monster in front (+z)');
  w.avatar.rotation.y = 2; w.L.lockFace(true); assert.equal(w.avatar.rotation.y, 2, 'walking: turned where it walks');
  w.swingT = 0.2; w.L.lockFace(true); assert.ok(Math.abs(w.avatar.rotation.y) < 1e-9, 'fighting while walking: faces it');
  // the camera behind looks along (-sin yaw, -cos yaw): to see +z it turns toward yaw = PI, a part of the way each frame
  w.camYaw = 0; w.L.lockCamTurn(0.05); const y1 = w.camYaw; assert.ok(Math.abs(y1) > 0 && Math.abs(y1) < 0.5, 'a gentle turn: ' + y1);
  for (let k = 0; k < 200; k++) w.L.lockCamTurn(0.05);
  assert.ok(Math.abs(w.angDiff(w.camYaw, Math.PI)) < 0.15, 'ends up keeping it in view');
  assert.doesNotMatch(plain(block), /camPitch/, 'never tilts');
  // the child turns the view: the lock waits 1.5 seconds before turning again
  w.camYaw += 1; const mine = w.camYaw; w.L.lockCamTurn(0.05); assert.equal(w.camYaw, mine);
  const c = world({ calmMotion: true }); c.enemies.push(mon(0, 6)); c.L.lockPress('keys'); c.camYaw = 0.3; for (let k = 0; k < 50; k++) c.L.lockCamTurn(0.05); assert.equal(c.camYaw, 0.3, 'Calm motion: still');
  const s = world(); s.enemies.push(mon(0, 6)); s.L.lockPress('keys'); s.L.setLockMine('cam', false); s.camYaw = 0.3; for (let k = 0; k < 50; k++) s.L.lockCamTurn(0.05); assert.equal(s.camYaw, 0.3, 'Camera follows the target off: still');
  const o = world(); o.enemies.push(mon(0, 6)); o.L.lockPress('keys'); o.L.setLockSettings({ lock_cam_speed: 0 }); o.camYaw = 0.3; o.L.lockCamTurn(0.05); assert.equal(o.camYaw, 0.3, 'the owner\'s 0');
  assert.match(game, /lockFace\(!!\(moving && \(vx \|\| vz\)\)\);/, 'the walking keys and stick are never taken over');
});

test('SPEC-168: the ring is soft orange or soft gold, never red, pulses no faster than once a second and is steady with Calm motion', () => {
  const w = world();
  for (const [k, lo, hi] of [['lock_ring_monster', 15, 45], ['lock_ring_friend', 40, 60]]) { const r = marketRows().find(r => r[0] === k); assert.deepEqual([r[2], r[3]], [lo, hi], k + ': a hue that can never be red'); }
  assert.ok(w.L.lockColour('monster').s < 0.9 && w.L.lockColour('monster').l > 0.55, 'soft');
  w.L.setLockSettings({ lock_pulse_s: 0.2 }); assert.equal(w.L.LOCK.pulse, 1, 'never faster than once a second');
  w.L.setLockSettings({ lock_pulse_s: 1.5 });
  const looks = Array.from({ length: 31 }, (_, i) => w.L.lockRingLook(i * 0.05, false).opacity);
  assert.ok(Math.max(...looks) - Math.min(...looks) > 0.1, 'it pulses');
  assert.deepEqual(JSON.parse(JSON.stringify([0, 0.4, 0.9].map(t => w.L.lockRingLook(t, true)))), [0, 0.4, 0.9].map(() => ({ scale: 1, opacity: 0.55 })), 'steady with Calm motion');
  w.enemies.push(mon(3, 0)); w.L.lockPress('keys'); const g = w.L.ring();
  assert.equal(g.visible, true); assert.equal(g.position.x, 3); assert.ok(Math.abs(g.position.y - 10.04) < 1e-9, 'flat on the ground under it');
  w.L.lockLetGo(); assert.equal(g.visible, false);
});

test('SPEC-168: Lock-on off (the child\'s switch or the owner\'s) stops R, Tab, LOCK and R3, and R3 goes back to the fireball', () => {
  const w = world(); w.enemies.push(mon(3, 0)); w.L.setLockMine('on', false);
  assert.equal(w.L.lockPress('keys'), false); assert.equal(w.L.t, null);
  assert.equal(w.L.lockKey({ code: 'Tab' }), true, 'Tab still never moves the browser focus while playing'); assert.equal(w.L.t, null);
  assert.equal(w.L.lockKey({ code: 'KeyR' }), false, 'R does nothing');
  const o = world(); o.enemies.push(mon(3, 0)); o.L.lockPress('keys'); o.L.setLockSettings({ lock_on: 0 }); assert.equal(o.L.t, null, 'the owner\'s switch lets go at once');
  assert.match(game, /if \(lockAllowed\(\)\) lockPad\(now\[11\], dt\);[^\n]*\n  else if \(hit\(11\)\) \{ const c = ctlMid\(\); fireAt\(c\.x, c\.y\); \}/);
  // R3: a press locks, half a second held lets go
  const p = world(); p.enemies.push(mon(3, 0), mon(5, 0));
  p.L.lockPad(true, 0.05); p.L.lockPad(false, 0.05); assert.equal(p.L.t.ref, p.enemies[0]);
  p.L.lockPad(true, 0.05); for (let k = 0; k < 11; k++) p.L.lockPad(true, 0.05); assert.equal(p.L.t, null, 'held: let go'); p.L.lockPad(false, 0.05); assert.equal(p.L.t, null, 'and the release locks nothing');
  assert.deepEqual(p.events, ['lock_on controller monster']);
});

test('SPEC-168: keys, button and controller are wired in; M stays the map; R and Tab were free', () => {
  const input = game.slice(game.indexOf('// ---- Input ----'), game.indexOf('// ---- Input ----') + 3000);
  assert.match(input, /\(e\.code === 'KeyR' \|\| e\.code === 'Tab'\) && lockKey\(e\)\) \{ e\.preventDefault\(\); return; \}/);
  assert.equal((game.match(/'KeyR'/g) || []).length, 3, 'R: the Input handler, GAME_KEYS and the drawn keyboard only');
  assert.match(game, /addEventListener\('keydown', e => \{ if \(e\.code === 'KeyM' && !e\.repeat/, 'M opens the map');
  assert.match(game, /\{ act: 'lock', col: '#e8a33a', keys: \['KeyR', 'Tab'\] \}/);
  assert.match(game, /<div class="btn" id="bLock">/);
  assert.match(game, /#bLock\{right:104px;bottom:14px/, 'beside JUMP, where RUN was (0.6.350)');
  assert.match(game, /\['#bLock \.lw', 'lock'\]/);
  assert.match(game, /if \(hit\(2\) && !lockUse\(\)\) ctlTap\(\);/, '□ / X uses a locked friendly thing');
  assert.match(game, /try \{ lockTick\(dt\); \} catch \(e\) \{ logError\(e, 'lock-on'\); \}/, 'every frame, up in the world and below');
  assert.match(block, /lockBtnTimer = setTimeout\(\(\) => \{ if \(lockBtnDown\) \{ lockBtnDown = 0; lockLetGo\('hold'\); \} \}, 500\);/, 'a long press of LOCK lets go');
});

test('SPEC-168: Settings, Controls has the two rows on every tab, on at first; the Controls pictures show the key and the button', () => {
  const w = world();
  for (const tab of ['keys', 'touch', 'pad']) {
    const h = w.L.lockRowsHtml(tab);
    assert.match(h, /id="lockSwitch"[^>]*>On</); assert.match(h, /id="lockCamSwitch"[^>]*>On</);
    assert.match(h, /Lock-on/); assert.match(h, /Camera follows the target/); assert.match(h, /With Calm motion on, the camera never turns by itself\./);
  }
  assert.match(w.L.lockRowsHtml('keys'), /R or Tab: lock on, again for the next one/);
  assert.match(w.L.lockRowsHtml('touch'), /Tap LOCK: lock on, again for the next one/);
  assert.match(w.L.lockRowsHtml('pad'), /R3: lock on, again for the next one/);
  assert.match(game, /: ctlPadHtml\(\)\}<\/div>` \+ lockRowsHtml\(ctlTab\);/);
  assert.match(game, /e\.target\.closest\('#lockSwitch'\) \|\| e\.target\.closest\('#lockCamSwitch'\)/);
  assert.match(game, /\.\.\.\(lockAllowed\(\) \? \[\['#e8a33a', 'tLock'\]\] : \[\]\)/, 'the touch picture\'s LOCK');
  assert.match(game, /const lk = k => lockAllowed\(\) && \(k === 'r3' \|\| k === 'p7'\) \? k \+ 'Lock' : k;/, 'the controller picture\'s R3 and R2');
});

test('SPEC-168 part G: the owner\'s Lock-on card has every number in the game and on the admin page, with the same values; markers on the economy chart', () => {
  const rows = [['lock_on', 1, 0, 1], ['lock_range', 12, 4, 30], ['lock_drop', 16, 6, 40], ['lock_lost_s', 2, 0.5, 10], ['lock_cam_speed', 1, 0, 4], ['lock_pulse_s', 1.5, 1, 5],
    ['lock_ring_monster', 30, 15, 45], ['lock_ring_friend', 46, 40, 60], ['lock_friendly', 1, 0, 1], ['lock_lesson', 1, 0, 1]];
  assert.deepEqual(marketRows(), rows, 'the game');
  for (const [k, d, lo, hi] of rows) assert.match(admin, new RegExp(`\\['${k}', 'lock', ${d}, ${lo}, ${hi}, (true|false), '`), 'admin ' + k);
  assert.match(admin, /\['lock', 'Lock-on', \[\]\]/);
  assert.match(admin, /lock: 'tuning'/);
  assert.doesNotMatch(admin, /CHART_NO_MARK[^\n]*'lock'/, 'every change is a marker on the economy chart');
  assert.match(game, /setLockSettings\(v\);    \/\/ SPEC-168/);
  const w = world(); assert.deepEqual({ ...w.L.LOCK }, { on: 1, range: 12, drop: 16, lost: 2, cam: 1, pulse: 1.5, hueM: 30, hueF: 46, friendly: 1, lesson: 1 }, 'the game starts with the card\'s values');
  w.L.setLockSettings({ lock_range: 20, lock_drop: 10 }); assert.equal(w.L.LOCK.drop, 20, 'never let go closer than the lock range');
});

test('SPEC-168: the lesson, Mirelo\'s line, the records list and every word in the language tables', () => {
  const w = world(); assert.equal(w.L.lockMonsterNear(), false); w.enemies.push(mon(11, 0)); assert.equal(w.L.lockMonsterNear(), true);
  w.L.setLockSettings({ lock_lesson: 0 }); assert.equal(w.L.lockMonsterNear(), false, 'the owner\'s lock_lesson');
  assert.match(game, /get lockNear\(\) \{ return lockMonsterNear\(\); \}/);
  assert.match(game, /locked: 'Locked on\? Your fireball follows it\.',/);
  assert.match(game, /say\(MIRELO_LINES\.done \+ \(lockAllowed\(\) \? ' ' \+ MIRELO_LINES\.locked : ''\), 7000\);/);
  assert.match(read('docs/EVENTS.md'), /\| `lock_on` \| Lock on to a target \(SPEC-168\)[^\n]*"Gameplay records" \|/);
  assert.match(game, /langTable\('lock', LOCK_TEXT\);/);
  for (const [k, v] of [['lock.closer', 'Get closer!'], ['lock.rowOn', 'Lock-on'], ['lock.rowCam', 'Camera follows the target'], ['page.lock', 'LOCK'], ['mireloLine.locked', 'Locked on? Your fireball follows it.'], ['ctl.lock', 'Lock on, next target']]) assert.equal(en[k], v, k);
  assert.ok(Object.keys(en).some(k => k.startsWith('tut.') && en[k] === 'Press R3 to lock on, then hit with R2. Press R3 again for the next one!'), 'the controller words of step 8');
});
