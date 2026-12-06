// Small dungeon menu on phones (0.6.176, Nick's report of 6 Dec 2026: "this is on mobile....almost impossible to see with this menu").
// The menu's own code is copied out of the game file by its marks and run with a small stand-in page:
// on a phone it is one strip in the top-left corner, left of the buttons at the top right, and a tap opens the full menu.
// Run from the repository root:  node --test scripts/tests/dungeon-phone-menu.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, 'mark missing: ' + a); return game.slice(i, j); };
const show = cut('function dunHudShow(on) {', 'function dunHintWords(');
const menu = cut("// ---- Small dungeon menu on phones (0.6.176, Nick's report of 6 Dec 2026) ----", '// ---- The leaderboards (SPEC-089)');

function page(width, height, phone) {
  const made = [], listeners = {};
  const el = id => ({ id, style: {}, innerHTML: '', classes: new Set(), handlers: {},
    classList: { toggle(c, on) { on ? this.o.classes.add(c) : this.o.classes.delete(c); } },
    addEventListener(k, f) { this.handlers[k] = f; },
    getBoundingClientRect: () => id === 'topbar' ? { left: width - 100, width: 92 } : id === 'recent' && !phone ? { right: width - 10, bottom: 200, height: 90 } : { left: 0, width: 0, height: 0 } });
  const topbar = el('topbar'); topbar.classList.o = topbar;
  const recent = el('recent'); recent.classList.o = recent;
  const document = {
    body: { classList: { toggle() {} }, appendChild: e => made.push(e) },
    createElement: () => { const e = el(); e.classList.o = e; return e; },
    getElementById: id => id === 'topbar' ? topbar : id === 'recent' ? recent : null,
  };
  const goal = 'Give the door the right thing';
  const ctx = vm.createContext({
    document, innerWidth: width, innerHeight: height, isPhone: () => phone, addEventListener: (k, f) => { listeners[k] = f; },
    DG: { hearts: 7, max: 7, secs: 10, q: { id: 'x' }, bag: {}, floor: 1, team: false, alone: false },
    dunP: { rooms: [{ p: {}, solved: false, kind: 'give', hinted: false }] }, dunRoomNow: 0,
    pzKind: () => ({ goal, play: 'solo' }), dunRowInfo: () => ({ est: 10 }), dunBandOf: () => 0, DUN_BAND_NAMES: ['Toe-deep'],
    DUN_TEXT: { clock: '{m} min, about {p} planned', clockS: '{m} min', loadFloor: 'Floor {n}', roomWaits: 'waits', bagBtn: 'Bag', undo: 'Undo', reset: 'Reset room', hint: 'Hint', leave: 'Walk out' },
    fillText: (t, o) => t.replace(/\{(\w+)\}/g, (m, k) => o[k]), esc: s => String(s), sfx() {}, say() {},
  });
  vm.runInContext('var dunHud = null, dunHudKey = "";\n' + show + menu + ';this.api = { show: dunHudShow, draw: dunHudDraw, get hud() { return dunHud; } };', ctx);
  ctx.api.goal = goal; return ctx.api;
}
const tap = (P, what) => P.hud.handlers.click({ target: { closest: () => ({ dataset: { dh: what } }) } });

test('on a phone the dungeon menu is a small strip: only the hearts (0.6.180), the full menu closed', () => {
  const P = page(412, 915, true); P.show(true); P.draw();
  assert.ok(P.hud.classes.has('compact'));
  assert.ok(!P.hud.classes.has('open'));
  assert.match(P.hud.innerHTML, /class="dhTop" data-dh="more"/);
  assert.doesNotMatch(P.hud.innerHTML.split('<div class="dhFull">')[0], /dhGoal|Give the door/, 'the strip shows only the hearts');
  assert.match(P.hud.innerHTML.split('<div class="dhFull">')[1], new RegExp(P.goal), 'the goal is in the full menu');
  assert.match(P.hud.innerHTML, /data-dh="leave"/, 'the buttons are still there, inside the full menu');
});

test('on a phone the strip stays left of the buttons at the top right', () => {
  const P = page(412, 915, true); P.show(true); P.draw();
  // the top bar starts at 312 px: the strip (from 8 px) may reach 8 px before it
  assert.equal(P.hud.style.maxWidth, (312 - 8 - 8) + 'px');
  assert.equal(P.hud.style.right, '');
});

test('a tap on the strip opens the full menu and a second tap closes it; a new trip down starts closed', () => {
  const P = page(412, 915, true); P.show(true); P.draw();
  tap(P, 'more'); assert.ok(P.hud.classes.has('open'));
  assert.match(P.hud.innerHTML, /aria-expanded="true"/);
  tap(P, 'more'); assert.ok(!P.hud.classes.has('open'));
  tap(P, 'more'); P.show(true); P.draw(); assert.ok(!P.hud.classes.has('open'));
});

test('0.6.180: a computer gets the strip too, under the Recent list on the right (Nick: "can it be under recent")', () => {
  const W = page(1280, 800, false); W.show(true); W.draw();
  assert.ok(W.hud.classes.has('compact') && W.hud.classes.has('side'));
  assert.equal(W.hud.style.top, '208px', '8 px under Recent');
  assert.equal(W.hud.style.right, '10px', 'lined up with Recent');
  assert.equal(W.hud.style.left, 'auto');
});

test('the page styles hide the full menu in the strip until it is opened, and the strip leaves the middle of the screen', () => {
  assert.match(game, /#dunHud\.compact\{left:8px;top:6px;transform:none/);
  assert.match(game, /#dunHud\.compact \.dhFull\{display:none\}/);
  assert.match(game, /#dunHud\.compact\.open \.dhFull\{display:block/);
  assert.match(game, /const dunHudCompact = \(\) => true;/, 'every screen gets the strip (0.6.180)');
});
