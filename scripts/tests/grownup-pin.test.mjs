// For grown-ups in Settings, with a grown-up PIN (0.6.146, SPEC-061). Run:  node --test scripts/tests/grownup-pin.test.mjs
// The rules of the check are run here from the game's own block; the browser test in browser.test.mjs plays it on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const a = game.indexOf('// ---- Grown-up check (0.6.146, SPEC-061) ----'), b = game.indexOf('// ---- end of grown-up check ----');
const block = game.slice(a, b);
const rules = block.slice(0, block.indexOf('// ---- The PIN pad on screen ----'));

// the rules with a stand-in for the device's storage
function load() {
  const store = new Map();
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const GATE = { len: 4, tries: 5, rest: 5, days: 7 };
  const api = new Function('localStorage', 'GATE', 'crypto', 'SB_URL', 'SB_KEY', 'logEvent', 'navigator', 'fetch',
    rules + '\nreturn { gateCodeMake, gateCodeClean, gateTry, gateHash, gateSet, gateCheck, gateHas, gateLen, gateResetNew, gateResets, gateDigits, GATE_TEXT, SUPPORT_EMAIL, gateRecs, gateRec };')(
    localStorage, GATE, globalThis.crypto, 'https://x', 'k', () => {}, { onLine: true }, async () => ({ ok: false }));
  return { api, store, GATE };
}

test('the block is in the game, between its marks, and the five-tap corner is gone', () => {
  assert.ok(a > 0 && b > a);
  assert.doesNotMatch(game, /taps\.length >= 5/);
  assert.doesNotMatch(game, /width:70px;height:70px;z-index:30/);
});

