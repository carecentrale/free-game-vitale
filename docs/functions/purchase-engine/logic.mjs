// The purchase engine's rules (SPEC-082 v3, game 0.6.159, migration 0043), kept apart from index.ts so the tests can run them.
// Nothing here talks to Google, Anthropic or the database: index.ts does, with these answers.

export const SITE = 'https://dreneric.com';
export const ORIGINS = [SITE, 'https://localhost'];   // the website and the Android app (Capacitor)
export const PACKAGE = 'com.drenerics.adventurers';
export const OWNER_MAIL = 'yammay@gmail.com';   // the owner's warnings go to the owner's sign-in address only (never shown on a page)
export const FROM = 'Adventurers of Drenerics <reports@send.dreneric.com>';
// The record purchase_failed carries a reason from this list only
export const FAIL_REASONS = ['cancelled', 'step', 'budget', 'no_budget', 'currency', 'off', 'offline', 'not_app', 'google', 'not_paid', 'server', 'pending', 'have'];
export const failReason = r => FAIL_REASONS.includes(r) ? r : 'server';

// Google's money object { currencyCode, units, nanos } in cents
export const cents = m => m ? Math.round(Number(m.units || 0) * 100 + Number(m.nanos || 0) / 1e7) : 0;

// A one-time product's state (purchases.products.get): 0 paid, 2 pending, anything else cancelled
export const oneTimeState = p => !p ? 'none' : p.purchaseState === 0 ? 'paid' : p.purchaseState === 2 ? 'pending' : 'cancelled';
// A subscription's state (purchases.subscriptionsv2.get) in our words (SPEC-082 part D)
export function subState(s) {
  const st = s && s.subscriptionState;
  return st === 'SUBSCRIPTION_STATE_ACTIVE' ? 'active' : st === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' ? 'grace'
    : st === 'SUBSCRIPTION_STATE_ON_HOLD' ? 'hold' : st === 'SUBSCRIPTION_STATE_PAUSED' ? 'paused'
    : st === 'SUBSCRIPTION_STATE_CANCELED' ? 'cancelled' : st === 'SUBSCRIPTION_STATE_PENDING' ? 'pending' : 'ended';
}
export const subPaid = st => ['active', 'grace', 'cancelled'].includes(st);
// The end of the paid time of a subscription (latest line item)
export const subExpiry = s => ((s && s.lineItems) || []).map(l => l.expiryTime).filter(Boolean).sort().pop() || null;
// The grown-up's code Google Play carries back (obfuscatedExternalAccountId)
export const buyerOf = p => (p && ((p.externalAccountIdentifiers || {}).obfuscatedExternalAccountId || p.obfuscatedExternalAccountId)) || null;

// Google's real-time developer notification (Pub/Sub push): { kind, token, product, order } or null
export function readNotice(body) {
  try {
    const d = JSON.parse(atob(String(body && body.message && body.message.data || '')));
    if (d.packageName && d.packageName !== PACKAGE) return null;
    if (d.subscriptionNotification) return { kind: 'subs', token: d.subscriptionNotification.purchaseToken, product: d.subscriptionNotification.subscriptionId, type: d.subscriptionNotification.notificationType };
    if (d.oneTimeProductNotification) return { kind: 'inapp', token: d.oneTimeProductNotification.purchaseToken, product: d.oneTimeProductNotification.sku, type: d.oneTimeProductNotification.notificationType };
    if (d.voidedPurchaseNotification) return { kind: 'voided', token: d.voidedPurchaseNotification.purchaseToken, order: d.voidedPurchaseNotification.orderId, refundType: d.voidedPurchaseNotification.refundType };
    if (d.testNotification) return { kind: 'test' };
  } catch (e) { /* not ours */ }
  return null;
}

