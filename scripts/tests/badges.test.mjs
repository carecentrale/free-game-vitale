// Badges (0.6.133, SPEC-070): one badge list, one gem ladder, one-time keys, the Badges card and the record.
// The page and the payments are checked in the browser tests. Run:  node --test scripts/tests/badges.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build');
const block = game.slice(game.indexOf('// ---- Badges (0.6.133, SPEC-070) ----'), game.indexOf('// ---- end of badges ----'));

test('one badge list: quiz, Learning with Mirelo, the Trader\'s collection, the tree book and Castle restorer, in that order', () => {
  assert.ok(block.length > 1000);
  const ids = [...block.slice(block.indexOf('const BADGE_SETS = [')).matchAll(/\{ id: '(\w+)'/g)].map(m => m[1]);
  assert.deepEqual(ids.slice(0, 6), ['quiz', 'mirelo', 'trader', 'trees', 'bushes', 'castle']);   // bushes since 0.6.154
  assert.match(block, /\{ id: 'castle', counter: true/);
});

test('one gem ladder (25, 75, 250, 800, 2,500), paid once per hero, set and level through the gem ledger', () => {
  assert.match(block, /let BADGE_LADDER = \[25, 75, 250, 800, 2500\];/);
  assert.match(block, /const badgeKey = \(s, i\) => 'badge:' \+ badgeState\.hero \+ ':' \+ s\.id \+ ':' \+ \(i \+ 1\);/);
  assert.match(block, /grantOnce\(badgeKey\(s, i\), gems, 'badges:' \+ s\.id\)/);
  assert.match(block, /const badgeGems = \(s, i\) => s\.counter \? 0 :/, 'Castle restorer gives no gems');
  assert.match(game, /look: lookSave\(\), badges: badgeSave\(\),/, 'kept with the saved game');
});

test('one record, badge_earned, with the set and the level number only; listed in docs/EVENTS.md', () => {
  const calls = [...game.matchAll(/logEvent\('badge_earned', ([^;]*)\);/g)].map(m => m[1]);
  assert.deepEqual(calls, ["s.id + ' ' + (i + 1)"]);
  assert.match(read('docs/EVENTS.md'), /\| `badge_earned` \|/);
});

test('every word of the page is in one text list; nothing compares children or shows rarity', () => {
  assert.match(block, /const BADGE_TEXT = \{/);
  assert.doesNotMatch(block, /rare|other players|leaderboard/i);
});

test('the Badges card: the same rows in the game and the admin page, owner only, logged, thresholds that go up', () => {
  const keys = ['badge_g1', 'badge_g2', 'badge_g3', 'badge_g4', 'badge_g5', 'badge_quiz_1', 'badge_quiz_5', 'badge_mir_1', 'badge_mir_4', 'badge_trade_1', 'badge_trade_4'];
  for (const k of keys) { assert.match(game, new RegExp("\\['" + k + "', 'badges'")); assert.match(admin, new RegExp("\\['" + k + "', 'badges'")); }
  assert.match(admin, /Badges \(owner only\)/);
  assert.match(admin, /\$\('badgesCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(admin, /each threshold must be bigger than the one before/);
  assert.doesNotMatch(game, /game_settings\?key=like\.quiz_m/, 'the quiz thresholds moved to the Badges card');
});

test('the quiz stars and Castle restorer moved from the Powers panel to the Badges page', () => {
  const powers = game.slice(game.indexOf('function powersHtml()'), game.indexOf('// Quiz badges section of Powers')).replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(powers, /quizBadgesHtml\(\)|Castle restorer/);
  assert.match(powers, /id="badgesBtn"/);
});