test('done when 1: Settings shows the For grown-ups row, with the spec\'s words, and it opens the parent area through the check', () => {
  assert.match(game, /<b>&#128272; For grown-ups<\/b>'\)\}<div[^>]*>\$\{txtK?\('Parent area and parent portal\. Needs the grown-up PIN\.'\)\}<\/div>/);
  assert.match(game, /else if \(e\.target\.closest\('#settingsGrown'\)\) \{ toggleSettings\(false\); openParentGated\(\); \}/);
  assert.match(block, /async function openParentGated\(\) \{ if \(await grownupCheck\('parent'\)\) parentHooks\.open\(\); \}/);
  // every way into the parent area goes through the check, except the return after a Google sign-in (0.6.127)
  const calls = [...game.matchAll(/\bopenParentArea\(\)/g)].length;
  assert.equal(calls, 4, 'defined once; parentHooks.open; the return after Google; after a new PIN by Google');
});

test('done when 2: with no PIN the card asks for one twice and no sum; the words are the spec\'s', () => {
  const { api } = load();
  assert.equal(api.gateHas(), false);
  assert.equal(api.GATE_TEXT.setTitle, 'Choose a grown-up PIN');
  assert.equal(api.GATE_TEXT.setLine(4), 'This part is for grown-ups. Choose a four-digit PIN.');
  assert.equal(api.GATE_TEXT.note, 'Write it down. If you forget it, we can help you choose a new one.');
  assert.equal(api.GATE_TEXT.padTitle, 'Grown-ups only'); assert.equal(api.GATE_TEXT.padLine, 'Type the grown-up PIN.');
  assert.equal(api.GATE_TEXT.wrong, 'That is not the PIN. Try again.');
  assert.equal(api.GATE_TEXT.rest, 'Too many tries. Please try again a little later.');
  assert.equal(api.GATE_TEXT.padKid, 'This part is for grown-ups.'); assert.equal(api.GATE_TEXT.back, 'Back to the game');
  assert.doesNotMatch(block, /sum|plus|times/i, 'no question first (Nick: "no need")');
});

test('done when 3: only the right PIN opens; 5 wrong tries rest the pad 5 minutes; the right PIN after the rest works', async () => {
  const { api, store } = load();
  await api.gateSet('2580');
  assert.equal(api.gateHas(), true); assert.equal(api.gateLen(), 4);
  assert.equal(await api.gateCheck('1111'), 'wrong');
  assert.equal(await api.gateCheck('2580'), 'ok');
  for (let i = 0; i < 4; i++) assert.equal(await api.gateCheck('0000'), 'wrong');
  assert.equal(await api.gateCheck('0000'), 'rested');
  assert.equal(await api.gateCheck('2580'), 'rest', 'resting: even the right PIN waits');
  const st = JSON.parse(store.get('kidsgame.pinTries'));
  assert.ok(st.until - Date.now() > 4.9 * 60e3 && st.until - Date.now() <= 5 * 60e3);
  store.set('kidsgame.pinTries', JSON.stringify({ w: 0, until: Date.now() - 1 }));
  assert.equal(await api.gateCheck('2580'), 'ok');
  // the rule itself, with the owner's numbers
  const r = api.gateTry({ w: 4 }, 1000, false); assert.equal(r.res, 'rested'); assert.equal(r.st.until, 1000 + 5 * 60e3);
  assert.equal(api.gateTry({ w: 0, until: 5000 }, 1000, true).res, 'rest');
});

test('done when 4: a reset code is 8 easy letters and numbers, new each time, kept on the device for the unlock code\'s days', () => {
  const { api, store } = load();
  const c1 = api.gateResetNew(), c2 = api.gateResetNew();
  assert.match(c1, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/); assert.notEqual(c1, c2);
  assert.deepEqual(api.gateResets(), [c1, c2]);
  for (let i = 0; i < 6; i++) api.gateResetNew();
  assert.equal(api.gateResets().length, 5, 'at most 5 are kept (the server takes at most 5)');
  store.set('kidsgame.pinResets', JSON.stringify([{ code: 'ABCDEFGH', at: Date.now() - 8 * 864e5 }]));
  assert.deepEqual(api.gateResets(), [], 'older than the unlock code\'s days: gone');
  assert.equal(api.gateCodeClean(' ab-cd 2345 '), 'ABCD2345');
  assert.deepEqual(api.GATE_TEXT.steps, ['Email this reset code to support@send.dreneric.com.', 'We send back an unlock code.', 'Type the unlock code here and choose a new PIN.']);
  // the server: works once, for that reset code, within the owner's days; the owner's account only makes codes
  const sql = read('docs/migrations/0036_grownup_pin.sql');
  assert.match(sql, /if coalesce\(auth\.jwt\(\) ->> 'email', ''\) <> 'yammay@gmail\.com' then return null; end if;/);
  assert.match(sql, /if pr\.used_at is not null then return 'used'; end if;/);
  assert.match(sql, /if pr\.made_at < now\(\) - make_interval\(days => days\) then return 'old'; end if;/);
  assert.match(sql, /update public\.pin_resets set used_at = now\(\) where id = pr\.id;/);
  assert.match(sql, /grant execute on function public\.pin_unlock_check\(text\[\], text\) to anon, authenticated;/);
  assert.doesNotMatch(sql, /grant execute on function public\.pin_unlock_make\(text\) to anon/);
  assert.match(read('docs/migrations/README.md'), /0036_grownup_pin\.sql/);
  // the owner's card
  const admin = portalPage('www');
  assert.match(admin, /<b>PIN reset \(owner only\)<\/b>/);
  assert.match(admin, /\$\('pinResetCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(admin, /sb\.rpc\('pin_unlock_make', \{ p_reset: code \}\)/);
  assert.equal(admin, portalPage('build'));
});

test('done when 5: the PIN is kept as a salted hash on the device only; never in a saved game, the cloud save or a record', async () => {
  const { api, store } = load();
  await api.gateSet('9073');
  const p = JSON.parse(store.get('kidsgame.pin'));
  assert.deepEqual(Object.keys(p).sort(), ['h', 'n', 's']);
  assert.match(p.h, /^[0-9a-f]{64}$/); assert.match(p.s, /^[0-9a-f]{32}$/);
  assert.ok(!Object.values(p).includes('9073'));
  await api.gateSet('9073');
  assert.notEqual(JSON.parse(store.get('kidsgame.pin')).h, p.h, 'a new salt each time');
  // its keys are read and written only in this block, and only through localStorage (not the saved game)
  for (const k of ['kidsgame.pin\'', 'kidsgame.pinTries', 'kidsgame.pinResets', 'kidsgame.pinGoogle']) {
    const outside = game.slice(0, a) + game.slice(b);
    assert.ok(!outside.includes(k), k + ' is used outside the block');
  }
  for (const k of ['GATE_KEY', 'GATE_TRY_KEY', 'GATE_RESET_KEY']) assert.ok(!(game.slice(0, a) + game.slice(b)).includes(k), k);
  // records: one place, the outcome only
  const recs = [...block.matchAll(/gateRec\(([^)]*)\)/g)].map(m => m[1]).filter(x => x !== 'what');
  for (const r of recs) assert.match(r, /^('[a-z_ -]+'|g\.reset === 'support' \? 'reset by support' : g\.reset === 'google' \? 'reset by sign-in' : g\.reset === 'email' \? 'reset_email_used' : g\.reset === 'portal' \? 'reset_portal_used' : 'pin set')$/, r);   // 0.6.156: SPEC-079's outcomes too
  assert.equal([...block.matchAll(/logEvent\(/g)].length, 1);
  // Delete my data clears the device (the PIN with it)
  assert.match(game, /function dmdWipeDevice\(\) \{[\s\S]*?localStorage\.clear\(\);/);
});

test('done when 6: one call for any feature; grownup_gate is listed in docs/EVENTS.md; the unlock check is listed too', () => {
  assert.match(block, /function grownupCheck\(why = 'parent', level = 'grownup', opts = \{\}\) \{/);   // 0.6.156 (SPEC-079): a level
  assert.match(game, /check: \(why, level, opts\) => grownupCheck\(why, level, opts\)/, 'the browser test asks with one call');
  const ev = read('docs/EVENTS.md');
  assert.match(ev, /\| `grownup_gate` \|.*`pin set`, `opened`, `wrong`, `rested`, `reset by support`, `reset by sign-in`/);
  assert.match(ev, /\| `pin_unlock_check` \|/);
  assert.match(read('www/privacy.html'), /<td>Grown-up PIN \(since 0\.6\.146\)<\/td>/);
});

test('the owner\'s numbers: PIN length 4, 5 wrong tries, 5 minutes of rest, 7 days, in the game and the admin page', () => {
  assert.match(game, /\['gate_len', 'grownup', 4, 4, 6\], \['gate_tries', 'grownup', 5, 3, 20\], \['gate_rest', 'grownup', 5, 1, 60\], \['gate_days', 'grownup', 7, 1, 30\]/);
  assert.match(game, /GATE\.len = v\.gate_len; GATE\.tries = v\.gate_tries; GATE\.rest = v\.gate_rest; GATE\.days = v\.gate_days;/);
  assert.match(portalPage('www'), /\['grownup', 'Grown-up PIN \(owner only\)', \[\]\]/);
});

test('Google: only the account noted behind the PIN, signed in just now, may choose a new PIN; the Back button and Esc go back to the game', () => {
  assert.match(game, /const fresh = !!\(user && user\.last_sign_in_at && Date\.parse\(user\.last_sign_in_at\) >= at - 60e3\);/);
  assert.match(game, /const same = google && fresh && gateRead\(GATE_GOOGLE_KEY\) === await gateSha\('drenerics-pin:' \+ user\.id\);/);
  assert.match(game, /else if \(!gateHooks\.pinTried && !pinAt\) gateSignedIn\(cloudUser, 0\);/, 'a sign-in from the reset card is never noted');
  assert.match(game, /if \(gate\) \{ gateBack\(\); return; \}/);   // 0.6.156 (SPEC-079): back to where the grown-up came from
  assert.match(block, /function gateBack\(\) \{/);
  assert.match(game, /if \(parentHooks\.isOpen\(\)\) \{ parentHooks\.close\(\); return; \}/);
});

test('done when 7: the How to play guide and the release notes', () => {
  const guide = read('www/how-to-play.html');
  assert.match(guide, /For grown-ups<\/strong>: this row opens the parent area\. It needs the grown-up PIN\./);
  assert.match(guide, /Open Settings and tap For grown-ups\. The first time, type the numbers shown in words, then choose a four-digit PIN\./);   // 0.6.156 (SPEC-079)
  assert.doesNotMatch(guide, /top-left corner of the screen 5 times/);
  assert.match(game, /'Grown-ups: the parent area is now in Settings, under For grown-ups, and opens with a PIN you choose\.'/);
});
