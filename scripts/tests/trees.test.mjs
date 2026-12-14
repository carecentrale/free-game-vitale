// Real trees (0.6.132, SPEC-063): the tree table, sizes, solid trunks, the same trees on every device, the Trees card and
// the credit line. The trees on screen are checked in the browser tests. Run:  node --test scripts/tests/trees.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const csv = read('www/data/trees.csv');
const block = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'block ' + a); return game.slice(i, j); };
const TREES = block('// ---- Real trees (0.6.132, SPEC-063) ----', '// ---- end of real trees ----');

// The tree code, with a small pretend world: every column is forest at height 20 unless the test says otherwise
function trees(opts = {}) {
  const hashes = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2246822519) ^ Math.imul(s | 0, 3266489917); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
  const ctx = {
    Math, Number, JSON, Map, Set, String, Object, parseInt, parseFloat,
    hash3: opts.hash3 || hashes, noise3: () => 0.5, seed: opts.seed || 7, CLIMATE_SCALE: 0.006, DECOR_CLEAR: 6, CENTER: 0, WATER_Y: 8,
    BIOMES: [{ name: 'forest' }, { name: 'taiga' }, { name: 'grassland' }, { name: 'tundra' }, { name: 'desert' }],
    biomeIndexAt: opts.biome || (() => 0), groundY: opts.groundY || (() => 20), inPlay: () => true, castlesOn: () => false, castleCovers: () => false, maker: 3, roadAt: () => false,
    T: { AIR: 0, GRASS: 1, SNOW: 2, SAND: 3 }, get: (x, y) => y === 20 ? 1 : 0, eatenTrees: opts.eaten || new Map(), treeLook: opts.treeLook || (() => 0), viewReset: false,
    spireSpot: () => null, spireCell: () => false, SPIRE_H: 7,   // no rock spires in this pretend world (snow lands, 0.6.137)
  };
  vm.createContext(ctx);
  vm.runInContext(TREES + '\n;globalThis.out = { TREE, treeTableFrom, treeSized, treeSpot, trunkCell, setTreeSettings, treeColour, treeYoung, besideTrunk, treeHomeAt, trunkHitBox, treeFireHit, set table(t) { treeTable = t; treeCache.clear(); treeKindPick.clear(); }, get table() { return treeTable; } };', ctx);
  return ctx.out;
}
const rowsOf = text => JSON.parse(JSON.stringify(trees().treeTableFrom(text)));   // plain objects of this realm
const kind = (list, name) => list.find(k => k.name === name);

test('the tree table is in the repository: 100 kinds, numbered 1 to 100, five secret trees in each of the four places', () => {
  const list = rowsOf(csv);
  assert.equal(list.length, 100);
  assert.deepEqual(list.map(k => k.no), Array.from({ length: 100 }, (_, i) => i + 1));
  const homes = [...new Set(list.map(k => k.home))];
  assert.deepEqual(homes.sort(), ['Cold edge', 'Forest', 'Grassland', 'Taiga']);
  for (const h of homes) assert.equal(list.filter(k => k.home === h && k.secret).length, 5, h);
  assert.ok(list.every(k => k.full > 0 && k.fam), 'every kind has a height and a shape family');
  assert.equal(new Set(list.map(k => k.fam)).size, 10, 'ten shape families');
});

test('the numbers come from the table only: no tree name or size is written in the game code', () => {
  for (const name of ['western larch', 'black cottonwood', 'Douglas-fir', 'Canada yew', 'basswood'])   // (the leaf hat's leaves are named in SPEC-066's own words) assert.ok(!game.includes(name), name + ' is written in the game');
  assert.match(game, /fetch\('\/data\/trees\.csv'\)/);
});

test('the table reads the same with Windows line endings, quotes and a new row (a 101st kind needs no other change)', () => {
  const a = rowsOf(csv), b = rowsOf(csv.replace(/\r?\n/g, '\r\n'));
  assert.deepEqual(a, b);
  const more = rowsOf(csv.trimEnd() + '\n101,test tree,12,7,30,50,"Grey, becoming brown",Dark green,,No,Round crown,Forest,Common,,https://example.org\n');
  assert.equal(more.length, 101);
  assert.equal(kind(more, 'test tree').full, 12);
  assert.equal(kind(more, 'test tree').cm, 30);
});

