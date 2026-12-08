// Emails to parents: CAN-SPAM and CASL rules (30 Nov 2026), and the privacy page's provider and email sections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEmail, checkEmail, FROM_ADDRESS, CONTACT_EMAIL, reportDue, reportLines, reportParts, rangeWords, diarySummary, playWords, requestLines, unsubChange, unsubPage, verifiedAddress, emailsOn } from '../../docs/functions/parent-email/logic.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const privacy = fs.readFileSync(path.join(root, 'www/privacy.html'), 'utf8');
const providers = fs.readFileSync(path.join(root, 'www/providers.html'), 'utf8');
const base = { kind: 'report', to: 'parent@example.com', lines: ['This week: 3 worlds visited, 120 gems found.'], pageUrl: unsubPage('u1', 'report', 'abc'), oneClickUrl: 'https://x.supabase.co/functions/v1/parent-email?u=u1&k=report&t=abc' };
const ok = { kind: 'report', consent: { email_reports: 'weekly' }, toIsParent: true };

test('every parent email identifies us, gives contact details and a mailing address, and has one-click unsubscribe', () => {
  const m = buildEmail({ ...base, address: 'PO Box 1, Toronto ON' });
  assert.match(m.from, new RegExp('^Adventurers of Drenerics <' + FROM_ADDRESS + '>$'));
  assert.equal(m.reply_to, CONTACT_EMAIL);
  assert.match(m.text, /Our mailing address: PO Box 1, Toronto ON/);
  assert.match(m.html, /Unsubscribe<\/a> \(no sign-in needed\)/);
  assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual(checkEmail(m, ok), []);
});

test('nothing is sent without a mailing address, without the parent turning it on, or to anyone but the parent', () => {
  assert.ok(checkEmail(buildEmail({ ...base, address: '' }), ok).some(p => /mailing address/.test(p)));
  const m = buildEmail({ ...base, address: 'PO Box 1, Toronto ON' });
  assert.ok(checkEmail(m, { ...ok, consent: { email_reports: 'off' } }).includes('the parent has not turned this email on'));
  assert.ok(checkEmail(m, { ...ok, consent: null }).includes('the parent has not turned this email on'));
  assert.ok(checkEmail(m, { ...ok, toIsParent: false }).includes('the address is not a signed-in parent account'));
  const r = buildEmail({ ...base, kind: 'request', address: 'PO Box 1, Toronto ON' });
  assert.deepEqual(checkEmail(r, { kind: 'request', consent: { email_requests: true }, toIsParent: true }), []);
  assert.ok(checkEmail(r, { kind: 'request', consent: { email_requests: false }, toIsParent: true }).length);
});

test('no ads or offers in a parent email, and no misleading subject', () => {
  const m = buildEmail({ ...base, lines: ['Upgrade to premium: 50% discount!'], address: 'PO Box 1' });
  assert.ok(checkEmail(m, ok).includes('promotional words in a parent email'));
  const n = buildEmail({ ...base, address: 'PO Box 1' }); n.subject = 'RE: your account';
  assert.ok(checkEmail(n, ok).includes('misleading subject'));
});

