// Rafts and the Boat maker (0.6.248, SPEC-097): the raft's rules are cut out of the game file by their marks and run here
// with small stand-ins; the rest is checked in the game's text. The browser test "SPEC-097" plays it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const START = '// ---- Rafts and the Boat maker (0.6.248, SPEC-097) ----', END = '// ---- end of rafts and the boat maker ----';
const block = game.slice(game.indexOf(START), game.indexOf(END) + END.length);
const rulesPart = block.slice(0, block.indexOf('// ---- Rafts in the world ----'));
const hash3 = (x, y, z, s) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 144665) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const T = { AIR: 0, WATER: 7, STONE: 1 };
const WATER_Y = 9;

function rules(world) {
  const get = (x, y, z) => world(x, y, z);
  const solid = t => t !== T.AIR && t !== T.WATER;
  const f = new Function('get', 'T', 'solid', 'WATER_Y', 'hash3', 'worldId', 'woodCount', rulesPart +
    '\nreturn { raftLoad, raftSave, raftOpenCell, raftWater, raftCanBuild, raftCrateAt, raftCrateGift, raftMove, raftMeta, raftMetaOk, RAFT_LOOKS, RAFT_LOOK_IDS, get raft() { return raft; }, get on() { return raftOn; }, RAFT_DECK, RAFT_CELL };');
  return f(get, T, solid, WATER_Y, hash3, 'ABCD', () => 3);
}
// A lake: water below y 9 for x < 50, land (stone up to y 12) from x 50
const lake = (x, y, z) => x < 50 ? (y < WATER_Y ? T.WATER : T.AIR) : (y < 12 ? T.STONE : T.AIR);

