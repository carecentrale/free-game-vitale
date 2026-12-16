// Castles with much more detail (SPEC-020) and roads that join every castle (SPEC-023), land-maker 3 (0.6.81).
// The world code is copied out of the game file, as in terrain.test.mjs and caves-castles.test.mjs. Walking through the
// new castles (gate, towers, wall top, treasure room) is checked by caves-castles.test.mjs, which now builds new castles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ CENTER, H, T, CS, WATER_Y, PMIN, PMAX, initWorld, get, groundY, makeChunk, castleInCell, towerNearStart, castlesIn,
  castleNetwork, roadPlan, encodeWorld, BRIDGE_HALF, applyWorld, structFor, toFrame, cellToWorld, chunks, edited, setBlock, roadAt, ckey,
  eatTreeInWorld, treeLook, dayNum, decorAt, eatenTrees, gen: () => gen, oldCastles: () => oldCastles,
  gateOut, tunnelAt, inTunnel, ROAD_SET_DEF, ROAD_SET_ROWS, roadSetClean, ROAD_MAKER, maker: () => maker, roadSet: () => roadSet,
  setRoadNext: v => { roadSetNext = roadSetClean(v); }, tooNew: () => worldTooNew })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Int8Array, Int32Array, Float32Array, Float64Array, Map, Set, JSON, Number, String, Array, performance,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
const T = W.T;
const id = c => c.sx + ',' + c.sz;
const allCastles = () => W.castleNetwork().nodes;

// ---- SPEC-020: castles ----
test('SPEC-020: every world has all three pure styles and castles that mix them; each castle has its colours and tower shapes', () => {
  for (const seed of [4242, 77, 9001]) {
    W.initWorld(seed, 2, 300, undefined, 1);
    const list = allCastles();
    const pure = [0, 0, 0];
    let mixed = 0;
    for (const c of list) {
      assert.equal(c.style, 'new');
      const s = c.mix.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(s - 1) < 1e-9, 'the style mix adds up to one');
      if (c.mix.includes(1)) pure[c.mix.indexOf(1)]++; else mixed++;
      assert.ok([T.CSTONE, T.PALE, T.SANDST].includes(c.wallM), 'grey, cream or sandstone walls');
      assert.ok([T.ROOF, T.ROOFB, T.SLATE].includes(c.roof), 'red, blue or slate roofs');
      for (const tw of c.towers) assert.ok(['round', 'square', 'oct'].includes(tw.shape));
    }
    assert.ok(pure.every(n => n > 0), `seed ${seed}: fortress, fairy-tale and palace each found pure: ${pure}`);
    assert.ok(mixed > 0, `seed ${seed}: castles that mix styles`);
    // the styles look clearly different: fairy-tale castles have tall spires, fortresses low cones, palaces gables
    const main = k => list.filter(c => c.mix[k] === 1);
    const spire = cs => cs.flatMap(c => c.towers).filter(t => t.st === 1).length / Math.max(1, cs.flatMap(c => c.towers).length);
    if (main(1).some(c => c.towers.length)) assert.ok(spire(main(1)) > 0.9, 'fairy-tale towers have spires');
    if (main(0).some(c => c.towers.length)) assert.ok(spire(main(0)) === 0, 'fortress towers have low cones');
    assert.ok(main(2).every(c => c.keep.gable), 'a palace has gables');
  }
});

test('SPEC-020: two neighbouring castles of the same size differ in at least two of style mix, wall colour, roof colour and tower shape', () => {
  let pairs = 0, ok = 0;
  for (const seed of [4242, 77, 9001]) {
    W.initWorld(seed, 2, 400, undefined, 1);
    const net = W.castleNetwork();
    for (const e of net.edges) {
      const [p, q] = [e.from, e.to];
      if (p.kind !== q.kind) continue;
      pairs++;
      const shape = c => c.towers.map(t => t.shape).sort().join() || 'none';
      const diff = [p.mix.join() !== q.mix.join(), p.wallM !== q.wallM, p.roof !== q.roof, shape(p) !== shape(q)].filter(Boolean).length;
      if (diff >= 2) ok++;
    }
  }
  assert.ok(pairs >= 10, 'neighbouring pairs checked: ' + pairs);
  assert.ok(ok / pairs >= 0.85, `most neighbours differ in two or more ways: ${ok} of ${pairs}`);
});

