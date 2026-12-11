// Sign-in with a second step, and account security for grown-ups (0.6.150, SPEC-068).
// Run:  node --test scripts/tests/signin-security.test.mjs
// The database rules were checked live in a rolled-back transaction (docs/migrations/README.md, row 40); here: the page,
// the server function's words and checks, and the migration's rules as written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../docs/functions/parent-signin/logic.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const admin = portalPage('www'), sql = read('docs/migrations/0038_signin_security.sql'), fn = read('docs/functions/parent-signin/index.ts');
const block = admin.slice(admin.indexOf('// ---- Sign-in with a second step (0.6.150, SPEC-068) ----'), admin.indexOf('// ---- end of sign-in with a second step ----'));

test('done when 1: no part opens after step 1 alone; an emailed code is never step 2 after an emailed step 1', () => {
  assert.ok(block.length > 1000);
  assert.match(admin, /if \(!\(await step2Gate\(session\)\)\) return;   \/\/ SPEC-068: the second step before any part\n(  if \(landingPeek\(\)\) \{[^\n]*\n(    [^\n]*\n)+  \}\n)?  show\('dash'\);/);   // SPEC-084: or the parents page, still signed in
  assert.match(block, /if \(st\.done\) return true;/);
  assert.match(block, /st\.step1_email \? '<div class="muted">You already used your email for step 1, so step 2 is the app\.<\/div>'/);
  assert.match(sql, /if public\.step1_by_email\(\) then return 'same_inbox'; end if;/);
  assert.match(fn, /if \(amr\.some\(\(m: string\) => \['otp', 'magiclink', 'email\/signup', 'email_change'\]\.includes\(m\)\)\) return json\(\{ error: 'same_inbox' \}, 403\);/);
  // the sign-in card: optional account, Google or an emailed code (Nick, 2 Dec 2026: "a login/signup for parents, voluntarily")
  // 0.6.213 (Nick, 9 Dec 2026): the card offers the sign-up; Sign in (top bar) opens the sign-in part
  assert.match(admin, /<div id="signupPart">\n      <h2>Make a free parent account<\/h2>/);
  assert.match(admin, /<div id="signinPart" class="hide">\n      <h2>Sign in<\/h2>/);
  assert.match(admin, /document\.querySelectorAll\('a\[href="#signin"\]'\)\.forEach\(a => a\.addEventListener\('click', e => \{ e\.preventDefault\(\); landingPart\(true\);/);
  assert.ok(!admin.includes('Already have an account?'), 'no sign-in on the sign-up card');
  assert.match(admin, /An account is optional\. Your child can play without one/);
  assert.match(admin, /<button id="googleIn"[^>]*>Continue with Google<\/button>/);
});

test('done when 2: set-up shows a QR code and a key; turned on only after a right code; 10 backup codes, each once', () => {
  assert.match(block, /sb\.auth\.mfa\.enroll\(\{ factorType: 'totp'/);
  assert.match(block, /<img alt="QR code for your authenticator app" src="\$\{qrSrc\(s2\.qr\)\}"/);
  assert.match(block, /Key: <code style="user-select:all">\$\{esc\(s2\.secret\)\}<\/code>/);
  assert.match(block, /sb\.auth\.mfa\.challengeAndVerify\(\{ factorId: fid, code: digits \}\)/);
  assert.match(sql, /if coalesce\(auth\.jwt\(\) ->> 'aal', ''\) <> 'aal2' then return false; end if;/, 'the app step needs the sign-in service\'s aal2');
  assert.match(sql, /for n in 1\.\.public\.signin_num\('signin_backup', 10\) loop/);
  assert.match(sql, /if u is null or not public\.step2_ok\(\) then return null; end if;/, 'backup codes only after the second step');
  assert.match(sql, /update public\.parent_backup_codes set used_at = now\(\) where id = b;/);
  assert.match(sql, /code_hash text not null check \(code_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/, 'kept as hashes');
});

test('done when 3: Trust this device for 30 days; Forget makes it ask again', () => {
  assert.match(block, /Trust this device for \$\{\(s2\.status && s2\.status\.trust_days\) \|\| 30\} days/);
  assert.match(block, /trust: true/);
  assert.match(sql, /select \* into d from public\.parent_devices where user_id = u and mark_hash = public\.signin_sha\(p_mark\) and trusted_until > now\(\);/);
  assert.match(sql, /update public\.parent_devices set trusted_until = null where user_id = auth\.uid\(\) and \(p_id is null or id = p_id\);/);
  assert.match(sql, /mark_hash text not null unique/, 'only a hash of the device mark');
});

test('done when 4: turning a safety control off asks for step 2; turning it on does not', () => {
  assert.match(block, /portalSafe = async \(row, from, to\) => !portalLessSafe\(row, from, to\) \|\| await askAgain\(\);/);
  // the website's rule: playing together on is less safe; off is safer
  const lessSafe = new Function(admin.slice(admin.indexOf('function portalLessSafe'), admin.indexOf('const onOff')) + '\nreturn portalLessSafe;')();
  const list = JSON.parse(read('www/data/portal.json'));
  const row = id => list.rows.find(r => r.id === id);
  assert.equal(lessSafe(row('together'), 'off', 'on'), true); assert.equal(lessSafe(row('together'), 'on', 'off'), false);
  assert.equal(lessSafe(row('day_limit'), 100, 0), true); assert.equal(lessSafe(row('trading'), false, true), true);
  assert.match(block, /if \(await askAgain\(\)\) location\.href = '\/delete-my-data\.html';/);
  assert.match(block, /if \(a === 'codes'\) \{ if \(!\(await askAgain\(\)\)\) return;/); assert.match(block, /if \(a === 'restep'\) \{ if \(!\(await askAgain\(\)\)\) return;/);
});

test('done when 5: security emails for a new device and a safety control turned off; no setting turns them off', () => {
  assert.match(sql, /insert into public\.security_mail_queue \(user_id, what, device\) values \(u, 'new_device', dev\);/);
  assert.match(sql, /create trigger security_mail_trigger after insert on public\.parent_changes/);
  assert.match(sql, /select cron\.schedule\('parent-signin', '\*\/5 \* \* \* \*'/);
  const q = { what: 'safety_off', detail: 'together:on', device: 'tablet', at: Date.UTC(2026, 11, 2, 20) };
  const m = L.securityEmail({ to: 'grown-up@example.com', q });
  assert.deepEqual(L.checkMail(m), []);
  assert.equal(m.subject, 'A safety control was changed');
  assert.match(m.text, /Playing together was changed to On on a tablet/);
  const n = L.securityEmail({ to: 'grown-up@example.com', q: { what: 'new_device', device: 'phone', at: Date.now() } });
  assert.deepEqual(L.checkMail(n), []); assert.match(n.text, /signed in on a phone we had not seen before/);
  for (const mail of [m, n]) { assert.doesNotMatch(mail.html, /<img/i); assert.deepEqual([...mail.html.matchAll(/href="([^"]+)"/g)].map(x => x[1]), [L.ACCOUNT_URL]); }
  for (const mail of [m, n]) assert.ok(!mail.headers && !/unsubscribe/i.test(mail.html + mail.text), 'security emails cannot be turned off');
  // the emailed code: 6 digits, its hash only is kept
  const c = L.makeCode(n => crypto.getRandomValues(new Uint8Array(n)));
  assert.match(c, /^\d{6}$/);
  assert.deepEqual(L.checkMail(L.codeEmail({ to: 'a@example.com', code: c })), []);
  assert.match(fn, /code_hash: await sha\(codeHashText\(user\.id, code\)\)/);
  assert.match(sql, /c\.code_hash <> public\.signin_sha\(u::text \|\| ':' \|\| coalesce\(p_code, ''\)\)/, 'the same hash as the server function');
  assert.match(block, /We could not send the email\. Use your app or a backup code\./);
});

test('done when 6: the owner\'s Sign-in help shows events with outcomes and no codes, and Reset the second step makes them set up again', () => {
  assert.match(admin, /<b>Sign-in help \(owner only\)<\/b>/);
  assert.match(admin, /\$\('signinHelpCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\);/);
  assert.equal(admin.indexOf('id="signinHelpCard"') > admin.indexOf('<section id="partOwner"'), true, 'in Owner admin');
  assert.match(sql, /create or replace function public\.signin_help\(p_email text\) returns jsonb[\s\S]*?if coalesce\(auth\.jwt\(\) ->> 'email', ''\) <> 'yammay@gmail\.com' then return null; end if;\n  insert into public\.signin_lookups \(what\) values \('look-up'\);/);
  assert.match(sql, /delete from auth\.mfa_factors where user_id = u;\n    delete from public\.parent_step2 where user_id = u;/);
  assert.doesNotMatch(sql.slice(sql.indexOf('function public.signin_help('), sql.indexOf('function public.signin_help_act')), /code_hash|mark_hash/, 'no codes in Sign-in help');
});

test('rules: 5 wrong codes rest 15 minutes; numbers are owner settings; records hold the outcome only; listed and explained', () => {
  assert.match(sql, /if r\.wrong >= public\.signin_num\('signin_tries', 5\) then/);
  assert.match(sql, /until = now\(\) \+ make_interval\(mins => public\.signin_num\('signin_rest', 15\)\)/);
  assert.match(block, /Too many tries\. Please try again a little later\./);
  for (const k of ['signin_trust', 'signin_tries', 'signin_rest', 'signin_code_min', 'signin_backup', 'signin_days']) assert.match(admin, new RegExp(`\\['${k}', 'signin',`));
  assert.match(block, /detail: `\$\{outcome\} web \$\{signinDevice\(\)\}`/);
  assert.match(read('docs/EVENTS.md'), /\| `parent_signin` \|/);
  assert.match(read('www/privacy.html'), /<td>Parent sign-in security \(since 0\.6\.150\)<\/td>/);
  assert.match(read('docs/migrations/README.md'), /0038_signin_security\.sql/);
});

test('done when 7: the guide and the release notes', () => {
  const guide = read('www/how-to-play.html');
  assert.ok(guide.includes('Signing in at dreneric.com/parents takes two steps. First sign in with Google or a code we email you.'));
  assert.match(read('build/prototype-3d-v7.html'), /'Grown-ups: signing in to the parent portal now takes two steps, and Account shows every device that is signed in\.'/);
});

// 0.6.181 (Nick's reports of 6 Dec 2026): the QR picture's tag broke (raw SVG in src="..."), the Trust tick sat far from its
// words, and the second step looked like being asked to sign in again after Open parent portal in the game.
test('0.6.181: the QR is one picture with an encoded address, whatever form the sign-in service gives it', () => {
  const escSrc = admin.slice(admin.indexOf('const esc = '), admin.indexOf('\n', admin.indexOf('const esc = ')));
  const qrSrc = new Function(escSrc + '\n' + block.slice(block.indexOf('const qrSrc'), block.indexOf('const s2Btn')) + '\nreturn qrSrc;')();
  const svg = '<?xml version="1.0" encoding="utf-8" ?><svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect x="0" y="0" width="1" height="1"/></svg>';
  for (const given of ['data:image/svg+xml;utf-8,' + svg, svg, 'data:image/svg+xml;charset=utf-8,' + svg]) {
    const src = qrSrc(given);
    assert.doesNotMatch(src, /["<>]/, 'nothing in the address can end the attribute or start a tag');
    assert.ok(src.startsWith('data:image/svg+xml;charset=utf-8,'));
    assert.equal(decodeURIComponent(src.slice(src.indexOf(',') + 1)), svg);
    // the whole tag stays one img
    const tag = `<img alt="QR code for your authenticator app" src="${src}" width="180" height="180">`;
    assert.equal((tag.match(/</g) || []).length, 1); assert.equal((tag.match(/"/g) || []).length, 8);
  }
  assert.equal(qrSrc('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA', 'a picture address that is already safe is kept');
});

test('0.6.181: the Trust tick sits beside its words (not stretched by the page-wide input width)', () => {
  assert.match(read('www/site.css'), /input,select,textarea\{width:100%/, 'the site look (SPEC-098) gives inputs the full width, so the tick must undo it');
  assert.match(block, /<label class="muted" style="display:flex;align-items:center;gap:8px;[^"]*"><input type="checkbox" id="s2trust" style="width:auto;min-height:0;margin:0;flex:none"/);
});

test('0.6.181: the second step says the grown-up is already signed in; the game says what the portal will ask', () => {
  assert.match(block, /who: session\.user\.email \|\| ''/);
  assert.match(block, /You are signed in as \$\{esc\(s2\.who\)\}\. The parent portal asks for one more step on each new device/);
  // the step itself is still required before any part (SPEC-068): unchanged
  assert.match(block, /if \(st\.done\) return true;/);
  const game = read('build/prototype-3d-v7.html');
  assert.match(game, /document\.getElementById\('parentLink'\)\.href = '\/admin\.html';/, 'same site as the game, so the sign-in is shared');
  assert.match(game, /<div id="parentLinkNote"[^>]*>\$\{txtG\('Opens the parent portal on the website, signed in with the same account\. The first time on each device, it asks for a second step/);
});

// 0.6.183 (Nick's report of 6 Dec 2026: the safety email said "A control was changed to On" and "Questions: drenerics@gmail.com", the old address)
test('0.6.183: every key the database can send names its control; grown-up emails give the support inbox', () => {
  const migs = fs.readdirSync(path.join(root, 'docs/migrations')).filter(f => /^\d{4}.*\.sql$/.test(f)).sort();
  const last = migs.map(f => read('docs/migrations/' + f)).filter(t => t.includes('function public.signin_less_safe')).pop();
  const body = last.slice(last.indexOf('function public.signin_less_safe'), last.indexOf('else false end', last.indexOf('function public.signin_less_safe')));
  const keys = new Set([...body.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).filter(k => !['off', 'on', 'high', 'true', 'false', 'gentle', 'bold', 'daring', 'choose', '0', '200', 'all', 'each'].includes(k)));
  assert.ok(keys.has('leaderboard_on') && keys.has('dungeons_on'));
  for (const k of keys) assert.ok(L.WORDS[k], 'no name for ' + k + ' in the security email');
  const m = L.securityEmail({ to: 'p@example.com', q: { what: 'safety_off', detail: 'leaderboard_on:true', device: 'computer', at: '2026-12-06T17:08:00Z' } });
  assert.match(m.text, /^A safety control was changed\n\nLeaderboards was changed to On on a computer, on /);
  assert.match(L.securityEmail({ to: 'p@example.com', q: { what: 'safety_off', detail: 'play_bedtime:1260', at: '2026-12-10T17:08:00Z' } }).text, /Play time, bedtime was changed to 9:00 pm/);   // SPEC-092
  assert.match(L.securityEmail({ to: 'p@example.com', q: { what: 'safety_off', detail: 'play_mins:{0,60,60,60,60,60,0}', at: '2026-12-10T17:08:00Z' } }).text, /Sun no limit, Mon 60 min/);
  assert.match(L.securityEmail({ to: 'p@example.com', q: { what: 'safety_off', detail: 'dungeon_max:daring', at: '2026-12-06T17:08:00Z' } }).text, /How intense dungeons can be was changed to Daring/);
  for (const f of ['parent-signin', 'parent-email', 'grownup-pin']) {
    const t = read(`docs/functions/${f}/logic.mjs`);
    assert.match(t, /export const CONTACT_EMAIL = 'support@send\.dreneric\.com';/, f);
    assert.doesNotMatch(t.replace(/\/\/.*$/gm, ''), /drenerics@gmail\.com/, f + ' still gives the old address');
  }
  assert.match(m.text, /Questions: support@send\.dreneric\.com\.$/);
  assert.equal(m.reply_to, 'support@send.dreneric.com');
});

test('0.6.207: setting up the app keeps its key until the grown-up leaves the set-up (Nick\'s report of 8 Dec 2026)', () => {
  const p = read('www/parents.mjs');
  // an auth event (tab back in view, session refresh, a passed code) must not start the second step over while it is open
  assert.match(p, /onAuthStateChange\(\(_evt, session\) => \{[^\n]*s2Keep\(session\)\) return;[^\n]*load\(\)/);
  assert.match(p, /const s2Keep = session => !!\(s2 && s2\.uid && session && session\.user && s2\.uid === session\.user\.id\)/);
  assert.match(p, /who: session\.user\.email \|\| '', uid: session\.user\.id \}/);
  // one set-up at a time, a new picture on request, and unfinished set-ups dropped when leaving
  assert.match(p, /if \(s2\.enrolling\) return;/);
  assert.match(p, /status !== 'verified'\) await sb\.auth\.mfa\.unenroll/);
  assert.match(p, /s2Btn\('new-key', 'Start again with a new picture', true\)/);
  assert.match(p, /a === 'setup-app' \|\| a === 'new-key'\) return s2SetupApp\(\)/);
  assert.match(p, /if \(a === 'signout'\) \{ await s2DropSetup\(\);/);
  assert.match(p, /if \(a === 'setup-email'\) \{ await s2DropSetup\(\);/);
  // only 6 numbers go to the sign-in service; an empty box is answered on the page
  assert.match(p, /digits\.length !== 6\) \{ s2\.msg = 'Please type the 6 numbers your app shows\.'/);
  assert.match(p, /challengeAndVerify\(\{ factorId: fid, code: digits \}\)/);
});

test('0.6.207: s2Keep keeps the open second step for the same account only', () => {
  const p = read('www/parents.mjs');
  const src = p.match(/const s2Keep = [^\n]+/)[0];
  const body = src.replace('const s2Keep = ', '').replace(/;\s*$/, '');
  const run = (s2, session) => new Function('s2', 'session', `return (${body})(session)`)(s2, session);
  assert.equal(run({ uid: 'a', mode: 'setup-app' }, { user: { id: 'a' } }), true);
  assert.equal(run({ uid: 'a' }, { user: { id: 'b' } }), false);
  assert.equal(run(null, { user: { id: 'a' } }), false);
  assert.equal(run({ mode: 'again' }, { user: { id: 'a' } }), false);
});

test('0.6.210: the set-up checks the code against its own key before sending (RFC 6238 vectors, clock off, other key)', async () => {
  const p = read('www/parents.mjs');
  const blk = p.slice(p.indexOf('// ---- Set-up code check on the page (0.6.210'), p.indexOf('// ---- end of set-up code check on the page ----'));
  const { totpAt, totpWhich, totpIssuer } = new Function(blk + '\nreturn { totpAt, totpWhich, totpIssuer };')();
  const b32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';   // RFC 6238's SHA-1 key "12345678901234567890"
  assert.equal(await totpAt(b32, Math.floor(59 / 30)), '287082');
  assert.equal(await totpAt(b32, Math.floor(1111111109 / 30)), '081804');
  assert.equal(await totpAt(b32, Math.floor(1234567890 / 30)), '005924');
  const now = 1765251600000, step = Math.floor(now / 30000);
  assert.equal(await totpWhich(b32, await totpAt(b32, step), now), 'ok');
  assert.equal(await totpWhich(b32, await totpAt(b32, step + 1), now), 'ok');
  assert.deepEqual(await totpWhich(b32, await totpAt(b32, step + 20), now), { off: 10 });
  assert.deepEqual(await totpWhich(b32, await totpAt(b32, step - 10), now), { off: -5 });
  assert.equal(await totpWhich('JBSWY3DPEHPK3PXP', await totpAt(b32, step), now), 'other');
  assert.match(totpIssuer(new Date(2026, 11, 9, 22, 5)), /^Drenerics 9 Dec 22\.05$/);
  // a mismatch is answered on the page and never sent (it is not a wrong try); the entry's name is shown
  assert.match(p, /if \(w === 'other'\) \{ s2\.msg = `Those numbers are not from this picture\.[^`]*This did not count as a wrong try\.`; return drawStep2\(\); \}/);
  assert.match(p, /mfa\.enroll\(\{ factorType: 'totp', issuer,/);
  assert.match(p, /In your app it is called <b>\$\{esc\(s2\.issuer\)\}<\/b>/);
  assert.ok(p.indexOf("if (w === 'other')") < p.indexOf('challengeAndVerify({ factorId: fid, code: digits })'));
});

test('0.6.210: wrong codes count only within the rest window (migration 0051)', () => {
  const m = read('docs/migrations/0051_signin_wrong_window.sql');
  assert.match(m, /parent_signin_rest\.last_wrong < now\(\) - win then 1 else parent_signin_rest\.wrong \+ 1 end/);
  assert.match(m, /revoke all on function public\.signin_wrong\(uuid, text\) from public, anon, authenticated;/);
});

test('0.6.211: no lock while the app is set up (Nick, 9 Dec 2026); sign-in with a second step keeps it', () => {
  const p = read('www/parents.mjs');
  assert.match(p, /rest = !!st\.method && s2\.mode !== 'setup-app' && st\.rest_until && Date\.parse\(st\.rest_until\) > Date\.now\(\);/);
  assert.match(p, /if \(kind === 'app' && s2\.mode !== 'setup-app'\) \{ const \{ data \} = await sb\.rpc\('signin_app_wrong'/);
});

test('0.6.212: the first-step code is emailed by parent-signin (one a minute, 5 an hour), never by the sign-in service', async () => {
  const L = await import('../../docs/functions/parent-signin/logic.mjs');
  const now = 1765251600000;
  assert.equal(L.step1Allowed([], now), 'ok');
  assert.equal(L.step1Allowed([now - 30e3], now), 'wait');
  assert.equal(L.step1Allowed([now - 61e3], now), 'ok');
  assert.equal(L.step1Allowed([1, 2, 3, 4, 5].map(i => now - i * 300e3), now), 'hour');
  assert.equal(L.step1Allowed([1, 2, 3, 4, 5].map(i => now - 3600e3 - i), now), 'ok');
  assert.equal(L.step1Address('  Nick@Example.COM '), 'nick@example.com');
  assert.equal(L.step1Address('not an email'), null);
  const m = L.signinEmail({ to: 'a@b.co', code: '123456' });
  assert.deepEqual(L.checkMail(m), []);
  assert.match(m.subject, /123456/); assert.match(m.text, /123456/); assert.ok(!/href=/.test(m.html), 'no link: the code is the way in');
  const fn = read('docs/functions/parent-signin/index.ts');
  assert.match(fn, /if \(!user && !body\.create\) return json\(\{ ok: true \}\);/);
  assert.match(fn, /generateLink\(\{ type: 'magiclink', email/);
  assert.ok(fn.indexOf('step1Allowed(times, now)') < fn.indexOf('generateLink('), 'the limit is checked before a new code replaces the last one');
  for (const f of ['www/parents.mjs', 'www/delete-my-data.html']) assert.ok(!read(f).includes('signInWithOtp'), f);
});

test('0.6.215: two-step sign-in is optional (Nick, 9 Dec 2026: "Fully optional"): turned on in Account; migration 0052', () => {
  const p = read('www/parents.mjs');
  assert.match(p, /if \(st\.done\) return true;\n[^\n]*\n[^\n]*\n  if \(!st\.method\) \{ s2Status\.done = true; return true; \}/);
  assert.match(p, /<button data-sec="turnon">Turn on two-step sign-in<\/button>/);
  assert.match(p, /if \(a === 'turnon'\) \{/);
  assert.match(p, /if \(a === 'cancel'\) \{ await s2DropSetup\(\);/);
  const m = read('docs/migrations/0052_step2_optional.sql');
  assert.match(m, /or \(auth\.uid\(\) is not null and not exists \(select 1 from public\.parent_step2 where user_id = auth\.uid\(\)\)\)/);
});

// website, after 0.6.300 (Nick's report of 11 Dec 2026): "Second step / Type the 6 numbers from your authenticator app" did not say this was
// set up earlier nor which entry to open, so it felt like a wall. The step stays required; the words now explain it.
test('Website after 0.6.300: the app step says it was set up earlier, names the entry to open, and points to backup codes and a lost phone', () => {
  const part = admin.slice(admin.indexOf('// ---- Which app entry to open (website, after 0.6.300'), admin.indexOf('// ---- end of which app entry to open ----'));
  assert.ok(part.length > 500, 'the block is there');
  const issuer = admin.slice(admin.indexOf('function totpIssuer('), admin.indexOf('// ---- end of set-up code check on the page ----'));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const run = new Function('esc', 'sb', `let s2 = null; const drawStep2 = () => {};\n${issuer}\n${part}\nreturn { s2EntryOf, s2AppHelp, S2_NO_PHONE, set: v => { s2 = v; } };`);
  const P = run(esc, null);
  // the entry's name comes from the set-up's own moment, the same way it was made (totpIssuer)
  const ms = new Date(2026, 11, 9, 22, 39, 5).getTime();
  const e = P.s2EntryOf({ friendly_name: 'Drenerics parent portal ' + ms });
  assert.deepEqual(e, { since: '9 Dec 2026', name: 'Drenerics 9 Dec 22.39' });
  // set-ups before 0.6.210 had an entry called just "Drenerics": no made-up name for them
  const old = P.s2EntryOf({ friendly_name: 'Drenerics parent portal ' + new Date(2026, 11, 3, 10, 0).getTime() });
  assert.equal(old.name, null); assert.equal(old.since, '3 Dec 2026');
  assert.equal(P.s2EntryOf({ friendly_name: 'something else', created_at: '2026-12-05T12:00:00Z' }).name, null);
  assert.equal(P.s2EntryOf({}), null);
  P.set({ entry: e });
  const h = P.s2AppHelp();
  assert.match(h, /You turned on two-step sign-in with an authenticator app on 9 Dec 2026/);
  assert.match(h, /Find the entry called <b>Drenerics 9 Dec 22\.39<\/b>/);
  P.set({});
  assert.match(P.s2AppHelp(), /authenticator app earlier/); assert.match(P.s2AppHelp(), /<b>Drenerics<\/b>.*the newest/);
  assert.match(P.S2_NO_PHONE, /backup codes you saved/); assert.match(P.S2_NO_PHONE, /I lost my phone/);
  // the step is still required (no skip), and the app screen uses the help and the no-phone line
  assert.match(block, /if \(st\.done\) return true;/);
  assert.match(block, /s2AppHelp\(\)\) \+\n      `<div class="row">\$\{s2Code\('s2code'\)\}\$\{s2Btn\('verify-app', 'Continue'\)\}/);
  assert.match(block, /S2_NO_PHONE \+ `<div class="row" style="margin-top:6px">\$\{s2Btn\('backup', 'Use a backup code', true\)\}\$\{s2Btn\('lost', 'I lost my phone', true\)\}/);
  assert.match(block, /if \(st\.method === 'app'\) s2AppEntry\(\);/);
  assert.doesNotMatch(part, /sb\.rpc|insert\(|logEvent/, 'nothing new is sent or recorded');
});
