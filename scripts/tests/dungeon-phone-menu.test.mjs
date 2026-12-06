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
    getBoundingClientRect: () => id === 'topbar' ? { left: width - 100, width: 92 } : { left: 0, width: 0 } });
  const topbar = el('topbar'); topbar.classList.o = topbar;
  const document = {
    body: { classList: { toggle() {} }, appendChild: e => made.push(e) },
    createElement: () => { const e = el(); e.classList.o = e; return e; },
    getElementById: id => id === 'topbar' ? topbar : null,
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

test('on a phone the dungeon menu is a small strip: hearts and the goal on one line, the full menu closed', () => {
  const P = page(412, 915, true); P.show(true); P.draw();
  assert.ok(P.hud.classes.has('compact'));
  assert.ok(!P.hud.classes.has('open'));
  assert.match(P.hud.innerHTML, /class="dhTop" data-dh="more"/);
  assert.match(P.hud.innerHTML, new RegExp('<span class="dhGoal">' + P.goal + '</span>'));
  assert.match(P.hud.innerHTML, /data-dh="leave"/, 'the buttons are still there, inside the full menu');
});

test('the strip stays left of the buttons at the top right', () => {
  const P = page(412, 915, true); P.show(true); P.draw();
  // the top bar starts at 312 px: the strip ends 8 px before it
  assert.equal(P.hud.style.right, (412 - 312 + 8) + 'px');
});

test('a tap on the strip opens the full menu and a second tap closes it; a new trip down starts closed', () => {
  const P = page(412, 915, true); P.show(true); P.draw();
  tap(P, 'more'); assert.ok(P.hud.classes.has('open'));
  assert.match(P.hud.innerHTML, /aria-expanded="true"/);
  tap(P, 'more'); assert.ok(!P.hud.classes.has('open'));
  tap(P, 'more'); P.show(true); P.draw(); assert.ok(!P.hud.classes.has('open'));
});

test('a narrow computer window gets the strip too; a tablet or a computer keeps the full menu as before', () => {
  const N = page(500, 800, false); N.show(true); N.draw(); assert.ok(N.hud.classes.has('compact'));
  const W = page(1280, 800, false); W.show(true); W.draw();
  assert.ok(!W.hud.classes.has('compact'));
  assert.equal(W.hud.style.right, '');
});

test('the page styles hide the full menu in the strip until it is opened, and the strip leaves the middle of the screen', () => {
  assert.match(game, /#dunHud\.compact\{left:8px;top:6px;transform:none/);
  assert.match(game, /#dunHud\.compact \.dhFull\{display:none\}/);
  assert.match(game, /#dunHud\.compact\.open \.dhFull\{display:block/);
  assert.match(game, /#dunHud \.dhTop\{display:none\}/, 'computers and tablets do not see the strip');
});
