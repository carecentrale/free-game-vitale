// Units (0.6.197, Nick's request of 8 Dec 2026: "KMs is for Canadians but for Americans it should be yards and miles").
// Run: node --test scripts/tests/units.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const i0 = game.indexOf('// ---- Units (0.6.197'), i1 = game.indexOf('// ---- end of units ----');
const block = game.slice(i0, i1);

function load(lang, store = {}) {
  const logs = [];
  const f = new Function('localStorage', 'navigator', 'logEvent', block +
    '; return { unitsNow, unitsImp, setUnits, unitsFar, unitsNear, unitsTall, unitsThin, unitsAuto, get pref() { return unitsPref; } };');
  return [f({ getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, { language: lang }, (k, d) => logs.push(k + ' ' + d)), logs, store];
}

test('the block is there once, with its end mark', () => {
  assert.ok(i0 > 0 && i1 > i0);
  assert.equal(game.split('// ---- Units (0.6.197').length, 2);
});
test('Automatic: yards and miles on US English, metres everywhere else (Canada, UK, French, no language)', () => {
  for (const l of ['en-US', 'en-us', 'en_US']) assert.equal(load(l)[0].unitsNow(), 'imperial', l);
  for (const l of ['en-CA', 'fr-CA', 'en-GB', 'en', 'es-US', 'fr-FR', '', undefined]) assert.equal(load(l)[0].unitsNow(), 'metric', String(l));
});
test('the Settings choice wins over the language, is kept on the device and records the choice only', () => {
  const [u, logs, store] = load('en-US');
  assert.equal(u.pref, 'auto');
  assert.ok(u.setUnits('metric'));
  assert.equal(u.unitsNow(), 'metric');
  assert.equal(store['kidsgame.units'], 'metric');
  assert.ok(!u.setUnits('metric'), 'no change, no record');
  assert.ok(!u.setUnits('furlongs'));
  assert.deepEqual(logs, ['units_changed metric']);
  assert.equal(load('en-CA', { 'kidsgame.units': 'imperial' })[0].unitsNow(), 'imperial');
  assert.equal(load('en-US', { 'kidsgame.units': 'nonsense' })[0].pref, 'auto');
  assert.doesNotMatch(block, /logEvent\([^)]*navigator/, 'the language is never sent');
});
test('far: metres then km, or yards then miles', () => {
  const [u] = load('en-CA');
  assert.equal(u.unitsFar(12.4, false), '12 m'); assert.equal(u.unitsFar(0.2, false), '1 m');
  assert.equal(u.unitsFar(999, false), '999 m'); assert.equal(u.unitsFar(1000, false), '1 km'); assert.equal(u.unitsFar(1240, false), '1.2 km');
  assert.equal(u.unitsFar(41, true), '45 yards'); assert.equal(u.unitsFar(0.2, true), '1 yard');
  assert.equal(u.unitsFar(900, true), '984 yards');
  assert.equal(u.unitsFar(2000, true), '1.2 miles'); assert.equal(u.unitsFar(1609.344, true), '1 mile'); assert.equal(u.unitsFar(3300, true), '2.1 miles');
  assert.equal(u.unitsFar(915, true), '0.6 miles', 'from 1000 yards on, miles');
});
test('near, tall and thin: catapult throws, heights and trunks', () => {
  const [u] = load('en-CA');
  assert.equal(u.unitsNear(23, false), '23 m'); assert.equal(u.unitsNear(23, true), '25 yards'); assert.equal(u.unitsNear(1, true), '1 yard');
  assert.equal(u.unitsTall(25, false), '25 metres'); assert.equal(u.unitsTall(1, false), '1 metre'); assert.equal(u.unitsTall(25, false, true), '25 m');
  assert.equal(u.unitsTall(25, true), '82 feet'); assert.equal(u.unitsTall(0.3, true), '1 foot'); assert.equal(u.unitsTall(25, true, true), '82 ft');
  assert.equal(u.unitsThin(60, false), '60 cm'); assert.equal(u.unitsThin(60, true), '24 inches'); assert.equal(u.unitsThin(1, true), '1 inch');
});
test('every distance a child reads goes through the units', () => {
  assert.match(game, /function missionDistWords\(d\) \{\s*return unitsFar\(d\) \+ ' away';/);
  assert.match(game, /land: unitsNear\(S\.land\), target: unitsNear\(S\.target\)/);
  assert.match(game, /fillText\(CAT_TEXT\[S\.miss\], \{ m: unitsNear\(S\.m\) \}\)/);
  assert.match(game, /CAT_TEXT\.high, \{ h: unitsTall\(/);
  assert.match(game, /TREE_CARD_TEXT\.full, \{ m: unitsTall\(k\.full\)/);
  assert.match(game, /TREE_CARD_TEXT\.trunk, \{ cm: unitsThin\(k\.cm\) \}/);
  assert.match(game, /unitsImp\(\) \? unitsTall\(v, true\)/);
  const cat = game.slice(game.indexOf('const CAT_TEXT'), game.indexOf('const CAT_SFX_NEAR'));
  assert.doesNotMatch(cat, /\} m\b/, 'no metres written into the catapult words');
  assert.doesNotMatch(game.slice(game.indexOf('const TREE_CARD_TEXT'), game.indexOf('\n', game.indexOf('const TREE_CARD_TEXT'))), /metres|\bcm\b wide/);
});
test('Settings has the three choices, the chosen one in blue, and the record is listed', () => {
  assert.match(game, /UNITS\.map\(u =>\s*`<button data-units="\$\{u\}"[^`]*\$\{unitsPref === u \? '#3b6fd8' : '#666b80'\}/);
  assert.match(game, /closest\('\[data-units\]'\)\) \{ setUnits\(/);
  assert.match(fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8'), /\| `units_changed` \|/);
});