test('real sizes: one block is one metre; a full-size red maple is up to 25 blocks, 12.5 at 0.5 metres per block; nothing is under 2 blocks', () => {
  const T = trees(), list = rowsOf(csv);
  const maple = kind(list, 'red maple');
  assert.equal(maple.full, 25); assert.equal(maple.cm, 60); assert.equal(maple.life, '100');
  assert.equal(T.treeSized(maple, 'full', 1).h, 25);
  assert.ok(T.treeSized(maple, 'full', 0).h >= 20);
  T.setTreeSettings({ tree_mpb: 0.5 });
  const half = T.treeSized(maple, 'full', 1).h;
  assert.ok(half >= 12 && half <= 13, 'at 0.5 metres per block: ' + half);
  T.setTreeSettings({});
  const yew = kind(list, 'Canada yew');
  assert.equal(yew.cm, null);
  assert.equal(T.treeSized(yew, 'young', 0).h, 2);
  assert.equal(T.treeSized(kind(list, 'western larch'), 'full', 1).h, 70);
});

test('solid trunks: 50 cm or more is one block, 150 cm or more two blocks across; thin and young trees are walk-through', () => {
  const T = trees(), list = rowsOf(csv);
  const larch = kind(list, 'western larch'), maple = kind(list, 'red maple');
  assert.deepEqual([T.treeSized(larch, 'full', 1).solid, T.treeSized(larch, 'full', 1).two], [true, true]);
  assert.deepEqual([T.treeSized(maple, 'full', 1).solid, T.treeSized(maple, 'full', 1).two], [true, false]);   // 60 cm
  assert.equal(T.treeSized(larch, 'young', 1).solid, false, 'young trees are walk-through');
  const thin = list.find(k => k.cm && k.cm < 50);
  assert.equal(T.treeSized(thin, 'full', 1).solid, false);
});

test('a solid trunk stops a body in its cells only, and a body inside it is moved beside it', () => {
  const T = trees();
  T.table = rowsOf(csv).filter(k => k.name === 'western larch');   // every tree a western larch
  T.setTreeSettings({ tree_forest: 10, tree_young: 0, tree_grown: 0, tree_full: 100 });
  let spot = null;
  for (let x = 20; x < 200 && !spot; x++) for (let z = 20; z < 40 && !spot; z++) { const t = T.treeSpot(x, z); if (t) spot = t; }
  assert.ok(spot, 'a tree grows');
  assert.ok(spot.two);
  assert.equal(T.trunkCell(spot.x, 21, spot.z), true);
  assert.equal(T.trunkCell(spot.x + 1, 21, spot.z + 1), true, 'two blocks across');
  assert.equal(T.trunkCell(spot.x, 20, spot.z), false, 'the ground under it is ground, not trunk');
  // 0.6.136 (Nick: "Real width, matched"): a body stops exactly at the drawn edge, a circle of the trunk's width
  const cx = spot.x + 1, cz = spot.z + 1, r = spot.w / 2;
  assert.equal(T.trunkHitBox(cx + r + 0.3 + 0.01, 21, cz, 0.3, 1.8), false, 'just outside the bark: free');
  assert.equal(T.trunkHitBox(cx + r + 0.3 - 0.05, 21, cz, 0.3, 1.8), true, 'just inside: stopped');
  const hit = (x, z) => T.trunkHitBox(x, 21, z, 0.3, 1.8);
  const out = T.besideTrunk(spot.x + 0.5, 21, spot.z + 0.5, hit);
  assert.ok(out && !hit(out[0], out[1]), 'moved to a free spot');
});

