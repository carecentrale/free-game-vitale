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
  cap80: "AI costs have used 80% of this month's cap (Mirelo's talks, castle chats and castle day plans stop at the cap).",
  below: "Anthropic's monthly limit is below the game's AI cap.",
  sync: "Anthropic's limit could not be set twice in a row: set it in the Console.",
};
// What used the money this month, by product (ai_month_parts: { product: CAD }), in words, most first
export const PART_WORDS = { mirelo_talk: "Mirelo's talks", castle_chat: 'Castle chats', staff_lives: 'Castle day plans', translate: 'Translations (Claude)', google_translate: 'Translations (Google, not counted in the cap)' };
export function partsText(parts) {
  const rows = Object.entries(parts || {}).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return rows.length ? 'Used this month:\n' + rows.map(([k, v]) => '- ' + (PART_WORDS[k] || k) + ': CAD ' + v.toFixed(2)).join('\n') : '';
}
export function warnEmail(list, month, parts) {
  const lines = list.map(k => WARN_WORDS[k]).filter(Boolean), used = partsText(parts);
  return { from: FROM, to: OWNER_MAIL, subject: 'AI costs: ' + lines.length + ' warning' + (lines.length === 1 ? '' : 's') + ' (' + month + ')',
    text: lines.join('\n') + (used ? '\n\n' + used : '') + '\n\nOpen Owner admin, AI costs: ' + SITE + '/parents#owner' };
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

// ---- Change or cancel your plan (SPEC-127 v2, EPIC-7; migration 0063) ----
// The plans from smallest to largest. A move to a larger plan starts now (the difference for the days left is charged);
// a move to a smaller one starts at the next payment date; Lifetime replaces a monthly plan (its unused days refunded).
export const PLAN_RANK = { free: 0, supporter_monthly: 1, family_monthly: 2, supporter_lifetime: 3 };
export const PLAN_NAMES = { free: 'Free', supporter_monthly: 'Guardian', family_monthly: 'Family', supporter_lifetime: 'Lifetime' };
export const CANCEL_REASONS = ['cost', 'use', 'stopped', 'other'];
export function planMove(from, to) {
  if (!(from in PLAN_RANK) || !(to in PLAN_RANK) || from === to) return null;
  if (from === 'supporter_lifetime') return null;   // Lifetime has no move down and no cancel: "Yours for good"
  if (to === 'supporter_lifetime') return 'lifetime';
  if (to === 'free') return 'cancel';
  return PLAN_RANK[to] > PLAN_RANK[from] ? 'up' : 'down';
}
// The unused part of a payment, in cents, for the time left in its period (Lifetime over a monthly plan, two plans merged)
export function prorate(paidCents, startSec, endSec, nowSec = Math.floor(Date.now() / 1000)) {
  const len = Number(endSec) - Number(startSec);
  if (!(paidCents > 0) || !(len > 0)) return 0;
  const left = Math.min(len, Math.max(0, Number(endSec) - nowSec));
  return Math.floor(paidCents * left / len);
}
// The website's plan calls: { action: 'change', to, step } | { action: 'cancel', reason?, step? } | { action: 'undo', step }
export function readPlanCall(b) {
  if (!b || typeof b !== 'object') return null;
  const step = typeof b.step === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(b.step) ? b.step : null;
  if (b.action === 'change') return b.to in PLAN_RANK && b.to !== 'free' ? { action: 'change', to: b.to, step } : null;
  if (b.action === 'cancel') return { action: 'cancel', step, reason: CANCEL_REASONS.includes(b.reason) ? b.reason : null };
  if (b.action === 'undo') return { action: 'undo', step };
  return null;
}
// The plan kept when two are ever paid at once (part F): the larger one; the same size: the older one
export function planKeep(a, b) {
  const ra = PLAN_RANK[a.product] || 0, rb = PLAN_RANK[b.product] || 0;
  if (ra !== rb) return ra > rb ? a : b;
  return String(a.since || '') <= String(b.since || '') ? a : b;
}
// Google Play's page for one subscription (part E): cancel, card and restart are done there
export const playManageUrl = product => 'https://play.google.com/store/account/subscriptions?sku=' + encodeURIComponent(product) + '&package=' + PACKAGE;
// Stripe: the price for a plan (made fresh, as Checkout does, at Google Play's price for the country)
export function stripePriceParams(product, cents, currency) {
  return { currency: String(currency).toLowerCase(), unit_amount: cents, tax_behavior: 'exclusive', recurring: { interval: 'month' },
    product_data: { name: product.name, tax_code: STRIPE_TAX_CODE, metadata: { product: product.product_id } } };
}
// Stripe: move up now, the difference for the days left charged at once; nothing changes if the payment fails
export const stripeUpParams = (itemId, priceId, user, product) => ({ items: [{ id: itemId, price: priceId }], proration_behavior: 'always_invoice',
  payment_behavior: 'error_if_incomplete', cancel_at_period_end: false, metadata: { user, product } });
// Stripe: move down at the next payment date (a schedule of two phases, released after the second starts)
export const stripeDownPhases = ({ curPrice, start, end, newPrice, user, product }) => ({ end_behavior: 'release',
  phases: [{ items: [{ price: curPrice, quantity: 1 }], start_date: start, end_date: end, proration_behavior: 'none' },
    { items: [{ price: newPrice, quantity: 1 }], start_date: end, proration_behavior: 'none', metadata: { user, product } }] });
// Stripe's billing page shows only the card and invoices: plan changes and cancel happen on our page (builder question 2)
export const STRIPE_PORTAL_CONFIG = { business_profile: { headline: 'Adventurers of Drenerics: card and invoices' },
  features: { payment_method_update: { enabled: true }, invoice_history: { enabled: true }, subscription_cancel: { enabled: false },
    subscription_update: { enabled: false }, customer_update: { enabled: false } }, default_return_url: SITE + '/parents#membership' };
// A reminder is due a set number of days before a move down or an end, once
export const remindDue = (c, days, now = Date.now()) => !!c && c.state === 'pending' && ['down', 'cancel'].includes(c.kind) && !c.reminded_at
  && !!c.takes_effect && Date.parse(c.takes_effect) > now && Date.parse(c.takes_effect) - now <= days * 864e5;
// The three plan emails to the payer (receipt of a change, the reminder, a payment problem). About their own purchase only:
// plan names, dates and amounts; nothing about a child. English (the payer's language is not known to the server).
const longDate = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', day: 'numeric', month: 'long', year: 'numeric' });
const money = (c, cur) => (cur || 'CAD') + ' ' + (Number(c || 0) / 100).toFixed(2);
export function planMail(kind, d) {
  const name = id => PLAN_NAMES[id] || id || 'Free';
  const where = 'You can see it in the parent portal, Membership: ' + SITE + '/parents#membership';
  const safe = 'Every safety control stays free, for every child, on every plan.';
  if (kind === 'change') {
    const k = d.kind, at = d.at ? longDate(d.at) : '';
    const what = k === 'up' ? `Your plan is now ${name(d.to)}. You paid ${money(d.cents, d.currency)} for the rest of this month; your payment date stays the same.`
      : k === 'down' ? `Your plan moves from ${name(d.from)} to ${name(d.to)} on ${at}. You keep ${name(d.from)} until then.`
      : k === 'cancel' ? `Your ${name(d.from)} plan ends on ${at}. You keep it until then, and then your family is on Free. Changed your mind? Tap Undo in Membership before then.`
      : k === 'undo' ? `The change to your plan is undone. ${name(d.from)} renews as before, with no new charge.`
      : k === 'lifetime' ? `Thank you for Lifetime. Your monthly ${name(d.from)} plan has stopped${d.cents ? `, and ${money(d.cents, d.currency)} for its unused days is refunded the way you paid` : ''}.`
      : `Your family had two plans at once. We kept ${name(d.to)} and stopped ${name(d.from)}${d.cents ? `, refunding ${money(d.cents, d.currency)} for its unused days the way you paid` : ''}.`;
    return { subject: 'Your plan has changed', lines: [what, safe, where] };
  }
  if (kind === 'remind') {
    const at = longDate(d.at);
    return { subject: d.kind === 'cancel' ? 'Your plan ends in ' + d.days + ' days' : 'Your plan changes in ' + d.days + ' days',
      lines: [d.kind === 'cancel' ? `Your ${name(d.from)} plan ends on ${at}, and then your family is on Free.` : `Your plan moves from ${name(d.from)} to ${name(d.to)} on ${at}.`,
        'On that day the daily gem chest stops (gems already earned stay), Activity history goes back 90 days, and extra cloud saves are locked, not deleted, for 12 months.',
        'Changed your mind? Tap Undo in Membership before then.', safe, where] };
  }
  return { subject: 'Your payment needs a look', lines: [`The last payment for your ${name(d.from)} plan did not go through. You keep your plan for ${d.days} days while it is tried again.`,
    d.source === 'play' ? 'Update your card in Google Play, Subscriptions.' : 'Update your card in Membership, Card and invoices.', where] };
}
// The whole email: who sent it, how to reach us and our mailing address (as every email to grown-ups). Sent only to the
// payer's own sign-in address; never without a mailing address. No offers.
const escH = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function planMailFull(m, to, address) {
  if (!to || !/@/.test(to) || !String(address || '').trim()) return null;
  const footer = ['This email is about your own plan with Adventurers of Drenerics. It goes only to the grown-up who pays.',
    'Contact us: support@send.dreneric.com or ' + SITE + '/contact.html.', 'Our mailing address: ' + String(address).trim()];
  return { from: FROM, reply_to: 'support@send.dreneric.com', to: [to], subject: m.subject, text: [...m.lines, '', '--', ...footer].join('\n'),
    html: '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;background:#f6e3c6;border:2px solid #9a6a3c;border-radius:14px;padding:18px;color:#3b2a1a">' +
      `<h2 style="margin:0 0 12px">${escH(m.subject)}</h2>` + m.lines.map(l => `<p style="margin:0 0 10px;font-size:15px;line-height:1.5">${escH(l)}</p>`).join('') +
      `<hr style="border:0;border-top:1px solid #9a6a3c"><p style="font-size:12px;line-height:1.5">${footer.map(escH).join('<br>')}</p></div>` };
}