test('privacy page: providers described by kind with fixed rules, current list on its own page; emails to parents explained', () => {
  for (const k of ['Hosting and delivery', 'Database and server', 'Sign-in', 'App stores', 'Email delivery', 'AI writing tools']) assert.match(privacy, new RegExp('<td>' + k + '</td>'), k);
  assert.match(privacy, /never for its own advertising or marketing, and never sell it/);
  assert.match(privacy, /Children's information never goes to an email or AI provider/);
  assert.match(privacy, /does not change this policy: we add it to the <a href="\/providers.html">/);
  assert.match(privacy, /<h2 id="emails">Emails we send to parents<\/h2>/);
  assert.match(privacy, /one-click unsubscribe link, which works without signing in/);
  assert.match(privacy, /No ads, offers or promotions, ever/);
  for (const k of ['Hosting and delivery', 'Database and server', 'Sign-in', 'App stores', 'Email delivery', 'AI writing tools'])
    assert.match(providers, new RegExp('data-label="Kind">' + k + '<'), 'every kind on the providers page is described in the policy: ' + k);
  for (const m of providers.matchAll(/data-label="Kind">([^<]+)</g)) assert.match(privacy, new RegExp('<td>' + m[1] + '</td>'), 'a provider of a kind the policy does not describe: ' + m[1]);
  assert.match(providers, /<td>Resend<\/td>/);
});

test('no email shows the owner sign-in address', () => {
  const m = buildEmail({ ...base, address: '4725 Gouin East. Contact: yammay@gmail.com' });
  assert.ok(checkEmail(m, ok).includes("the owner's sign-in address is in the email"));
});

test('reports go out at 18:00 Toronto time: daily every day, weekly on Sunday, monthly on the last day', () => {
  const at = s => Date.parse(s);   // Toronto is UTC-5 in winter
  assert.equal(reportDue('daily', at('2026-12-02T23:10:00Z')), 'daily:2026-12-02');
  assert.equal(reportDue('daily', at('2026-12-02T22:10:00Z')), null);
  assert.equal(reportDue('weekly', at('2026-12-06T23:10:00Z')), 'weekly:2026-12-06');   // a Sunday
  assert.equal(reportDue('weekly', at('2026-12-05T23:10:00Z')), null);
  assert.equal(reportDue('monthly', at('2026-12-31T23:10:00Z')), 'monthly:2026-12');
  assert.equal(reportDue('monthly', at('2026-12-30T23:10:00Z')), null);
});

test('the report: game words and counts only, the same sums as the parent portal', () => {
  const now = Date.parse('2026-12-02T23:10:00Z'), t = now - 3600e3;
  const save = { gems: { log: [[t, 30, 'monster'], [t, -12, 'tailor:cape_red'], [t, -5, 'trade:x'], [t, 99, 'start'], [now - 3 * 86400e3, 40, 'quiz']] } };
  const L = reportLines(save, 2, 'daily', now);
  assert.match(L[0], /Gems found: 30\. Gems spent: 12\./);
  assert.match(L.join(' '), /Trades: 1\./);
  assert.match(L.join(' '), /Most bought: Tailor: cape red/);
  assert.match(L.join(' '), /2 requests are waiting/);
  assert.match(reportLines(save, 0, 'weekly', now)[0], /Gems found: 70/);
  assert.match(requestLines({ label: 'Red cape', gems: 75 })[0], /Your child asked: Red cape \(75 gems\)/);
});

test('unsubscribe turns the right email off; the server, migration and page follow the rules', () => {
  assert.deepEqual(unsubChange('report'), { email_reports: 'off' });
  assert.deepEqual(unsubChange('request'), { email_requests: false });
  assert.deepEqual(unsubChange('all'), { email_reports: 'off', email_requests: false, email_limits: false });
  assert.equal(unsubChange('x'), null);
  const fn = fs.readFileSync(path.join(root, 'docs/functions/parent-email/index.ts'), 'utf8');
  assert.match(fn, /const problems = checkEmail\(mail/);
  assert.match(fn, /if \(problems\.length\) \{[^}]*return false; \}/);
  assert.match(fn, /Deno\.env\.get\('RESEND_API_KEY'\)/);
  assert.doesNotMatch(fn, /re_[A-Za-z0-9]{10,}/, 'no key in the source');
  const sql = fs.readFileSync(path.join(root, 'docs/migrations/0028_parent_emails.sql'), 'utf8');
  assert.match(sql, /revoke all on public\.parent_email_log from anon, authenticated/);
  assert.match(sql, /revoke all on function public\.parent_email_token_key\(\) from public, anon, authenticated/);
  const page = fs.readFileSync(path.join(root, 'www/unsubscribe.html'), 'utf8');
  assert.match(page, /<meta name="robots" content="noindex">/);
  assert.match(page, /No sign-in needed/);
});

test('emails go only to a proven sign-in address, and the owner switch stops everything', () => {
  assert.equal(verifiedAddress({ email: 'p@example.com', email_confirmed_at: '2026-11-30' }), 'p@example.com');
  assert.equal(verifiedAddress({ email: 'p@example.com', email_confirmed_at: null }), null, 'not proven');
  assert.equal(verifiedAddress({ email: 'p@example.com', email_confirmed_at: '2026-11-30', is_anonymous: true }), null);
  assert.equal(verifiedAddress({ email: '', email_confirmed_at: '2026-11-30' }), null);
  assert.equal(verifiedAddress(null), null);
  assert.ok(emailsOn('on')); assert.ok(!emailsOn('paused')); assert.ok(!emailsOn('')); assert.ok(!emailsOn(undefined));
  const fn = fs.readFileSync(path.join(root, 'docs/functions/parent-email/index.ts'), 'utf8');
  assert.match(fn, /if \(!allOn\) return json\(\{ ok: true, paused: true/);
  assert.match(fn, /return verifiedAddress\(data\?\.user\)/);
  const sql = fs.readFileSync(path.join(root, 'docs/migrations/0028_parent_emails.sql'), 'utf8');
  assert.match(sql, /check \(key <> 'parent_emails' or value in \('on', 'paused'\)\)/);
  const admin = portalPage('build');
  assert.match(admin, /\$\('parentEmailCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.doesNotMatch(admin, /<input[^>]*(email_to|parentEmailAddress)/, 'no field to type an address for the emails');
});

test('0.6.128: every report shows its dates; weekly is the last 7 days', () => {
  const now = Date.parse('2026-11-30T23:10:00Z');
  assert.equal(rangeWords('weekly', now), '24 to 30 November 2026');
  assert.equal(rangeWords('weekly', Date.parse('2026-12-03T23:10:00Z')), '27 November to 3 December 2026');
  assert.equal(rangeWords('weekly', Date.parse('2027-01-02T23:10:00Z')), '27 December 2026 to 2 January 2027');
  assert.equal(rangeWords('daily', now), '30 November 2026');
  assert.equal(rangeWords('monthly', now), 'November 2026 (1 to 30)');
  const m = buildEmail({ ...base, ...reportParts({}, 0, 'weekly', now), address: 'PO Box 1, Toronto ON' });
  assert.match(m.text, /^24 to 30 November 2026\n/);
  assert.match(m.html, /24 to 30 November 2026/);
});

test('0.6.128: play time and shared worlds come from the play diary: counts and world codes only', () => {
  const now = Date.parse('2026-11-30T23:10:00Z');
  const save = { pd: { '2026-11-20': { m: 300, w: { OLDW: 9 } }, '2026-11-28': { m: 65, w: { K7QP: 2 } }, '2026-11-30': { m: 95.5, w: { K7QP: 1, 'bad code': 4 } } } };
  const d = diarySummary(save, 'weekly', now);
  assert.equal(Math.round(d.minutes), 161, 'the 20th is outside the last 7 days');
  assert.deepEqual(d.worlds, [{ code: 'K7QP', days: 2, joined: 3 }]);
  assert.equal(playWords(161), '2 h 41 min'); assert.equal(playWords(45), '45 min');
  const p = reportParts(save, 0, 'weekly', now);
  assert.match(p.lines.join(' '), /Play time: 2 h 41 min/);
  assert.match(p.lines.join(' '), /Played in world K7QP on 2 days\. Friends joined 3 times/);
  assert.match(reportParts({}, 0, 'weekly', now).lines.join(' '), /No shared worlds in this time/);
});

test('0.6.128: the email has the warm menu look, works on phones and has a plain-text copy', () => {
  const now = Date.parse('2026-11-30T23:10:00Z');
  const m = buildEmail({ ...base, ...reportParts({ pd: { '2026-11-30': { m: 30 } } }, 1, 'weekly', now), address: 'PO Box 1, Toronto ON' });
  for (const c of ['#f6e3c6', '#9a6a3c', '#3aa83a']) assert.ok(m.html.includes(c), 'warm colour ' + c);
  assert.match(m.html, /max-width:600px/); assert.match(m.html, /role="presentation"/); assert.match(m.html, /name="viewport"/);
  assert.match(m.html, /Open the parent portal<\/a>/); assert.match(m.html, />Play time</); assert.match(m.html, /1 request is waiting/);
  assert.doesNotMatch(m.html, /<img|<script/);
  assert.ok(m.text.length > 50 && !/<[a-z]/i.test(m.text), 'plain text, no tags');
  assert.deepEqual(checkEmail(m, ok), []);
});

test('0.6.128: the game keeps a play diary in the save: minutes per day and world codes with join counts, 40 days', () => {
  const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
  const blk = game.slice(game.indexOf('// ---- Play diary (0.6.128) ----'), game.indexOf('// ---- end of play diary ----'));
  assert.ok(blk.length > 200);
  assert.match(game, /tr: tradeSave\(\), pd: diarySave\(\),/);
  assert.match(game, /diaryLoad\(saved\.pd\);/);
  assert.match(blk, /while \(days\.length > 40\)/);
  assert.doesNotMatch(blk, /playerName|heroName|logEvent/, 'no names, no new records sent');
  const api = new Function('torontoDay', 'activeSlot', 'worldId', 'localWorld', 'document', 'paused', 'setInterval',
    blk + '\nreturn { diaryAddMinutes, diaryWorld, diaryLoad, get: () => playDiary };')(ms => new Date(ms).toISOString().slice(0, 10), 0, 'K7QP', false, { hidden: false }, false, () => 0);
  api.diaryAddMinutes(0.5); api.diaryAddMinutes(0.5);
  api.diaryWorld(['a', 'b']); api.diaryWorld(['a']);
  const today = Object.values(api.get())[0];
  assert.equal(today.m, 1); assert.deepEqual(today.w, { K7QP: 2 }, 'each device counted once a day');
  api.diaryLoad({ '2026-11-30': { m: 5000, w: { K7QP: 3, '<x>': 1 } }, bad: { m: 1 } });
  assert.deepEqual(api.get(), { '2026-11-30': { m: 1440, w: { K7QP: 3 } } });
});
