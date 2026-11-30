// Emails to parents: CAN-SPAM and CASL rules (30 Nov 2026), and the privacy page's provider and email sections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEmail, checkEmail, FROM_ADDRESS, CONTACT_EMAIL } from '../../docs/functions/parent-email/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const privacy = fs.readFileSync(path.join(root, 'www/privacy.html'), 'utf8');
const providers = fs.readFileSync(path.join(root, 'www/providers.html'), 'utf8');
const base = { kind: 'report', to: 'parent@example.com', lines: ['This week: 3 worlds visited, 120 gems found.'], unsubscribeUrl: 'https://dreneric.com/unsubscribe?t=abc' };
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
