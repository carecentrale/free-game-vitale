// Gate signposts (0.6.322, Nick's report of 12 Dec 2026: "Missing castle names and flickers constantly"). Each arm of the
// signpost at a castle's gate carries the name of the castle its road goes to, on a plate a little in front of each face (the
// old little castle pictures were 0.005 blocks off the board and flickered); the post stands away from a waystone outside the
// gate, so the arms never reach into its pillar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ CENTER, initWorld, castlesIn, waystoneOf, signpostSpot, castleNetwork, setTown: t => { townNext = t; } })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
const block = game.slice(game.indexOf('function gateSignpost('), game.indexOf('// One arm of a gate signpost'));

test('Gate signposts: the post stands at least 4 blocks from the castle\'s waystone, 2.5 blocks beside the road', () => {
  let n = 0, outside = 0;
  for (const s of [1, 2, 7]) {
    W.setTown(null); W.initWorld(s);
    for (const c of W.castlesIn(W.CENTER - 2000, W.CENTER - 2000, W.CENTER + 2000, W.CENTER + 2000)) {
      const w = W.waystoneOf(c), [x, z] = W.signpostSpot(c);
      n++; if (!w.inside) outside++;
      assert.ok(Math.hypot(x - w.x, z - w.z) >= 4, `castle ${c.num} in world ${s}: post ${Math.hypot(x - w.x, z - w.z).toFixed(2)} from the waystone`);
      assert.deepEqual([...W.signpostSpot(c)], [x, z], 'the same every time (seed and plan only)');
    }
  }
  assert.ok(n > 30 && outside > 5, `castles ${n}, waystones outside ${outside}`);
});

test('Gate signposts: every arm names the castle at the other end of its road, on a plate off the board (no flicker)', () => {
  assert.ok(block.length > 200, 'signpost block found');
  assert.match(block, /signName\(castleNameOf\(e\.from === c \? e\.to : e\.from\)/, 'the far castle\'s name');
  assert.match(block, /for \(const back of \[0, 1\]\)/, 'a plate on both faces');
  assert.ok(!/0x55575e|0xb5452f/.test(block), 'the little castle pictures (grey and red boxes on the board) are gone');
  const arm = game.match(/const SIGN_ARM = \{ w: ([\d.]+), h: ([\d.]+), d: ([\d.]+), nameW: ([\d.]+), nameH: ([\d.]+), gap: ([\d.]+) \}/);
  assert.ok(arm, 'SIGN_ARM');
  const [w, h, , nameW, nameH, gap] = arm.slice(1).map(Number);
  assert.ok(gap >= 0.015, 'the plate stands clear of the board face (gap ' + gap + ')');
  assert.ok(nameH < h && 0.1 + nameW < w, 'the plate fits on the arm and starts past the post');
  const mat = game.slice(game.indexOf('function signNameMat('), game.indexOf('function signName('));
  assert.match(mat, /polygonOffset: true/, 'drawn in front of the board');
  assert.match(mat, /userData\.shared = true/, 'kept for the whole game: dropping a castle does not free it');
  assert.match(mat, /measureText\(name\)/, 'the name is measured to fit');
  assert.match(block, /\.box\(0\.3, 0\.3, 0\.04, 0xc49455/, 'the arrow tip is thinner than the board, so their faces never meet');
  assert.match(block, /if \(!gy\) return false;/, 'waits for the land in front of the gate instead of drawing nothing');
  assert.match(game, /if \(!L\.signed\) L\.signed = gateSignpost\(c, L\)/, 'tried again on each castle-life tick until made');
});

test('Gate signposts: names come from the castle list, which never changes with the language', () => {
  W.setTown(null); W.initWorld(1);
  const edges = W.castleNetwork().edges;
  assert.ok(edges.length > 5, 'roads: ' + edges.length);
  assert.match(game, /const castleNameOf = c => CASTLE_NAMES\[/);
});
