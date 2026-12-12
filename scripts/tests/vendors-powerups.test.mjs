// SPEC-050 parts B and F (0.6.111): vendors at castle stalls, castle prices, and the Alchemist's power-ups.
// The blocks are cut out of the game file by their marks and run here with small stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const vendorBlock = game.slice(game.indexOf('// ---- Vendors at castle stalls (0.6.111, SPEC-050 part B) ----'), game.indexOf('// A sign over the stall with the job'));
const puBlock = game.slice(game.indexOf('// ---- Power-ups from the Alchemist (0.6.111, SPEC-050 part F) ----'), game.indexOf('// ---- Vendor missions: the rules'));
const hash3 = (x, y, z, s) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 144665) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function vendors() {
  const f = new Function('courtyardSpots', 'hash3', 'seed', 'CASTLE_SALT', vendorBlock + '\nreturn { vendorJobAt, castlePrice, VENDOR_JOBS, VENDOR_BUILT, VENDOR_HELLO, set spread(v) { VENDOR_SPREAD = v; } };');
  return f(c => c.spots, hash3, 12345, 2101);
}
const castle = (num, kinds) => ({ num, kind: 'castle', spots: kinds.map((kind, n) => ({ a: n, b: n, kind, n })) });

test('B1 and B3: every courtyard gets the four vendors, from the castle number, the same on every device', () => {
  const v = vendors();
  const c = castle(7, ['well', 'stall', 'barrels', 'stall', 'crates', 'stall', 'hay']);
  const jobs = c.spots.map(s => v.vendorJobAt(c, s));
  assert.equal(jobs[0], null, 'the well stays a well');
  assert.deepEqual(jobs.slice(1, 5).sort(), [...v.VENDOR_JOBS].sort(), 'the first four places are the four vendors (barrels and crates become stalls)');
  assert.deepEqual(jobs.slice(5), ['boatmaker', null], 'the fifth place is the Boat maker (0.6.255, SPEC-097); the rest stay courtyard life');
  const again = vendors();
  assert.deepEqual(c.spots.map(s => again.vendorJobAt(c, s)), jobs, 'worked out again: the same');
  const other = castle(8, c.spots.map(s => s.kind));
  assert.notDeepEqual(other.spots.map(s => v.vendorJobAt(other, s)), jobs, 'another castle can order its stalls differently');
  assert.equal(v.vendorJobAt({ num: 1, kind: 'tower', spots: [] }, { kind: 'stall' }), null, 'a tower house has no courtyard');
  assert.ok(game.includes("const job = vendorJobAt(c, s), kind = job ? 'stall' : s.kind;"), 'drawn as a stall');
});

