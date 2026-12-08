// A real grown-up check before the PIN, and a stronger check for money (0.6.156, SPEC-079 v4, migration 0040).
// Run:  node --test scripts/tests/grownup-money.test.mjs
// The rules are run here from the game's own grown-up check block; the database rules are read from the migration as
// written (and were checked live in a rolled-back transaction: docs/migrations/README.md); the browser test in
// browser.test.mjs plays the words check on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../docs/functions/grownup-pin/logic.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('www'), sql = read('docs/migrations/0040_grownup_money.sql');
const fn = read('docs/functions/grownup-pin/index.ts'), events = read('docs/EVENTS.md'), privacy = read('www/privacy.html');
const a = game.indexOf('// ---- Grown-up check (0.6.146, SPEC-061) ----'), b = game.indexOf('// ---- end of grown-up check ----');
const block = game.slice(a, b);
const rules = block.slice(0, block.indexOf('// ---- The PIN pad on screen ----'));
const portal = JSON.parse(read('www/data/portal.json'));

function load(GATE = {}) {
  const store = new Map();
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const G = { len: 4, tries: 5, rest: 5, days: 7, words: 3, wordLo: 11, wordHi: 99, wordsTries: 3, wordsRest: 5, fresh: 0, budgetMax: 200, emailMin: 15, emailHour: 3, ...GATE };
  const sent = [];
  const api = new Function('localStorage', 'GATE', 'crypto', 'SB_URL', 'SB_KEY', 'logEvent', 'navigator', 'fetch',
    rules + '\nreturn { gateNumWord, gateWordsMake, gateWordsTry, gateWordsResting, gateWordsDone, gateSet, gateDevice, gateLinked, gateRec, gateRecs, GATE_TEXT };')(
    localStorage, G, globalThis.crypto, 'https://x', 'k', (k, d) => sent.push([k, d]), { onLine: true }, async () => ({ ok: false }));
  return { api, store, G, sent };
}
const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));

