// Reviewer accounts (migration 0080, hand-off of 13 Dec 2026: Play reviewer test account, EPIC-11).
// Google Play's reviewer account and its made-up test child stay out of leaderboards, the Open worlds list and parent emails.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withoutReview } from '../../docs/functions/parent-email/logic.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const mig = read('docs/migrations/0080_review_accounts.sql');
const back = read('docs/migrations/0080_review_accounts_rollback.sql');
const fnOf = (src, name) => { const i = src.indexOf('create or replace function public.' + name + '('); assert.ok(i >= 0, name + ' missing'); return src.slice(i, src.indexOf('$$;', src.indexOf('$$', i) + 2) + 3); };

test('the mark holds an account id and a day only, and nobody reads it from the page', () => {
  const t = mig.slice(mig.indexOf('create table if not exists public.review_accounts'), mig.indexOf(');', mig.indexOf('create table if not exists public.review_accounts')));
  const cols = t.split('\n').slice(1).map(l => l.trim().split(/\s+/)[0]).filter(Boolean);
  assert.deepEqual(cols, ['user_id', 'made_at']);
  assert.match(mig, /alter table public\.review_accounts enable row level security/);
  assert.match(mig, /revoke all on public\.review_accounts from public, anon, authenticated/);
  assert.doesNotMatch(mig, /create policy[^;]*review_accounts/i);
  assert.match(mig, /revoke all on function public\.is_review_account\(uuid\) from public, anon, authenticated/);
});

test('only the owner can mark or unmark an account', () => {
  const f = fnOf(mig, 'review_account_set');
  assert.match(f, /if not coalesce\(public\.trade_is_owner\(\), false\) then raise exception/);
  assert.ok(f.indexOf('raise exception') < f.indexOf('insert into'), 'the owner check comes first');
});

