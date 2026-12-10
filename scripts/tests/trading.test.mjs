// SPEC-051 and SPEC-054 (0.6.121): trading posts, the Keeper's chest, keeper requests and toys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const admin = portalPage('build');
const sql = fs.readFileSync(path.join(root, 'docs/migrations/0027_trading.sql'), 'utf8');
const start = game.indexOf("// ---- Trading posts and the Keeper's chest: the rules (0.6.121");
const world = game.indexOf('// ---- Trading posts in the world ----');
const end = game.indexOf('// ---- end of trading posts ----');
const rules = game.slice(start, world), block = game.slice(start, end);
const mhash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const api = new Function(rules + '\nreturn { roadPostAt, wildPostAt, usualValue, isRareValue, fairLine, toyBadge, KEEPER_TOYS, TOY_BADGES, LESSON, POST_ROAD_SHARE };')();
const h = t => mhash('12345:' + t);

test('the trading block has its marks, in order', () => {
  assert.ok(start > 0 && world > start && end > world);
});

test('A: about 8 in 10 roads get a post, about 3 in 10 wild squares a hidden hut, the same every time', () => {
  let road = 0, hut = 0;
  for (let i = 0; i < 2000; i++) if (api.roadPostAt('c' + i + '>c' + (i + 1), h)) road++;
  for (let i = 0; i < 40; i++) for (let j = 0; j < 50; j++) if (api.wildPostAt(i, j, h)) hut++;
  assert.ok(road > 1600 && road < 1800, 'road posts ' + road);
  assert.ok(hut > 500 && hut < 700, 'huts ' + hut);
  assert.deepEqual(api.roadPostAt('a>b', h), api.roadPostAt('a>b', h));
  const w = api.wildPostAt(3, 4, h) || api.wildPostAt(3, 5, h) || api.wildPostAt(4, 4, h);
  assert.ok(w && w.kind === 'hut' && w.toy >= 10 && w.toy <= 11, 'huts give the two rarest toys');
});

test('C: the usual value comes from the Market, and the fairness check warns but never blocks', () => {
  const U = { gear: () => 15, pu: id => (id === 'speed' ? 40 : 0), items: { goblin_ear: { kind: 'part' }, sky_iron: { kind: 'material' }, stone: { kind: 'block' } }, part: 1, block: () => 0.2 };
  assert.equal(api.usualValue('g7', { t: 'iron_sword' }, U), 15);
  assert.equal(api.usualValue('speed', null, U), 40);
  assert.equal(api.usualValue('goblin_ear', null, U), 1);
  assert.equal(api.usualValue('stone', null, U), 0.2);
  assert.equal(api.fairLine(75, 70), '');
  assert.match(api.fairLine(75, 5), /usually worth 75 gems/);
  assert.match(api.fairLine(75, 500), /a lot of gems/);
  assert.ok(api.isRareValue(1000) && !api.isRareValue(999));
});

test('D: 12 toys and 4 badges; the lesson has 3 questions with one right answer each', () => {
  assert.equal(api.KEEPER_TOYS.length, 12);
  assert.deepEqual(api.TOY_BADGES.map(b => b[1]), ['Little Trader', 'Traveller', 'Explorer', 'Master Collector']);
  assert.equal(api.toyBadge(0), '');
  assert.equal(api.toyBadge(5), 'Traveller');
  assert.equal(api.toyBadge(12), 'Master Collector');
  assert.equal(api.LESSON.length, 3);
  for (const L of api.LESSON) assert.ok(L.a[L.right]);
  assert.match(game, /TAILOR_ITEMS\.pet_elephant = .*toy: true/);
  assert.match(game, /filter\(id => !TAILOR_ITEMS\[id\]\.toy &&/, 'the Tailor never sells keeper toys');
});

test('safety: no text box, no chat, nothing typed or a name in the records', () => {
  assert.doesNotMatch(block, /<input|<textarea|type="text"|prompt\(/);
  for (const m of block.matchAll(/log(?:Event|Once)\(([^;]*)\);/g)) assert.doesNotMatch(m[1], /playerName|seller_name|\.name\b/);
  assert.doesNotMatch(block, /channel\.send/);
  assert.match(block, /tradable = id =>[^\n]*\['g1', 'g2'\]/, 'starter tools never trade');
  assert.match(block, /Gems never move between games/);
});

test('every trading function the game calls exists in migration 0027 with the same argument names', () => {
  for (const m of block.matchAll(/tradeRpc\('([a-z_]+)', \{([^}]*)\}/g)) {
    const def = sql.match(new RegExp('function public\\.' + m[1] + '\\(([^)]*)\\)'));
    assert.ok(def, m[1] + ' is not in 0027');
    const want = [...m[2].matchAll(/(p_[a-z_]+):/g)].map(x => x[1]);
    for (const p of want) assert.match(def[1], new RegExp('\\b' + p + '\\b'), m[1] + ' has no ' + p);
  }
});

test('SPEC-054: bag-full purchases go to the chest when online, and money comes back if the chest refuses', () => {
  assert.match(game, /toChest\(g\.id, 1, 'bag_full_purchase'\)\.then\(ok => \{ if \(!ok\) \{ gemChange\(g\.price, 'refund:/);
  assert.match(block, /chest_storage\) \|\| 30/);
  assert.match(block, /emissiveIntensity = chestWaiting > 0/, 'the chest glows when something waits');
});

test('admin: the Trading card is the owner\'s only; parents see their trades and world codes', () => {
  assert.match(admin, /\$\('tradingCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(admin, /sb\.rpc\('parent_trades'\)/);
  assert.match(admin, /trade_link_world/);
  assert.match(sql, /trade_counts[\s\S]{0,200}owner_only/);
});

test('0.6.122: Show the way on a castle board sets the arrow to a road post, which goes on arrival; huts get no arrow', () => {
  assert.match(block, /data-tpost="\$\{i\}"[^`]*Show the way/);
  assert.match(block, /postGoal = \{ id: p\.id, x: at\[0\], z: at\[1\], name: p\.name(, w: worldN)? \}/);
  assert.match(block, /postGoal && postGoal\.id === p\.id && Math\.hypot\(p\.x - px, p\.z - pz\) < 10\) \{ postGoal = null;/);
  assert.match(game, /if \(typeof postGoal !== 'undefined' && postGoal\) out\.push\(\[postGoal\.x, postGoal\.z\]\)/);
  assert.match(game, /closest\('\[data-tpost\]'\);\n\s+if \(tp\) \{ sfx\('tap'\); return renderBoard\(followPost/);
  assert.doesNotMatch(block.slice(block.indexOf('B.hut ?')), /data-tpost/, 'a hidden hut stays a find');
});