test('done when 1: three numbers from 11 to 99 written in words, new each time; only the digits typed one after another pass', () => {
  const { api } = load();
  assert.equal(api.gateNumWord(47), 'forty-seven'); assert.equal(api.gateNumWord(18), 'eighteen'); assert.equal(api.gateNumWord(92), 'ninety-two');
  assert.equal(api.gateNumWord(11), 'eleven'); assert.equal(api.gateNumWord(90), 'ninety'); assert.equal(api.gateNumWord(118), 'one hundred eighteen');
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const w = api.gateWordsMake(rand);
    assert.equal(w.nums.length, 3);
    for (const n of w.nums) assert.ok(n >= 11 && n <= 99, String(n));
    assert.equal(new Set(w.nums).size, 3, 'no two the same');
    assert.equal(w.answer, w.nums.join(''));
    assert.deepEqual(w.words, w.nums.map(api.gateNumWord));
    for (const word of w.words) assert.doesNotMatch(word, /\d/, 'never shown as digits');
    seen.add(w.answer);
  }
  assert.ok(seen.size > 150, 'new numbers each time');
  // the card shows the words, never the digits, and asks the spec's question
  assert.equal(api.GATE_TEXT.wordsLine, 'Type these numbers to show you are a grown-up.');
  assert.match(block, /<div id="gateWords"[^`]*\$\{g\.words\.words\.map\(esc\)\.join\(', '\)\}/);
  assert.doesNotMatch(block, /g\.words\.answer\}/, 'the answer is never drawn');
  // first time: the words, then Choose a grown-up PIN
  assert.match(block, /else gateWordsShow\(g, 'set'\);/);
  assert.match(block, /if \(g\.next === 'set'\) \{ Object\.assign\(g, \{ mode: 'set', first: '', msg: '' \}\); return; \}/);
});

test('done when 2: a wrong try shows new numbers; three wrong tries rest the card 5 minutes with calm words', () => {
  const { api, store } = load();
  assert.equal(api.gateWordsTry('111111', '471892'), 'wrong');
  assert.equal(api.gateWordsTry('471892', '471892'), 'ok');
  assert.equal(api.gateWordsTry('1', '471892'), 'wrong'); assert.equal(api.gateWordsTry('2', '471892'), 'wrong');
  assert.equal(api.gateWordsTry('3', '471892'), 'rested');
  assert.equal(api.gateWordsResting(), true);
  assert.equal(api.gateWordsTry('471892', '471892'), 'rest', 'resting: even the right digits wait');
  const st = JSON.parse(store.get('kidsgame.pinWordTries'));
  assert.ok(st.until - Date.now() > 4.9 * 60e3 && st.until - Date.now() <= 5 * 60e3);
  assert.equal(api.GATE_TEXT.wordsWrong, 'Not quite. Here are new numbers.');
  assert.equal(api.GATE_TEXT.wordsRest, 'Please try again a little later.');
  assert.match(block, /g\.msg = GATE_TEXT\.wordsWrong;\n\s*g\.words = gateWordsMake\(/, 'new numbers after a wrong try');
  for (const t of Object.values(api.GATE_TEXT).filter(x => typeof x === 'string')) assert.doesNotMatch(t, /\b(error|failed|wrong answer|child|kid)\b/i, t);
});

test('done when 3: a device where a grown-up signed in before sets the first PIN only by that account signing in', () => {
  assert.match(block, /else if \(gateLinked\(\) && gateHooks\.google\) g\.mode = 'signinset';/);
  assert.equal(load().api.GATE_TEXT.signinSet, 'Sign in to choose the grown-up PIN.');
  assert.match(game, /const same = google && fresh && gateRead\(GATE_GOOGLE_KEY\) === await gateSha\('drenerics-pin:' \+ user\.id\);/);
  assert.match(game, /if \(same\) \{ gateLink\(\); const ok = await gateChooseNew\('google'\);/);
});

test('done when 4: the money level passes only with the PIN and a new sign-in made for that step', () => {
  // one check, two levels
  assert.match(block, /function grownupCheck\(why = 'parent', level = 'grownup', opts = \{\}\) \{/);
  assert.match(block, /function gatePassed\(g\) \{\n  if \(g\.level === 'money'\) return gateMoneyStart\(g\);\n  gateEnd\(true\);\n\}/);
  // the step: started on the server; finished only when the sign-in token's own time is after the start (amr timestamps)
  assert.match(sql, /select max\(\(a ->> 'timestamp'\)::bigint\) from jsonb_array_elements\(coalesce\(auth\.jwt\(\) -> 'amr', '\[\]'::jsonb\)\) a/);
  assert.match(sql, /if not \(at >= extract\(epoch from s\.started_at\) - 2 or \(fresh > 0 and at >= extract\(epoch from now\(\)\) - fresh \* 60\)\) then return 'old'; end if;/);
  assert.match(sql, /public\.gate_num\('gate_money_fresh', 0\)/, 'every time to start');
  // a 30-day portal session or an earlier sign-in has an older amr time: refused; fingerprint or face is not a sign-in method there
  assert.doesNotMatch(sql, /biometric|fingerprint|passkey|webauthn/i);
  assert.match(block, /if \(a === 'ok'\) \{ gateMoneyLast = \{ token, how: 'signin' \}; gateRec\('money_passed'\);/);
  // the game only says yes after the server's ok
  assert.match(block, /a = await gateHooks\.rpc\('money_step_finish', \{ p_token: token \}\);/);
  // the step is used once, within 10 minutes (the purchase engine and the budget take it)
  assert.match(sql, /if not found or s\.user_id is distinct from u or s\.done_at is null or s\.used_at is not null or s\.done_at < now\(\) - interval '10 minutes' then return null; end if;/);
  // the browser return after Google counts as the new sign-in and does not ask the PIN again
  assert.match(game, /moneyWaiting\(session\);   \/\/ SPEC-079: back from Google's page for the money level/);
});

test('done when 5: purchases need a budget; the budget is checked on the server; spent and left are the server\'s', () => {
  assert.match(sql, /alter table public\.parent_settings add column if not exists money_budget integer/);
  assert.match(sql, /if s\.money_budget is null then return 'no_budget'; end if;/);
  assert.match(sql, /if public\.money_spent_month\(auth\.uid\(\)\) \+ p_cents > s\.money_budget then return 'over'; end if;/);
  assert.match(sql, /date_trunc\('month', now\(\) at time zone coalesce\(nullif\(tz, ''\), 'America\/Toronto'\)\)/, 'the calendar month in the grown-up\'s time zone');
  assert.equal(load().api.GATE_TEXT.overBudget, 'This would go past this month\'s budget. A grown-up can change the budget in the parent portal.');
  // raising (or a first budget) needs a finished money step; the database refuses it otherwise; lowering does not
  assert.match(sql, /if \(raise_it or fewer_on\) and auth\.role\(\) <> 'service_role' and not public\.money_step_take\(new\.user_id\) then/);
  assert.match(sql, /raise_it boolean := new\.money_budget is not null and \(ob is null or new\.money_budget > ob\);/);
  assert.match(sql, /new\.money_budget > public\.gate_num\('gate_budget_max', 200\) \* 100/);
  // both rows are in the portal list, in Gems and spending, with a control in the game and on the website
  for (const id of ['money_budget', 'money_fewer']) { const r = portal.rows.find(x => x.id === id); assert.ok(r && r.part === 'limits' && r.group === 'gems', id); }
  assert.match(game, /renderPSet\('pGems', \['day_limit', 'month_limit', 'ask_all', 'sky_gems'\]\); renderMoney\(''\);/);
  assert.match(admin, /money_budget: \(\) => moneyCtl\(\), money_fewer: \(\) => moneyFewerCtl\(\),/);
  assert.match(admin, /Spent this month: <b>/); assert.match(game, /Spent this month: <b>/);
  assert.match(sql, /'money_budget', 'money_fewer'\] loop/, 'the change history lists them');
});

test('done when 6: Fewer requests within my budget lets a purchase inside the budget pass with the PIN only', () => {
  assert.match(sql, /if not coalesce\(s\.money_fewer, false\) then return 'signin'; end if;/);
  assert.match(block, /if \(a === 'ok'\) \{ gateMoneyLast = \{ token, how: 'pin' \}; gateRec\('money_pin_only'\); return gateEnd\(true\); \}/);
  assert.match(sql, /fewer_on boolean := coalesce\(new\.money_fewer, false\) and not coalesce\(ofw, false\);/, 'turning it on is the money level');
});

test('done when 7: Forgot the PIN? starts with the words; a device with a grown-up offers sign-in, an emailed code and the portal; the owner sees yes or no', () => {
  assert.match(block, /if \(e\.target\.closest\('#gateForgot'\)\) \{ gateWordsShow\(g, 'forgot'\); return gateDraw\(\); \}/);
  assert.match(block, /if \(g\.next === 'forgot'\) return gateForgotOpen\(g\);/);
  assert.match(block, /T\.signinNew\}<\/div>` \+ \(google \? gatePill\('gateGoogle', T\.signIn, true\) : ''\) \+ gatePill\('gateEmail', T\.emailMe, false\)/);
  assert.match(block, /T\.steps\.map/, 'a device with no grown-up: the support code as before');
  assert.equal(load().api.GATE_TEXT.tip, 'Tip: sign in once as a grown-up, so next time you can reset the PIN yourself.');
  assert.match(sql, /create or replace function public\.pin_reset_linked\(p_reset text\) returns text/);
  assert.match(admin, /sb\.rpc\('pin_reset_linked', \{ p_reset: code \}\)/);
  assert.match(admin, /Device has a signed-in grown-up: Yes\./);
});

