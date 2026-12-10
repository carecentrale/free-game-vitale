// Pet walks (0.6.243, SPEC-095): every 5 km walked together with a pet out, the pet finds one gem.
// The browser test "SPEC-095 Pet walks" plays it. Run:  node --test scripts/tests/pet-walks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const game = read('build/prototype-3d-v7.html'), events = read('docs/EVENTS.md'), guide = read('www/how-to-play.html'), help = JSON.parse(read('www/data/help.json'));
const a = game.indexOf('// ---- Pet walks (0.6.243, SPEC-095) ----'), b = game.indexOf('// ---- end of pet walks ----');
const block = game.slice(a, b);
const cut = (from, to) => block.slice(block.indexOf(from), block.indexOf(to, block.indexOf(from)));
const rules = new Function(cut('const PET_WALK_M', 'const PET_TEXT') + cut('let petWalk = {}', 'const petOut') + 'return { PET_WALK_M, petStep, petWalkAdd, petWalkLoad, petWalkSave, get petWalk() { return petWalk; } };')();
const ok = { pet: true, near: true, below: false, floating: false, aboard: false, run: 5 };

test('the marked block is there, before the saved game is read, and the counts are kept with the saved game', () => {
  assert.ok(a > 0 && b > a);
  assert.ok(a < game.indexOf('  petWalkLoad(saved.pwk);'), 'the counts exist before the save is read');
  assert.match(game, /cat: catSave\(\), pwk: petWalkSave\(\),/, 'saved with the game (and so with the cloud save)');
  assert.match(game, /try \{ petWalkTick\(Math\.hypot\(px - skyPrev\[0\], pz - skyPrev\[2\]\), dt\); \}/, 'measured from the hero\'s own step each frame');
});

test('done when 1: 5,000 blocks together give one gem and the count starts again', () => {
  rules.petWalkLoad(null);
  let due = 0;
  for (let i = 0; i < 1000; i++) if (rules.petWalkAdd('pet_plain_0', 4.9999)) due++;
  assert.equal(due, 0, 'not yet at 4,999.9 m');
  assert.equal(rules.petWalkAdd('pet_plain_0', 0.2), true, 'the gem at 5 km');
  const w = rules.petWalk.pet_plain_0;
  assert.ok(w.m < 1, 'the ring starts again from 0');
  assert.equal(w.g, 1);
  assert.ok(Math.abs(w.all - 5000.1) < 0.01, 'all time keeps counting');
});

test('done when 2: airships, gliding or an umbrella, the Underhum and a pet not beside the hero add nothing', () => {
  const { petStep } = rules;
  assert.equal(petStep(0.08, 1 / 60, ok), 0.08, 'walking counts');
  for (const k of ['below', 'floating', 'aboard']) assert.equal(petStep(0.08, 1 / 60, { ...ok, [k]: true }), 0, k);
  assert.equal(petStep(0.08, 1 / 60, { ...ok, near: false }), 0, 'the pet is not beside the hero');
  assert.equal(petStep(0.08, 1 / 60, { ...ok, pet: false }), 0, 'no pet out');
  assert.match(block, /below: !!dunP, floating: !!skyFloat,\s*aboard: !!\(skyRide && skyRide\.j !== undefined\)/);
});

test('falls, teleports and pushes add nothing beyond the running speed', () => {
  const { petStep } = rules;
  assert.ok(Math.abs(petStep(500, 1 / 60, ok) - 5 * 1.05 / 60) < 1e-9, 'a teleport counts as one running step at most');
  assert.equal(petStep(-1, 1 / 60, ok), 0);
  assert.equal(petStep(NaN, 1 / 60, ok), 0);
});

test('done when 3 and 4: each pet keeps its own count, and a saved game keeps both', () => {
  rules.petWalkLoad(null);
  rules.petWalkAdd('pet_plain_0', 1200); rules.petWalkAdd('pet_fine_1', 300);
  const saved = JSON.parse(JSON.stringify(rules.petWalkSave()));
  rules.petWalkLoad(saved);
  assert.equal(rules.petWalk.pet_plain_0.m, 1200);
  assert.equal(rules.petWalk.pet_fine_1.m, 300);
  rules.petWalkLoad({ pet_x: { m: -5, all: 'x', g: 2.7 }, notapet: { m: 9 }, pet_y: { m: 1e12 } });
  assert.deepEqual(rules.petWalk.pet_x, { m: 0, all: 0, g: 2 }, 'bad numbers are cleaned');
  assert.equal(rules.petWalk.notapet, undefined);
  assert.ok(rules.petWalk.pet_y.m <= 5000);
});

test('the gem goes through the gem ledger as "Pet", and nothing is sold or bought for it', () => {
  assert.match(block, /gemChange\(1, 'pet'\);/);
  assert.match(game, /pet: 'Pet', winter_lights/, 'My gems shows "Pet"');
  assert.match(game, /'family_gift', 'dungeon', 'pet'\];/);
  assert.doesNotMatch(block, /tricks?\(|sit_trick|roll_over/i, 'no tricks (Nick, 6 Dec 2026)');
});

test('a distance a child reads goes through the units helpers', () => {
  assert.match(block, /unitsFar\(PET_WALK_M\)/);
  assert.doesNotMatch(cut('const PET_TEXT', 'let petWalk'), /km|mile/, 'no unit written in the words');
});

test('the record, the guide, the help centre and the release notes', () => {
  assert.match(block, /logEvent\('pet_gem_found', /);
  assert.match(events, /\| `pet_gem_found` \|/);
  assert.match(guide, /Every 5 km you walk, swim or paddle together, your pet sniffs out a gem/);
  assert.ok(help.articles.some(x => /How do pets find gems\?/.test(x.title) && !x.hidden));
  assert.match(game, /Pets love long walks: every 5 km you travel together, your pet finds you a gem\./);
});