// Every block of a castle's own structure, by kind
function census(c) {
  const sb = W.structFor(c), n = {};
  for (let a = 0; a < c.A; a++) for (let b = 0; b < c.B; b++) for (let ry = -1; ry <= c.height; ry++) {
    const t = sb(c, a, b, ry);
    if (t !== undefined) n[t] = (n[t] || 0) + 1;
  }
  return n;
}
test('SPEC-020: every castle has framed windows on each floor, pointed roofs, a gatehouse with a portcullis, two turrets or more, and a spire', () => {
  const kinds = {};
  for (const [seed, gap] of [[5, 600], [4242, 300], [4242, 800], [77, 800], [9001, 1000]]) {
    W.initWorld(seed, 2, gap, undefined, 1);
    for (const c of allCastles()) if (!kinds[c.kind]) kinds[c.kind] = c;
    if (kinds.great && kinds.castle && kinds.tower) break;
  }
  assert.deepEqual(Object.keys(kinds).sort(), ['castle', 'great', 'tower']);
  for (const c of Object.values(kinds)) {
    const n = census(c), sb = W.structFor(c), K = c.keep;
    assert.ok(n[T.WINDOW] > 10 && n[T.DARK] > 10 && n[c.trim] > 10, c.kind + ': windows, a dark base course and light frames');
    // a window on every floor of the keep
    for (const L of [0, ...K.floors]) {
      let w = 0;
      for (let a = K.a0; a < K.a1; a++) if (sb(c, a, K.b0, L + 2) === T.WINDOW) w++;
      assert.ok(w > 0, `${c.kind}: a window on the keep's floor at ${L}`);
    }
    // the keep's roof is pointed: it gets narrower going up, and nothing is flat on top of the keep's walls
    const width = r => { let w = 0; for (let a = K.a0; a < K.a1; a++) { const t = sb(c, a, Math.floor((K.b0 + K.b1) / 2), K.h + r); if (t === c.roof || t === T.WINDOW || t === c.wallM) w++; } return w; };
    assert.ok(width(0) > width(Math.max(1, K.rh - 1)) || K.gable, c.kind + ': the keep roof narrows');
    for (const tw of c.towers) assert.equal(sb(c, Math.floor(tw.a), Math.floor(tw.b), tw.h + 1), c.roof, c.kind + ': a pointed tower roof');
    assert.ok(n[T.IRON] > 0, c.kind + ': a portcullis');
    assert.ok(c.turrets.length >= 2, c.kind + ': turrets');
    if (c.kind !== 'tower') assert.equal(c.gateTowers.length, 2, 'a gatehouse with two towers');
    assert.ok(c.floorY + c.height <= 93, 'never above 92');
  }
});

test('SPEC-020: the new blocks are numbered after the old ones, and each one goes into the bag when dug', () => {
  for (const k of ['PALE', 'SANDST', 'DARK', 'SLATE', 'WINDOW', 'IRON', 'COBBLE', 'EARTH']) assert.ok(T[k] >= 12 && T[k] <= 19, k);
  const items = game.slice(game.indexOf('const BLOCK_ITEM'), game.indexOf('\n', game.indexOf('const BLOCK_ITEM')));
  for (const k of ['PALE', 'SANDST', 'DARK', 'SLATE', 'WINDOW', 'IRON', 'COBBLE', 'EARTH']) assert.ok(items.includes('[T.' + k + ']'), k + ' has a bag item');
  // every new block is drawn (a material) and merchants sell the six castle blocks
  const mats = game.slice(game.indexOf('const blockMats'), game.indexOf('// ---- Three.js scene'));
  for (const k of ['PALE', 'SANDST', 'DARK', 'SLATE', 'WINDOW', 'IRON', 'COBBLE', 'EARTH']) assert.ok(mats.includes('[T.' + k + ']'), k + ' is drawn');
  const buys = game.slice(game.indexOf('const BUYS'), game.indexOf('function merchantOffers'));
  for (const k of ['pale_stone', 'sandstone', 'dark_stone', 'slate_roof', 'window', 'iron_bars']) assert.ok(buys.includes("'" + k + "'"), 'merchants sell ' + k);
});

test('SPEC-020: an old world gets the new castles castle by castle; castles the child changed keep the old look, with no step at their edge', () => {
  // a world started with land-maker 2 (between 0.6.76 and 0.6.81): a change in one castle's chunk
  W.initWorld(77, 2, 500, undefined, 1);
  const list = allCastles().filter(c => c.kind !== 'tower');
  const [A, B] = list;
  const ax = A.sx + 2, az = A.sz + 2;   // inside castle A
  W.applyWorld({ v: 2, seed: 77, gen: 2, castleGap: 500, edits: [] });   // the castle as land-maker 2 made it
  // the record written by 0.6.80: it does not know about land-maker 3 yet
  const old = W.encodeWorld();
  delete old.maker; delete old.oldCastles; delete old.roaded;
  // build a block in castle A with land-maker 2, as a child would have before
  W.initWorld(77, 2, 500, undefined, 1);
  W.applyWorld(old);
  W.setBlock(ax, 40, az, T.STONE);
  const saved = W.encodeWorld();
  delete saved.maker; delete saved.oldCastles; delete saved.roaded;
  W.applyWorld(saved);   // first opened in this version
  assert.ok(W.oldCastles().has(id(A)), 'castle A keeps its old look');
  assert.ok(!W.oldCastles().has(id(B)), 'castle B gets the new look');
  const a2 = W.castlesIn(A.sx, A.sz, A.sx + 1, A.sz + 1).find(c => id(c) === id(A)), b2 = W.castlesIn(B.sx, B.sz, B.sx + 1, B.sz + 1).find(c => id(c) === id(B));
  assert.notEqual(a2.style, 'new'); assert.equal(b2.style, 'new');
  assert.equal(W.get(ax, 40, az), T.STONE, 'the child\'s block is still there');
  // the new castle keeps the old one's place, size, floor and slope: the land just outside its footprint is the same
  const rec = W.encodeWorld();
  assert.equal(rec.maker, 5);   // road maker 4 since SPEC-150, record 5 since the land kinds (0.6.358)
  assert.ok(rec.oldCastles.includes(id(A)));
  const ring = c => { const out = []; for (let x = c.fx0 - 2; x < c.fx1 + 2; x += 3) for (const z of [c.fz0 - 1, c.fz1]) { let y = W.H - 1; while (y > 0 && W.get(x, y, z) === T.AIR) y--; out.push(y); } return out; };
  const nowB = ring(b2);
  W.applyWorld({ ...rec, oldCastles: [...rec.oldCastles, id(B)] });   // the same world with B in its old look
  const oldB = ring(W.castlesIn(B.sx, B.sz, B.sx + 1, B.sz + 1).find(c => id(c) === id(B)));
  let same = 0; for (let i = 0; i < nowB.length; i++) if (nowB[i] === oldB[i] || Math.abs(nowB[i] - oldB[i]) <= 1) same++;
  assert.ok(same / nowB.length > 0.9, 'the land around a castle meets it the same way: ' + same + ' of ' + nowB.length);
  // reopening keeps the list: nothing changes again
  W.applyWorld(rec);
  assert.ok(W.oldCastles().has(id(A)) && !W.oldCastles().has(id(B)));
});

