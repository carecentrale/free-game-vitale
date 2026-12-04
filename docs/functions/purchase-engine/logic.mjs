// The purchase engine's rules (SPEC-082 v3, game 0.6.159, migration 0043), kept apart from index.ts so the tests can run them.
// Nothing here talks to Google, Anthropic or the database: index.ts does, with these answers.

export const SITE = 'https://dreneric.com';
export const ORIGINS = [SITE, 'https://localhost'];   // the website and the Android app (Capacitor)
export const PACKAGE = 'com.drenerics.adventurers';
export const OWNER_MAIL = 'yammay@gmail.com';   // the owner's warnings go to the owner's sign-in address only (never shown on a page)
export const FROM = 'Adventurers of Drenerics <reports@send.dreneric.com>';
// The record purchase_failed carries a reason from this list only
export const FAIL_REASONS = ['cancelled', 'step', 'budget', 'no_budget', 'currency', 'off', 'offline', 'not_app', 'google', 'not_paid', 'server', 'pending'];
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
  return { error: e === 'over' ? 'budget' : ['step', 'no_budget', 'currency', 'off'].includes(e) ? e : 'server' };
}