test('done when 8: a PIN from 0.6.146 still opens; the first open asks the words once; later opens do not', async () => {
  assert.match(block, /if \(!gateWordsDone\(\)\) \{ gateWordsShow\(g, 'open'\); return; \}/);
  assert.match(block, /gateWordsMark\(\); return gatePassed\(g\);/);
  const { api } = load();
  assert.equal(api.gateWordsDone(), false, 'an old PIN has no mark');
  await api.gateSet('2580');
  assert.equal(api.gateWordsDone(), true, 'a PIN chosen now is after the words or a sign-in');
});

test('done when 9: Email me a code: one email to the device\'s grown-up address; once, 15 minutes, this device; a fourth in an hour is refused', () => {
  assert.equal(L.maskEmail('nick@gmail.com'), 'n...@gmail.com');
  const code = L.makeCode(rand); assert.match(code, /^\d{6}$/);
  const m = L.pinEmail({ to: 'nick@example.com', code: '123456' });
  assert.match(m.text, /^Your Adventurers of Drenerics grown-up PIN code is 123456\. It works for 15 minutes\. If you did not ask for it, you can ignore this email\./);
  assert.deepEqual(L.checkMail(m), []);
  assert.deepEqual(L.checkMail({ ...m, html: m.html + '<a href="x">x</a>' }), ['a link']);
  assert.match(fn, /db\.rpc\('pin_email_make', \{ p_device: device, p_code_hash: await sha\(codeHashText\(deviceHash, code\)\) \}\)/);
  assert.match(fn, /Deno\.env\.get\('RESEND_API_KEY'\)/); assert.doesNotMatch(fn, /re_[A-Za-z0-9]{10,}/, 'no key in the source');
  assert.match(sql, />= public\.gate_num\('gate_email_hour', 3\) then return 'limit'; end if;/);
  assert.match(sql, /if c\.made_at < now\(\) - make_interval\(mins => public\.gate_num\('gate_email_min', 15\)::int\) then return 'old'; end if;/);
  assert.match(sql, /update public\.pin_email_codes set used_at = now\(\) where id = c\.id;/);
  assert.match(sql, /if c\.code_hash <> public\.gate_sha\(d \|\| ':' \|\| code\) then/, 'the same hash as the server function');
  assert.equal(L.codeHashText('d', '1'), 'd:1');
  assert.equal(load().api.GATE_TEXT.emailLimit, 'We have sent a few codes already. Please try again a little later.');
});