test('SPEC-020: a world from before 0.6.76 gets castles, except where the child changed the land, and still no caves', () => {
  W.applyWorld({ v: 2, seed: 4242, edits: [] });
  const planned = allCastles();
  assert.ok(planned.length > 5, 'castles in a world from before 0.6.76');
  const C = planned.find(c => c.kind === 'castle') || planned[0];
  // a world from before 0.6.76 with a change in that castle's land
  W.applyWorld({ v: 2, seed: 4242, edits: [] });
  W.setBlock(C.sx + 3, 30, C.sz + 3, T.DIRT);
  const rec = W.encodeWorld();
  W.applyWorld({ v: 2, seed: rec.seed, edits: rec.edits });   // as written by 0.6.80 (no castle record)
  const now = W.castlesIn(C.sx, C.sz, C.sx + 1, C.sz + 1).find(c => id(c) === id(C));
  assert.equal(now, undefined, 'no castle where the child had changed the land');
  assert.equal(W.get(C.sx + 3, 30, C.sz + 3), T.DIRT, 'the child\'s block is still there');
  assert.ok(allCastles().length === planned.length - 1, 'every other castle is built');
  assert.equal(W.gen(), 1, 'the land stays land-maker 1');
});

// ---- SPEC-023: roads ----
test('SPEC-023: on 3 seeds and 2 castle spacings, every castle has a road and no group of castles is cut off; 1 to 4 roads each', () => {
  let mains = 0, lanes = 0;
  for (const seed of [4242, 77, 9001]) for (const gap of [300, 600]) {
    W.initWorld(seed, 2, gap, undefined, 1);
    const net = W.castleNetwork(), n = net.nodes.length;
    assert.ok(n >= 5, `seed ${seed} gap ${gap}: ${n} castles`);
    const adj = new Map(net.nodes.map(c => [c, []]));
    for (const e of net.edges) { adj.get(e.from).push(e.to); adj.get(e.to).push(e.from); }
    for (const [c, l] of adj) assert.ok(l.length >= 1 && l.length <= 4, `seed ${seed} gap ${gap}: ${l.length} roads at ${id(c)}`);
    const seen = new Set([net.nodes[0]]), q = [net.nodes[0]];
    while (q.length) for (const o of adj.get(q.pop())) if (!seen.has(o)) { seen.add(o); q.push(o); }
    assert.equal(seen.size, n, `seed ${seed} gap ${gap}: every castle can be reached from every other by road`);
    // the tower house near the start is joined too, and from it at least 5 castles can be reached
    const st = W.towerNearStart();
    assert.ok(adj.get(net.nodes.find(c => id(c) === id(st))).length >= 1, 'the tower house near the start has a road');
    mains += net.edges.filter(e => e.main).length; lanes += net.edges.filter(e => !e.main).length;
  }
  assert.ok(mains > 0 && lanes > 0, `cobbled main roads (${mains}) and earth lanes (${lanes})`);
});