test('a reviewer game never shows on the dungeon leaderboards or in the Open worlds list', () => {
  assert.match(fnOf(mig, 'dungeon_board_top'), /and not public\.is_review_account\(g\.parent\)/);
  const wl = fnOf(mig, 'world_list');
  assert.match(wl, /coalesce\(s\.owner_game = g\.id, false\) or not public\.is_review_account\(/);
  // the rest of world_list is unchanged: game-made names and counts only, never a world code
  assert.doesNotMatch(wl, /'code'|s\.code/);
});

test('the rollback puts both functions back and removes the mark', () => {
  assert.doesNotMatch(back, /is_review_account\(g\.parent\)|is_review_account\(\(select/);
  assert.match(fnOf(back, 'dungeon_board_top'), /s\.leaderboard_on and g\.tag is not null/);
  assert.match(back, /drop table if exists public\.review_accounts/);
  assert.match(back, /drop function if exists public\.is_review_account\(uuid\)/);
});

test('parent emails skip reviewer accounts, and stop rather than guess when the list cannot be read', () => {
  const rows = [{ user_id: 'a', email_reports: 'weekly' }, { user_id: 'r', email_reports: 'weekly' }, null];
  assert.deepEqual(withoutReview(rows, [{ user_id: 'r' }]).map(s => s.user_id), ['a']);
  assert.deepEqual(withoutReview(rows, []).map(s => s.user_id), ['a', 'r']);
  assert.deepEqual(withoutReview(null, null), []);
  const idx = read('docs/functions/parent-email/index.ts');
  const run = idx.slice(idx.indexOf('async function run()'));
  const filt = run.indexOf('const on = withoutReview(on0, review)');
  assert.ok(filt > 0, 'run() filters the settings rows');
  assert.ok(run.indexOf("if (reviewErr) return json(") < filt, 'a failed read stops the run');
  assert.ok(filt < run.indexOf('await send('), 'the filter comes before the first send');
  assert.equal((run.match(/from\('parent_settings'\)\.select/g) || []).length, 1, 'one list of parents to email');
});

// ---- the password, the owner's card and the two sign-in places ----
import { reviewPassword, reviewOwnerOk, reviewAddress, REVIEW_OPS } from '../../docs/functions/parent-signin/logic.mjs';

test('the reviewer password: four groups of four easy-to-type characters, from 16 random bytes', () => {
  const pw = reviewPassword(Uint8Array.from({ length: 16 }, (_, i) => i * 17));
  assert.match(pw, /^[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}$/);
  assert.doesNotMatch(pw, /[01oOlI]/);
  assert.notEqual(pw, reviewPassword(Uint8Array.from({ length: 16 }, (_, i) => i * 17 + 1)));
  assert.throws(() => reviewPassword(new Uint8Array(8)));
});

test('only the owner, signed in without a password, makes the reviewer account; never for the owner address', () => {
  const owner = { email: 'yammay@gmail.com', email_confirmed_at: '2026-11-01' };
  assert.equal(reviewOwnerOk(owner, ['oauth']), true);
  assert.equal(reviewOwnerOk(owner, ['otp']), true);
  assert.equal(reviewOwnerOk(owner, ['password']), false);
  assert.equal(reviewOwnerOk({ ...owner, email: 'someone@example.com' }, ['oauth']), false);
  assert.equal(reviewOwnerOk({ ...owner, email_confirmed_at: null }, ['oauth']), false);
  assert.equal(reviewOwnerOk(null, []), false);
  assert.equal(reviewAddress('Reviewer@send.dreneric.com '), 'reviewer@send.dreneric.com');
  assert.equal(reviewAddress('yammay@gmail.com'), null);
  assert.equal(reviewAddress('not an address'), null);
  assert.deepEqual(REVIEW_OPS, ['status', 'make', 'password', 'unmark']);
});

test('the server function checks the owner first, gives a password only to a marked account, and never logs it', () => {
  const idx = read('docs/functions/parent-signin/index.ts');
  const fn = idx.slice(idx.indexOf('async function review('), idx.indexOf('// ---- end of reviewer accounts ----'));
  assert.ok(fn.indexOf('reviewOwnerOk(') < fn.indexOf("op === 'status'"), 'owner check first');
  assert.ok(fn.indexOf("'not_marked'") < fn.indexOf('await newPassword('), 'marked before a password');
  assert.doesNotMatch(idx, /console\.log\([^)]*password/);
  assert.doesNotMatch(idx, /from\('[a-z_]+'\)\.(insert|upsert|update)\([^)]*password/, 'the password is never written to a table');
  assert.match(idx, /if \(body\.action === 'review'\) return review\(req, body\);/);
});

test('the parents page and the game sign out a password sign-in that is not a reviewer account', () => {
  const page = read('www/parents.mjs');
  const load = page.slice(page.indexOf('async function load() {'));
  assert.ok(load.indexOf('reviewGate(session)') > 0 && load.indexOf('reviewGate(session)') < load.indexOf('funnelProfile(session)'), 'checked before anything else');
  const gate = page.slice(page.indexOf('async function reviewGate('), page.indexOf('// ---- end of reviewer sign-in ----'));
  assert.match(gate, /sb\.rpc\('review_me'\)/);
  assert.match(gate, /ok === true && !error\) return true;\s*await sb\.auth\.signOut\(\)/);
  assert.equal((page.match(/signInWithPassword/g) || []).length, 1);
  const html = read('www/play/index.html');
  assert.equal(html, read('build/prototype-3d-v7.html'), 'the deployed game is the build file');
  const blk = html.slice(html.indexOf('// ---- Reviewer sign-in (hand-off of 13 Dec 2026'), html.indexOf('// ---- end of reviewer sign-in ----'));
  assert.ok(blk.length > 200, 'the block and its marks are there');
  assert.match(blk, /sb\.rpc\('review_me'\)/);
  assert.match(blk, /reviewUser = false; logEvent\('signin_app', 'review refused'\);\s*await sb\.auth\.signOut\(\)/);
  for (const m of blk.matchAll(/logEvent\('([a-z_]+)', ([^)]*)\)/g)) { assert.equal(m[1], 'signin_app'); assert.match(m[2], /^'[a-z ]+'$/, 'fixed words only, never what was typed'); }
  assert.equal((html.match(/signInWithPassword/g) || []).length, 1);
  assert.match(html, /function showSignedIn\(session\) \{\n    if \(session && pwSession\(session\) && !reviewUser\)/);
  const card = read('www/owner-admin.html');
  const safety = card.slice(card.indexOf('data-osec="safety"'), card.indexOf('<div class="osec', card.indexOf('data-osec="safety"') + 10));
  assert.match(safety, /id="reviewCard"/);
});

test('no reviewer link on the website: step 1 answers "password" for a marked account, and the page then shows the password box (Nick, 13 Dec 2026)', () => {
  const fn = read('docs/functions/parent-signin/index.ts');
  const s1 = fn.slice(fn.indexOf('async function step1('), fn.indexOf('// ---- Reviewer accounts'));
  assert.match(s1, /db\.rpc\('is_review_account', \{ u: user\.id \}\);\s*if \(rv === true\) return json\(\{ ok: true, password: true \}\);/);
  assert.ok(s1.indexOf("is_review_account") < s1.indexOf('generateLink('), 'no code is made or emailed for the reviewer');
  const html = read('www/admin.html'), page = read('www/parents.mjs');
  assert.ok(!html.includes('reviewToggle') && !html.includes('App reviewer?'), 'no link');
  assert.match(html, /id="reviewRow" class="row hide"/);
  assert.match(page, /if \(password\) \{ reviewMode\(true\);/);
  assert.match(page, /function reviewMode\(on\) \{\n  \$\('sendCode'\)\.classList\.toggle\('hide', on\); \$\('reviewRow'\)\.classList\.toggle\('hide', !on\);/, 'no code button for the reviewer');
  assert.match(page, /\$\('email'\)\.addEventListener\('input'/);
  const pk = fn.slice(fn.indexOf('async function peek('), fn.indexOf('async function reviewList('));
  assert.match(pk, /return json\(\{ password: rv === true \}\);/);
  assert.ok(!/generateLink|resend\(/.test(pk), 'peek sends nothing');
  assert.match(fn, /if \(body\.action === 'peek'\) return peek\(body\);/);
  assert.match(page, /const email = \(\$\('email'\)\.value \|\| ''\)\.trim\(\), password = \$\('reviewPw'\)\.value/);
});

test('0.6.339: the app reviewer signs in on the PIN card (no link, no PIN; never the money level)', () => {
  const html = read('build/prototype-3d-v7.html');
  assert.equal(html, read('www/play/index.html'));
  assert.ok(!html.includes('cloudReview'), 'no reviewer link or row in Account');
  const blk = html.slice(html.indexOf("// ---- The app reviewer's way past the PIN (0.6.339"), html.indexOf("// ---- end of the app reviewer's way past the PIN ----"));
  assert.ok(blk.length > 500, 'the block and its marks');
  assert.match(blk, /const gateRvOn = g => !!\(g && g\.level === 'grownup' && \['pad', 'words', 'set'\]\.includes\(g\.mode\) && gateHooks\.review\);/);
  assert.match(blk, /if \(r === 'ok'\) \{ gateRec\('review_open'\); g\.rvEmail = ''; return gateEnd\(true\); \}/);
  for (const m of blk.matchAll(/gateRec\(([^)]*)\)/g)) assert.match(m[1], /^'review_(open|wrong)'$/, 'outcome words only');
  assert.ok(!/logEvent\(/.test(blk), 'records only through gateRec');
  assert.match(html, /if \(e\.target\.closest\('#gateRvIn'\)\) return gateRvTry\(g\);/);
  assert.match(html, /if \(e\.target && \/\^\(INPUT\|TEXTAREA\)\$\/\.test\(e\.target\.tagName\)\) return;/, 'typing in the boxes never feeds the PIN pad');
  const hook = html.slice(html.indexOf('gateHooks.review = async (email, password) => {'), html.indexOf('// ---- end of reviewer sign-in ----'));
  assert.ok(hook.indexOf('signInWithPassword') < hook.indexOf('reviewCheck(session)') && hook.indexOf("return 'refused'") > hook.indexOf('reviewCheck(session)') && hook.indexOf("return 'ok'") > hook.indexOf("return 'refused'"), 'ok only after the server says it is a reviewer account');
  const events = read('docs/EVENTS.md');
  assert.match(events, /`review_open` and `review_wrong`/);
});

test('a new reviewer password also confirms the address (an unused emailed code left the account unconfirmed, 13 Dec 2026)', () => {
  assert.match(read('docs/functions/parent-signin/index.ts'), /updateUserById\(id, \{ password, email_confirm: true \}\)/);
});
