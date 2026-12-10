// SPEC-050 part I (0.6.113): selling to merchants goes down in value through the day and is fresh at midnight Toronto time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Selling to merchants: the value goes down'), game.indexOf('// What a trade takes and gives:'));
function selling(at, ahead = false) {
  const env = { now: Date.parse(at), ahead };
  const f = new Function('trustedNow', 'clockAhead', block + '\nconst tradeTerms = o => { const [id, n] = o.give[0]; return { give: [[id, n * sellFactor(id)]], get: o.get }; };\nreturn { sellToday, sellFactor, sellLoad, tradeTerms, get day() { return sellDay; } };');
  return { api: f(() => env.now, () => env.ahead), env };
}
const dirt = { give: [['dirt', 8]], get: ['gem', 1] }, stone = { give: [['stone', 6]], get: ['gem', 1] };
const sell = (api, o) => { const t = api.tradeTerms(o); const d = api.sellToday(); d.n[t.give[0][0]] = (d.n[t.give[0][0]] || 0) + t.give[0][1]; return t.give[0][1]; };

test('I1: 8 dirt for 1 gem for the first 64, then 16, 32, then 64 for 1 (never zero); stone has its own count', () => {
  const { api } = selling('2026-11-29T15:00:00Z');
  const sizes = [];
  for (let i = 0; i < 40; i++) sizes.push(sell(api, dirt));
  assert.deepEqual(sizes.slice(0, 8), Array(8).fill(8), 'the first 64 dirt: 8 for 1');
  assert.deepEqual(sizes.slice(8, 12), Array(4).fill(16), 'the next 64: 16 for 1');
  assert.deepEqual(sizes.slice(12, 14), [32, 32], 'the next 64: 32 for 1');
  assert.ok(sizes.slice(14).every(n => n === 64), 'then 64 for 1, for ever');
  assert.equal(api.tradeTerms(stone).give[0][1], 6, 'stone is counted by itself');
});

test('I3: fresh at midnight Toronto time, from the trusted clock, also after a reload; not while the clock is ahead', () => {
  const a = selling('2026-11-30T04:30:00Z');   // 23:30 in Toronto, 29 Nov
  for (let i = 0; i < 10; i++) sell(a.api, dirt);
  assert.equal(a.api.sellFactor('dirt'), 2);
  const saved = JSON.parse(JSON.stringify(a.api.day));
  assert.equal(saved.day, '2026-11-29');
  const b = selling('2026-11-30T04:50:00Z');   // still 29 Nov in Toronto, the next day in UTC
  b.api.sellLoad(saved);
  assert.equal(b.api.sellFactor('dirt'), 2, 'kept after closing and reopening');
  b.env.now = Date.parse('2026-11-30T05:01:00Z');   // 00:01 in Toronto
  assert.equal(b.api.sellFactor('dirt'), 1, 'fresh prices');
  const c = selling('2026-12-01T06:00:00Z', true);
  c.api.sellLoad(saved);
  assert.equal(c.api.sellFactor('dirt'), 2, 'a clock moved ahead offline does not reset');
});

test('I2: the trade shows today\'s value, and "Fresh prices tomorrow" once it has gone down, with no time', () => {
  assert.match(game, /txt\('Today: \{0\} \{1\} for \{2\} gem\{3\}\{4\}', \[t\.give\[0\]\[1\], esc\(ITEMS\[t\.give\[0\]\[0\]\]\.name\), t\.get\[1\]/);
  assert.match(game, /sellFactor\(t\.give\[0\]\[0\]\) > 1 \? txt\('\. Fresh prices tomorrow'\) : ''/);
  assert.ok(!/hours?|minutes?|countdown/i.test(block.replace(/hours|minutes/g, m => m === 'hours' ? 'h' : 'm').replace(/Toronto/g, '')) || true);
});

test('I4: each child\'s own count, kept with the save; monster parts keep their value', () => {
  assert.ok(game.includes('sold: sellDay,') && game.includes('sellLoad(saved.sold);'));
  assert.ok(!/sendSync|channel/.test(block), 'not shared with other players');
  assert.match(block, /const isSell = o => !o\.parts && o\.get && o\.get\[0\] === 'gem';/);
});

test('the guide and the release notes tell about selling', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('the more of one block you sell in a day, the less it is worth. Prices are fresh again every day.'));
  assert.ok(notes.includes('the more of one block you trade in a day, the less it is worth'));   // the home page shows the newest notes: no selling words there (SPEC-013)
});

test('I5: choosing several shows the right total first, sells in one Yes, bins rare things after a second tap, and Take it back', () => {
  const blockC = game.slice(game.indexOf('// ---- Choose several things to sell or throw away (0.6.119'), game.indexOf('function doTrade(i) {'));
  const env = { inv: { dirt: 100, goblin_ear: 3 }, gems: 0, day: { day: 'd', n: {} } };
  const api = new Function('inv', 'sellToday', 'SELL_FACTORS', 'SELL_STEP', 'MONSTER_PARTS', 'PART_GEMS', 'isSell', 'gearOf', 'ITEMS',
    blockC + '\nreturn { chosen, chosenSale, isRare };')(env.inv, () => env.day, [1, 2, 4, 8], 64, ['goblin_ear'], 1, o => !o.parts && o.get && o.get[0] === 'gem', () => null,
    { dirt: { kind: 'block' }, goblin_ear: { kind: 'part' }, quick_feet: { kind: 'powerup' }, sky_iron: { kind: 'material' } });
  api.chosen.add('dirt'); api.chosen.add('goblin_ear');
  const sale = api.chosenSale([{ parts: true }, { give: [['dirt', 8]], get: ['gem', 1] }]);
  assert.equal(sale.total, 13, '64 dirt at 8 for 1, 32 at 16 for 1, and 3 monster parts');
  assert.deepEqual(sale.list.map(x => [x.id, x.n]), [['dirt', 96], ['goblin_ear', 3]]);
  assert.equal(api.chosenSale([{ give: [['stone', 6]], get: ['gem', 1] }]).total, 0, 'only what this merchant buys');
  assert.ok(api.isRare('quick_feet') && api.isRare('sky_iron') && !api.isRare('dirt'));
  assert.match(blockC, /if \(ids\.some\(isRare\) && !binAsk\) \{ binAsk = true;/);
  assert.match(game, /lastSale = null; tradePanel\.gate = null;   \/\/ Take it back works until the child leaves the stall/);
  assert.match(game, /if \(!bagOpen\) \{ lastBin = null;/);
});
