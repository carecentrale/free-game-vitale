// Lighter shared-world messages (EPIC-12, SPEC-113 question 1): moves go out as a small `pos` broadcast only when they
// change, the whole presence when anything else changes or every 10 seconds. Run:
//   node --test scripts/tests/lighter-messages.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const i = game.indexOf('// ---- Lighter shared-world messages (EPIC-12, SPEC-113 question 1) ----');
const j = game.indexOf('// ---- end of lighter shared-world messages ----');

// Run the block's rules without the game: the timer and the channel are left out
function rules() {
  const B = game.slice(i, j).replace(/setInterval\([\s\S]*$/, '');
  const f = new Function('channel', 'others', 'heard', 'leaderKey', 'pid', 'SYNC_QUIET',
    B + '; return { metaSplit, presStep, presReset, liveState, onPos, quietKey, posMeta, heardTrack, POS_KEYS, PRES_BEAT, WORLD_RATE, moveEvery, wsEvery, presEvery, budgetNow };');
  return f;
}

test('the block and its marks are there, and the old twice-a-second whole presence is gone', () => {
  assert.ok(i > 0 && j > i);
  assert.doesNotMatch(game, /setInterval\(\(\) => \{\n  if \(channel && channelJoined && profile\) Promise\.resolve\(channel\.track\(myMeta\(\)\)\)/);
  assert.match(game, /on\('pos', onPos\)/);
});

test('a hero standing still sends nothing; moving sends only pos; a change of looks or a 10-second beat sends the whole presence', () => {
  const R = rules()(null, new Map(), new Map(), null, 'me', 4000);
  const m = { name: 'Pell 9', x: 1, y: 2, z: 3, yaw: 0, since: 5, n: 1, lk: [1] };
  assert.equal(R.presStep(m, 1000), 'track', 'first time: the whole presence');
  assert.equal(R.presStep({ ...m, n: 2 }, 1500), '', 'standing still: nothing (the counter alone is not a change)');
  assert.equal(R.presStep({ ...m, n: 3, x: 1.5 }, 2000), 'pos', 'moving: the small message');
  assert.equal(R.presStep({ ...m, n: 4, x: 1.5 }, 2500), '', 'stopped again: nothing');
  assert.equal(R.presStep({ ...m, n: 5, x: 1.5, lk: [2] }, 3000), 'track', 'looks changed: the whole presence');
  assert.equal(R.presStep({ ...m, n: 6, x: 1.5, lk: [2] }, 3000 + R.PRES_BEAT), 'track', 'every 10 seconds anyway');
});

test('pos carries only the moving fields, never a name or anything else', () => {
  const R = rules()(null, new Map(), new Map(), null, 'me', 4000);
  const { pos, slow } = R.metaSplit({ name: 'Pell 9', nk: 'k', x: 1, y: 2, z: 3, yaw: 0, f: null, air: null, ct: null, mv: undefined, mk: [], rf: [1, 2, 0, 0], n: 9, v: '0.6.1' });
  assert.deepEqual(Object.keys(pos).sort(), ['air', 'ct', 'f', 'mk', 'mv', 'rf', 'x', 'y', 'z', 'yaw'].sort());
  assert.ok(!('name' in pos) && !('nk' in pos) && !('n' in slow));
  assert.deepEqual([...R.POS_KEYS].sort(), ['air', 'ct', 'f', 'mk', 'mv', 'rf', 'x', 'y', 'z', 'yaw'].sort());
});

test('a pos newer than the whole presence is laid over it; a newer whole presence wins again', () => {
  let st = { a: [{ x: 0, y: 0, z: 0, yaw: 0, n: 1, since: 1 }] };
  const channel = { presenceState: () => st };
  const others = new Map([['a', { x: 0, y: 0, z: 0, yaw: 0 }]]), heard = new Map();
  const R = rules()(channel, others, heard, null, 'me', 4000);
  R.heardTrack.set('a', Date.now() - 1000);
  R.onPos({ pos: { x: 5, y: 1, z: 7, yaw: 1, name: 'sneaky' }, n: 1 }, 'a');
  assert.equal(R.liveState().a[0].x, 5);
  assert.equal(others.get('a').x, 5, 'the hero is moved at once');
  assert.ok(!('name' in R.posMeta.get('a').pos), 'fields outside the list are dropped');
  R.heardTrack.set('a', Date.now() + 1000);
  st = { a: [{ x: 6, y: 0, z: 0, yaw: 0, n: 2, since: 1 }] };
  assert.equal(R.liveState().a[0].x, 6);
});

test('only the leading device is quiet after 4 seconds; a device standing still is quiet only after 25', () => {
  const heard = new Map([['lead', 0], ['idle', 0]]);
  const R = rules()(null, new Map(), heard, 'lead', 'me', 4000);
  assert.equal(R.quietKey('lead', 5000), true);
  assert.equal(R.quietKey('idle', 5000), false);
  assert.equal(R.quietKey('idle', 26000), true);
});

test('throttle: the whole game stays within the owner\'s live messages a second (Nick, 9 Dec 2026)', () => {
  const R = rules()(null, new Map(), new Map(), null, 'me', 4000);
  const B = R.WORLD_RATE.budget;
  assert.equal(B, 90, 'starts under the free plan\'s 100');
  assert.equal(R.moveEvery(1), R.WORLD_RATE.move, 'alone: the fastest rate');
  assert.equal(R.moveEvery(4), 500, 'up to 4 players: twice a second, as before');
  // a world of n among N players: moves n*n/move + monsters n/ws + presence n*n/pres messages a second, its share of B
  for (const [n, N] of [[4, 4], [8, 8], [10, 10], [10, 30], [32, 32]]) {
    R.WORLD_RATE.all = N;
    const used = n * n / (R.moveEvery(n) / 1000) + n / (R.wsEvery(n) / 1000) + n * n / (R.presEvery(n) / 1000);
    assert.ok(used <= B * n / N + 0.5, `${n} of ${N}: ${used.toFixed(1)} a second`);
  }
  R.WORLD_RATE.all = 10000;
  assert.equal(R.moveEvery(32), R.WORLD_RATE.slow, 'never slower than the owner\'s slowest');
  R.WORLD_RATE.all = 0;
});

test('the month\'s guard: the server\'s budget slows the game down, never speeds it past the owner\'s (Nick: "maximize free")', () => {
  const R = rules()(null, new Map(), new Map(), null, 'me', 4000);
  R.WORLD_RATE.all = 10;
  const fast = R.moveEvery(10);
  R.WORLD_RATE.pace = 30;
  assert.equal(R.budgetNow(), 30);
  assert.ok(R.moveEvery(10) > fast, 'a month running ahead: moves sent less often');
  R.WORLD_RATE.pace = 500;
  assert.equal(R.budgetNow(), R.WORLD_RATE.budget, 'never more than the owner\'s messages a second');
  assert.match(game, /if \(\+data\.budget > 0\) WORLD_RATE\.pace = \+data\.budget;/);
  const sql = read('docs/migrations/0053_shared_worlds.sql');
  assert.match(sql, /function public\.world_msg_budget\(\)/);
  assert.match(sql, /'world_msgs_month_k', 1900/);
  assert.equal((sql.match(/'budget', public\.world_msg_budget\(\)/g) || []).length, 3, 'every seat answer carries the budget');
});

test('pos is listed in docs/EVENTS.md', () => {
  assert.match(read('docs/EVENTS.md'), /\| `pos` \|/);
});
