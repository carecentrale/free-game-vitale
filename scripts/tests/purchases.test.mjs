// Purchase history, receipts and refunds for grown-ups (0.6.158, SPEC-080 v3, migration 0042).
// Run:  node --test scripts/tests/purchases.test.mjs
// The database rules were checked live in a rolled-back transaction (docs/migrations/README.md); here: the migration as
// written, the website's Purchases card and receipt, the owner's card, the game's one row, the help articles and pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { helpList } from '../site-pages.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('www'), sql = read('docs/migrations/0042_purchases.sql');
const block = admin.slice(admin.indexOf('// ---- Purchases, receipts and refunds (0.6.158, SPEC-080) ----'), admin.indexOf('// ---- end of purchases ----'));

test('done when 1: a line has date, item, game, price as charged, who approved and how, and the state', () => {
  assert.ok(block.length > 2000);
  assert.match(block, /<tr><th>When<\/th><th>What<\/th><th>Game<\/th><th>Price<\/th><th>Approved<\/th><th>State<\/th><\/tr>/);
  assert.deepEqual(Object.values(eval('(' + block.match(/const PURCH_STATE = (\{[^}]+\})/)[1] + ')')), ['Pending', 'Paid', 'Refund asked', 'Refunded', 'Refused by the budget']);
  assert.match(block, /const PURCH_HOW = \{ signin: 'PIN and sign-in', pin: 'PIN, inside the budget' \};/);
  assert.match(block, /Spent this month: <b>/); assert.match(block, /\['month', 'This month'\], \['three', 'Last 3 months'\], \['year', 'This year'\], \['all', 'All'\]/);
  assert.match(admin, /<div class="card" id="purchasesCard"><b>Purchases \(real money\)<\/b>/);
  // written only on the server: the grown-up can read their own rows, never write them
  assert.match(sql, /revoke all on public\.purchases from anon, authenticated;\ngrant select on public\.purchases to authenticated;/);
  assert.match(sql, /create policy "own purchases read" on public\.purchases for select to authenticated using \(auth\.uid\(\) = user_id\);/);
});

