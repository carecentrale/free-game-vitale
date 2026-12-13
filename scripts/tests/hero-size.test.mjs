// The hero is just under 2 blocks tall (SPEC-165). The "Hero size" block is cut out of the game file and run on its own:
// the owner's four numbers, their limits and the camera lift. The rest checks that every height of the hero is read from
// those numbers, that each outfit is sized so its head top is the same, the tree cards and the owner's card.
// The browser test "SPEC-165" walks the hero through gaps and measures the 3D heroes' heads, the eyes and the camera.
// Run from the repository root:  node --test scripts/tests/hero-size.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build');
const block = game.slice(game.indexOf('// ---- Hero size (SPEC-165) ----'), game.indexOf('// ---- end of hero size ----'));
const B = new Function(block + '\nreturn { HERO_SIZE, setHeroSize, camLift, get HH() { return HH; }, get EYE() { return EYE; }, get gen() { return heroSizeGen; } };')();
const ROWS = [['hero_body_h', 1.9, 1.6, 1.95], ['hero_head_top', 1.85, 1.6, 1.95], ['hero_eye_h', 1.75, 1.4, 1.85], ['hero_dwarf_share', 0.9, 0.8, 1]];
const DEF = Object.fromEntries(ROWS.map(r => [r[0], r[1]]));

test('SPEC-165: the block is marked once and holds the only hero heights; the width stays 0.6 and is no setting', () => {
  for (const mark of ['// ---- Hero size (SPEC-165) ----', '// ---- end of hero size ----']) assert.equal(game.split(mark).length, 2, mark);
  assert.match(game, /const SPEED = 5, GRAV = 25, JUMP = 8, HW = 0\.3, REACH = 7;/, 'the width, jump and reach do not change');
  assert.doesNotMatch(game, /\bHH = 1\.6\b|const EYE = 1\.5|HERO_TALL/, 'no old height is left');
  assert.doesNotMatch(game, /hero_width/);
  assert.deepEqual([B.HH, B.EYE, { ...B.HERO_SIZE }], [1.9, 1.75, { body: 1.9, head: 1.85, eye: 1.75, dwarf: 0.9 }]);
  assert.ok(Math.abs(B.camLift() - 0.25) < 1e-9, 'the camera behind is 0.25 higher than with the eyes at 1.5');
});

test('SPEC-165: the owner\'s numbers are kept inside their limits, the head at most 0.2 over the body (so 1.6 and 1.77 give back the old hero), the eyes 0.1 under its top', () => {
  B.setHeroSize(DEF); assert.equal(B.gen, 0, 'the starting values change nothing');
  B.setHeroSize({ ...DEF, hero_body_h: 1.6, hero_head_top: 1.77, hero_eye_h: 1.5 });
  assert.deepEqual([B.HH, B.EYE, B.HERO_SIZE.head], [1.6, 1.5, 1.77], 'the hero of 0.6.334');
  assert.ok(Math.abs(B.camLift()) < 1e-9 && B.gen === 1);
  B.setHeroSize({ ...DEF, hero_body_h: 1.7, hero_head_top: 1.9, hero_eye_h: 1.9 });
  assert.deepEqual([B.HH, +B.HERO_SIZE.head.toFixed(3), +B.EYE.toFixed(3)], [1.7, 1.9, 1.6]);
  B.setHeroSize({ ...DEF, hero_body_h: 1.6, hero_head_top: 1.95 }); assert.equal(+B.HERO_SIZE.head.toFixed(3), 1.8);
  B.setHeroSize({ ...DEF, hero_body_h: 3, hero_dwarf_share: 0.2 });
  assert.deepEqual([B.HH, B.HERO_SIZE.dwarf], [1.95, 0.8], 'never 2 or more: a 2-high gap always fits');
  B.setHeroSize(DEF); assert.deepEqual([B.HH, B.EYE], [1.9, 1.75]);
});