test('SPEC-023: roads curve with the land, climb gently, keep clear of castles and the start, and cross water on bridges', () => {
  W.initWorld(4242, 2, 400, undefined, 1);
  const net = W.castleNetwork();
  let bridges = 0, curvy = 0;
  for (const e of net.edges.slice(0, 12)) {
    const S = W.roadPlan(e);
    assert.ok(S.n > 20);
    for (let i = 1; i < S.n; i++) assert.ok(Math.abs(S.h[i] - S.h[i - 1]) <= 1, 'never more than 1 up or down between blocks');
    for (let i = 4; i < S.n; i += 4) assert.ok(Math.abs(S.h[i] - S.h[i - 4]) <= 2, 'never more than 1 up for 2 along');
    // never in a castle footprint, never in the start area
    for (let i = 0; i < S.n; i += 3) {
      assert.ok(Math.hypot(S.x[i] - W.CENTER, S.z[i] - W.CENTER) >= 30, 'not within 30 blocks of the start');
      for (const c of net.nodes) assert.ok(!(S.x[i] >= c.fx0 && S.x[i] < c.fx1 && S.z[i] >= c.fz0 && S.z[i] < c.fz1), 'not through a castle');
    }
    // curves: the road strays from the straight line between its ends
    const [ax, az, bx, bz] = [S.x[0], S.z[0], S.x[S.n - 1], S.z[S.n - 1]], L = Math.hypot(bx - ax, bz - az);
    let far = 0; for (let i = 0; i < S.n; i++) far = Math.max(far, Math.abs((S.x[i] - ax) * (bz - az) - (S.z[i] - az) * (bx - ax)) / L);
    if (far > 10) curvy++;
    // where the ground is water, the road is a bridge
    for (let i = 0; i < S.n; i++) if (W.groundY(Math.floor(S.x[i]), Math.floor(S.z[i])) < W.WATER_Y) { assert.ok(S.bridge[i]); bridges++; }
  }
  assert.ok(curvy >= 6, 'most roads are not straight lines: ' + curvy);
  // the road is laid in real blocks: cobblestone or packed earth on top, wood on bridges
  const e = net.edges.find(x => W.roadPlan(x).bridge.some(Boolean)) || net.edges[0], S = W.roadPlan(e);
  const i = Math.floor(S.n / 2), x = Math.floor(S.x[i]), z = Math.floor(S.z[i]);
  const t = W.get(x, S.h[i], z);
  assert.ok([T.COBBLE, T.EARTH, T.WOOD].includes(t), 'a road block in the middle of the road: ' + t);
  assert.ok(W.roadAt(x, z) > 0, 'the road is known there (no trees on it)');
  const bi = S.bridge.indexOf(true);
  if (bi >= 0) {
    assert.ok([T.WOOD, T.COBBLE].includes(W.get(Math.floor(S.x[bi]), S.h[bi], Math.floor(S.z[bi]))), 'a bridge deck');
    assert.notEqual(W.get(Math.floor(S.x[bi]), S.h[bi] + 1, Math.floor(S.z[bi])), T.WOOD, 'room to walk on the deck');
  }
});

test('SPEC-023: two devices make the same roads; roads come to old worlds once, and never replace what the child built', () => {
  W.initWorld(9001, 2, 500, undefined, 1);
  const sig = () => W.castleNetwork().edges.slice(0, 5).map(e => { const S = W.roadPlan(e); return e.key + ':' + S.n + ':' + S.h.slice(0, 50).join(); }).join('|');
  const a = sig();
  W.initWorld(9001, 2, 500, undefined, 1);
  assert.equal(sig(), a, 'the same roads every time');
  // an old world (no land-maker 3 record) in which the child built a wall of gem blocks across a road's way
  const e = W.castleNetwork().edges[0], S = W.roadPlan(e), i = Math.floor(S.n / 2);
  const x = Math.floor(S.x[i]), z = Math.floor(S.z[i]), y = S.h[i];
  W.applyWorld({ v: 2, seed: 9001, gen: 2, castleGap: 500, maker: 3, oldCastles: [], roaded: [], edits: [] });
  // make the chunk as land-maker 2 would have (no roads), as a changed chunk saved by 0.6.80
  W.applyWorld({ v: 2, seed: 9001, gen: 2, castleGap: 500, edits: [] });
  const k = W.ckey(Math.floor(x / 16), Math.floor(z / 16));
  for (let dy = 0; dy < 3; dy++) W.setBlock(x, y + dy, z, T.GEM);
  const rec = W.encodeWorld();
  const before = W.chunks.get(k).data.slice();
  // reopened in this version: the record from 0.6.80 has no roads
  W.applyWorld({ v: 2, seed: rec.seed, gen: 2, castleGap: 500, edits: rec.edits });
  for (let dy = 0; dy < 3; dy++) assert.equal(W.get(x, y + dy, z), T.GEM, 'the child\'s blocks are kept');
  const after = W.chunks.get(k).data;
  let changed = 0, bad = 0;
  for (let j = 0; j < after.length; j++) if (after[j] !== before[j]) {
    changed++;
    if (![T.AIR, T.WATER, T.GRASS, T.DIRT, T.SAND, T.SNOW].includes(before[j])) bad++;
  }
  assert.equal(bad, 0, 'only air, water, grass, dirt, sand or snow were replaced');
  const rec2 = W.encodeWorld();
  assert.ok(rec2.roaded.includes(k), 'the chunk is noted as having its roads');
  // a road block the child digs up stays dug: the roads are not laid again
  const dug = [...rec2.edits];
  W.applyWorld(rec2);
  W.setBlock(x + 1, y, z, T.AIR);
  const rec3 = W.encodeWorld();
  W.applyWorld(rec3);
  assert.equal(W.get(x + 1, y, z), T.AIR, 'a dug road block stays dug');
  assert.ok(changed >= 0 && dug.length >= 1);
});