test('done when 2 and 3: the receipt has every field and prints; Download saves a CSV', () => {
  for (const f of ['Google Play order number', 'Date and time', 'Item', 'What it gives', 'Price', 'Tax', 'Total', 'Paid through Google Play', 'Approved by', 'State']) assert.ok(block.includes(f), f);
  assert.match(block, /S\.name \|\| 'Adventurers of Drenerics'/); assert.match(block, /S\.address/);
  assert.match(sql, /'address', \(select value from public\.owner_text_settings where key = 'mail_address'\)/);
  assert.match(block, /if \(a === 'print'\) return window\.print\(\);/);
  assert.match(read('www/parents.css'), /@media print\{body \*\{visibility:hidden\}#receipt,#receipt \*\{visibility:visible\}/);
  assert.match(block, /'Date,Order number,Item,Game,Currency,Price,Tax,Total,Approved,State'/);
  assert.match(block, /new Blob\(\[csv\], \{ type: 'text\/csv' \}\)/); assert.match(block, /link\.download = 'drenerics-purchases\.csv'/);
});

test('done when 4 and 5: inside 48 hours Google Play\'s page; after, the reasons form to the owner; a refund marks the receipt and Spent goes down', () => {
  assert.match(block, /Google Play handles refunds in the first \$\{PURCH\.window\} hours\./);
  assert.match(block, /const REFUND_PLAY_URL = 'https:\/\/support\.google\.com\/googleplay\/answer\/15574897';/);
  assert.match(block, /type="radio" name="refundWhy"/); assert.doesNotMatch(block, /<textarea|type="text"/, 'no free text');
  assert.match(sql, /if coalesce\(p\.paid_at, p\.created_at\) > now\(\) - make_interval\(hours => hrs\) then return 'play'; end if;/);
  assert.match(sql, /insert into public\.refund_requests \(purchase_id, user_id, reason\) values \(p\.id, auth\.uid\(\), p_reason\);/);
  assert.match(admin, /<b>Refund requests \(owner only\)<\/b>/); assert.match(admin, /\$\('refundCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  assert.match(sql, /update public\.purchases set state = 'refunded', refunded_at = coalesce\(refunded_at, now\(\)\)/);
  assert.match(sql, /where p\.user_id = u and p\.state in \('paid', 'refund_asked'\)/, 'pending and refunded purchases do not count in Spent');
});

test('done when 6: the Refunds article has every point and is linked from receipts, Account, the footer, privacy and terms', () => {
  const H = helpList(), r = H.articles.find(a => a.id === 'refunds'), t = r.text.join(' ');
  assert.ok(!r.hidden && r.path === '/help/refunds/');
  for (const p of ['Google Play', 'first 48 hours', 'parent portal', 'within 14 days, once per family per year', 'did not arrive or does not work is always refunded', 'taken back', 'reply time', 'support@send.dreneric.com', 'announced in What is new'])
    assert.ok(t.includes(p), p);
  assert.match(read('www/help/refunds/index.html'), /Last changed/);
  assert.match(block, /How refunds work: <a href="\/help\/refunds\/">Help, Refunds<\/a>/);
  assert.match(admin, /How refunds work: <a href="\/help\/refunds\/">Help, Refunds<\/a>\.<\/div><\/div>`/);
  assert.match(read('www/index.html'), /<a href="\/help\/refunds\/">Refunds<\/a>/, 'footer');
  assert.match(read('www/privacy.html'), /<a href="\/help\/refunds\/">Refunds<\/a>/); assert.match(read('www/terms.html'), /<a href="\/help\/refunds\/">Refunds<\/a>/);
});

test('done when 7 and 8: the game shows no purchase list; one row opens the portal; nothing on a child\'s screen; one link out', () => {
  assert.match(game, /purchases: \{ url: 'https:\/\/dreneric\.com\/parents#purchases' \}/);
  assert.match(game, /const ok = await openOutside\('purchases'\);/);
  assert.match(game, /'<div id="pPurchases"/);
  assert.doesNotMatch(game.replace(game.slice(game.indexOf('const OUTSIDE_PAGES'), game.indexOf('const OUTSIDE_PAGES') + 300), ''), /order_id|refund_ask|from\('purchases'\)/, 'no purchase list in the game');
  assert.match(admin, /const toPurchases = id === 'purchases';/);
  const outside = [...block.matchAll(/https?:\/\/[^'"`\s]+/g)].map(m => m[0]);
  assert.deepEqual([...new Set(outside)], ['https://support.google.com/googleplay/answer/15574897'], 'the only link out is Google Play\'s refund page');
});

test('done when 9 and 10: purchase_history is listed; the guide and release notes show the feature; keep period and Delete my data', () => {
  assert.match(read('docs/EVENTS.md'), /\| `purchase_history` \|/);
  assert.match(read('www/how-to-play.html'), /Every real-money purchase is listed in the parent portal on the website under Activity, Purchases, with a receipt you can print\./);
  assert.match(game, /'Grown-ups: see every purchase with a receipt in the parent portal, and ask for a refund from there\.'/);
  assert.match(sql, /kept_until date not null default \(make_date\(extract\(year from now\(\)\)::int \+ 6, 12, 31\)\)/);
  assert.match(sql, /if new\.user_id is null and old\.user_id is not null then new\.game_name := null; new\.approved_by := null; new\.approved_mask := null;/);
  assert.match(read('www/privacy.html'), /<td>Purchases \(since 0\.6\.158\)<\/td>/);
  assert.match(game, /\['refund_window_hours', 'purchases', 48, 1, 168\], \['purchase_lines', 'purchases', 4, 2, 20\]/);
});