test('the block keeps its marks, and rafts and crates are objects: no block is ever written', () => {
  assert.ok(game.includes(START) && game.includes(END));
  assert.doesNotMatch(block, /setBlock\(|shareBlock\(|setCell\(|placeCell\(/, 'never a world block');
  assert.doesNotMatch(block, /Math\.random\(\)[^;]*crate|Date\.now\(\)/, 'crates come from the seed and the day');
});

test('open water: water at the surface and room above; land or a built block stops the raft', () => {
  const R = rules(lake);
  assert.equal(R.raftOpenCell(10, 10), true);
  assert.equal(R.raftOpenCell(60, 10), false, 'land');
  assert.equal(R.raftWater(10.5, 10.5), true);
  assert.equal(R.raftWater(49.5, 10.5), false, 'too close to the shore for the whole raft');
  const at = { x: 47, z: 10, yaw: 0 };
  R.raftMove(at, 5, 0, 1);
  assert.equal(at.x, 47, 'the shore stops it');
  R.raftMove(at, 0, 5, 1);
  assert.equal(at.z, 15, 'along the shore it moves');
  const built = (x, y, z) => x === 20 && y === WATER_Y ? T.STONE : lake(x, y, z);
  assert.equal(rules(built).raftOpenCell(20, 10), false, 'a block built on the water');
});

test('one raft at a time; building needs 8 Wood', () => {
  const R = rules(lake);
  assert.equal(R.raftCanBuild({ has: false }, 8), '');
  assert.equal(R.raftCanBuild({ has: false }, 7), 'wood');
  assert.equal(R.raftCanBuild({ has: true }, 50), 'have', 'greyed out with a raft owned');
  assert.match(block, /woodTake\(RAFT_WOOD\); raft\.has = true;/);
  assert.match(block, /logEvent\('raft_built', 'wood'\)/);
});

test('saved with the game, tagged with its world; a broken save is safe', () => {
  const R = rules(lake);
  R.raftLoad({ has: true, look: 'red', looks: ['red', 'gold'], at: { x: 3, z: 4, yaw: 1, w: 'ABCD' }, on: true, crates: { day: '2026-12-10', got: ['1:2'] } });
  assert.deepEqual(R.raftSave(), { has: true, look: 'red', looks: ['red'], at: { x: 3, z: 4, yaw: 1, w: 'ABCD' }, on: true, crates: { day: '2026-12-10', got: ['1:2'] } });
  R.raftLoad(null);
  assert.equal(R.raft.has, false); assert.equal(R.on, false);
  R.raftLoad({ has: false, at: { x: 1, z: 1 } });
  assert.equal(R.raft.at, null, 'no raft, nothing on the water');
  assert.match(game, /rft: raftSave\(\)/); assert.match(game, /raftLoad\(saved\.rft\);/);
  assert.match(block, /raft\.at\.w !== raftWorld\(\)\) \{ raft\.at = null; raftOn = false; \}/, 'another world: back in the bag');
});

test('floating crates: one a day per big stretch of water, from the seed and the day only, the same on every device', () => {
  const sea = () => true, land = () => false;
  const R = rules(lake);
  const a = R.raftCrateAt(42, '2026-12-10', 3, 4, sea), b = R.raftCrateAt(42, '2026-12-10', 3, 4, sea);
  assert.deepEqual(a, b, 'worked out again: the same');
  assert.ok(a.x >= 3 * R.RAFT_CELL && a.x < 4 * R.RAFT_CELL && a.z >= 4 * R.RAFT_CELL && a.z < 5 * R.RAFT_CELL, 'inside its stretch');
  assert.ok(['gems', 'wood', 'block'].includes(a.kind));
  assert.equal(R.raftCrateAt(42, '2026-12-10', 3, 4, land), null, 'no water, no crate');
  const days = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(R.raftCrateAt(42, '2026-12-' + String(10 + i).padStart(2, '0'), 3, 4, sea))));
  assert.ok(days.size > 6, 'a new place each day');
  // a small pond (smaller than 40 x 40) never gets one
  const pond = (x, z) => Math.hypot(x - 340, z - 430) < 15;
  for (let d = 1; d <= 28; d++) assert.equal(R.raftCrateAt(42, '2026-12-' + String(d).padStart(2, '0'), 3, 4, pond), null);
  assert.deepEqual(R.raftCrateGift({ kind: 'gems' }), ['gem', 10]);
  assert.deepEqual(R.raftCrateGift({ kind: 'wood' }), ['wood_floor', 4]);
  assert.deepEqual(R.raftCrateGift({ kind: 'block', block: 'sandstone' }), ['sandstone', 6]);
  assert.match(block, /grantOnce\('raft_crate:' \+ badgeState\.hero \+ ':' \+ raft\.crates\.day \+ ':' \+ c\.key, n, 'raft_crate'\)/, 'gems once, through the ledger');
  assert.match(block, /logEvent\('raft_crate', c\.kind\)/);
  assert.match(block, /raftCrateAt\(seed, day, cx, cz, isWaterAt\)/, 'the land-maker\'s water');
  assert.match(block, /torontoDay\(trustedNow\(\)\)/);
});

test('shared worlds: the raft is one presence field (place, turn, look), sent with the moving fields; no new message', () => {
  const R = rules(lake);
  R.raftLoad({ has: true, look: 'blue', at: { x: 3.14159, z: 4.5, yaw: 1.234, w: 'ABCD' } });
  assert.deepEqual(R.raftMeta(), [3.1, 4.5, 1.23, 2]);
  assert.ok(R.raftMetaOk([1, 2, 0, 0])); assert.ok(!R.raftMetaOk([1, 2, 0, 9])); assert.ok(!R.raftMetaOk('x'));
  R.raftLoad({ has: true });
  assert.equal(R.raftMeta(), undefined, 'in the bag: nothing sent');
  assert.match(game, /fb: catBootsMeta\(\), rf: raftMeta\(\) \};/);
  assert.match(game, /const POS_KEYS = \['x', 'y', 'z', 'yaw', 'f', 'air', 'ct', 'mv', 'mk', 'rf'\];/);
  assert.doesNotMatch(block, /sendSync\(|channel\.send\(/, 'no new message type');
  const ev = read('docs/EVENTS.md');
  assert.match(ev, /\| `rf` \| Only while this hero's raft is out on the water/);
});

test('the Boat maker: the fifth stall of every courtyard, a raft for 100 gems and three looks for 40, through the ledger and the limits', () => {
  assert.match(game, /if \(i === 4\) return 'boatmaker';/);
  assert.match(game, /boatmaker: 'Boat maker' \}/);
  assert.match(game, /'trade', 'boatmaker', 'sky', 'workshop'\]\);/, 'counted by the parent\'s gem limits');
  assert.match(game, /if \(job === 'boatmaker'\) return boatBuy\(boatGoods\(\)\.find\(g => g\.id === id\)\);/, 'Ask a grown-up: a yes buys it');
  assert.match(block, /gemChange\(-g\.price, 'boatmaker:' \+ g\.id\)/);
  assert.match(block, /logEvent\('raft_bought', 'gems'\)/);
  assert.match(block, /logEvent\('raft_look_bought', k\)/);
  assert.match(game, /const missionOn = job => !!VENDOR_BUILT\[job\] && MISSION_JOBS\.includes\(job\);/, 'no missions');
  const R = rules(lake);
  assert.deepEqual(Object.values(R.RAFT_LOOKS).map(l => l.name), ['Painted red', 'Sky blue', 'Leafy green']);
  assert.match(game, /\['raft_price', 'boatmaker', 100, 1, 100000\], \['raft_look_price', 'boatmaker', 40, 1, 100000\]/);
  assert.match(game, /const boatSpot = spots\.filter\(o => o\.kind !== 'well'\)\[4\];/, 'castle staff leave her stall alone');
});

test('the records, the guide, the help centre and the release notes', () => {
  const ev = read('docs/EVENTS.md');
  for (const k of ['raft_built', 'raft_bought', 'raft_look_bought', 'raft_crate']) assert.match(ev, new RegExp('\\| `' + k + '` \\|'), k);
  const guide = read('www/how-to-play.html');
  assert.match(guide, /<h2 id="rafts">/);
  assert.match(guide, /Build a raft from 8 Wood in your bag, or buy one from the Boat maker in any castle for 100 gems\. Tap the water to launch it, paddle with the stick, and look for a floating crate on every big lake each day\./);
  assert.match(guide, /Places to go: sky, rafts/);
  assert.match(guide, /five vendors: the Tailor, the Dyer, the Blacksmith, the Alchemist and Wenna the Boat maker/, 'the stall list');
  const help = JSON.parse(read('www/data/help.json'));
  assert.ok(help.articles.some(a => a.id === 'rafts' && a.title === 'How do I get a raft?'));
  assert.match(game, /'Rafts! Build one from wood or get one from the Boat maker, then paddle out and find the floating crates\.'/);
});