// ---- SPEC-022: trees eaten by dragons ----
test('SPEC-022: an eaten tree is a stump that day, a young tree the next, the same tree again after 1 or 2 days; kept with the world', () => {
  W.initWorld(4242, 2, 500, undefined, 1);
  // find a tree near the start
  let tree = null;
  for (let x = W.CENTER - 80; x < W.CENTER + 80 && !tree; x++) for (let z = W.CENTER - 80; z < W.CENTER + 80 && !tree; z += 3) {
    let y = W.H - 1; while (y > 0 && W.get(x, y, z) === T.AIR) y--;
    const d = W.decorAt(x, y, z);
    if (d && ['common', 'pine', 'palm'].includes(d.kind)) tree = { x, y, z, kind: d.kind };
  }
  assert.ok(tree, 'a tree near the start');
  const today = W.dayNum();
  W.eatTreeInWorld(tree.x, tree.z, today);
  assert.equal(W.decorAt(tree.x, tree.y, tree.z).kind, 'stump', 'a stump the day it is eaten');
  const rec = W.encodeWorld();
  assert.equal(rec.eaten.length, 1);
  const [ex, ez, day, back] = rec.eaten[0];
  assert.ok(ex === tree.x && ez === tree.z && day === today && (back === today + 1 || back === today + 2), 'a date only: the day eaten and the day it is back');
  // the list travels with the world
  W.applyWorld(rec);
  assert.equal(W.decorAt(tree.x, tree.y, tree.z).kind, 'stump', 'still a stump after reopening the same day');
  // a day later (or two): a young tree, then the same tree; then it leaves the list
  W.eatTreeInWorld(tree.x, tree.z, today - 1);
  const look1 = W.treeLook(tree.x, tree.z);
  assert.ok(look1 === 2 || look1 === 0, 'the next day: a young tree or the full tree');
  W.eatTreeInWorld(tree.x, tree.z, today - 2);
  assert.equal(W.treeLook(tree.x, tree.z), 0, 'after 2 days the full tree');
  assert.equal(W.decorAt(tree.x, tree.y, tree.z).kind, tree.kind);
  assert.equal(W.eatenTrees.has(tree.x + ',' + tree.z), false, 'grown back: it leaves the list');
  // at most 500: the oldest grows back early
  for (let i = 0; i < 520; i++) W.eatTreeInWorld(W.CENTER + i, W.CENTER + 900, today);
  assert.equal(W.eatenTrees.size, 500);
  assert.equal(W.eatenTrees.has((W.CENTER) + ',' + (W.CENTER + 900)), false, 'the oldest went first');
});

test('0.6.82: bridges come in real-world kinds and widths, and the deck is a full clean band, never a zigzag', () => {
  const kinds = new Set(), widths = new Set();
  let checked = 0;
  for (const sd of [4242, 77, 9001, 31337]) {
    W.initWorld(sd, 2, 400, undefined, 1);
    for (const e of W.castleNetwork().edges) {
      const S = W.roadPlan(e);
      for (const sp of S.spans) {
        kinds.add(sp.kind); widths.add(sp.half * 2);
        assert.equal(sp.half, W.BRIDGE_HALF[sp.kind][e.main ? 1 : 0]);
        assert.ok(sp.half * 2 >= 3, 'every bridge is at least 3 wide');
        if (sp.i1 - sp.i0 > 40) assert.equal(sp.kind, 'long', 'long crossings get long bridges');
        // in the middle of the span: walk across the deck at a right angle to the road; every deck block is there with room above
        const i = Math.floor((sp.i0 + sp.i1) / 2), y = S.h[i], deck = sp.kind === 'arch' ? T.COBBLE : T.WOOD;
        if (checked > 60) continue;
        // every column whose middle is within the deck's half width of the road's middle line (and beside this step)
        let n = 0;
        for (let x = Math.floor(S.x[i] - 4); x <= S.x[i] + 4; x++) for (let z = Math.floor(S.z[i] - 4); z <= S.z[i] + 4; z++) {
          const ox = x + 0.5 - S.x[i], oz = z + 0.5 - S.z[i];
          if (Math.abs(ox * S.dx[i] + oz * S.dz[i]) > 0.5 || Math.abs(-ox * S.dz[i] + oz * S.dx[i]) > sp.half) continue;
          // natural roads (SPEC-150): where the deck climbs (1 up per 2 along at most), the column beside this step can be
          // the next step's, one block up or down
          const ys = [...new Set([S.h[i], S.h[i - 1], S.h[i + 1]])], yy = ys.find(v => W.get(x, v, z) === deck) ?? y;
          const t = W.get(x, yy, z);
          if (t !== deck) { assert.ok([T.WOOD, T.COBBLE, T.EARTH].includes(t) || [T.WOOD, T.COBBLE].includes(W.get(x, y + 1, z)), `seed ${sd} ${sp.kind}: deck`); n++; continue; }   // another road or bridge joins here
          assert.equal(W.get(x, yy + 1, z), T.AIR, `seed ${sd} ${sp.kind}: room to walk (no rail on the deck)`);
          assert.equal(W.get(x, yy + 2, z), T.AIR);
          n++;
        }
        assert.ok(n >= sp.half * 2 - 2, `seed ${sd} ${sp.kind}: the deck is ${sp.half * 2} wide, found ${n} across`);
        checked++;
      }
    }
  }
  assert.ok(checked >= 5, 'enough bridges checked: ' + checked);
  assert.ok(kinds.size >= 2, 'more than one kind of bridge: ' + [...kinds]);
  assert.ok(widths.size >= 2, 'bridges of more than one width: ' + [...widths]);
});

