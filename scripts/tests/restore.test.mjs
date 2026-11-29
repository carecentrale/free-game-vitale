// SPEC-050 part H (0.6.117): castle restoration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Castle restoration (0.6.117, SPEC-050 part H) ----'), game.indexOf('function closeTrade() {'));
const pure = block.slice(0, block.indexOf('// ---- Castle restoration in the world ----'));
const api = new Function(pure + '\nreturn { RESTORE_PROJECTS, restoreNeed, restoreCan, restoreAdd };')();

test('H1 and H2: five projects of five steps; 50, 150, 450, 1,350, 4,050 gems and 10 to 50 blocks', () => {
  assert.deepEqual(api.RESTORE_PROJECTS.map(p => p.name), ['Mend the bridge', 'Light the towers', 'Open the market hall', 'Plant the garden and fountain', 'Raise the banners']);
  assert.deepEqual(api.RESTORE_PROJECTS.map(p => p.block), ['castle_stone', 'wood_floor', 'window', 'roof_tile', 'pale_stone']);
  assert.deepEqual([1, 2, 3, 4, 5].map(s => api.restoreNeed(s)), [{ gems: 50, blocks: 10 }, { gems: 150, blocks: 20 }, { gems: 450, blocks: 30 }, { gems: 1350, blocks: 40 }, { gems: 4050, blocks: 50 }]);
  assert.equal([1, 2, 3, 4, 5].reduce((a, s) => a + api.restoreNeed(s).gems, 0), 6050);
});

test('H3: a gift is never more than the step still needs or what the child has', () => {
  const st = { step: 0, gems: 40, blocks: 0 };
  assert.equal(api.restoreCan(st, 0, 'gems', 50, 1000, false), 10);
  assert.equal(api.restoreCan(st, 0, 'gems', Infinity, 3, false), 3);
  assert.equal(api.restoreCan({ step: 5, gems: 0, blocks: 0 }, 0, 'gems', 10, 100, false), 0, 'a finished project takes nothing');
  assert.match(block, /if \(would >= 50\) \{ P\.ask = \[what, ask, would\];/, 'giving 50 or more asks first');
});

test('H4: a step is full only with both gems and blocks; then the next step starts, never going back', () => {
  const st = { step: 0, gems: 0, blocks: 0, all: 0 };
  assert.equal(api.restoreAdd(st, 'gems', 50), false);
  assert.equal(api.restoreAdd(st, 'blocks', 10), true);
  assert.deepEqual(st, { step: 1, gems: 0, blocks: 0, all: 50 });
  assert.ok(!/step--|step -= |\.step = 0/.test(block.slice(block.indexOf('function restoreGive'))), 'progress never goes back');
});

test('H7: in a shared world one child gives at most half of a step; alone, the whole step', () => {
  const st = { step: 1, gems: 0, blocks: 0 };   // step 2: 150 gems
  assert.equal(api.restoreCan(st, 0, 'gems', Infinity, 1000, true), 75);
  assert.equal(api.restoreCan(st, 75, 'gems', 10, 1000, true), 0);
  assert.equal(api.restoreCan(st, 0, 'gems', Infinity, 1000, false), 150);
  assert.match(block, /'Leave some for your friends!'/);
});

test('H5: shared progress is in the world and sent to the others; offline giving is refused with nothing spent', () => {
  assert.match(game, /if \(\(castleRest\.size \|\| restPending\) && typeof restoreList === 'function'\) \{ const r = restoreList\(\); if \(r\.length\) w\.rest = r; \}/);
  assert.match(game, /on\('give', onGive\)/);
  const give = block.slice(block.indexOf('function restoreGive'), block.indexOf('// Another player'));
  assert.ok(give.indexOf("if (!restoreReach()) return \"Can't reach your shared world.\";") < give.indexOf('gemChange('), 'refused before anything is spent');
  assert.match(block, /if \(st\.step !== p\.s\) return;/, 'another player\'s gift counts only for the same step');
});

test('H4 and H6: changes are drawn, not blocks; the market hall gives trades; finished projects count for the badge', () => {
  const draw = block.slice(block.indexOf('function drawRestore'), block.indexOf('const boardsNear'));
  assert.ok(!/setBlock|writeBlock|placeCell/.test(draw));
  assert.match(draw, /spotFree/);
  assert.match(block, /if \(s >= 3\) return s >= 5 \? 2 : 1;/);
  assert.match(block, /restoreBadge\+\+/);
});

test('the guide and the release notes tell about restoring castles', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('Restore a castle: tap the Restoration board inside the gate.'));
  assert.ok(notes.includes('Rebuild the castles! Give gems and blocks'));
});