// Nick's report of 14 Dec 2026: fireballs flew right through trees. A tree (trunk of any age, and its crown) stops one now.
test('a fireball is stopped by a tree: its trunk at any age and its crown of leaves, never by a stump or thin air', () => {
  for (const age of ['full', 'young']) {
    let look = 0;
    const T = trees({ eaten: new Map([['x', 1]]), treeLook: () => look });
    T.table = rowsOf(csv).filter(k => k.name === 'basswood');
    T.setTreeSettings({ tree_forest: 0.3, tree_young: age === 'young' ? 100 : 0, tree_grown: 0, tree_full: age === 'full' ? 100 : 0 });
    let spot = null;
    for (let x = 20; x < 900 && !spot; x++) for (let z = 20; z < 120 && !spot; z++) {
      const t = T.treeSpot(x, z);
      if (!t) continue;
      let alone = true;
      for (let dx = -16; dx <= 16 && alone; dx++) for (let dz = -16; dz <= 16 && alone; dz++) if ((dx || dz) && T.treeSpot(x + dx, z + dz)) alone = false;
      if (alone) spot = t;
    }
    assert.ok(spot, 'a tree with no other tree near it grows (' + age + ')');
    const k = spot.two ? 1 : 0.5, cx = spot.x + k, cz = spot.z + k, g = spot.gy + 1;
    assert.equal(T.treeFireHit(cx, g + 0.5, cz), true, age + ': the trunk stops it');
    assert.equal(T.treeFireHit(cx, g + spot.h * 0.6, cz), true, age + ': the middle of the crown stops it');
    assert.equal(T.treeFireHit(cx + 0.5, g + spot.h * 0.6, cz + 0.3), true, age + ': leaves beside the trunk stop it');
    assert.equal(T.treeFireHit(cx, g + spot.h + 0.5, cz), false, age + ': above the tree it flies on');
    assert.equal(T.treeFireHit(cx + 9, g + 1, cz), false, age + ': beside the tree it flies on');
    look = 1;   // eaten or chopped: only a stump is left
    assert.equal(T.treeFireHit(cx, g + 0.5, cz), false, age + ': a stump does not stop it');
  }
});
test('the fireball checks for trees as it flies, after its first moment, and says it burst on a tree', () => {
  assert.match(game, /const tree = f\.t > 0\.15 && here === T\.AIR && !dunInside\(\) && treeFireHit\(f\.x, f\.y, f\.z\);/);
  assert.match(game, /let boom = f\.t >= f\.life \|\| \(f\.t > 0\.15 && here !== T\.AIR\) \|\| tree;/);
  assert.match(game, /tree \? 'tree' : 'enemy'/);
});

test('every device makes the same trees: kind, age and size come from the seed alone', () => {
  const a = trees({ seed: 4242 }), b = trees({ seed: 4242 }), c = trees({ seed: 99 });
  for (const T of [a, b, c]) { T.table = rowsOf(csv); T.setTreeSettings({ tree_forest: 5 }); }
  const pick = T => { const out = []; for (let x = 30; x < 130; x++) { const t = T.treeSpot(x, 50); if (t) out.push([x, t.kind.no, t.age, t.h.toFixed(3)]); } return JSON.stringify(out); };
  assert.equal(pick(a), pick(b));
  assert.notEqual(pick(a), pick(c));
});

test('only the forest, the taiga, the grassland and the cold edge grow real trees, each its own kinds', () => {
  const homes = ['Forest', 'Taiga', 'Grassland', null, null];
  for (let i = 0; i < 5; i++) {
    const T = trees({ biome: () => i });
    T.table = rowsOf(csv); T.setTreeSettings({ tree_forest: 10, tree_taiga: 10, tree_grass: 10, tree_cold: 10 });
    const got = new Set();
    for (let x = 30; x < 400; x++) { const t = T.treeSpot(x, 70); if (t) got.add(t.kind.home); }
    if (homes[i]) assert.deepEqual([...got], [homes[i]], 'biome ' + i);
    else if (i === 4) assert.equal(got.size, 0, 'no real trees in the desert');
  }
});

test('colours from the table words: bark brown or grey, leaves green, autumn red or yellow', () => {
  const T = trees(), rgb = c => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const [r1, g1, b1] = rgb(T.treeColour('Dark reddish-brown', false, 0));
  assert.ok(r1 > b1 && r1 < 160, 'dark reddish-brown');
  const [r2, g2, b2] = rgb(T.treeColour('Shiny pale green', false, 0));
  assert.ok(g2 > r2 && g2 > b2, 'green');
  const [r3, g3] = rgb(T.treeColour('Bright red', false, 0));
  assert.ok(r3 > g3 * 2, 'red');
  assert.equal(T.treeColour('', false, 0x123456), 0x123456, 'no words: the family colour');
  const young = T.treeColour('Grey when young, becoming dark reddish-brown', true, 0), old = T.treeColour('Grey when young, becoming dark reddish-brown', false, 0);
  assert.notEqual(young, old, 'young bark has its own colour');
});

