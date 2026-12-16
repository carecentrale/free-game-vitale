// Castle towns (0.6.258, SPEC-108, EPIC-10 part 5): the world code is copied out of the game file, as in caves-castles.test.mjs,
// and checked here: old worlds keep their castles block for block; new worlds have a walled town outside the gate of every castle
// and great castle that has room for one, every house door and the town gate can be walked through, great castles are more
// common, nothing of the sky or the wild posts stands in a town, a dug town block stays dug, and the townsfolk follow the
// castle day and stand only where a person can stand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'www', 'parents.mjs'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ CENTER, T, get, setBlock, makeChunk, chunks, encodeWorld, applyWorld, initWorld, castlesIn, castleCovers, cellToWorld, TOWN_DEF, townClean, townWord, townFrom,
  castleStaff, staffPlaces, staffAt, staffDayAt, STAFF, STAFF_JOBS, STAFF_ACTS, STAFF_CHORES, staffChoresToday, staffChoreMarks, inTown, skyPlan,
  setTown: t => { townNext = t; }, rec: () => townRec, maker: () => maker })`;
const make = () => vm.runInContext(game.slice(start, end) + api, vm.createContext({ Math, Uint8Array, Int16Array, Int32Array, Float32Array, Map, Set, JSON, Number, String, Array, Date,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') }));
const W = make();
const T = W.T, solid = t => t !== T.AIR && t !== T.WATER, open = t => !solid(t);
const plain = x => JSON.parse(JSON.stringify(x));
const DEF = () => plain(W.TOWN_DEF);
const near = (W2, r = 1300) => W2.castlesIn(W2.CENTER - r, W2.CENTER - r, W2.CENTER + r, W2.CENTER + r);
function townWorld(seed) { W.setTown(DEF()); W.initWorld(seed); return near(W).filter(c => c.town); }

test('a world made before towns keeps its castles block for block, and has no towns', () => {
  const O = make();
  O.applyWorld({ v: 2, seed: 4242, gen: 2, castleGap: 500, maker: 3, oldCastles: [], roaded: [], edits: [] });
  const cs = near(O);
  assert.equal(O.rec(), null);
  assert.ok(cs.every(c => !c.town && !c.tb), 'no towns');
  let n = 0;
  for (const c of cs.filter(c => c.kind !== 'tower').slice(0, 3).concat(cs.slice(0, 2))) for (let x = c.fx0 - 4; x < c.fx1 + 4; x += 6) for (let z = c.fz0 - 4; z < c.fz1 + 4; z += 6) for (let y = 0; y < 96; y++) n = (n * 31 + O.get(x, y, z)) >>> 0;
  assert.equal(n, 3815256480, 'the same blocks as 0.6.257 (hash of the castles of seed 4242)');
});

test('the world record keeps the towns, also through a version that does not know them', () => {
  const cs = townWorld(4242);
  assert.ok(cs.length > 0);
  const w = plain(W.encodeWorld());
  assert.deepEqual(w.town, DEF());
  assert.equal(w.maker, 5, 'maker 5 since the land kinds (0.6.358; maker 4: natural roads, SPEC-150): the towns are unchanged');
  assert.equal(w.gen, 2, 'the land-maker stays 2');
  assert.ok(w.oldCastles.includes(W.townWord(DEF())), 'the numbers as a word in oldCastles');
  // an older version drops `town` but keeps oldCastles: the word brings the towns back
  const old = { ...w }; delete old.town;
  assert.deepEqual(plain(W.townFrom(old)), DEF());
  const O = make(); O.applyWorld(old);
  assert.deepEqual(plain(O.rec()), DEF());
  assert.equal(near(O).filter(c => c.town).length, cs.length, 'the same towns');
  assert.equal(O.encodeWorld().oldCastles.filter(x => x.startsWith('town:')).length, 1);
  // numbers out of range are not used
  assert.equal(W.townClean({ ...DEF(), c: [999, 40, 6, 3, 8] }), null);
  assert.equal(W.townClean(null), null);
});

test('every castle and great castle that has room gets a town; tower houses never', () => {
  let castles = 0, towns = 0;
  for (const seed of [4242, 77, 123]) for (const c of (W.setTown(DEF()), W.initWorld(seed), near(W))) {
    if (c.kind === 'tower') { assert.ok(!c.town, 'no town at a tower house'); continue; }
    castles++; if (c.town) towns++;
  }
  assert.ok(towns >= castles * 0.5, `towns on most castles (${towns} of ${castles})`);
  for (const c of townWorld(123)) {
    const t = c.town, n = c.kind === 'great' ? DEF().g : DEF().c;
    assert.equal(t.bl.filter(b => b.kind === 'house').length, n[2], c.kind + ' houses');
    assert.equal(t.bl.filter(b => b.kind !== 'house').length, n[3], c.kind + ' workshops');
    if (n[3] >= 1) assert.ok(t.bl.some(b => b.kind === 'mill'), 'a windmill');
    assert.equal(t.TD, n[1]);
    // the town wall, its gate and the square's well are blocks
    const [gx, gz] = W.cellToWorld(c, t.ta0 + t.MU0 - 1, -t.TB0 - t.TD).map(Math.floor);
    assert.ok(solid(W.get(gx, c.floorY + 1, gz)), 'the gate post');
    const [wx, wz] = W.cellToWorld(c, t.ta0 + t.well.u, -t.TB0 - 1 - t.well.w).map(Math.floor);
    assert.equal(W.get(wx, c.floorY - 1, wz), T.WATER, 'water in the well');
  }
});

// Every place a hero can walk to inside the box, from `from` (walking, climbing 2 blocks, dropping 3)
function reach(from, box) {
  const key = (x, y, z) => x + ',' + y + ',' + z, seen = new Set([key(...from)]), q = [from];
  while (q.length) {
    const [x, y, z] = q.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < box[0] || nx >= box[1] || nz < box[2] || nz >= box[3]) continue;
      let ny = null;
      if (open(W.get(nx, y, nz)) && open(W.get(nx, y + 1, nz))) { for (let d = 0; d <= 3; d++) { if (!open(W.get(nx, y - d, nz)) || !open(W.get(nx, y - d + 1, nz))) break; if (solid(W.get(nx, y - d - 1, nz))) { ny = y - d; break; } } }
      else for (let up = 1; up <= 2 && ny === null; up++) if (solid(W.get(nx, y + up - 1, nz)) && open(W.get(nx, y + up, nz)) && open(W.get(nx, y + up + 1, nz)) && open(W.get(x, y + up + 1, z))) ny = y + up;
      if (ny === null) continue;
      const k = key(nx, ny, nz); if (!seen.has(k)) { seen.add(k); q.push([nx, ny, nz]); }
    }
  }
  return k => seen.has(k);
}

test('the walking test: from the road outside the town gate, into every house and workshop and on into the castle', () => {
  for (const seed of [4242, 123]) for (const c of townWorld(seed)) {
    const t = c.town, cell = (u, w) => W.cellToWorld(c, t.ta0 + u, -t.TB0 - 1 - w).map(Math.floor);
    const [gx, gz] = cell(t.MU0 + 1, t.TD + 2);
    let gy = c.floorY + 8; while (gy > 1 && !solid(W.get(gx, gy - 1, gz))) gy--; while (solid(W.get(gx, gy, gz))) gy++;
    const has = reach([gx, gy, gz], [c.fx0, c.fx1, c.fz0, c.fz1]), at = (x, z) => has(x + ',' + c.floorY + ',' + z);
    const [tx, tz] = cell(t.MU0 + 1, t.TD - 2);
    assert.ok(at(tx, tz), `seed ${seed} ${c.kind}: through the town gate`);
    for (const b of t.bl) {
      const u = b.kind === 'mill' ? b.u0 + 3 : b.door === 'u+' ? b.u0 + b.bw - 2 : b.u0 + 1, w = b.kind === 'mill' ? b.w0 + 3 : b.w0 + Math.floor(b.bd / 2);
      assert.ok(at(...cell(u, w)), `seed ${seed} ${c.kind}: inside the ${b.kind} at ${u},${w}`);
    }
    const [ix, iz] = W.cellToWorld(c, c.A / 2 - 0.5, 5).map(Math.floor);
    assert.ok(at(ix, iz), `seed ${seed} ${c.kind}: on into the castle`);
  }
});

test('great castles are about twice as common in worlds with towns (owner setting, 50% of castles)', () => {
  const count = town => { let g = 0, all = 0; for (const seed of [4242, 77, 9001, 123, 555, 31337]) { W.setTown(town); W.initWorld(seed); for (const c of near(W, 2600)) { all++; if (c.kind === 'great') g++; } } return [g, all]; };
  const [g0, a0] = count(null), [g1, a1] = count(DEF());
  assert.ok(g1 / a1 >= 1.6 * (g0 / a0), `great castles ${g0}/${a0} before, ${g1}/${a1} with towns`);
  W.setTown({ ...DEF(), great: 0 }); W.initWorld(4242);
  assert.equal(near(W, 2600).filter(c => c.kind === 'great').length, 0, 'the share is the owner\'s');
});

test('no Lanternmast, sky island or wild post stands in a town', () => {
  for (const seed of [4242, 123]) {
    const cs = townWorld(seed), P = W.skyPlan();
    const pts = [...(P.harbours || []), ...(P.islands || []), ...(P.secret || [])].filter(p => Number.isFinite(p.x) && Number.isFinite(p.z));
    for (const c of cs) for (const p of pts) {
      const d = Math.max(c.tb.x0 - p.x, p.x - c.tb.x1, c.tb.z0 - p.z, p.z - c.tb.z1);
      assert.ok(d > 8, `seed ${seed}: ${p.x},${p.z} is ${d} from a town`);
    }
    // wild posts are left out where castleCovers says a castle stands (12 blocks): that covers the whole town
    for (const c of cs) { const [x, z] = W.cellToWorld(c, c.town.ta0 + 2, -c.town.TB1 + 1).map(Math.floor); assert.ok(W.castleCovers(x, z, 12), 'the town\'s far corner is covered'); }
  }
  assert.match(game, /SPEC-108: never in a town/, 'road posts move along their road out of a town');
});

test('a dug town block stays dug in the saved world (a shared world sends the same changed chunks)', () => {
  const c = townWorld(4242)[0], t = c.town, b = t.bl.find(x => x.kind === 'house');
  const [x, z] = W.cellToWorld(c, t.ta0 + b.u0, -t.TB0 - 1 - b.w0).map(Math.floor), y = c.floorY + 1;
  assert.ok(solid(W.get(x, y, z)), 'a house corner post');
  W.setBlock(x, y, z, T.AIR);
  // encodeWorld saves the chunks in `edited`, which the game's dig (placeOrDig) fills; here: mark it as the game does
  const w = plain(W.encodeWorld());
  assert.ok(game.includes('edited.add('), 'digging marks the chunk as changed');
  const cx = Math.floor(x / 16), cz = Math.floor(z / 16), ch = W.chunks.get(cx + ',' + cz) || [...W.chunks.values()].find(k => k.cx === cx && k.cz === cz);
  w.edits = [[ch.cx, ch.cz, Buffer.from(ch.data).toString('base64')]];
  const O = make(); O.applyWorld(w);
  assert.equal(O.get(x, y, z), T.AIR, 'still dug');
  assert.ok(solid(O.get(x, y + 1, z)), 'the rest of the house is there');
});

test('making a chunk inside a great castle town takes at most 1.5 times the same place without towns', () => {
  const time = town => {
    W.setTown(town); W.initWorld(123);
    const c = near(W).find(k => k.kind === 'great' && k.tb) || near(W).find(k => k.kind === 'great');
    const box = c.tb || { x0: c.sx, z0: c.sz - 60, x1: c.sx + c.W, z1: c.sz };
    const list = [];
    for (let x = Math.floor(box.x0 / 16); x <= Math.floor(box.x1 / 16); x++) for (let z = Math.floor(box.z0 / 16); z <= Math.floor(box.z1 / 16); z++) list.push([x, z]);
    W.makeChunk(...list[0]);
    const t0 = performance.now(); for (let r = 0; r < 2; r++) for (const [x, z] of list) W.makeChunk(x, z);
    return [performance.now() - t0, list.length, box];
  };
  const [withT, n, box] = time(DEF());
  W.setTown(null); W.initWorld(123);
  const list = []; for (let x = Math.floor(box.x0 / 16); x <= Math.floor(box.x1 / 16); x++) for (let z = Math.floor(box.z0 / 16); z <= Math.floor(box.z1 / 16); z++) list.push([x, z]);
  W.makeChunk(...list[0]);
  const t0 = performance.now(); for (let r = 0; r < 2; r++) for (const [x, z] of list) W.makeChunk(x, z);
  const without = performance.now() - t0;
  assert.equal(list.length, n);
  assert.ok(withT <= without * 1.5 + 30, `town chunks ${withT.toFixed(0)} ms, the same chunks without towns ${without.toFixed(0)} ms`);
});

test('the townsfolk: a Town department in the staff engine, the castle day, places a person can stand on, chores', () => {
  const cs = townWorld(123);
  for (const c of cs) {
    const folk = W.castleStaff(c).filter(s => s.dept === 'town'), n = c.kind === 'great' ? DEF().g[4] : DEF().c[4];
    assert.equal(folk.length, n, c.kind + ' townsfolk');
    for (const b of c.town.bl) if (b.kind !== 'house') assert.ok(folk.some(s => W.STAFF_JOBS[s.job].acts.some(a => ['mill', 'chop', 'pots', 'candles', 'weave'].includes(a))), 'a worker for the ' + b.kind);
    const D = W.STAFF.dayLen * 60000, sum = W.STAFF.parts.reduce((a, b) => a + b, 0), at = part => W.STAFF.parts.slice(0, part).reduce((a, b) => a + b, 0) / sum * D + (W.STAFF.parts[part] / sum * D) * 0.9;
    for (const s of folk) {
      assert.ok(W.staffAt(c, s, at(5), null).hide, s.job + ' is at home at night');
      if (s.job === 'townsfolk') assert.equal(W.staffAt(c, s, at(1), null).act, 'market', 'the market in the morning');
    }
    // every moment of a day: never inside a block
    for (const s of folk) for (let ms = 0; ms < D; ms += 4000) {
      const p = W.staffAt(c, s, ms, null);
      if (p.hide || !W.inTown(c, Math.floor(p.a), Math.floor(p.b))) continue;
      const [x, z] = W.cellToWorld(c, p.a - 0.5, p.b - 0.5).map(Math.floor);
      assert.ok(open(W.get(x, c.floorY, z)) && open(W.get(x, c.floorY + 1, z)), `${s.job} ${p.act} at ${p.a.toFixed(1)},${p.b.toFixed(1)}`);
    }
    // the town's chores: logs to the woodcutter, flour from the mill to the baker
    for (const id of ['logs', 'flour']) {
      const ch = W.STAFF_CHORES.find(x => x.id === id), who = W.castleStaff(c).find(s => ch.asker.includes(s.job));
      if (!who) continue;
      const marks = W.staffChoreMarks(c, { id, asker: who.slot }, '2026-12-10');
      assert.equal(marks.length, ch.n * 2, id);
    }
  }
  // the alarm: the townsfolk come in through the castle gate (staffTick, in the game part), and the monster check covers the town
  assert.match(game, /v\.s\.dept === 'town' && !inCastle \? \{ a: c\.A \/ 2, b: 4, l: 0 \}/);
  assert.match(game, /SPEC-108: and its town/);
});

test('the owner\'s Castle towns card: the same rows in the game and the admin page, new worlds only', () => {
  const keys = ['town_on', 'town_great', 'town_castle_w', 'town_castle_d', 'town_great_w', 'town_great_d', 'town_castle_houses', 'town_great_houses', 'town_castle_shops', 'town_great_shops', 'town_castle_folk', 'town_great_folk'];
  for (const k of keys) { assert.match(game, new RegExp(`\\['${k}', 'towns', `), 'game ' + k); assert.match(admin, new RegExp(`\\['${k}', 'towns', [^\\n]*new worlds|\\['${k}', 'towns', [^\\n]*made from now on`), 'admin says new worlds only: ' + k); }
  assert.match(admin, /\['towns', 'Castle towns, new worlds only'/);
  assert.match(game, /function setTownSettings\(v\)/);
  assert.match(game, /localStorage\.setItem\('kidsgame\.town'/);
});

test('the drawn parts: furniture, stalls, log pile and turning sails in their own marked block', () => {
  const a = game.indexOf('// ---- Castle towns in the world (0.6.258, SPEC-108) ----'), b = game.indexOf('// ---- end of castle towns in the world ----');
  assert.ok(a > 0 && b > a);
  const block = game.slice(a, b);
  for (const f of ['function townDecor', 'function townMake', 'function townTick', 'windOn.value', 'spotFree']) assert.ok(block.includes(f), f);
  assert.ok(!/Math\.random|localStorage|sb\.|logEvent/.test(block), 'nothing by chance, nothing kept or sent');
  assert.ok(game.includes('// ---- Castle towns: the rules (0.6.258, SPEC-108) ----') && game.includes('// ---- end of castle towns rules ----'));
});
