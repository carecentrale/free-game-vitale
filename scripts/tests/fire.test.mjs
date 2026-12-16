// Fire in the world (SPEC-173): the rules in the game file. The browser tests "SPEC-173" play it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/parents.mjs'), events = read('docs/EVENTS.md');
const a = game.indexOf('// ---- Fire in the world (SPEC-173) ----'), b = game.indexOf('// ---- end of fire in the world ----');
const block = game.slice(a, b);

test('the fire block is marked, and the frame, save, message and settings reach it', () => {
  assert.ok(a > 0 && b > a, 'the marks are there');
  assert.match(game, /try \{ fireFrame\(dt\); \} catch \(e\) \{ logError\(e, 'fire'\); \}/);
  assert.match(game, /fire: fireSave\(\)/); assert.match(game, /fireLoad\(saved\.fire\);/);
  assert.match(game, /on\('fire', onFireMsg\)/); assert.match(game, /setFireSettings\(v\)/);
  assert.match(game, /langTable\('fire', FIRE_TEXT\)/);
  assert.match(game, /fireShine\(shine\)/, 'the glow shares the world\'s one pool of lights');
});

test('nobody is ever hurt: the fire block never touches health', () => {
  for (const w of ['hp -=', 'hurtHero', 'damageHero', 'takeHit', 'hero.hp', 'monsterHit']) assert.ok(!block.includes(w), w);
  assert.ok(!/new THREE\.(Point|Spot)Light/.test(block), 'no new lights in play');
});

test('who decides: own world, a visitor, Dreneric and Open worlds, and the owner switch', () => {
  const s = block.slice(block.indexOf("const FIRE_SET = "), block.indexOf('\n', block.indexOf("const FIRE_SET = ")));
  const who = block.slice(block.indexOf('// ---- Who decides (part F) ----'), block.indexOf('// The owner\'s two switches'));
  const ctx = { worldId: null, localWorld: true, WT: { info: null }, worldSaveMine: () => true, wtPublic: () => false, fireWorldOpt: null, dunInside: () => false, skyRide: null,
    FIRE_SW: { on: 1, all: 0, gOn: 1, gAll: 0 } };
  vm.createContext(ctx);
  vm.runInContext(s.replace('const FIRE_SET', 'var FIRE_SET') + '\n' + who.replace(/^const (\w+) =/gm, 'var $1 =') + '\nthis.R = { fireRule, fireCanLight, fireBlocksNow };', ctx);
  const { fireRule, fireCanLight, fireBlocksNow } = ctx.R;
  // own world: the hero's switches
  assert.deepEqual({ ...fireRule() }, { on: 1, all: 0 });
  ctx.FIRE_SW.all = 1; ctx.FIRE_SW.gAll = 1; assert.deepEqual({ ...fireRule() }, { on: 1, all: 1 }); assert.equal(fireBlocksNow(), true);
  ctx.FIRE_SW.gAll = 0; assert.equal(fireBlocksNow(), false, "a grown-up's Off for burns everything wins");
  // a visitor in someone's code world: the world's own record
  ctx.worldId = 'ABC'; ctx.localWorld = false; ctx.worldSaveMine = () => false; ctx.fireWorldOpt = [1, 1]; ctx.FIRE_SW.gAll = 1;
  assert.deepEqual({ ...fireRule() }, { on: 1, all: 1 });
  ctx.fireWorldOpt = [0, 0]; assert.equal(fireCanLight(), false, 'the world says no fire');
  ctx.fireWorldOpt = null; assert.deepEqual({ ...fireRule() }, { on: 1, all: 0 }, 'no record: fire on, blocks safe');
  // Open worlds never burn blocks
  ctx.fireWorldOpt = [1, 1]; ctx.wtPublic = () => true; assert.equal(fireRule().all, 0);
  // Dreneric worlds: the owner's fire_dreneric, never blocks
  ctx.WT.info = { dreneric: true }; assert.deepEqual({ ...fireRule() }, { on: 0, all: 0 });
  vm.runInContext('FIRE_SET.dreneric = 1', ctx); assert.deepEqual({ ...fireRule() }, { on: 1, all: 0 });
  // the hero's grown-up Off wins everywhere
  ctx.FIRE_SW.gOn = 0; assert.equal(fireCanLight(), false);
  ctx.FIRE_SW.gOn = 1; ctx.dunInside = () => true; assert.equal(fireCanLight(), false, 'no fire below');
  ctx.dunInside = () => false; vm.runInContext('FIRE_SET.on = 0', ctx); assert.equal(fireCanLight(), false, "the owner's switch");
});

test('the owner rows are the same in the game and the website; the catapult\'s own burn time is gone', () => {
  const keys = src => [...src.matchAll(/\['(fire_[a-z_]+)', 'fire'/g)].map(m => m[1]);
  assert.ok(keys(game).length >= 10); assert.deepEqual(keys(admin), keys(game));
  assert.match(admin, /\['fire', 'Fire', \[\]\]/); assert.match(admin, /fire: 'tuning'/);
  assert.ok(!game.includes("'cat_burn_s'") && !admin.includes("'cat_burn_s'"));
});

test('records and the message: game words and places only', () => {
  assert.match(events, /\| `fire` \|/);
  for (const m of block.matchAll(/fireRec\('([a-z]+)/g)) assert.match(m[1], /^(lit|spread|out|block)$/, m[1]);
  assert.match(block, /sendSync\('fire', \{ x: [^}]*\}\)/);
  assert.ok(!/sendSync\('fire', \{[^}]*(name|hero|code)/.test(block), 'only the place is sent');
});