test('SPEC-165: the body, eyes, camera, names and the 3D heroes all read the hero size', () => {
  assert.match(game, /for \(const dy of \[FOOT, HH - FOOT\]\)/, 'blocks are checked at the feet and the top of the 1.9 body');
  assert.match(game, /for \(const dy of \[0\.01, 0\.5, 1\.0, 1\.45, HH - 0\.01\]\) if \(b\.pt/, 'airships and Lanternmasts are checked every half block up the taller body');
  assert.match(game, /cp\.set\(px, py \+ EYE, pz\);/, 'the view through the eyes');
  assert.match(game, /py \+ 1 \+ camLift\(\) - Math\.sin\(p\) \* d/, 'the camera behind');
  assert.match(game, /camHead\.set\(px, py \+ 1\.2 \+ camLift\(\), pz\);/);
  assert.match(game, /else camera\.lookAt\(px, py \+ 1 \+ camLift\(\), pz\);/);
  assert.match(game, /s\.position\.y = HH \+ 0\.6;/, 'other heroes\' names above the head');
  assert.match(game, /root\.scale\.setScalar\(hero3Scale\(l, opts\.pic\)\);/, 'every 3D person (heroes, friends, staff, wanderers, crew) is sized by hero3Scale');
  assert.equal((game.match(/root\.scale\.setScalar\(HERO3_SIZE/g) || []).length, 0);
  assert.match(game, /p\.scale\.setScalar\(k === 'lute' \? 1\.25 : 1 \/ b\.root\.scale\.x\)/, 'the wanderers\' props keep their size');
});

test('SPEC-165: every hero is sized so its head top (no hat) is at hero_head_top whatever the outfit, a Dwarf at its share', () => {
  // the head comes from the face's file: its top is the face's, the same on every outfit (measured in the game, idle pose, at 0.82).
  // With each outfit's own face these are the spec's measures: Wizard 1.76, Warrior 1.86, Rogue 1.76, Explorer 1.77, Ranger 1.85
  const rows = [...game.matchAll(/\{ n: (\d), top: ([\d.]+), file: 'hero-/g)].map(m => +m[2]);
  assert.deepEqual(rows, [1.76, 1.769, 1.86, 1.847, 1.765]);
  const fn = game.slice(game.indexOf('function hero3Scale('), game.indexOf('async function hero3Build('));
  const scale = new Function('HERO_FACES', 'HERO_SIZE', 'HERO3_SIZE', fn + '\nreturn hero3Scale;')(rows.map(top => ({ top })), { head: 1.85, dwarf: 0.9 }, 0.82);
  for (let o = 0; o < 5; o++) rows.forEach((top, f) => assert.ok(Math.abs(scale({ o, f, race: 'human' }) * top / 0.82 - 1.85) < 1e-9));
  assert.ok(Math.abs(scale({ o: 3, f: 1, race: 'dwarf' }) * 1.769 / 0.82 - 1.665) < 1e-9, 'a Dwarf about 1.67');
  assert.equal(scale({ o: 3, f: 1, race: 'dwarf' }, true), 0.82 * 0.9, 'the hero maker\'s pictures keep their framing');
});

test('SPEC-165: the tree cards count "about N of you" with the head top: a 25-block red maple is still about 14 of you', () => {
  assert.match(game, /n: Math\.max\(1, Math\.round\(k\.full \/ HERO_SIZE\.head\)\)/);
  assert.equal(Math.max(1, Math.round(25 / 1.85)), 14);
});

test('SPEC-165: the owner\'s Hero size card matches the game, refuses a head more than 0.2 over the body, and every change is an economy-chart marker', () => {
  for (const [k, v, lo, hi] of ROWS) {
    assert.match(game, new RegExp(`\\['${k}', 'herosize', ${v}, ${lo}, ${hi}, true\\]`), 'game row ' + k);
    assert.match(admin, new RegExp(`\\['${k}', 'herosize', ${v}, ${lo}, ${hi}, true, '`), 'admin row ' + k);
  }
  assert.match(admin, /\['herosize', 'Hero size', \[\]\]/);
  assert.match(admin, /herosize: 'tuning'/, 'under Game tuning');
  assert.match(admin, /Not saved: the head top must be at most 0\.2 over the body height\./);
  assert.match(admin, /Not saved: the eyes must be at least 0\.1 under the body height\./);
  assert.doesNotMatch(admin.match(/const CHART_NO_MARK = new Set\(\[[^\]]*\]\)/)[0], /'herosize'/, 'a marker on the economy chart for every change');
  assert.match(game, /setHeroSize\(v\);/, 'read with the other Market settings');
});