test('0.6.82: every far-view castle material is cut at the drawn land, so no outline shows over the real castle', () => {
  const m = game.match(/for \(const m of new Set\(\[([^\]]*)\]\)\) \{ m\.clippingPlanes = drawnClip/);
  assert.ok(m, 'the clipping line is there');
  for (const name of ['outlineMat', 'outlineWall', 'outlineRoof']) assert.ok(m[1].includes(name), name + ' is cut');
});

// ---- SPEC-150 v2: natural roads (road maker 4) ----
const SEEDS = [4242, 77, 9001, 31337];   // on land kind 1 (worlds before 0.6.358), where these rules were measured
const deg = r => r * 180 / Math.PI;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const plans = {};   // seed -> [{ e, S, ms }], made once with the default numbers
const roadsOf = seed => {
  if (plans[seed]) { W.initWorld(seed, 2, 400, undefined, 1); return plans[seed]; }
  W.initWorld(seed, 2, 400, undefined, 1);
  return plans[seed] = W.castleNetwork().edges.map(e => { const t0 = performance.now(); const S = W.roadPlan(e); return { e, S, ms: performance.now() - t0 }; });
};

test('SPEC-150 rules: a road is planned in 60 ms or less on average and never over 150 ms, on the 4 test seeds', () => {
  const ms = SEEDS.flatMap(sd => roadsOf(sd).map(r => r.ms));
  const avg = ms.reduce((a, b) => a + b, 0) / ms.length, max = Math.max(...ms);
  // a shared test machine can be slower than a phone's worst moment: the rule is checked as written, with room only on CI
  const slack = process.env.CI ? 2 : 1;
  assert.ok(avg <= 60 * slack, 'average ' + avg.toFixed(1) + ' ms over ' + ms.length + ' roads');
  assert.ok(max <= 150 * slack, 'slowest road ' + max.toFixed(1) + ' ms');
});

test('SPEC-150 done-when 1: across open land with no water, castle or hill in the way, a road runs straight (within 5 degrees)', () => {
  let flat = 0;
  for (const sd of SEEDS) for (const { e, S } of roadsOf(sd)) {
    const net = W.castleNetwork(), a = W.gateOut(e.from), b = W.gateOut(e.to), d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let lo = 1e9, hi = -1e9, open = true;
    for (let s = 0; s <= d; s += 4) {
      const x = a[0] + (b[0] - a[0]) * s / d, z = a[1] + (b[1] - a[1]) * s / d, g = W.groundY(Math.floor(x), Math.floor(z));
      lo = Math.min(lo, g); hi = Math.max(hi, g); if (g < W.WATER_Y) open = false;
      for (const c of net.nodes) if (id(c) !== id(e.from) && id(c) !== id(e.to) && x >= c.fx0 - 10 && x < c.fx1 + 10 && z >= c.fz0 - 10 && z < c.fz1 + 10) open = false;
    }
    if (!open || hi - lo > 8) continue;
    flat++;
    const i0 = Math.floor(S.n * 0.1), i1 = Math.ceil(S.n * 0.9), hm = Math.atan2(S.z[i1] - S.z[i0], S.x[i1] - S.x[i0]);
    for (let i = i0; i < i1; i++) assert.ok(Math.abs(deg(wrap(Math.atan2(S.dz[i], S.dx[i]) - hm))) <= 5, `seed ${sd} road ${e.key}: off the straight line at step ${i}`);
  }
  assert.ok(flat >= 1, 'at least one road across open land on the test seeds');
});

test('SPEC-150 done-when 2: no left-right-left wobble of more than 10 degrees within 40 blocks; bends are wide', () => {
  for (const sd of SEEDS) for (const { e, S } of roadsOf(sd)) {
    const hd = []; for (let i = 0; i < S.n; i++) hd.push(Math.atan2(S.dz[i], S.dx[i]));
    for (let i = 1; i < S.n; i++) hd[i] = hd[i - 1] + wrap(hd[i] - hd[i - 1]);
    const ex = [0];
    for (let i = 1; i < S.n - 1; i++) {
      const p = hd[ex[ex.length - 1]];
      if (ex.length >= 2) { const up = p > hd[ex[ex.length - 2]]; if ((up && hd[i] > p) || (!up && hd[i] < p)) { ex[ex.length - 1] = i; continue; } }
      if (Math.abs(hd[i] - p) > 2 * Math.PI / 180) ex.push(i);
    }
    for (let k = 0; k + 3 < ex.length; k++) {
      const t = [1, 2, 3].map(j => hd[ex[k + j]] - hd[ex[k + j - 1]]);
      const wobble = Math.sign(t[0]) !== Math.sign(t[1]) && Math.sign(t[1]) !== Math.sign(t[2]) && t.every(v => Math.abs(deg(v)) > 10) && ex[k + 3] - ex[k] <= 40;
      assert.ok(!(wobble && ex[k] > 15 && ex[k + 3] < S.n - 15), `seed ${sd} road ${e.key}: left-right-left at steps ${ex[k]} to ${ex[k + 3]}`);
    }
    // bend radius on open land: the heading turns at most 1/14 of a radian a block on main roads (1/6 with switchbacks on lanes)
    const most = e.main ? 1 / 14 : 1 / 6;
    // (the last 25 blocks before a gate turn to meet it straight, and a bridge's ends meet the bank at the bridge's angle)
    for (let i = 25; i + 25 < S.n; i++) {
      let near = false; for (let k = i - 4; k <= i + 4; k++) if (S.bridge[k] || S.tunnel[k]) near = true;
      if (near) continue;
      const turn = Math.abs(wrap(Math.atan2(S.dz[i + 3], S.dx[i + 3]) - Math.atan2(S.dz[i - 3], S.dx[i - 3]))) / 6;
      assert.ok(turn <= most * 1.6, `seed ${sd} road ${e.key}: a bend tighter than its radius at step ${i} (${turn.toFixed(3)})`);
    }
  }
});

