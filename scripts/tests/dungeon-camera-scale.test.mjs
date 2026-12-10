// Two dungeon fixes of 0.6.177 (Nick's reports of 6 Dec 2026):
// 1. "its still vibrating the screen": beside a wall below, the camera went 1.25 and 1.35 blocks from the head every other
//    frame while turning, because the smooth follow started each frame from the camera a wall had pulled in. The follow now
//    runs on its own spot (camFollow) and the wall is found to about 1 cm. The browser test "0.6.177: turning beside a wall
//    below" plays it; here the code is checked.
// 2. "the balance is showing the numbers on top of the others": the stones put on the scale covered the number to match.
// Run from the repository root:  node --test scripts/tests/dungeon-camera-scale.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'mark missing: ' + a); return game.slice(i, j); };

test('the camera follows its own spot: the pulled-in camera is never the start of the next frame\'s follow', () => {
  const place = cut('function placeCamera(dt, snap = false) {', '\n}\n');
  assert.match(place, /camFollow\.set\(followStep\(camFollow\.x/);
  assert.doesNotMatch(place, /cp\.set\(followStep\(cp\./, 'the old follow from the camera itself');
  assert.match(place, /cp\.copy\(camFollow\);[\s\S]*cp\.copy\(camHead\)\.addScaledVector\(camDir, room\)/, 'the wall pulls in a copy, after the follow');
});

test('the wall is found to about 1 cm, so the camera comes in smoothly as it turns', () => {
  const room = cut('function camRoom(', '\n}\n') + '\n}';
  const wallAt = 1.234;   // a wall straight along x, 1.234 blocks from the head
  const ctx = vm.createContext({ camClear: x => x < wallAt });
  vm.runInContext(room, ctx);
  const r = ctx.camRoom(0, 0, 0, 1, 0, 0, 4);
  assert.ok(Math.abs(r - (wallAt - 0.15)) < 0.02, 'room ' + r);
  // moving the wall a little moves the camera a little (before: steps of 0.1)
  const r2 = vm.runInContext('camClear = x => x < 1.26; camRoom(0, 0, 0, 1, 0, 0, 4)', ctx);
  assert.ok(r2 > r && r2 - r < 0.05, [r, r2].join(' '));
});

test('balance stones sit on the other pan: never on the number to match and never on each other, up to six', () => {
  const ctx = vm.createContext({});
  vm.runInContext(cut('// ---- Balance stones on the pan (0.6.177', '// ---- end of balance stones on the pan ----') + ';this.A = { dunScaleSpot, DUN_SCALE_NUM, DUN_STONE };', ctx);
  const { dunScaleSpot, DUN_SCALE_NUM: N, DUN_STONE: S } = ctx.A;
  for (let n = 1; n <= 6; n++) {
    const spots = Array.from({ length: n }, (_, k) => dunScaleSpot(k));
    for (const a of spots) assert.ok(a.x - S / 2 > N.x + N.w / 2 + 0.2, 'a stone on the number: ' + JSON.stringify(a));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = spots[i], b = spots[j];
      assert.ok(Math.abs(a.x - b.x) >= S || Math.abs(a.up - b.up) >= S, 'two stones overlap: ' + JSON.stringify([a, b]));
    }
  }
  assert.match(game, /const at = dunScaleSpot\(k\+\+\);/, 'the scale uses the spots');
  assert.match(game, /L2\.position\.set\(DUN_SCALE_NUM\.x,/, 'the number is where the spots expect it');
});

// 0.6.180 (Nick's report of 6 Dec 2026, a picture of a tiles room): the rule sign hung over the way in, in front of the camera,
// and the coloured tiles were hidden under the Underhum's floor stones (only their edges showed). The sign now hangs above the
// far door like the other signs, and everything lying on the floor is drawn on top of the stones.
test('0.6.180: the tiles room\'s rule hangs above the far door; tiles, plates, switches and boards lie on top of the floor stones', () => {
  assert.match(game, /const DUN_ON_FLOOR = 0\.12;/);
  const props = cut('function dunBuildProps() {', '\n}\n');
  assert.match(props, /const l = dunLabel\(p\.rule\.text, 3\.6, 0\.8\); dunPut\(l, 6, rm\.z1 - 0\.02, 3\.05 \+ 0\.4\)/, 'above the far door');
  assert.doesNotMatch(props, /rm\.z0 \+ 0\.6, 2\.4/, 'not over the way in');
  for (const t of ['tilefloor', 'statplate', 'switch', 'tplate', 'runeboard', 'stairs', 'vault']) {
    const line = props.split('\n').find(l => l.includes(`pr.t === '${t}'`)) || '';
    assert.match(line, /DUN_ON_FLOOR\)/, t + ' on top of the floor stones');
    assert.doesNotMatch(line, /pr\.z( \+ z)?, 0\.0[0-9]\)/, t + ' not at the old height');
  }
});

// 0.6.235 (Nick's report of 10 Dec 2026, a phone picture in a puzzle room): on a phone held upright the camera sat so close
// behind the hero that the hat filled the screen, and pinching to zoom out did nothing below (the reach was fixed at 4).
test('0.6.235: below, the camera has more room on a phone held upright, and the child\'s zoom counts', () => {
  const ctx = vm.createContext({});
  vm.runInContext(cut('// ---- Dungeon camera reach (0.6.235', '// ---- end of dungeon camera reach ----') + ';this.f = dunCamReach;', ctx);
  const f = ctx.f, ceil = +game.match(/const DUN_CEIL = (\d+);/)[1];
  // a PC or a tablet on its side: as before
  assert.deepEqual({ ...f(16 / 9, 1) }, { flat: 4, up: 2.4, fov: 60 });
  // a phone held upright (Nick's phone: 1080 x 2340): well back, a little higher, still under the ceiling
  const phone = f(1080 / 2340, 1);
  assert.ok(phone.flat >= 7, 'flat ' + phone.flat);
  assert.ok(phone.up > 2.4 && phone.up <= ceil - 2, 'up ' + phone.up);
  // small rooms stop the camera at a wall anyway: a narrow screen also sees wider, never wider than 80 degrees
  assert.equal(phone.fov, 80);
  assert.ok(f(0.75, 1).fov > 60 && f(0.75, 1).fov < 80 && f(1.4, 1).fov === 60);
  assert.match(game, /function camFovSet\(\) \{\n  const f = dunP && viewMode !== 'eyes' \? dunCamReach\(camera\.aspect, zoom\)\.fov : 60;/, 'only below; 60 everywhere else');
  assert.match(cut('function placeCamera(dt, snap = false) {', '\n}\n'), /camFovSet\(\);/);
  // zoom: pinching out moves the camera back, pinching in brings it closer, within limits
  assert.ok(f(16 / 9, 1.5).flat > f(16 / 9, 1).flat && f(16 / 9, 0.5).flat < f(16 / 9, 1).flat);
  assert.ok(f(1080 / 2340, 0.5).flat < phone.flat);
  for (const a of [0.3, 0.46, 0.75, 1, 2]) for (const z of [0.25, 1, 5]) {
    const r = f(a, z);
    assert.ok(r.flat >= 1.5 && r.flat <= 9 && r.up >= 1.6 && r.up <= ceil - 2 && r.fov >= 60 && r.fov <= 80, JSON.stringify([a, z, r]));
  }
  // placeCamera uses it (no fixed 4 any more), and walls still pull the camera in afterwards
  const place = cut('function placeCamera(dt, snap = false) {', '\n}\n');
  assert.match(place, /const R = dunCamReach\(camera\.aspect, zoom\);/);
  assert.doesNotMatch(place, /flat > 4 \? 4 \/ flat/);
  assert.match(place, /cp\.copy\(camHead\)\.addScaledVector\(camDir, room\)/);
});

test('0.6.235: the first adventure\'s bar is smaller on a phone held upright', () => {
  assert.match(game, /@media \(max-width:480px\) and \(min-height:501px\)\{#tutBar\{[^}]*padding:5px 8px[^}]*\}[^\n]*#tutBar \.tface\{width:40px;height:40px\}[^\n]*#tutBar \.tline\{font-size:16px/);
  assert.match(game, /@media \(max-width:480px\) and \(min-height:501px\)\{[^\n]*#tutBar button\{min-height:44px\}/, 'buttons stay easy to tap');
});