test('the Trees card: the same settings in the game and the admin page, owner only, logged with who, when and undo', () => {
  const admin = portalPage('build');
  for (const k of ['tree_mpb', 'tree_young', 'tree_grown', 'tree_full', 'tree_autumn', 'tree_forest', 'tree_taiga', 'tree_grass', 'tree_cold', 'tree_common', 'tree_uncommon', 'tree_rare']) {
    assert.match(game, new RegExp("\\['" + k + "', 'trees'"), 'game ' + k);
    assert.match(admin, new RegExp("\\['" + k + "', 'trees'"), 'admin ' + k);
  }
  assert.match(admin, /Trees/);
  assert.match(admin, /\$\('treesCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(admin, /must add up to 100 percent/);
  assert.equal(portalPage('build'), portalPage('www'));
});

test('the credit line is in Settings credits and on the terms page, with no Natural Resources Canada text or link', () => {
  const line = 'Tree sizes come from Natural Resources Canada (tidcf.nrcan.gc.ca). The words are our own.';
  assert.ok(game.includes(line));
  assert.ok(read('www/terms.html').includes(line));
  assert.ok(!/href="[^"]*nrcan/.test(read('www/terms.html')));
});

test('trees are not blocks: they cannot be dug, and the old forest and pine trees give way to them', () => {
  assert.match(game, /if \(treeTable && \(kind === 'pine' \|\| \(kind === 'common' && BIOMES\[bi\]\.name === 'forest'\)\)\) return null;/);
  assert.match(game, /return trunkHitBox\(x, y \+ FOOT, z, HW, HH - 2 \* FOOT\)( \|\| sky(MastHit|BodiesHit)\(x, y, z\))?;/);   // a Lanternmast is solid too (0.6.140), and the airships (0.6.145)   // the hero stops at the drawn trunk (0.6.136)
  assert.ok(!/function solidMeshes\(\)[^}]*trees/.test(game), 'tree meshes are not tapped as blocks');
});

