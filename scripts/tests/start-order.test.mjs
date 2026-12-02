// 0.6.142: nothing that runs while the game starts may read a top-level let, const or class before the line that sets
// it up. In the browser that is "Cannot access 'X' before initialization": the game stops there and every later frame
// and tap fails too (2 Dec 2026: a Gem Jar goal for a dye read DYES too early, and the game never started).
// The checker is scripts/start-order.mjs; run it by itself to see what it finds and the calls that lead there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startOrder, gameScript } from '../start-order.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const names = code => startOrder(code).map(f => f.name);

test('the game reads nothing at start before it is set up (scripts/start-order.mjs)', () => {
  const { code, lineOffset } = gameScript(fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8'));
  const found = startOrder(code).map(f => `line ${f.line + lineOffset} reads ${f.name} (set up on line ${f.declared + lineOffset})${f.via.length ? ' through ' + f.via.join(' > ') : ''}`);
  assert.deepEqual(found, [], 'read before it is set up, while the game starts:\n' + found.join('\n'));
});

test('the deployed game is the build file, so the check covers what players get', () => {
  assert.equal(fs.readFileSync(path.join(root, 'www', 'play', 'index.html'), 'utf8'), fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8'));
});

test('the checker finds a read through a chain of calls, as with the Gem Jar in 0.6.141', () => {
  const code = `
    let goal = { key: 'v_dye_red' };
    function price() { return LIST[goal.key.slice(2)] ? 1 : 0; }
    function load() { if (goal && price() === 0) goal = null; }
    load();
    const LIST = { dye_red: 1 };`;
  const f = startOrder(code);
  assert.deepEqual(f.map(x => [x.name, x.via.join('>')]), [['LIST', 'load>price']]);
});

test('the checker finds direct reads, reads in arrow functions called now, and in array helpers', () => {
  assert.deepEqual(names('const a = b + 1; const b = 2;'), ['b']);
  assert.deepEqual(names('const f = () => B; f(); const B = 1;'), ['B']);
  assert.deepEqual(names('[1].forEach(() => C); const C = 1;'), ['C']);
  assert.deepEqual(names('function g() { return D; } [1].map(g); const D = 1;'), ['D']);
  assert.deepEqual(names('new Promise(r => r(E)); const E = 1;'), ['E']);
  assert.deepEqual(names('(() => F)(); const F = 1;'), ['F']);
  assert.deepEqual(names('const o = { k: () => 0, [G]: 1 }; const G = "x";'), ['G']);
});

test('the checker does not follow code that runs later, or names that are not reads', () => {
  assert.deepEqual(names('addEventListener("x", () => A); setTimeout(() => A, 0); const A = 1;'), []);
  assert.deepEqual(names('function later() { return A; } addEventListener("x", later); const A = 1;'), []);
  assert.deepEqual(names('const f = (n = A) => n; const A = 1;'), [], 'a default value runs only when the function is called');
  assert.deepEqual(names('function f() { const A = 2; return A; } f(); const A = 1;'), [], 'a local name of the same name');
  assert.deepEqual(names('const o = {}; o.A = 1; const p = { A: 1 }; const A = 1;'), [], 'property names');
  assert.deepEqual(names('function f() { return A; } const A = 1; f();'), [], 'called after the line that sets it up');
  assert.deepEqual(names('var V = W; var W = 1;'), [], 'var is never "before initialization"');
});

test('the checker knows start flags: code that waits for a flag turned on later in start-up is not followed', () => {
  const code = `
    let ready = false;
    function show() { if (!ready) return; return L; }
    function check() { if (!ready || !L0) return; return L; }
    function note() { if (ready) return L; else return 0; }
    const tip = () => ready && L;
    const pick = () => ready ? L : 0;
    show(); check(); note(); tip(); pick();
    const L0 = 1;
    const L = 1;
    ready = true;
    show();`;
  assert.deepEqual(names(code), []);
  // Without the flag (or after it is on) the reads count again
  assert.deepEqual(names('let ready = false; function show() { return L; } show(); const L = 1; ready = true;'), ['L']);
  // A flag also turned on inside a function is not a start flag: it could be on at any time
  assert.deepEqual(names('let on = false; function go() { on = true; } function show() { if (!on) return; return L; } show(); const L = 1; on = true;'), ['L']);
});