test('SPEC-150 done-when 3: water is crossed only on bridges, nearly all straight from bank to bank, with a level middle', () => {
  let spans = 0, bent = 0;
  for (const sd of SEEDS) for (const { e, S } of roadsOf(sd)) {
    for (let i = 0; i < S.n; i++) if (W.groundY(Math.floor(S.x[i]), Math.floor(S.z[i])) < W.WATER_Y - 1) assert.ok(S.bridge[i], `seed ${sd} road ${e.key}: in the water at step ${i}`);
    for (const sp of S.spans) {
      spans++;
      const h0 = Math.atan2(S.dz[sp.i0], S.dx[sp.i0]);
      let w = 0; for (let k = sp.i0; k <= sp.i1; k++) w = Math.max(w, Math.abs(deg(wrap(Math.atan2(S.dz[k], S.dx[k]) - h0))));
      if (w > 6 && sp.i0 > 8 && sp.i1 < S.n - 9) bent++;   // a bridge at a castle's gate turns with the gate's way in
      for (let k = sp.i0 + 1; k <= sp.i1; k++) assert.ok(Math.abs(S.h[k] - S.h[k - 1]) <= 1, 'the deck climbs one step at most');
    }
  }
  assert.ok(spans > 50, 'bridges checked: ' + spans);
  // a bridge keeps its bend only where the straight line between the banks would run into the land (written in Built differently)
  assert.ok(bent / spans < 0.1, bent + ' of ' + spans + ' bridges bend');
});

test('SPEC-150 done-when 4 and 5: tunnels have headroom, walls, a roof, land over them, castle-stone portals and lamps; never a deep cut', () => {
  let tunnels = 0, steps = 0;
  const R = W.ROAD_SET_DEF;
  for (const sd of SEEDS) for (const { e, S } of roadsOf(sd)) {
    for (let i = 0; i < S.n; i++) {
      const g = W.groundY(Math.floor(S.x[i]), Math.floor(S.z[i]));
      if (!S.bridge[i] && !S.tunnel[i]) assert.ok(g - S.h[i] <= R.cutMax, `seed ${sd} road ${e.key}: a cut of ${g - S.h[i]} at step ${i}`);
    }
    for (let i = 1; i < S.n; i++) assert.ok(Math.abs(S.h[i] - S.h[i - 1]) <= 1, 'slope 1 up per 2 along at most (rounded steps of one)');
    for (const tu of S.tunnels) {
      tunnels++;
      assert.ok(tu.i1 - tu.i0 + 1 <= R.tunnelMax + 30, 'a tunnel no longer than the owner\'s most (with its ends): ' + (tu.i1 - tu.i0 + 1));
      const lamps = S.lamps.filter(l => l.i >= tu.i0 && l.i <= tu.i1);
      if (tu.i1 - tu.i0 > R.lampEvery + 4) assert.ok(lamps.length >= Math.floor((tu.i1 - tu.i0 - 2) / R.lampEvery) - 1, 'a lamp every ' + R.lampEvery + ' blocks');
      for (let k = 1; k < lamps.length; k++) assert.notEqual(Math.sign(lamps[k].dx * lamps[k - 1].dx + lamps[k].dz * lamps[k - 1].dz), 1, 'lamps on one side, then the other');
      for (let i = tu.i0; i <= tu.i1; i += 3) {
        const x = Math.floor(S.x[i]), z = Math.floor(S.z[i]);
        W.get(x, 0, z);
        const y = W.tunnelAt(x, z);
        if (y < 0) continue;   // the middle of a step can fall between two columns
        steps++;
        assert.ok([T.COBBLE, T.EARTH].includes(W.get(x, y, z)), 'the road inside');
        for (let d = 1; d <= 4; d++) assert.equal(W.get(x, y + d, z), T.AIR, `seed ${sd} road ${e.key}: 4 blocks of headroom (step ${i}, ${d} up)`);
        assert.ok(![T.AIR, T.WATER].includes(W.get(x, y + 5, z)), 'a roof over the tunnel');
        assert.ok(W.inTunnel(x + 0.5, y + 1, z + 0.5), 'inTunnel knows it');
        assert.ok(!W.inTunnel(x + 0.5, y + 9, z + 0.5), 'not above it');
      }
      for (const i of [tu.i0 - 1, tu.i1 + 1]) {
        if (i < 0 || i >= S.n) continue;
        const x = Math.floor(S.x[i]), z = Math.floor(S.z[i]);
        W.get(x, 0, z);
        if (W.tunnelAt(x, z) >= 0) continue;
        assert.equal(W.get(x, S.h[i] + 2, z), T.AIR, 'the portal is open');
        assert.equal(W.get(x, S.h[i] + 5, z), T.CSTONE, `seed ${sd} road ${e.key}: a castle-stone portal`);
      }
    }
  }
  assert.ok(tunnels >= 10, 'tunnels on the test seeds: ' + tunnels);
  assert.ok(steps > 200, 'tunnel steps checked: ' + steps);
});