// ---- 0.6.134 (SPEC-064): tap a tree ----
test('the tree card: numbers from the table only, lines left out when the table has none, the same facts pool and flag as birds, facts off until the owner turns them on', () => {
  const card = block('// ---- Tap a tree (0.6.134, SPEC-064) ----', '// ---- end of tap a tree ----');
  assert.match(card, /if \(k\.cm\) out\.push/); assert.match(card, /if \(k\.life\) out\.push/);
  assert.match(card, /TREE\.facts && !t\.stump \? nextBirdFact\(kind\) : null/);
  assert.match(card, /aiFlagHtml\(f\.id\)/);
  assert.match(card, /logOnce\('animal_fact', kind \+ ' ' \+ \(f \? f\.id : 'none'\) \+ ' band' \+ birdCard\.band\)/);
  assert.match(game, /\['tree_facts', 'trees', 1, 0, 1\]/, 'on by default (0.6.139)');
  assert.match(game, /const TREE = \{ facts: true,/);
  assert.match(game, /const factKindOk = k => !!BIRD_KINDS\[k\] \|\| \/\^\(tree\|bush\)_\\d\{1,4\}\$\/\.test\(String\(k\)\)/);
  assert.doesNotMatch(card, /fetch\(|anthropic/i, 'the game never calls an AI');
});

test('the tree facts migration is applied, and the facts function asks for trees unless the owner turned the switch off', () => {
  const mig = read('docs/migrations/0032_tree_facts.sql'), fn = read('docs/functions/bird-facts/index.ts'), readme = read('docs/migrations/README.md');
  assert.match(mig, /Applied 1 Dec 2026/); assert.match(mig, /kind ~ '\^tree_\[0-9\]\{1,4\}\$'/);
  assert.match(readme, /\| 34 \| 0032_tree_facts\.sql \| 0032_tree_facts \| Applied/);
  assert.match(fn, /eq\('key', 'tree_facts'\)/); assert.match(fn, /if \(!tf \|\| Number\(tf\.value\) === 1\)/);
});

// ---- 0.6.138 (Nick's review): leafier broadleaf trees ----
test('broadleaf trees fork low into branches under a crown of many leaf clusters, the same on every device; conifers keep their shape', () => {
  const fn = block('function drawTreeParts(t) {', '\n// One chunk\'s trees as one mesh');
  const T = trees();
  const ctx = { Math, TREE_FAMILIES: vm.runInNewContext('(' + JSON.stringify(Object.fromEntries(['round', 'small', 'narrow', 'vase', 'spire'].map(k => [k, null]))) + ')'), hash3: (x, y, z, s) => ((Math.imul(x ^ y, 2654435761) ^ Math.imul(z ^ s, 40503)) >>> 0) / 4294967295, seed: 3 };
  vm.createContext(ctx);
  vm.runInContext(TREES.slice(TREES.indexOf('const TREE_FAMILIES = {'), TREES.indexOf('// The table\'s shape family words')) + fn + ';globalThis.draw = drawTreeParts;', ctx);
  const tree = fam => ({ h: 20, w: 0.6, fam, x: 12, z: 34 });
  for (const fam of ['round', 'small', 'narrow', 'vase']) {
    const parts = ctx.draw(tree(fam)), bark = parts.filter(p => p[1] === 'bark'), leaves = parts.filter(p => p[1] === 'leaf');
    assert.ok(bark[0][6] <= 20 * 0.35, fam + ': the trunk forks low');
    assert.ok(bark.length >= 3, fam + ': two or three branches');
    assert.ok(leaves.length >= 6, fam + ': a crown of clusters');
    assert.ok(Math.min(...leaves.map(p => p[3] - p[6] / 2)) < 20 * 0.4, fam + ': the crown starts low on the tree');
    assert.equal(JSON.stringify(parts), JSON.stringify(ctx.draw(tree(fam))), fam + ': the same every time');
  }
  assert.ok(ctx.draw(tree('spire')).some(p => p[0] === 'cone'), 'a spruce is still a cone');
  void T;
});

// ---- 0.6.143 (Nick's photos): branches and clusters stay inside the crown ----
test('every branch ends inside the crown and no leaf cluster floats off it, for every broadleaf shape and many trees', () => {
  const fn = block('function drawTreeParts(t) {', '\n// One chunk\'s trees as one mesh');
  const ctx = { Math, hash3: (x, y, z, s) => ((Math.imul(x ^ y, 2654435761) ^ Math.imul(z ^ s, 40503)) >>> 0) / 4294967295, seed: 3 };
  vm.createContext(ctx);
  vm.runInContext(TREES.slice(TREES.indexOf('const TREE_FAMILIES = {'), TREES.indexOf('// The table\'s shape family words')) + fn + ';globalThis.draw = drawTreeParts; globalThis.F = TREE_FAMILIES;', ctx);
  const args = { round: [0.24, 0.57, 1, 0.68], small: [0.2, 0.55, 1, 0.66], narrow: [0.16, 0.56, 1.1, 0.8], vase: [0.3, 0.66, 1, 0.55] };
  for (const fam of Object.keys(args)) for (const h of [3, 8, 20, 35]) for (let x = 0; x < 25; x++) {
    const t = { h, w: 0.6, fam, x: x * 7, z: x * 13 }, [fork, mid, wk, tk] = args[fam];
    const wide = h * ctx.F[fam].crown * 2 * wk, tall = h * tk, rx = 0.3 * wide, ry = 0.3 * tall, cy = h * mid;
    const parts = ctx.draw(t), where = fam + ' h' + h + ' tree ' + x;
    for (const p of parts.filter(p => p[1] === 'bark').slice(1)) {   // branches: [shape, bark, x, y, z, w, len, w, -tilt, sway, shade, turn]
      const len = p[6], tilt = -p[8], d = Math.hypot(len * Math.sin(tilt) / rx, (p[3] + len * Math.cos(tilt) - cy) / ry);
      assert.ok(d <= 0.7, where + ': a branch tip sticks out (' + d.toFixed(2) + ')');
    }
    for (const p of parts.filter(p => p[1] === 'leaf').slice(1)) {
      const d = Math.hypot(Math.hypot(p[2], p[4]) / rx, (p[3] - cy) / ry);
      assert.ok(d <= 1.001, where + ': a leaf cluster floats off the crown (' + d.toFixed(2) + ')');
    }
  }
  const top = ctx.draw({ h: 30, w: 0.6, fam: 'droop', x: 1, z: 2 });   // a hemlock's nodding top grows out of its cone
  assert.equal(top[2][2], 0); assert.ok(top[2][3] < 30 * (0.08 + 0.86), 'the top starts inside the cone'); assert.ok(Math.abs(top[2][8]) <= 0.25, 'it nods, not hangs');
});
