// Back to the parent area after Google sign-in in a browser (0.6.127).
// Google's page replaces the game, so the game starts again when the grown-up comes back: it must open the parent
// area again, and only for a grown-up who really signed in. Run:  node --test scripts/tests/signin-back.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const a = game.indexOf('// ---- Back to the parent area after Google (0.6.127) ----'), b = game.indexOf('// ---- end of back to the parent area ----');
const code = game.slice(a, b);

// run signInBack with stand-ins for the tab's storage, the clock, the parent area and the records
function run({ mark, session, now = 1_000_000_000, pinTried = false }) {
  const store = new Map(mark === undefined ? [] : [['drenerics.signinBack', String(mark)]]);
  const out = { opened: 0, events: [], z: null };
  const fnSrc = code.slice(code.indexOf("const SIGNIN_BACK = "));
  const make = new Function('sessionStorage', 'Date', 'openParentArea', 'panel', 'logEvent', 'gateHooks', fnSrc + '\nreturn signInBack;');
  const signInBack = make(
    { getItem: k => store.has(k) ? store.get(k) : null, removeItem: k => store.delete(k), setItem: (k, v) => store.set(k, v) },
    { now: () => now }, () => { out.opened++; }, { style: { set zIndex(v) { out.z = v; } } }, (k, d) => out.events.push(k + ':' + d), { pinTried });
  signInBack(session);
  out.left = store.size;
  return out;
}

test('the block is in the game, between its marks', () => {
  assert.ok(a > 0 && b > a);
});

test('leaving for Google in a browser leaves a mark in this tab only: a time, nothing about the account', () => {
  assert.match(code, /sessionStorage\.setItem\(SIGNIN_BACK, String\(Date\.now\(\)\)\)/);
  assert.doesNotMatch(code, /localStorage/, 'never kept after the tab closes');
  assert.match(code, /if \(error\) \{ try \{ sessionStorage\.removeItem\(SIGNIN_BACK\)/, 'no mark is left when Google could not be opened');
  const before = code.slice(0, code.indexOf('sb.auth.signInWithOAuth'));
  assert.match(before, /sessionStorage\.setItem/, 'the mark is set before the page leaves');
});

test('back from Google and signed in: the parent area opens again, over the start menu, and the mark is used up', () => {
  const r = run({ mark: 1_000_000_000 - 30_000, session: { user: {} } });
  assert.equal(r.opened, 1);
  assert.equal(r.z, '52');
  assert.deepEqual(r.events, ['signin_web:back']);
  assert.equal(r.left, 0);
});

test('a plain reload, or a child opening the game, never opens the parent area', () => {
  assert.equal(run({ session: { user: {} } }).opened, 0, 'signed in but no mark');
  assert.deepEqual(run({ session: { user: {} } }).events, [], 'and nothing is recorded');
  const notIn = run({ mark: 1_000_000_000 - 30_000, session: null });
  assert.equal(notIn.opened, 0, 'a mark but no sign-in (Google was closed)');
  assert.deepEqual(notIn.events, ['signin_web:not signed in']);
  assert.equal(notIn.left, 0, 'the mark is used once');
  const late = run({ mark: 1_000_000_000 - 11 * 60 * 1000, session: { user: {} } });
  assert.equal(late.opened, 0, 'older than 10 minutes');
  assert.deepEqual(late.events, ['signin_web:too late']);
});

test('the game checks for the mark once, when it has read the sign-in at start', () => {
  assert.match(game, /showSignedIn\(session\);\n\s*if \(pinBack\) gateSignedIn\(session && session\.user, pinBack\);\n\s*signInBack\(session\);/);
  assert.equal(game.split('signInBack(').length - 1, 2, 'defined once, called once');
  assert.doesNotMatch(game, /taps\.length >= 5/, 'the five taps are gone (0.6.146, SPEC-061): Settings, For grown-ups, through the PIN');
});

test('SPEC-061: back from Google to reset the PIN, the PIN card decides: the parent area does not open without a new PIN', () => {
  const r = run({ mark: 1_000_000_000 - 30_000, session: { user: {} }, pinTried: true });
  assert.equal(r.opened, 0);
  assert.equal(r.left, 0, 'the mark is still used up');
});

test('closing the parent area puts it back under the start menu', () => {
  assert.equal(game.split("panel.style.zIndex = '40'").length - 1, 2);
});

test('the record holds one of three words, never the account, and is listed', () => {
  for (const m of code.matchAll(/logEvent\('signin_web', ([^)]*)\)/g)) assert.match(m[1], /^('back'|session \? 'too late' : 'not signed in')$/, m[1]);
  assert.match(read('docs/EVENTS.md'), /`signin_web`/);
});
