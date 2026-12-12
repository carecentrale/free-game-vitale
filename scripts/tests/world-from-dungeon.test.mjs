// Worlds from a dungeon (0.6.299, Nick's report of 11 Dec 2026): joining another world while below in a dungeon changed the
// world with no word and no loading screen, and the dungeon stayed on screen. Every way to another world now asks first, walks
// the hero out of the dungeon and shows a loading moment. Run:
//   node --test scripts/tests/world-from-dungeon.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const i = game.indexOf('// ---- Worlds from a dungeon (0.6.299, Nick\'s report of 11 Dec 2026) ----');
const j = game.indexOf('// ---- end of worlds from a dungeon ----');
const block = game.slice(i, j);
const fn = name => { const a = game.indexOf('async function ' + name + '('); assert.ok(a > 0, name); return game.slice(a, game.indexOf('\n}\n', a)); };

test('the block and its marks are there', () => { assert.ok(i > 0 && j > i); });

test('every way to another world asks first while below, before anything is asked of the server', () => {
  for (const [name, call] of [['wtJoinNum', "wtRpc('world_list_join'"], ['wtJoinCode', "wtRpc('world_seat'"], ['frJoin', "frRpc('friend_join'"]]) {
    const body = fn(name), ask = body.indexOf('await wtDunAsk()'), rpc = body.indexOf(call);
    assert.ok(ask > 0 && rpc > ask, name + ' asks before ' + call);
    assert.match(body.slice(ask - 8, ask + 80), /if \(!\(await wtDunAsk\(\)\)\) \{ wtDraw\(\); return; \}/, name + ': Stay changes nothing');
  }
  assert.match(game, /if \(b\.dataset\.wthome\) return wtDunAsk\(\)\.then\(yes => yes \? wtGoHome\(''\) : wtDraw\(\)\);/, 'Go home asks too');
});

test('the trip walks out of the dungeon first and shows the loading moment; a forced trip home walks out without asking', () => {
  const visit = fn('wtVisit'), home = fn('wtGoHome');
  assert.ok(visit.indexOf("wtDunOut('left')") < visit.indexOf('wtTrip(') && visit.indexOf('wtTrip(') < visit.indexOf('await wtVisitGo('), 'out, loading, then the trip');
  assert.match(visit, /finally \{ await done\(\); \}/, 'the loading moment always goes away');
  assert.ok(home.indexOf("wtDunOut(card ? 'sent' : 'home')") < home.indexOf('wtTrip(') && home.indexOf('wtTrip(') < home.indexOf('await wtGoHomeGo()'));
  assert.match(home, /finally \{ await done\(\); \}/);
  assert.doesNotMatch(fn('wtVisitGo'), /wtGoHome\(/, 'a failed visit goes home without a second loading moment');
});

// The block run on its own with a pretend game around it
function run({ inDungeon, answer }) {
  const log = [], exits = [], cards = [], body = { kids: [] };
  const el = () => ({ id: '', innerHTML: '', remove() { body.kids = body.kids.filter(k => k !== this); }, querySelector: () => ({ set textContent(t) { log.push(['load', t]); } }) });
  const ctx = {
    DG: inDungeon ? { id: 'clinkety' } : null, paused: false, tradePanel: null, dunUpSpot: [1, 2, 3],
    WT_TEXT: { dunAsk: 'ask', dunGo: 'go', dunStay: 'stay', trip: 'trip' },
    wtCard: async (text, buttons) => { cards.push([text, buttons]); return answer; },
    logEvent: (k, d) => log.push([k, d]), logError: e => { throw e; },
    dunExit: how => { exits.push(how); ctx.DG = null; },
    document: { getElementById: id => body.kids.find(k => k.id === id) || null, createElement: el, body: { appendChild: k => body.kids.push(k) } },
    performance: { now: () => 0 }, setTimeout: (f) => f(), Promise,
  };
  vm.createContext(ctx);
  vm.runInContext(block.replace(/^(const|let) /gm, 'var ') + '\nthis.wtDunAsk = wtDunAsk; this.wtDunOut = wtDunOut; this.wtTrip = wtTrip;', ctx);
  return { ctx, log, exits, cards, body };
}

test('below: the card says it walks you out; Stay keeps the dungeon and is recorded; Walk out asks nothing more', async () => {
  const stay = run({ inDungeon: true, answer: 1 });
  assert.equal(await stay.ctx.wtDunAsk(), false);
  assert.equal(JSON.stringify(stay.cards), JSON.stringify([['ask', ['go', 'stay']]]));
  assert.deepEqual(stay.exits, []); assert.deepEqual(stay.log, [['world_from_dungeon', 'stayed']]);
  const closed = run({ inDungeon: true, answer: -1 });
  assert.equal(await closed.ctx.wtDunAsk(), false, 'the ✕ is the same as Stay');
  const go = run({ inDungeon: true, answer: 0 });
  assert.equal(await go.ctx.wtDunAsk(), true);
  assert.deepEqual(go.exits, [], 'the hero walks out only when the trip starts (a full world keeps them below)');
  go.ctx.wtDunOut('left');
  assert.deepEqual(go.exits, ['left'], 'walked out the usual way: the bag is kept');
  assert.equal(go.ctx.dunUpSpot, null, 'the way back up of the world left behind is cleared');
  assert.deepEqual(go.log, [['world_from_dungeon', 'left']]);
});

test('up in the world: no card, no record, nothing to walk out of', async () => {
  const up = run({ inDungeon: false, answer: 1 });
  assert.equal(await up.ctx.wtDunAsk(), true);
  up.ctx.wtDunOut('left');
  assert.deepEqual(up.cards, []); assert.deepEqual(up.exits, []); assert.deepEqual(up.log, []);
});

test('the loading moment covers the trip, pauses the game under it and is gone after', async () => {
  const t = run({ inDungeon: false });
  const done = t.ctx.wtTrip('trip');
  assert.equal(t.body.kids.length, 1); assert.equal(t.body.kids[0].id, 'wtLoad'); assert.equal(t.ctx.paused, true);
  await done();
  assert.equal(t.body.kids.length, 0); assert.equal(t.ctx.paused, false);
  assert.match(game, /#wtLoad\{position:fixed;inset:0;z-index:2147481500;/, 'over the Worlds tab, under the cards');
});

test('the record holds game words only', () => {
  const kinds = [...block.matchAll(/logEvent\('([a-z_]+)', ([^)]*)\)/g)].map(m => [m[1], m[2]]);
  assert.deepEqual([...new Set(kinds.map(k => k[0]))], ['world_from_dungeon']);
  assert.match(read('docs/EVENTS.md'), /\| `world_from_dungeon` \|/);
});