test('B2: only vendors whose part is built get a sign and open a shop; the shop has Shop and Mission tabs', () => {
  const v = vendors();
  assert.equal(v.VENDOR_BUILT.alchemist, true);
  assert.ok(!v.VENDOR_BUILT.tailor || game.includes('// ---- The Tailor'), 'a vendor is built only with its part');
  assert.ok(game.includes('if (job && VENDOR_BUILT[job]) {'));
  assert.ok(game.includes("if (tradePanel || anyPanelOpen() || !VENDOR_BUILT[v.job]) return;"));
  assert.match(game, /\(MISSION_JOBS\.includes\(v\.job\) \? \['shop', 'mission'\] : \['shop'\]\)\.map\(k => `<button data-vtab="\$\{k\}"/, 'the Boat maker has a Shop only');
  assert.equal(v.VENDOR_HELLO.alchemist, "Hello! I'm an Alemby. Mind the bubbles!");
  assert.equal(v.VENDOR_HELLO.tailor, "Hello! I'm a Threadwick, the Tailor of this castle.");
});

test('B6: a thing costs a little more or less at different castles, within 15 percent, and always the same at one castle', () => {
  const v = vendors();
  const prices = [];
  for (let n = 1; n <= 60; n++) {
    const p = v.castlePrice(100, { num: n }, 'quick_feet');
    assert.ok(p >= 85 && p <= 115, 'castle ' + n + ': ' + p);
    assert.equal(v.castlePrice(100, { num: n }, 'quick_feet'), p);
    prices.push(p);
  }
  assert.ok(new Set(prices).size > 10, 'castles differ');
  assert.equal(v.castlePrice(100, null, 'quick_feet'), 100, 'no castle: the usual price');
  v.spread = 0;
  assert.equal(v.castlePrice(100, { num: 3 }, 'x'), 100);
});

test('B4: buying takes exactly the price after Yes, adds the thing, writes one log line; too few gems shows Save for this', () => {
  const buy = game.slice(game.indexOf('function vendorBuy(v, g) {'), game.indexOf('function renderVendor('));
  assert.match(buy, /if \(!gemChange\(-g\.price, v\.job \+ ':' \+ g\.id\)\) return/);
  assert.match(buy, /addItem\(g\.id, 1\);/);
  assert.equal((buy.match(/addNote\(txt\('You bought/g) || []).length, 1);
  assert.match(game, /data-vbuy="\$\{g\.id\}"/);
  assert.match(game, /else if \(y\) \{ const g = goods\.find\(x => x\.id === tradePanel\.ask\); tradePanel\.ask = null; renderVendor\(g \? vendorBuy\(v, g\) : ''\); \}/, 'only Yes buys');
  assert.match(game, /class="tsave" data-vsave="\$\{g\.id\}"/);
});

test('B5: vendors are courtyard life: not solid, never hurt or moved', () => {
  const life = game.slice(game.indexOf('// Courtyards have market stalls with their keepers'), game.indexOf('// ---- The new castles\' small things'));
  assert.match(life, /The people and things are not solid/);
  assert.match(game, /vendors\.push\(\{ vendor: true, job, c, group: keeper, bubble, bang \}\);/);
  assert.ok(!/vendors?[^\n]*hp\b/.test(life));
});

function powerups() {
  const env = { inv: { quick_feet: 2, traders_charm: 1, spring_berries: 1 }, notes: [], says: [], panel: false, paused: false, hidden: false };
  const f = new Function('inv', 'say', 'sfx', 'fxSparkle', 'addNote', 'renderUI', 'saveGame', 'catalogPrice', 'catalogSells', 'anyPanelOpen', 'scene', 'THREE', 'px', 'py', 'pz', 'document', 'env', 'getPaused',
    puBlock.replace('if (paused || anyPanelOpen() || document.hidden) return;', 'if (getPaused() || anyPanelOpen() || document.hidden) return;') +
    '\nreturn { usePowerup, puSet, updatePowerups, puSave, puLoad, puOn, puUsual, PU, get left() { return puLeft; }, get on() { return powerupsOn; } };');
  const doc = { get hidden() { return env.hidden; }, getElementById: () => ({ innerHTML: '' }) };
  const THREE = { PointLight: class { constructor() { this.position = { set() {} }; this.visible = true; } } };
  const api = f(env.inv, t => env.says.push(t), () => {}, () => {}, t => env.notes.push(t), () => {}, () => {}, () => null, () => true, () => env.panel, { add() {} }, THREE, 0, 0, 0, doc, env, () => env.paused);
  return { api, env };
}

test('F1: the five power-ups at 15, 20, 25, 10 and 300 gems with the starting settings', () => {
  const { api } = powerups();
  assert.deepEqual(['spring_berries', 'quick_feet', 'quick_dig', 'glow_drink', 'traders_charm'].map(api.puUsual), [15, 20, 25, 10, 300]);
});

test('F2 and F4: each gives its effect for its time; a second adds time up to 30 minutes and never doubles the strength', () => {
  const { api, env } = powerups();
  assert.equal(api.usePowerup('quick_feet'), true);
  assert.equal(api.left.run, 300);
  assert.deepEqual(env.notes, ['Quick feet! You run faster for a while.']);
  api.usePowerup('quick_feet');
  assert.equal(api.left.run, 600, 'time added');
  api.usePowerup('traders_charm');
  assert.deepEqual(api.left, { jump: 1800, run: 1800, dig: 1800, glow: 1800 }, 'all four, at most 30 minutes each');
  assert.equal(api.usePowerup('quick_feet'), false, 'none left in the bag');
  assert.match(game, /vy = JUMP \* \(puOn\('jump'\) \? PU_JUMP : 1\)/);
  assert.match(game, /const PU_JUMP = Math\.sqrt\(3\), PU_RUN = 1\.5, PU_DIG = 2;/);
  assert.equal(Math.round(Math.sqrt(3) ** 2), 3, 'jump height grows with the square of the take-off speed: 3 times as high');
  assert.match(game, /const walkTop = SPEED \* \(inWater \|\| surf \? 0\.6 : 1\) \* \(puOn\('run'\) \? PU_RUN : 1\);/);   // SPEC-143: running multiplies on top (runTop)
  assert.match(game, /\/ \(puOn\('dig'\) \? PU_DIG : 1\);/);
});

test('F3: time counts play only, and the icon shows no numbers', () => {
  const { api, env } = powerups();
  api.usePowerup('spring_berries');
  api.updatePowerups(10);
  assert.equal(api.left.jump, 170);
  env.paused = true; api.updatePowerups(50); env.paused = false;
  env.panel = true; api.updatePowerups(50); env.panel = false;
  env.hidden = true; api.updatePowerups(50); env.hidden = false;
  assert.equal(api.left.jump, 170, 'paused, a panel open or in the background: no time passes');
  api.updatePowerups(500);
  assert.equal(api.left.jump, 0);
  assert.equal(api.puOn('jump'), false);
  const icons = puBlock.slice(puBlock.indexOf('function renderPowerups()'), puBlock.indexOf('const puSave'));
  assert.ok(!/puLeft\[e\]\s*\/\s*60|min\b|sec/.test(icons.replace(/conic-gradient/g, '')), 'no countdown numbers');
});

test('F5: a power-up in use is kept with the save, with its time left', () => {
  const a = powerups();
  a.api.usePowerup('quick_feet');
  a.api.updatePowerups(100);
  const saved = JSON.parse(JSON.stringify(a.api.puSave()));
  const b = powerups();
  b.api.puLoad(saved);
  assert.equal(b.api.left.run, 200);
  b.api.puLoad({ left: { run: 99999 } });
  assert.equal(b.api.left.run, 1800, 'never more than 30 minutes');
  assert.ok(game.includes('pu: puSave(),') && game.includes('puLoad(saved.pu);'));
});

test('F6: with Power-ups Off nothing can be used or bought, one in use ends, and On works again', () => {
  const { api, env } = powerups();
  api.usePowerup('quick_feet');
  api.puSet(false);
  assert.equal(api.puOn('run'), false);
  assert.equal(api.left.run, 0, 'ends at once');
  assert.equal(api.usePowerup('spring_berries'), false);
  assert.deepEqual(env.says, ['A grown-up turned power-ups off.']);
  assert.equal(api.puSave().on, false, 'kept with the save');
  api.puSet(true);
  assert.equal(api.usePowerup('spring_berries'), true);
  assert.match(game, /if \(v\.job === 'alchemist' && !powerupsOn\) return txt\('A grown-up turned power-ups off\.'\);/, 'the Alchemist sells nothing');
  assert.ok(game.includes('<div id="puCtl"'), 'the switch is in the parent area');
});

test('the guide and the release notes tell about the vendors and power-ups', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('Buy power-ups from the Alchemist at any castle'));
  assert.ok(guide.includes('Walk up and tap one to see what they sell'));
  assert.ok(notes.includes('Power-ups from the Alchemist: jump high, run fast, dig fast and glow in the dark!'));
});
