// SPEC-050 part E (0.6.112): the Blacksmith (upgrade and repair gear, the Ringtrue sword), gear levels and sky iron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const levels = game.slice(game.indexOf('// Gear levels (0.6.112, SPEC-050 part E)'), game.indexOf('// Wear a piece of gear by n uses.'));
const wearFn = game.slice(game.indexOf('function wear(id, n = 1) {'), game.indexOf('// Makes a new piece of gear in the bag.'));
const smith = game.slice(game.indexOf('// ---- The Blacksmith: upgrade and repair gear'), game.indexOf('// ---- Sky iron in the world'));
const sky = game.slice(game.indexOf('// ---- Sky iron in the world'), game.indexOf('// ---- Power-ups from the Alchemist'));
const GEAR = { pick: { name: 'Pickaxe', kind: 'tool', dur: 100 }, sword: { name: 'Sword', kind: 'weapon', dur: 60, dmg: 1 }, gold_sword: { name: 'Gold Sword', kind: 'weapon', dur: 120, dmg: 6 }, ringtrue_sword: { name: 'Ringtrue Sword', kind: 'weapon', dur: 180, dmg: 9 } };

function world(gemCount = 0, extra = {}) {
  const env = { gear: [], inv: { gem: gemCount, stone: 0, sky_iron: 0, goblin_ear: 0, imp_horn: 0, ...extra }, qb: [null, null], recent: [], notes: [], says: [] };
  const names = 'GEAR ITEMS inv qb MONSTER_PARTS gemChange addNote say sfx fxSparkle updateHand renderUI saveGame esc addGear partsHeld getGear setGear'.split(' ');
  const src = levels.replace(/gear\.find/g, 'getGear().find') + wearFn.replace(/gear = gear\.filter/g, 'setGear(getGear().filter') .replace('setGear(getGear().filter(x => x !== g);', 'setGear(getGear().filter(x => x !== g));') +
    smith.replace(/gear\.find/g, 'getGear().find').replace(/gear\.filter\(g => GEAR/g, 'getGear().filter(g => GEAR').replace('gear = gear.filter(x => x !== gold);', 'setGear(getGear().filter(x => x !== gold));');
  const f = new Function(...names, 'let recent = [], px = 0, py = 0, pz = 0;\n' + src + '\nconst gearOf = id => getGear().find(g => g.uid === id) || null;\nreturn { gearLv, maxDur, labelOf, wear, smithGems, smithMaterial, smithCan, smithDo, ringtrueGold };');
  const api = f(GEAR, { sky_iron: { name: 'Sky Iron' } }, env.inv, env.qb, ['goblin_ear', 'imp_horn'],
    (n, r) => { if (n < 0 && env.inv.gem + n < 0) return false; env.inv.gem += n; return true; }, t => env.notes.push(t), t => env.says.push(t), () => {}, () => {}, () => {}, () => {}, () => {}, s => String(s),
    t => { const g = { uid: 'g' + (env.gear.length + 10), t, dur: GEAR[t].dur }; env.gear.push(g); return g; },
    () => env.inv.goblin_ear + env.inv.imp_horn, () => env.gear, g => { env.gear = g; });
  return { api, env };
}

test('E2: upgrade costs follow 10, 16, 26 ... 7,206 gems (19,200 in all) with the right materials', () => {
  const { api } = world();
  const costs = Array.from({ length: 15 }, (_, i) => api.smithGems(i + 1));
  assert.deepEqual(costs, [10, 16, 26, 41, 66, 105, 168, 268, 429, 687, 1100, 1759, 2815, 4504, 7206]);
  assert.ok(Math.abs(costs.reduce((a, b) => a + b, 0) - 19200) < 10);
  assert.deepEqual(api.smithMaterial(4), { id: 'stone', n: 20 });
  assert.deepEqual(api.smithMaterial(7), { id: 'parts', n: 7 });
  assert.deepEqual(api.smithMaterial(13), { id: 'sky_iron', n: 3 });
});

test('E1 and E2: upgrading takes the gems and materials, never fails, and fully repairs the piece', () => {
  const { api, env } = world(100, { stone: 20 });
  env.gear.push({ uid: 'g1', t: 'pick', dur: 3 });
  const g = env.gear[0];
  assert.equal(api.smithDo('up', g), 'Done! Here you are.');
  assert.equal(g.lv, 1);
  assert.equal(env.inv.gem, 90);
  assert.equal(env.inv.stone, 15);
  assert.equal(g.dur, 110, 'full again, with 10% more uses');
  assert.equal(api.labelOf('g1'), 'Pickaxe +1 110/110');
  env.inv.stone = 0;
  assert.equal(api.smithCan('up', g), 'You need 10 stone.');
  assert.equal(api.smithDo('up', g), 'You need 10 stone.');
  assert.equal(g.lv, 1, 'nothing taken when it cannot be done');
});

test('E3: an upgraded pickaxe digs faster, an upgraded sword hits harder, and gear lasts 10% longer per level', () => {
  assert.match(game, /Math\.pow\(0\.97, gearLv\(gearOf\(held\(\)\)\)\)/, 'a pickaxe at +L takes 0.97^L of the time');
  assert.match(game, /base \* \(1 \+ 0\.05 \* gearLv\(g\)\)/, 'a sword at +L hits 5% harder per level');
  const { api } = world();
  assert.equal(api.maxDur({ t: 'sword', lv: 5 }), 90);
  assert.equal(api.maxDur({ t: 'sword', lv: 0 }), 60);
  assert.ok(Math.pow(0.97, 10) < 1 && 1 + 0.05 * 10 > 1);
});

test('E4: repair costs 2 gems; an upgraded piece at 0 uses stays, cannot be used, keeps its level; a +0 piece breaks', () => {
  const { api, env } = world(5);
  env.gear.push({ uid: 'g1', t: 'sword', dur: 1, lv: 2 }, { uid: 'g2', t: 'pick', dur: 1 });
  api.wear('g1'); api.wear('g2');
  assert.equal(env.gear.length, 1, 'the +0 pickaxe broke');
  assert.equal(env.gear[0].dur, 0);
  assert.equal(env.gear[0].lv, 2);
  assert.equal(api.labelOf('g1'), 'Sword +2 Needs repair');
  assert.match(game, /if \(g && g\.dur <= 0\) return pw\.fight\.lvl;/, 'cannot be used as a weapon');
  assert.equal(api.smithDo('rep', env.gear[0]), 'Done! Here you are.');
  assert.equal(env.inv.gem, 3);
  assert.equal(env.gear[0].dur, 72);
  assert.match(game, /g\.dur > 0 \|\| \(gearLv\(g\) > 0 && g\.dur >= 0\)/, 'kept after a reload');
});

test('E5: the Ringtrue sword is offered only with a gold sword at +10 and uses it up', () => {
  const { api, env } = world(3000, { sky_iron: 10 });
  env.gear.push({ uid: 'g1', t: 'gold_sword', dur: 50, lv: 9 });
  assert.equal(api.ringtrueGold(), null);
  assert.equal(api.smithCan('ring'), 'Bring a gold sword at +10.');
  env.gear[0].lv = 10;
  assert.equal(api.smithDo('ring', env.gear[0]), 'Done! Here you are.');
  assert.equal(env.inv.gem, 500);
  assert.equal(env.inv.sky_iron, 0);
  assert.deepEqual(env.gear.map(g => [g.t, g.lv]), [['ringtrue_sword', 0]]);
  assert.ok(env.notes.includes("Ten taps, ten stars. Listen: it rings true. It's yours, friend."));
  assert.ok(GEAR.ringtrue_sword.dmg >= 1.5 * GEAR.gold_sword.dmg);
  assert.match(game, /ringtrue_sword: \{ name: 'Ringtrue Sword', kind: 'weapon', dur: 180, dmg: 9/);
});

test('sky iron: one place per 64 x 64 blocks from the seed, on snow or sand; taken places are kept with the save', () => {
  assert.match(sky, /const SKY_CELL = 64/);
  assert.match(sky, /\(t === T\.SNOW \|\| t === T\.SAND\)/);
  assert.match(sky, /hash3\(i, j, 301, seed\)/);
  assert.ok(!/sendSync|logEvent|setBlock|writeBlock/.test(sky), 'nothing sent, the land is not changed');
  assert.ok(game.includes('sky: skySave(),') && game.includes('skyLoad(saved.sky);'));
});

test('the guide and the release notes tell about the Blacksmith', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('The Blacksmith at every castle repairs your gear and upgrades it, from +1 up to +15.'));
  assert.ok(notes.includes('The Blacksmith is here: repair and upgrade your gear up to +15, and earn the Ringtrue sword.'));
});
