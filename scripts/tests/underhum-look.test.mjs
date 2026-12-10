// SPEC-093 The Underhum look pass (0.6.175): real dungeon models, light and the six looks. The look pieces (which model
// stands where on a floor) are copied out of the game file with the rest of the world and dungeon rules, as in
// dungeons.test.mjs, and checked on many seeded floors of every look: the listed models and light are there, every floor
// and wall is covered by models (no plain boxes), Gentle never gets spikes, rubble or cracked and broken walls, two devices
// get the same pieces, and the floor's cells (the rules) do not change. The browser test "SPEC-093" checks the drawn floor:
// nothing loads when the game opens, the lights that cast light at once, Gentle brighter, and each look on screen.
// Run from the repository root:  node --test scripts/tests/underhum-look.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), assets = read('docs/ASSETS.md');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = ';({ initWorld, dunFloorPlan, dunLookPieces, dunLookKit, setDunSettings, DUN, DUN_KIT, DUN_LOOK_SET, DUN_GENTLE_NOT, DUN_W, DUN_FL, DC, dunCellAt, DUN_CEIL })';
function device() {
  const ctx = vm.createContext({ txt, Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Intl, Date,
    atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
  const D = vm.runInContext(game.slice(start, end) + api, ctx);
  D.setDunSettings({}); D.initWorld(4242);
  return D;
}
const A = device(), B = device();
const LOOKS = ['mine', 'halls', 'runes', 'crystal', 'float', 'lava'];
const only = (D, look) => { const w = {}; LOOKS.forEach(k => { w['dun_look_' + k] = k === look ? 1 : 0; }); D.setDunSettings(w); };
const key = (o) => [4242, o.dun, o.day, o.floor, 0, 0].join('|');
// seeded test floors of one look: every room kind turns up across them (floors 1 to 60, Bold, and the same floors in Gentle)
function floors(D, look, setting, list = [1, 2, 3, 5, 8, 11, 14, 20, 26, 30, 34, 41, 50, 60]) {
  only(D, look);
  return list.map(floor => {
    const o = { seed: 4242, dun: 'clinkety', day: '2026-12-05', floor, setting, math: 20, words: 20, last: 70 };
    const P = D.dunFloorPlan(o), before = Buffer.from(P.cells).toString('base64');
    const L = D.dunLookPieces(P, setting, key(o));
    return { P, L, o, before };
  });
}
const block = game.slice(game.indexOf('// ---- The Underhum look pieces (0.6.175, SPEC-093) ----'), game.indexOf('// ---- end of the Underhum look pieces ----'));
const screen = game.slice(game.indexOf('// ---- The Underhum look on screen (0.6.175, SPEC-093) ----'), game.indexOf('// ---- end of the Underhum look on screen ----'));

test('SPEC-093: the two marked blocks are there; the look pieces draw nothing, send nothing, read no clock and use no chance', () => {
  assert.ok(block.length > 3000 && screen.length > 3000);
  assert.doesNotMatch(block, /THREE\.|document\.|logEvent|dunLog|Math\.random|Date\.now|performance\.now|sb\./);
  assert.doesNotMatch(screen, /logEvent|dunLog\(|localStorage|sb\.|fetch\(/, 'the look sends and keeps nothing: no new records, no new data');
});

test('SPEC-093 done when 9: the 78 model files and 5 licence copies from the package are in the repository, each listed in docs/ASSETS.md, CC0; the zip is not', () => {
  const dir = path.join(root, 'www/models/underhum'), packs = fs.readdirSync(dir);
  const files = packs.flatMap(p => fs.readdirSync(path.join(dir, p)).map(f => p + '/' + f));
  assert.equal(files.length, 78);
  assert.ok(files.every(f => f.endsWith('.glb')));
  const counts = Object.fromEntries(packs.map(p => [p, fs.readdirSync(path.join(dir, p)).length]));
  assert.deepEqual(counts, { 'kaykit-blocks': 11, 'kaykit-dungeon': 38, 'kaykit-resource': 11, 'kenney-cave': 14, 'kenney-mini': 4 });
  for (const f of files) {
    const [pack, name] = f.split('/'), row = assets.split('\n').find(l => l.startsWith('| www/models/underhum/' + pack + '/*.glb'));
    assert.ok(row, 'a docs/ASSETS.md row for ' + pack);
    assert.match(row, /\| CC0 1\.0 \|/);
    assert.ok(row.includes(name.replace('.glb', '')), name + ' named in its row');
  }
  for (const l of ['kaykit-dungeon-remastered-LICENSE.txt', 'kaykit-resource-bits-LICENSE.txt', 'kaykit-block-bits-LICENSE.txt', 'kenney-modular-cave-kit-License.txt', 'kenney-mini-dungeon-License.txt']) {
    assert.match(read('docs/licences/' + l), /CC0/, l);
    assert.ok(assets.includes(l), l + ' named in docs/ASSETS.md');
  }
  const all = fs.readdirSync(root, { recursive: true }).filter(f => !String(f).startsWith('node_modules') && !String(f).startsWith('.git'));
  assert.ok(!all.some(f => /SPEC-093-assets\.zip$|ASSETS-rows-SPEC-093|README-SPEC-093-assets/.test(String(f))), 'the zip and the loose package files are not kept');
});

test('SPEC-093: every piece a look uses is a file of the package (no other source)', () => {
  for (const [k, [file, size]] of Object.entries(A.DUN_KIT)) {
    assert.ok(fs.existsSync(path.join(root, 'www/models/underhum', file + '.glb')), k + ': ' + file);
    assert.ok(size > 0, k);
  }
  for (const look of LOOKS) for (const k of A.dunLookKit(look)) assert.ok(A.DUN_KIT[k], look + ' uses ' + k);
  assert.doesNotMatch(screen, /\/models\/(?!underhum)/, 'the look loads only from www/models/underhum/');
});

const SEE = {   // done when 1: each look's listed models (by file) and things drawn in code, somewhere on its seeded test floors
  mine: { files: ['kenney-cave/corridor-wide', 'kenney-mini/wood-support', 'kaykit-blocks/stone_with_gold', 'kaykit-blocks/stone_with_silver', 'kaykit-blocks/stone_with_copper', 'kaykit-resource/Wood_Log_Stack', 'kaykit-resource/Pallet_Wood', 'kaykit-dungeon/floor_dirt_large'], code: ['lantern'], light: ['lantern'] },
  halls: { files: ['kaykit-dungeon/wall', 'kaykit-dungeon/wall_arched', 'kaykit-dungeon/pillar_decorated', 'kaykit-dungeon/banner_patternA_blue', 'kaykit-dungeon/banner_thin_red', 'kaykit-dungeon/barrel_large', 'kaykit-dungeon/crates_stacked', 'kaykit-dungeon/torch_mounted', 'kaykit-dungeon/floor_tile_large'], code: ['beam'], light: ['torch', 'beam'] },
  runes: { files: ['kaykit-dungeon/wall', 'kaykit-dungeon/floor_tile_large', 'kaykit-dungeon/column', 'kaykit-dungeon/torch_mounted'], code: ['ring', 'guardian'], light: ['torch', 'ring'] },
  crystal: { files: ['kenney-cave/corridor-wide', 'kaykit-dungeon/floor_dirt_large', 'kaykit-resource/Stone_Chunks_Large'], code: ['crystal', 'mushroom', 'mist'], light: ['crystal', 'mushroom'] },
  float: { files: ['kaykit-blocks/stone', 'kaykit-blocks/bricks_A', 'kaykit-dungeon/floor_tile_large', 'kaykit-dungeon/torch_lit'], code: ['stars', 'crystal'], light: ['torch', 'crystal'] },
  lava: { files: ['kaykit-blocks/lava', 'kaykit-dungeon/wall', 'kaykit-dungeon/torch_mounted', 'kaykit-dungeon/floor_tile_big_grate'], code: ['brazier'], light: ['torch', 'brazier', 'lava'] },
};
for (const look of LOOKS) {
  test(`SPEC-093 done when 1, 2 and 3: the ${look} look on seeded floors: its models, things and light are there; every floor cell and wall is covered by models; the cells are unchanged`, () => {
    const runs = floors(A, look, 'bold'), files = new Set(), code = new Set(), lights = new Set();
    for (const { P, L, before } of runs) {
      assert.equal(L.look, look);
      assert.equal(Buffer.from(P.cells).toString('base64'), before, 'the look changes no cell (rules, puzzles and collision stay)');
      for (const p of L.pieces) files.add(A.DUN_KIT[p.k][0]);
      for (const c of L.code) code.add(c.t);
      for (const l of L.lights) lights.add(l.kind);
      assert.ok(L.lights.length >= 3, 'light-giving things on every floor: ' + L.lights.length);
      // every walkable floor cell has a floor tile over it (or a stone block at the edge of lava, a pit or a platform)
      const FL = A.DUN_FL, floorAt = (x, z) => L.pieces.some(p => (p.floor || p.edge) && Math.abs(p.x - (x + 0.5)) <= (p.s[0] >= 1 ? 1.01 : 0.01) && Math.abs(p.z - (z + 0.5)) <= (p.s[0] >= 1 ? 1.01 : 0.01));
      for (let z = 0; z < P.DZ; z++) for (let x = 1; x < A.DUN_W - 1; x++) {
        if (A.dunCellAt(P, x, FL, z) === A.DC.AIR && A.dunCellAt(P, x, FL - 1, z) === A.DC.FLOOR) assert.ok(floorAt(x, z), `floor ${x},${z} of floor ${P.floor} has a model over it`);
        if (A.dunCellAt(P, x, FL - 1, z) === A.DC.LAVA) assert.ok(L.pieces.some(p => p.k === 'blkLava' && p.x === x + 0.5 && p.z === z + 0.5), 'lava drawn with the lava block');
      }
      if (look !== 'float') P.rooms.forEach((rm, i) => {   // the four walls of every room: models along their whole length, front on the cell wall
        const along = (plane, at) => L.pieces.filter(p => p.room === i && ['wall', 'wallArch', 'wallScaf', 'wallCracked', 'wallBroken', 'rock'].includes(p.k) && p.y === 0 && (plane === 'x' ? Math.abs(Math.abs(p.r) - Math.PI / 2) < 1e-6 && Math.abs(p.x - at) < 0.6 : Math.abs(Math.abs(p.r) - Math.PI / 2) > 0.1 && Math.abs(p.z - at) < 0.6));
        const covered = (list, a, b, w) => { for (let t = a + 0.25; t < b; t += 0.5) assert.ok(list.some(p => Math.abs((p.x === undefined ? 0 : (Math.abs(Math.abs(p.r) - Math.PI / 2) < 1e-6 ? p.z : p.x)) - t) <= w(p) / 2 + 1e-6), `room ${i} of floor ${P.floor} (${look}): wall covered at ${t}`); };
        const width = p => (p.k === 'rock' ? 8 : 4) * p.s[0];
        const west = along('x', 1), east = along('x', A.DUN_W - 1);
        covered(west, rm.z0, rm.z1 + 1, width);
        if (!(P.secret && P.rooms.findIndex(r => r.type === 'puzzle') === i)) covered(east, rm.z0, rm.z1 + 1, width);
        const south = along('z', rm.z0), north = along('z', rm.z1 + 1);
        for (const [list, door] of [[south, i > 0], [north, i < P.rooms.length - 1]]) { covered(list, 1, 5, width); covered(list, 8, A.DUN_W, width); if (!door) covered(list, 5, 8, width); }
        for (const p of [...west, ...east, ...south, ...north]) if (p.k !== 'rock') {   // a KayKit wall's front (half a block from its middle) is on the cell wall
          const n = Math.abs(Math.abs(p.r) - Math.PI / 2) < 1e-6 ? (p.r > 0 ? [1, 0] : [-1, 0]) : (Math.abs(p.r) < 1e-6 ? [0, 1] : [0, -1]);
          const front = n[0] ? p.x + n[0] * 0.5 : p.z + n[1] * 0.5, plane = n[0] ? (n[0] > 0 ? 1 : A.DUN_W - 1) : (n[1] > 0 ? rm.z0 : rm.z1 + 1);
          assert.ok(Math.abs(front - plane) <= 0.021, `wall front on the cell wall (${front} vs ${plane})`);
        }
      });
    }
    for (const f of SEE[look].files) assert.ok(files.has(f), `${look}: ${f} placed`);
    for (const c of SEE[look].code) assert.ok(code.has(c), `${look}: ${c} drawn in code`);
    for (const l of SEE[look].light) assert.ok(lights.has(l), `${look}: ${l} gives light`);
    if (look === 'float') assert.ok(![...files].some(f => /\/wall/.test(f) && !/wall_gated/.test(f)), 'the floating deep has no high walls: stones over the deep');
  });
}

test('SPEC-093 done when 4: Gentle floors never place floor_tile_big_spikes, rubble_*, wall_broken or wall_cracked (and Bold does, so the check means something)', () => {
  const bad = /floor_tile_big_spikes|\/rubble_|wall_broken|wall_cracked/, boldSeen = new Set();
  for (const look of LOOKS) {
    for (const { L } of floors(A, look, 'gentle')) for (const p of L.pieces) assert.doesNotMatch(A.DUN_KIT[p.k][0], bad, look + ' Gentle placed ' + A.DUN_KIT[p.k][0]);
    for (const { L } of floors(A, look, 'bold')) for (const p of L.pieces) if (bad.test(A.DUN_KIT[p.k][0])) boldSeen.add(A.DUN_KIT[p.k][0].split('/')[1]);
  }
  for (const f of ['floor_tile_big_spikes', 'rubble_half', 'wall_cracked', 'wall_broken']) assert.ok(boldSeen.has(f), 'Bold has ' + f);
  assert.deepEqual([...A.DUN_GENTLE_NOT].sort(), ['rubble', 'rubbleBig', 'spikes', 'wallBroken', 'wallCracked']);
  // rattlers: the rules already leave them out of Gentle (SPEC-090); the look adds no monster
  for (const look of LOOKS) for (const { P } of floors(A, look, 'gentle')) assert.ok(P.props.filter(p => p.t === 'monster').every(m => !m.rattler));
});

test('SPEC-093: two devices in the same world get the same look pieces, lights and things on the same floor', () => {
  for (const look of LOOKS) {
    const a = floors(A, look, 'bold', [3, 26]), b = floors(B, look, 'bold', [3, 26]);
    a.forEach((x, i) => assert.equal(JSON.stringify(x.L), JSON.stringify(b[i].L), look + ' floor ' + x.P.floor));
  }
});

test('SPEC-093: the owner\'s Underhum lights, Underhum shadows and Gentle brightness are in the game and the admin page with the same starting values', () => {
  for (const [k, v, lo, hi] of [['dun_lights', 6, 1, 12], ['dun_shadows', 1, 0, 1], ['dun_gentle_light', 40, 0, 100]]) {
    assert.ok(game.includes(`['${k}', 'dungeons', ${v}, ${lo}, ${hi}]`), 'game row ' + k);
    assert.match(admin, new RegExp(`\\['${k}', 'dungeons', ${v}, ${lo}, ${hi}, false, '`), 'admin row ' + k);
  }
  const D = device();
  assert.deepEqual([D.DUN.lights, D.DUN.shadows, D.DUN.gentleLight], [6, 1, 40]);
  D.setDunSettings({ dun_lights: 3, dun_shadows: 0, dun_gentle_light: 60 });
  assert.deepEqual([D.DUN.lights, D.DUN.shadows, D.DUN.gentleLight], [3, 0, 60]);
  assert.equal(portalPage('www'), admin, 'the website copy of the admin page is the same');
});

test('SPEC-093 done when 7: nothing of the Underhum is loaded at game start: the models are asked for only by dunKitReady, which only dunLoadFloor calls', () => {
  assert.equal((game.match(/dunKitReady\(/g) || []).length, 2, 'defined once, called once');
  const load = game.slice(game.indexOf('function dunLoadFloor('), game.indexOf('function dunKitLight('));
  assert.match(load, /dunKitReady\(P\.look\)\.then/);
  assert.equal((game.match(/'\/models\/underhum\/'/g) || []).length, 1, 'one place names the folder (DUN_KIT_DIR)');
});