// Google's signed notices (Pub/Sub push with authentication): the token's claims must name Google, our address and the
// service account the push subscription signs with. The signature itself is checked in index.ts with Google's keys.
export const PUSH_URL = 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/purchase-engine';
export const PUSH_ACCOUNT = 'drenerics-purchases@drenerics-play.iam.gserviceaccount.com';
export function pushClaimsOk(c, nowSec = Math.floor(Date.now() / 1000)) {
  return !!c && ['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) && c.aud === PUSH_URL
    && c.email === PUSH_ACCOUNT && c.email_verified === true && Number(c.exp) > nowSec && Number(c.iat) <= nowSec + 300;
}

// What a product gives, from the owner's numbers (prod_<id>_gems, prod_<id>_talks). A subscription's talks are a daily
// allowance (kept by its state), not a bank; its gems come once, with its first order only.
export function gives(product, settings, firstOrder) {
  const n = k => Math.max(0, Math.trunc(Number(settings['prod_' + product.product_id + '_' + k]) || 0));
  const subs = product.kind === 'subs';
  return { gems: subs && !firstOrder ? 0 : n('gems'), talks: subs ? 0 : n('talks'), features: product.features || [] };
}

// Money kept after Google's fee, in cents
export const keptCents = (priceCents, feePct) => Math.round(priceCents * (1 - feePct / 100));
// The game's cap this month: kept times the share plus the base, never lower than before in the month
export const capCad = ({ kept, share, base, before }) => Math.max(Number(before) || 0, Math.round((kept * share / 100 + base) * 100) / 100);
// Anthropic's monthly limit: the cap in US dollars plus the margin, as the minor-unit string Anthropic asks for
export const anthropicAmount = (cap, usdCad, marginPct) => String(Math.ceil(cap / usdCad * (1 + marginPct / 100) * 100));
// A talk's cost from Anthropic's usage (input and output tokens) and the owner's prices (US dollars per million tokens)
export function talkCost(usage, inUsd, outUsd, usdCad) {
  const i = Math.max(0, Number(usage && usage.input_tokens) || 0) + Math.max(0, Number(usage && usage.cache_creation_input_tokens) || 0);
  const o = Math.max(0, Number(usage && usage.output_tokens) || 0);
  const usd = (i * inUsd + o * outUsd) / 1e6;
  return { input: i, output: o, usd, cad: usd * usdCad };
}
// Break-even: money kept per talk, and the talks that would break even at the cost per talk
export const perTalk = (keptCadCents, talks) => talks > 0 ? keptCadCents / 100 / talks : null;
export const breakEvenTalks = (keptCadCents, costPerTalk) => costPerTalk > 0 ? Math.floor(keptCadCents / 100 / costPerTalk) : null;
export const belowBreakEven = (keptPerTalk, costPerTalk) => keptPerTalk !== null && costPerTalk > 0 && keptPerTalk < costPerTalk;
// A suggested Google price (CAD cents, rounded up to the next 0.99) that breaks even for the talks it gives
export const breakEvenPrice = (talks, costPerTalk, feePct) => talks > 0 && costPerTalk > 0 ? Math.ceil(talks * costPerTalk / (1 - feePct / 100)) * 100 - 1 : null;
// High usage: cost more than the line above what the talks earned
export const highUsage = (cost, earned, linePct) => cost > earned * (1 + linePct / 100);

// The warnings of the AI costs card (owner's email too): at 80% of the cap, Anthropic's limit below the cap, sync failed twice
export function warnings({ cost, cap, limitUsdCents, usdCad, fails, warnPct = 80 }) {
  const w = [];
  if (cap > 0 && cost >= cap * warnPct / 100) w.push('cap80');
  if (limitUsdCents !== null && limitUsdCents !== undefined && limitUsdCents / 100 * usdCad < cap) w.push('below');
  if (fails >= 2) w.push('sync');
  return w;
}
export const WARN_WORDS = {
  cap80: "Mirelo's AI talks have used 80% of this month's cap.",
  below: "Anthropic's monthly limit is below the game's AI cap.",
  sync: "Anthropic's limit could not be set twice in a row: set it in the Console.",
};
export function warnEmail(list, month) {
  const lines = list.map(k => WARN_WORDS[k]).filter(Boolean);
  return { from: FROM, to: OWNER_MAIL, subject: 'AI costs: ' + lines.length + ' warning' + (lines.length === 1 ? '' : 's') + ' (' + month + ')',
    text: lines.join('\n') + '\n\nOpen Owner admin, AI costs: ' + SITE + '/parents#owner' };
}

// The Buy request from the game: product, Google's price in the grown-up's currency (for the budget), the money step
export function readStart(b) {
  const product = String(b && b.product || ''), cur = String(b && b.currency || '').toUpperCase(), c = Math.round(Number(b && b.cents));
  if (!/^[a-z0-9_.]{1,100}$/.test(product) || !/^[A-Z]{3}$/.test(cur) || !Number.isFinite(c) || c < 0 || c > 1000000) return null;
  const step = String(b && b.step || '');
  if (!/^[0-9a-f]{20,80}$/.test(step)) return null;
  return { product, currency: cur, cents: c, step };
}
export function readVerify(b) {
  const product = String(b && b.product || ''), token = String(b && b.token || '');
  if (!/^[a-z0-9_.]{1,100}$/.test(product) || token.length < 10 || token.length > 400) return null;
  return { product, token };
}
// The answer of engine_start: { ok, start, buyer } or { error }
export function startAnswer(a) {
  const m = /^ok:([0-9a-f-]{36}):([0-9a-f]{32})$/.exec(String(a || ''));
  if (m) return { ok: true, start: m[1], buyer: m[2] };
  const e = String(a || 'server');
  return { error: e === 'over' ? 'budget' : ['step', 'no_budget', 'currency', 'off', 'have'].includes(e) ? e : 'server' };
}

// ---- Stripe, the second payment source (SPEC-100 version 4, part E; game 0.6.206) ----
// The server talks to Stripe's API with the secret STRIPE_SECRET_KEY and checks Stripe's notices with STRIPE_WEBHOOK_SECRET
// (Supabase secrets only). Every call names the API version below, and the webhook endpoint is made with the same one, so
// the fields read here do not move under us.
export const STRIPE_VERSION = '2024-06-20';
export const STRIPE_TAX_CODE = 'txcd_10000000';   // electronically supplied services (a game's digital extras)
// Stripe's form encoding: nested objects and lists as a[b][0][c]=...
export function stripeForm(obj, pre = '', out = []) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null) continue;
    const key = pre ? pre + '[' + k + ']' : k;
    if (typeof v === 'object') stripeForm(v, key, out);
    else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(v)));
  }
  return out.join('&');
}
// Stripe's signature header "t=<seconds>,v1=<hex>[,v1=...]": HMAC-SHA256 of "<t>.<raw body>" with the webhook secret, no
// older than 5 minutes. Compared in constant time.
export async function stripeSigOk(header, raw, secret, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  if (!header || !secret || typeof raw !== 'string') return false;
  const parts = String(header).split(','), t = Number((parts.find(p => p.startsWith('t=')) || '').slice(2));
  const sigs = parts.filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  if (!Number.isFinite(t) || !sigs.length || Math.abs(nowSec - t) > tolerance) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(t + '.' + raw)))].map(x => x.toString(16).padStart(2, '0')).join('');
  return sigs.some(s => s.length === mac.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ mac.charCodeAt(i)), 0) === 0);
}
// The website's Pay request: product, the price shown (Google Play's for the country, read again by the server), the money
// step, and the limit chosen on the pay step (cents; null keeps what is set)
export function readCheckout(b) {
  const r = readStart(b);
  if (!r) return null;
  const country = String(b && b.country || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return null;
  const lim = v => v === undefined || v === null || v === '' ? null : Math.round(Number(v));
  const budget = lim(b.budget), topup = lim(b.topup);
  if ((budget !== null && !(budget >= 100 && budget <= 10000000)) || (topup !== null && !(topup >= 0 && topup <= 10000000))) return null;
  return { ...r, country, budget, topup };
}
// engine_web_start's answer
export function webStartAnswer(a) {
  const m = /^ok:([0-9a-f-]{36})$/.exec(String(a || ''));
  if (m) return { ok: true, start: m[1] };
  const e = String(a || 'server');
  return { error: e === 'over' ? 'budget' : ['step', 'no_budget', 'currency', 'off', 'have'].includes(e) ? e : 'server' };
}
// The Checkout Session for one product: Stripe-hosted page (card, Google Pay, Apple Pay); the price is the server's
// (Google Play's for the country), never one the page sent; tax added by Stripe Tax when the owner's stripe_tax is 1.
// Only ids go to Stripe: the grown-up's account id, the product and the start; the customer is the grown-up's own.
export function checkoutParams({ product, cents, currency, customer, user, start, site, tax }) {
  const subs = product.kind === 'subs';
  const meta = { user, product: product.product_id, start };
  return {
    mode: subs ? 'subscription' : 'payment',
    customer,
    client_reference_id: user,
    line_items: [{ quantity: 1, price_data: { currency: currency.toLowerCase(), unit_amount: cents, tax_behavior: 'exclusive',
      product_data: { name: product.name, tax_code: STRIPE_TAX_CODE, metadata: { product: product.product_id } },
      recurring: subs ? { interval: 'month' } : undefined } }],
    automatic_tax: { enabled: !!tax },
    customer_update: tax ? { address: 'auto' } : undefined,
    metadata: meta,
    subscription_data: subs ? { metadata: meta } : undefined,
    payment_intent_data: subs ? undefined : { metadata: meta },
    success_url: site + '/parents?paid=1',
    cancel_url: site + '/parents?paid=0',
  };
}
// Stripe's subscription status to the engine's states (subscriptions.state)
export function stripeSubState(s) {
  if (!s) return 'ended';
  const st = s.status;
  if (st === 'active' || st === 'trialing') return s.cancel_at_period_end ? 'cancelled' : 'active';
  if (st === 'past_due') return 'grace';
  if (st === 'unpaid') return 'hold';
  if (st === 'paused') return 'paused';
  if (st === 'incomplete') return 'pending';
  return 'ended';   // canceled, incomplete_expired
}
const upperCur = c => String(c || '').toUpperCase();
const metaOf = o => (o && (o.metadata || (o.subscription_details && o.subscription_details.metadata) ||
  (o.parent && o.parent.subscription_details && o.parent.subscription_details.metadata))) || {};
// One of Stripe's notices, read into what the engine does with it (null: nothing to do)
export function readStripe(ev) {
  const o = ev && ev.data && ev.data.object;
  if (!o || !ev.id || !ev.type) return null;
  if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
    if (o.mode !== 'payment' || o.payment_status !== 'paid' || !o.payment_intent) return null;
    const m = metaOf(o);
    return { kind: 'paid', order: String(o.payment_intent), pay: String(o.payment_intent), user: m.user || o.client_reference_id || null,
      product: m.product || null, start: m.start || null, currency: upperCur(o.currency), total: o.amount_total || 0,
      tax: (o.total_details && o.total_details.amount_tax) || 0, first: true };
  }
  if (ev.type === 'invoice.paid') {
    if (!o.subscription) return null;
    const m = metaOf(o), line = ((o.lines && o.lines.data) || [])[0] || {};
    return { kind: 'paid', order: String(o.id), pay: o.payment_intent ? String(o.payment_intent) : null, sub: String(o.subscription),
      user: m.user || null, product: m.product || null, start: m.start || null, currency: upperCur(o.currency), total: o.amount_paid || o.total || 0,
      tax: o.tax || 0, first: o.billing_reason === 'subscription_create', until: line.period && line.period.end ? line.period.end : null };
  }
  if (ev.type === 'customer.subscription.created' || ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
    const m = metaOf(o);
    return { kind: 'sub', sub: String(o.id), user: m.user || null, product: m.product || null,
      state: ev.type === 'customer.subscription.deleted' ? 'ended' : stripeSubState(o), until: o.current_period_end || null };
  }
  if (ev.type === 'charge.refunded') {
    if (!o.refunded) return null;   // a part refund keeps the purchase
    return { kind: 'refund', pay: o.payment_intent ? String(o.payment_intent) : null, invoice: o.invoice ? String(o.invoice) : null };
  }
  if (ev.type === 'charge.dispute.created') return { kind: 'refund', pay: o.payment_intent ? String(o.payment_intent) : null, invoice: null, dispute: true };
  return null;
}
// The notices the webhook endpoint asks Stripe for (made with STRIPE_VERSION)
export const STRIPE_EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'invoice.paid',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'charge.refunded', 'charge.dispute.created'];