test('done when 10: the portal row turns a reset code from a linked device into an unlock code, and refuses one that is not linked', () => {
  assert.ok(portal.rows.find(r => r.id === 'pin_reset' && r.part === 'account'));
  assert.match(sql, /if not found or not exists \(select 1 from public\.pin_devices where device_hash = rc\.device_hash and user_id = auth\.uid\(\)\) then return 'not_linked'; end if;/);
  assert.match(sql, /if auth\.uid\(\) is null or not public\.step2_ok\(\) then return 'sign_in'; end if;/, 'signed in with the second step');
  assert.match(admin, /This game is not connected to your account yet\. Sign in on the game once, or write to support\./);
  assert.match(sql, /return 'ok:' \|\| pr\.made_by;/); assert.match(block, /if \(a === 'ok:owner' \|\| a === 'ok:portal'\) return gateChooseNew/);
});

test('done when 11: the numbers are owner settings in the game and the admin page (who, when, undo, chart marker)', () => {
  const rows = [['gate_words', 3, 2, 5], ['gate_word_lo', 11, 1, 98], ['gate_word_hi', 99, 12, 999], ['gate_words_tries', 3, 1, 10], ['gate_words_rest', 5, 1, 60],
    ['gate_money_fresh', 0, 0, 60], ['gate_budget_max', 200, 5, 10000], ['gate_email_min', 15, 5, 60], ['gate_email_hour', 3, 1, 10]];
  for (const [k, d, lo, hi] of rows) {
    assert.match(game, new RegExp(`\\['${k}', 'grownup', ${d}, ${lo}, ${hi}\\]`), k);
    assert.match(admin, new RegExp(`\\['${k}', 'grownup', ${d}, ${lo}, ${hi}, false, '`), k);
  }
});

test('done when 12: the new outcomes are listed; no record holds the words, the PIN or a code', () => {
  for (const o of ['money_budget_set', 'money_budget_blocked', 'money_pin_only', 'words_passed', 'words_failed', 'words_rested', 'money_passed', 'money_signin_asked', 'reset_signin_only', 'reset_email_sent', 'reset_email_used', 'reset_portal_used'])
    assert.match(events, new RegExp('`' + o + '`'), o);
  const recs = [...block.matchAll(/gateRec\(([^)]*)\)/g)].map(m => m[1]).filter(x => x !== 'what');
  for (const r of recs.filter(r => !/^'[a-z_ -]+'$/.test(r))) assert.doesNotMatch(r, /entry|g\.words|answer|code\b|token|cents/, r);
  assert.equal([...block.matchAll(/logEvent\(/g)].length, 1, 'one record path');
  for (const k of ['pin_reset_note', 'pin_device_link', 'pin_email_check', 'pin_unlock_check_by', 'money_step_begin', 'money_step_finish', 'money_step_pin', 'money_status', 'grownup-pin'])
    assert.match(events, new RegExp('`' + k + '`'), k);
});

test('done when 13 and 14: the privacy page, the guide and the release notes', () => {
  assert.match(privacy, /Support emails \(since 0\.6\.156\): when you write to support@send\.dreneric\.com, we use your email address only to answer you\. The email is deleted 30 days after your request is closed\./);
  const guide = read('www/how-to-play.html');
  assert.match(guide, /The first time, type the numbers shown in words, then choose a four-digit PIN\. If you have signed in on this device, sign in instead\. Spending real money needs the PIN and a new sign-in every time\./);
  assert.match(game, /'Grown-ups: setting the PIN now starts with a quick grown-up check, and anything with real money will need you to sign in\.'/);
});

test('nothing about a child: the new tables hold hashes, account ids, amounts and times only', () => {
  for (const t of ['pin_devices', 'pin_reset_codes', 'pin_email_codes', 'money_steps']) {
    const body = sql.slice(sql.indexOf('create table if not exists public.' + t), sql.indexOf(');', sql.indexOf('create table if not exists public.' + t)));
    assert.doesNotMatch(body, /name|email text|hero|player|world/, t);
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security;\\nrevoke all on public\\.${t} from anon, authenticated;`), t);
  }
  assert.doesNotMatch(sql, /grant execute on function public\.pin_email_make\(text, text\)[^;]*anon/);
});