test('SPEC-150 done-when 8: a world records road maker 4 and its road numbers; an old world gets the new roads once, keeps every child\'s block, and is never wiped', () => {
  W.initWorld(9001, 2, 500, undefined, 1);
  const w = W.encodeWorld();
  assert.equal(w.maker, 5); assert.equal(W.ROAD_MAKER, 5);
  assert.deepEqual(JSON.parse(JSON.stringify(w.roadSet)), JSON.parse(JSON.stringify(W.ROAD_SET_DEF)));
  assert.equal(w.gen, 2, 'the land and caves stay land-maker 2');
  // a maker 3 world with a child's block on a new road's way: opened in this version
  const { S } = roadsOf(9001)[0], i = Math.floor(S.n / 2), x = Math.floor(S.x[i]), z = Math.floor(S.z[i]);
  W.applyWorld({ v: 2, seed: 9001, gen: 2, castleGap: 400, maker: 3, oldCastles: [], roaded: [], edits: [] });
  W.get(x, 0, z);
  const y = W.groundY(x, z) + 3;
  W.setBlock(x, y, z, T.GEM || T.STONE);
  const kept = W.get(x, y, z);
  const saved = JSON.parse(JSON.stringify(W.encodeWorld()));
  assert.equal(saved.maker, 5, 'written back as maker 5 (natural roads, and the land kind of 0.6.358)');
  W.applyWorld({ ...saved, maker: 3, roadSet: undefined, roaded4: undefined });   // as an older device wrote it
  assert.equal(W.maker(), 5);
  assert.equal(W.get(x, y, z), kept, 'the child\'s block stays');
  const again = JSON.parse(JSON.stringify(W.encodeWorld()));
  assert.ok(again.roaded4.length >= 1, 'changed chunks get the new roads once');
  W.applyWorld(again);
  assert.deepEqual(JSON.parse(JSON.stringify(W.encodeWorld())).roaded4, again.roaded4, 'and only once');
  // a world keeps its own numbers: a later change of the owner's card is for new worlds only
  W.setRoadNext({ ...W.ROAD_SET_DEF, lampEvery: 14 });
  W.applyWorld(again);
  assert.equal(W.roadSet().lampEvery, 10);
  W.initWorld(77, 2, 500, undefined, 1);
  assert.equal(W.roadSet().lampEvery, 14);
  assert.equal(W.encodeWorld().roadSet.lampEvery, 14);
  W.setRoadNext(null);
  // numbers out of range are not used
  const c = W.roadSetClean({ ...W.ROAD_SET_DEF, cutMax: 99, sway: 'x' });
  assert.equal(c.cutMax, W.ROAD_SET_DEF.cutMax); assert.equal(c.sway, W.ROAD_SET_DEF.sway);
  assert.equal(W.ROAD_SET_ROWS.length, 11, 'the 11 owner settings');
});

test('SPEC-150 done-when 9: a world from a newer road maker is never opened or written by this version: the update card shows', () => {
  W.initWorld(4242, 2, 500, undefined, 1);
  const w = { ...JSON.parse(JSON.stringify(W.encodeWorld())), maker: W.ROAD_MAKER + 1, roadSet: { future: 1 } };
  W.applyWorld(w);
  assert.ok(W.tooNew(), 'the world is marked too new');
  assert.deepEqual(JSON.parse(JSON.stringify(W.encodeWorld())), w, 'written back exactly as it came');
  W.initWorld(4242, 2, 500, undefined, 1);
  assert.equal(W.tooNew(), null);
  assert.match(game, /if \(typeof worldTooNew !== "undefined" && worldTooNew && !upd\.blocked\) \{ logOnce\('roads_newer'[^\n]*updShowNeeded\(\); \}/);
});

test('SPEC-150 part C and E: monsters turn back at a portal, nothing is placed in a tunnel, catapults never dig there; the Roads card has 11 rows', () => {
  assert.match(game, /const monStep = \(x, z, y\) => groundBelow\(x, z, y\) && !\(maker >= 4 && inTunnel\(x, y, z\)\);/);
  assert.ok((game.match(/monStep\(/g) || []).length >= 7, 'every monster step asks monStep');
  assert.match(game, /function catDigGuard[\s\S]{0,1500}tunnelAt\(/);
  const rows = [...game.matchAll(/\['(road_[a-z_]+)', 'road',/g)].map(m => m[1]);
  assert.equal(rows.length, 11, 'MARKET_SETTINGS rows: ' + rows);
  const parents = fs.readFileSync(path.join(root, 'www', 'parents.mjs'), 'utf8');
  for (const k of rows) assert.ok(parents.includes(`'${k}'`), k + ' on the owner\'s Roads card');
  assert.match(game, /keyTunnel: 'Tunnel'/);
});
