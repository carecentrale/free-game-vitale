// The purchase engine, AI talk costs and the automatic AI cap (SPEC-082 v3, game 0.6.159, migration 0043).
// Run:  node --test scripts/tests/purchase-engine.test.mjs   (For grown-ups on screen is played in browser.test.mjs, "SPEC-082")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../../docs/functions/purchase-engine/logic.mjs';
import { portalPage } from './portal-page.mjs';

const root = new URL('../../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('www'), sql = read('docs/migrations/0043_purchase_engine.sql');
const fn = read('docs/functions/purchase-engine/index.ts'), events = read('docs/EVENTS.md'), pkg = JSON.parse(read('package.json'));
const help = JSON.parse(read('www/data/help.json')), portal = JSON.parse(read('www/data/portal.json'));
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const rules = between(game, '// ---- Purchase engine (0.6.159, SPEC-082) ----', '// ---- end of purchase engine ----');
const screen = between(game, '  // ---- Purchase engine on screen (0.6.159, SPEC-082) ----', '  // ---- end of purchase engine on screen ----');

test('builder question 3: Google Play billing through one Capacitor plugin, no outside purchase service', () => {
  assert.match(pkg.dependencies['@capgo/native-purchases'], /^\^8\./, 'version 8 matches Capacitor 8');
  assert.match(pkg.dependencies['@capacitor/core'], /^\^8\./);
  for (const s of [/revenuecat/i, /purchases-capacitor/, /stripe\.com|@stripe\/|Stripe\(/i]) assert.ok(!s.test(game) && !s.test(JSON.stringify(pkg)), String(s));   // 0.6.206: the game never talks to Stripe (only the owner's web_pay and stripe_tax rows, which the website and the server read)
  // one engine: only the on-screen block talks to the plugin, and only the server function talks to Google Play
  assert.equal(game.split('NativePurchases').length - 1, screen.split('NativePurchases').length - 1, 'the plugin is used in the engine block only');
  assert.ok(!game.includes('androidpublisher'), 'the game never calls Google Play itself');
  assert.match(fn, /androidpublisher\.googleapis\.com/);
});

test('done when 1: the server checks with Google, acknowledges and gives once; the device never gives anything itself', () => {
  assert.match(fn, /purchases\/subscriptionsv2\/tokens\//); assert.match(fn, /purchases\/products\//);
  assert.match(fn, /:acknowledge/);
  assert.match(fn, /rpc\('engine_grant', \{ u: user, p_key: 'play:' \+ order/);
  assert.match(sql, /grant_key text not null unique/);
  assert.match(sql, /on conflict \(grant_key\) do nothing;\n  if not found then return false;/, 'a second call with the same token gives nothing');
  assert.match(fn, /if \(paid && pid\)/, 'given only when Google says paid');
  // the game adds the server's gifts with one-time keys only, and takes them back once after a refund
  assert.match(rules, /grantOnce\(key, g\.gems, 'family_gift'\)/);
  assert.match(rules, /grantOnce\('back:' \+ key, -take, 'family_back'\)/);
  assert.match(rules, /Math\.min\(g\.gems, inv\.gem \|\| 0\)/, 'never below zero');
  assert.ok(!/gemChange\(/.test(screen), 'the Buy screen never adds gems');
  assert.match(game, /if \(cloudUser\) setTimeout\(\(\) => buyGrants\(\)/, 'grants follow the grown-up account on every device');
});

test('done when 2 and 3: Google\'s notices (paid offline, renewals, payment problems, cancellations, refunds) change the state', () => {
  const enc = o => ({ message: { data: Buffer.from(JSON.stringify({ packageName: L.PACKAGE, ...o })).toString('base64') } });
  assert.deepEqual(L.readNotice(enc({ subscriptionNotification: { purchaseToken: 'tok', subscriptionId: 'supporter_monthly', notificationType: 2 } })), { kind: 'subs', token: 'tok', product: 'supporter_monthly', type: 2 });
  assert.equal(L.readNotice(enc({ oneTimeProductNotification: { purchaseToken: 't', sku: 'x', notificationType: 1 } })).kind, 'inapp');
  assert.equal(L.readNotice(enc({ voidedPurchaseNotification: { purchaseToken: 't', orderId: 'GPA.1', refundType: 1 } })).order, 'GPA.1');
  assert.equal(L.readNotice({ message: { data: Buffer.from(JSON.stringify({ packageName: 'com.other' })).toString('base64') } }), null, 'another app is ignored');
  assert.equal(L.readNotice({}), null);
  const st = s => L.subState({ subscriptionState: s });
  assert.equal(st('SUBSCRIPTION_STATE_ACTIVE'), 'active'); assert.equal(st('SUBSCRIPTION_STATE_IN_GRACE_PERIOD'), 'grace');
  assert.equal(st('SUBSCRIPTION_STATE_CANCELED'), 'cancelled'); assert.equal(st('SUBSCRIPTION_STATE_EXPIRED'), 'ended'); assert.equal(st('SUBSCRIPTION_STATE_PENDING'), 'pending');
  assert.ok(L.subPaid('grace') && L.subPaid('cancelled') && !L.subPaid('pending') && !L.subPaid('ended'), 'benefits continue in the grace period and to the end of a cancelled month');
  assert.match(sql, /s\.state in \('active', 'grace'\) or \(s\.state = 'cancelled' and s\.expires_at > now\(\)\)/);
  assert.equal(L.oneTimeState({ purchaseState: 0 }), 'paid'); assert.equal(L.oneTimeState({ purchaseState: 2 }), 'pending', 'a pending payment gives nothing');
  // the notice is only a pointer: Google is asked again; the push is checked with its own key
  assert.match(fn, /key === want/); assert.match(fn, /await googleSigned\(req\)/);
  // a signed notice must name Google, our address and our service account, and be in date (4 Dec 2026: no key to type)
  const now = 1800000000, ok = { iss: 'https://accounts.google.com', aud: L.PUSH_URL, email: L.PUSH_ACCOUNT, email_verified: true, exp: now + 600, iat: now };
  assert.ok(L.pushClaimsOk(ok, now));
  for (const bad of [{ iss: 'https://evil.example' }, { aud: L.PUSH_URL + '?x' }, { email: 'someone@gmail.com' }, { email_verified: false }, { exp: now - 1 }]) assert.ok(!L.pushClaimsOk({ ...ok, ...bad }, now), JSON.stringify(bad));
  assert.match(fn, /crypto\.subtle\.verify\('RSASSA-PKCS1-v1_5'/);
  // a refund: the receipt says Refunded (SPEC-080) and what was given is taken back
  assert.match(fn, /rpc\('purchase_refunded'/); assert.match(fn, /rpc\('engine_take_back'/);
  assert.match(sql, /update public\.talk_balances set bank = greatest\(0, bank - g\.talks\)/);
  assert.match(fn, /voidedpurchases/, 'refunds a notice missed are caught by the daily list');
});

test('done when 4 and 5: no offer or price on a child\'s screen; Buy asks for the money check and the budget', () => {
  // the offers are drawn only inside For grown-ups, Account, and only for products the owner switched on with buy_live
  assert.match(game, /account: \(\) => \{ renderSupport\(''\);/);
  assert.match(screen, /supOffers = \(Array\.isArray\(data\) \? data : \[\]\)\.filter\(o => BUY_ON\.has\(o\.product_id\)\)/);
  assert.match(game, /BUY_ON = v\.buy_live === 1 \?/);
  assert.match(sql, /m\.key = 'buy_live' and m\.value = 1/);
  assert.equal(game.split('data-supbuy').length - 1, screen.split('data-supbuy').length - 1, 'the Buy button exists only here');
  assert.match(screen, /grownupCheck\('buy', 'money', \{ pinDone: true, cents \}\)/);
  assert.match(sql, /how := public\.money_step_use\(u, p_token\);/);
  assert.match(sql, /if s\.money_budget is null then return 'no_budget'; end if;/);
  assert.match(sql, /if public\.money_spent_month\(u\) \+ p_cents > s\.money_budget then return 'over'; end if;/);
  assert.deepEqual(L.startAnswer('over'), { error: 'budget' });
  assert.equal(L.startAnswer('ok:12345678-1234-1234-1234-123456789abc:' + 'a'.repeat(32)).buyer, 'a'.repeat(32));
  assert.equal(L.readStart({ product: 'x', currency: 'cad', cents: 500, step: 'zz' }), null, 'a money step is needed');
  // the gems a grown-up bought show to the child as a gift, never as a purchase
  assert.match(game, /family_gift: 'Gift from a grown-up'/);
  for (const w of Object.values(L.WARN_WORDS)) assert.ok(!rules.includes(w));
});

test('done when 6: each offer shows Google\'s price, what it gives, the renewal line and Manage or cancel', () => {
  assert.match(screen, /esc\(o\.g\.priceString\)/, 'the price exactly as Google Play gives it');
  assert.match(game, /renew: 'Renews every month at \{price\} until you cancel\. Cancel any time in Google Play\.'/);
  assert.match(screen, /NP\.manageSubscriptions\(\)/);
  assert.match(game, /webOnly: 'Purchases are made in the Android app\.'/);
  assert.match(admin, /Purchases are made in the Android app/);
});

test('done when 7 to 9: talk costs, break-even, the monthly pricing check and the high-usage list (flag only)', () => {
  const c = L.talkCost({ input_tokens: 1000, output_tokens: 500 }, 2, 10, 1.4);
  assert.equal(c.usd, (1000 * 2 + 500 * 10) / 1e6); assert.ok(Math.abs(c.cad - c.usd * 1.4) < 1e-12);
  assert.match(sql, /ai_talk_cost\(u uuid, p_source text, p_product text, p_model text, p_in integer, p_out integer\)/);
  assert.match(sql, /insert into public\.game_events \(kind, version, detail\) values \('ai_talk_cost', 'server', round\(cad, 4\)::text \|\| ' cad'\)/, 'cost only');
  assert.equal(L.perTalk(425, 100), 0.0425); assert.equal(L.breakEvenTalks(425, 0.05), 85);
  assert.ok(L.belowBreakEven(0.03, 0.05) && !L.belowBreakEven(0.06, 0.05));
  assert.ok(L.highUsage(1.2, 1, 15) && !L.highUsage(1.1, 1, 15), '15% over what the talks earned');
  assert.match(sql, /e\.cost > e\.earned \* \(1 \+ public\.gate_num\('ai_high', 15\) \/ 100\.0\)/);
  assert.match(admin, /<b>Pricing check due<\/b>/);
  assert.match(admin, /data-aiaccept="\$\{esc\(p\.product_id\)\}:\$\{sug\(p\)\}"/);
  assert.match(admin, /upsert\(\[\{ key: 'prod_' \+ id \+ '_talks'/, 'accepting a suggestion saves the talks setting (who, when, Undo)');
  // the flag sends nothing and changes nothing for the family
  const flagged = between(fn, '// high usage', 'out.cap');
  assert.ok(!/resend|talk_balances|purchases/.test(flagged));
  assert.match(sql, /coalesce\(u\.email, ''\) <> 'yammay@gmail\.com'/, 'the owner\'s own family is not listed');
});

test('done when 10 to 13: built-in talks when talks or the cap run out; the cap follows purchases; Anthropic follows the cap; warnings', () => {
  assert.equal(game.split("Mirelo's lantern is resting. He has a story from his book instead.").length - 1, 1);
  assert.equal(L.capCad({ kept: 42.5, share: 100, base: 20, before: 0 }), 62.5);
  assert.equal(L.capCad({ kept: 0, share: 100, base: 20, before: 62.5 }), 62.5, 'it only goes up during a month');
  assert.match(sql, /cap_cad = greatest\(ai_cap\.cap_cad, excluded\.cap_cad\)/);
  assert.match(sql, />= coalesce\(cap, public\.gate_num\('ai_base', 20\)\) then return 'cap'; end if;/);
  assert.equal(L.anthropicAmount(62.5, 1.4, 10), String(Math.ceil(62.5 / 1.4 * 1.1 * 100)), 'the cap in US cents plus the margin');
  assert.match(fn, /api\.anthropic\.com\/v1\/organizations\/spend_limits/);
  assert.match(fn, /period: 'monthly'/);
  assert.match(fn, /sync_state: r && r\.status === 403 \? 'no_access' : 'failed'/);
  assert.match(admin, /Anthropic limit not synced: set it in the Console/);
  assert.match(admin, /Open Anthropic billing/);
  assert.deepEqual(L.warnings({ cost: 80, cap: 100, limitUsdCents: 1000, usdCad: 1.4, fails: 2 }), ['cap80', 'below', 'sync']);
  assert.deepEqual(L.warnings({ cost: 10, cap: 100, limitUsdCents: null, usdCad: 1.4, fails: 0 }), []);
  assert.equal(L.warnEmail(['cap80'], '2026-12').to, L.OWNER_MAIL);
  assert.match(sql, /cron\.schedule\('purchase-engine', '7 \* \* \* \*'/, 'every hour');
});

test('done when 14: every number is an owner setting (who, when, Undo, chart marker)', () => {
  for (const k of ['buy_live', 'buy_fee', 'ai_usd_cad', 'ai_in_usd', 'ai_out_usd', 'ai_base', 'ai_share', 'ai_margin', 'ai_high', 'ai_warn',
    'prod_supporter_monthly_on', 'prod_supporter_monthly_gems', 'prod_supporter_monthly_talks', 'prod_supporter_lifetime_on', 'prod_supporter_lifetime_gems', 'prod_supporter_lifetime_talks']) {
    assert.match(game, new RegExp(`\\['${k}', '(engine|products)'`), k); assert.match(admin, new RegExp(`\\['${k}', '(engine|products)'`), k);
  }
  assert.match(game, /\['buy_live', 'engine', 0, 0, 1\]/, 'offers start off (lawyer review, CF-001)');
  assert.match(game, /\['ai_base', 'engine', 20,/); assert.match(game, /\['ai_share', 'engine', 100,/); assert.match(game, /\['ai_high', 'engine', 15,/);
  assert.match(sql, /\('ai_model', 'claude-sonnet-5'\)/, 'Mirelo uses Sonnet 5 (owner, 3 Dec 2026); the model is an owner setting');
});

test('done when 15 and 16; secrets; nothing about a child', () => {
  for (const k of ['purchase_started', 'purchase_completed', 'purchase_failed', 'subscription_state', 'ai_talk_cost', 'high_usage_flagged']) assert.match(events, new RegExp('`' + k + '`'), k);
  for (const r of L.FAIL_REASONS) assert.equal(L.failReason(r), r);
  assert.equal(L.failReason('anything typed'), 'server');
  const art = help.articles.find(a => a.id === 'buying');
  assert.ok(art && art.section === 'grownups' && !art.hidden && art.title === 'Buying and subscriptions');
  assert.match(art.text[0], /^Purchases are made by a grown-up: in the Android app, under Settings, For grown-ups, with your PIN and a sign-in, or on the website, dreneric\.com\/parents, by card, Google Pay or Apple Pay, with a new sign-in\./);   // 0.6.206
  assert.ok(portal.rows.find(r => r.id === 'support_game' && r.part === 'account'));
  // secret names only: no key in the game, the website, the repository
  for (const s of ['GOOGLE_PLAY_SERVICE_ACCOUNT', 'PLAY_RTDN_KEY', 'ANTHROPIC_ADMIN_KEY', 'RESEND_API_KEY']) assert.match(fn, new RegExp(`Deno\\.env\\.get\\('${s}'\\)`));
<<<<<<< HEAD
  for (const t of [game, admin, fn, sql]) { assert.ok(!new RegExp('sk-ant-admin|sk-ant-api|-----BEGIN ' + 'PRIVATE KEY-----|"private' + '_key":').test(t)); }   // the pattern in pieces: play-release.test.mjs's key scan (SPEC-115)
=======
  for (const t of [game, admin, fn, sql]) { assert.ok(!/sk-ant-admin|sk-ant-api|-----BEGIN PRIVATE KEY-----|"private_key":/.test(t)); }
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
  // purchase, cost and grant tables hold no child: grown-up account, product, amounts, dates, states, token counts
  for (const t of ['products', 'buyers', 'play_tokens', 'purchase_starts', 'subscriptions', 'family_grants', 'talk_balances', 'ai_costs', 'ai_cap', 'ai_flags']) {
    const body = between(sql, `create table if not exists public.${t} (`, '\n);');
    assert.ok(!/hero|game_name|child|player|world|visit/.test(body), t);
  }
  assert.ok(!/game_name/.test(between(fn, 'const { data: ins }', '.select(')), 'the engine writes no hero name');
});
