// Supabase Edge Function "purchase-engine" (SPEC-082 v3, game 0.6.159, migration 0043). Source kept here so every change
// has a commit. Deploy with verify_jwt off: it checks its callers itself (a grown-up's sign-in, Google's notice key, the
// schedule's vault secret). The rules are in logic.mjs.
// Secrets (set in Supabase only, never in the game, the website, the repository or a chat):
//   GOOGLE_PLAY_SERVICE_ACCOUNT  the Google Cloud service account key (JSON) with Play Developer API access
//   PLAY_RTDN_KEY                (optional) a key in the push address (?key=...); since 4 Dec 2026 Google signs each notice instead
//   ANTHROPIC_ADMIN_KEY          Anthropic Admin key, used only here, only to set the monthly spend limit
//   RESEND_API_KEY               the owner's warning emails
//   STRIPE_SECRET_KEY            Stripe's secret key (SPEC-100 E): checkout pages, the billing page, customers
//   STRIPE_WEBHOOK_SECRET        the signing secret of Stripe's webhook endpoint (this function's address)
// Calls:
//   POST { action: 'start', product, cents, currency, step }   grown-up signed in: the money step (once) and the budget, then
//        { ok, start, buyer } (buyer: the code the game gives Google Play) or { error }.
//   POST { action: 'verify', product, token }                 grown-up signed in: after Google's sheet. Google is asked; the
//        server acknowledges, writes the purchase record and gives what it gives, once. { ok, state } or { error }.
//   POST from Google Pub/Sub push, signed by Google (OIDC token for PUSH_ACCOUNT, audience PUSH_URL): renewals,
//        cancellations, payment problems, refunds. (Or ?key=<PLAY_RTDN_KEY> if that secret is set.)
//   POST { action: 'hourly' } with x-cron-secret               prices, the AI cap, Anthropic's limit, warnings, flags, refunds.
//   POST { action: 'checkout', product, country, cents, currency, step, budget?, topup? }   grown-up signed in on the website
//        (SPEC-100 E): the money step, the limit and one plan per family (engine_web_start), then Stripe's checkout page for
//        Google Play's price in that country. { ok, url } or { error }.
//   POST { action: 'billing' }                                   grown-up signed in: Stripe's billing page (manage or cancel).
//   POST from Stripe, signed (Stripe-Signature, STRIPE_WEBHOOK_SECRET): paid, renewed, changed, ended, refunded, disputed.
//   POST { action: 'change', to, step }                        (SPEC-127) the payer on the website: a card plan moves up now
//        (the difference charged) or down at the next payment date. { ok, kind, at? } or { error }.
//   POST { action: 'cancel', reason?, step? }                   a card plan ends at the end of the paid time (step needed); a
//        Google Play plan: only the optional reason is kept, the grown-up cancels in Google Play. { ok, at? } or { error }.
//   POST { action: 'undo', step }                               a card plan's waiting move down or cancel is undone.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { ORIGINS, PACKAGE, readStart, readVerify, startAnswer, readNotice, oneTimeState, subState, subPaid, subExpiry, buyerOf, gives,
  cents, capCad, anthropicAmount, warnings, warnEmail, pushClaimsOk, SITE, STRIPE_VERSION, stripeForm, stripeSigOk, readCheckout, webStartAnswer,
  checkoutParams, readStripe, PLAN_RANK, planMove, prorate, readPlanCall, planKeep, stripePriceParams, stripeUpParams, stripeDownPhases,
  STRIPE_PORTAL_CONFIG, remindDue, planMail, planMailFull } from './logic.mjs';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = (req: Request) => { const o = req.headers.get('origin') || ''; return { 'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'vary': 'origin', 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' }; };
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + PACKAGE;
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const rec = (kind: string, detail: string) => db.from('game_events').insert({ kind, version: 'server', detail: detail.slice(0, 200) });

// ---- Google: a service-account token for the Play Developer API ----
let gTok: { t: string, until: number } | null = null;
const b64u = (b: ArrayBuffer | string) => btoa(typeof b === 'string' ? b : String.fromCharCode(...new Uint8Array(b))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
async function google(): Promise<string | null> {
  if (gTok && gTok.until > Date.now() + 60000) return gTok.t;
  const raw = Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT');
  if (!raw) return null;
  const sa = JSON.parse(raw), now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(String(sa.private_key).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + body));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + b64u(sig) });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) { console.log('google token', r.status); return null; }
  gTok = { t: j.access_token, until: Date.now() + (j.expires_in || 3600) * 1000 };
  return gTok.t;
}
async function play(path: string, method = 'GET', body?: unknown) {
  const t = await google();
  if (!t) return { ok: false, status: 0, j: null as any };
  const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, j };
}
const settings = async () => { const { data } = await db.from('market_settings').select('key,value'); return Object.fromEntries((data || []).map((r: any) => [r.key, Number(r.value)])); };
const num = (S: any, k: string, d: number) => Number.isFinite(S[k]) ? S[k] : d;

// ---- Google's signature on a push notice (RS256, Google's published keys) ----
let gCerts: { keys: any[], until: number } | null = null;
const b64uBytes = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), c => c.charCodeAt(0));
async function googleSigned(req: Request): Promise<boolean> {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const parts = tok.split('.');
  if (parts.length !== 3) return false;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64uBytes(parts[0]))), claims = JSON.parse(new TextDecoder().decode(b64uBytes(parts[1])));
    if (head.alg !== 'RS256' || !pushClaimsOk(claims)) return false;
    if (!gCerts || gCerts.until < Date.now()) { const r = await fetch('https://www.googleapis.com/oauth2/v3/certs'); gCerts = { keys: (await r.json()).keys || [], until: Date.now() + 3600e3 }; }
    const jwk = gCerts.keys.find((k: any) => k.kid === head.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  } catch (e) { return false; }
}

// ---- One purchase token: ask Google, acknowledge, record, give once ----
async function handle(token: string, productId: string, hintUser: string | null): Promise<{ ok: boolean, state: string }> {
  const { data: product } = await db.from('products').select('*').eq('product_id', productId).maybeSingle();
  let pendingProduct: string | null = null, linked: string | null = null;
  if (!product) return { ok: false, state: 'unknown' };
  const th = await sha(token), S = await settings();
  let state = 'none', order: string | null = null, buyer: string | null = null, first = true, expiry: string | null = null;
  if (product.kind === 'subs') {
    const g = await play('/purchases/subscriptionsv2/tokens/' + encodeURIComponent(token));
    if (!g.ok) return { ok: false, state: 'google' };
    state = subState(g.j); order = g.j.latestOrderId || null; buyer = buyerOf(g.j); expiry = subExpiry(g.j);
    // SPEC-127: Google's line item says which plan is held now; a move down waiting for renewal is its deferred replacement
    const item = (g.j.lineItems || [])[0] || {};
    if (item.productId && item.productId !== productId) { const { data: cur } = await db.from('products').select('*').eq('product_id', item.productId).maybeSingle(); if (cur) { productId = item.productId; Object.assign(product, cur); } }
    pendingProduct = (item.deferredItemReplacement && item.deferredItemReplacement.productId) || null;
    linked = g.j.linkedPurchaseToken || null;
    if (subPaid(state) && g.j.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING')
      await play('/purchases/subscriptions/' + encodeURIComponent(productId) + '/tokens/' + encodeURIComponent(token) + ':acknowledge', 'POST', {});
  } else {
    const g = await play('/purchases/products/' + encodeURIComponent(productId) + '/tokens/' + encodeURIComponent(token));
    if (!g.ok) return { ok: false, state: 'google' };
    state = oneTimeState(g.j); order = g.j.orderId || null; buyer = buyerOf(g.j);
    if (state === 'paid' && g.j.acknowledgementState === 0)
      await play('/purchases/products/' + encodeURIComponent(productId) + '/tokens/' + encodeURIComponent(token) + ':acknowledge', 'POST', {});
  }
  // whose: the grown-up's code Google carried back; else the signed-in grown-up who asked
  let user = hintUser;
  if (buyer) { const { data } = await db.from('buyers').select('user_id').eq('obf', buyer).maybeSingle(); if (data) user = data.user_id; }
  await db.from('play_tokens').upsert({ token_hash: th, token, product_id: productId, user_id: user }, { onConflict: 'token_hash' });
  if (product.kind === 'subs') {
    const { data: was } = await db.from('subscriptions').select('state,first_order,grace_since,product_id').eq('token_hash', th).maybeSingle();
    first = !was || !was.first_order || was.first_order === order;
    await db.from('subscriptions').upsert({ token_hash: th, user_id: user, product_id: productId, state, expires_at: expiry,
      first_order: was && was.first_order || order, latest_order: order, updated_at: new Date().toISOString(), pending_product: pendingProduct,
      grace_since: state === 'grace' ? (was && was.grace_since) || new Date().toISOString() : null }, { onConflict: 'token_hash' });
    if (!was || was.state !== state) await rec('subscription_state', productId + ' ' + state);
    if (user) await playPlanSeen(user, th, was, { state, product: productId, expiry, pending: pendingProduct, linked: linked ? await sha(linked) : null });
  }
  if (!order) return { ok: true, state };
  const paid = product.kind === 'subs' ? subPaid(state) : state === 'paid';
  // the purchase record (SPEC-080): Google's order amounts; who approved and how from the Buy that started it
  const { data: had } = await db.from('purchases').select('id,state').eq('order_id', order).maybeSingle();
  let pid = had && had.id;
  if (!had) {
    const o = await play('/orders/' + encodeURIComponent(order));
    const total = o.ok ? cents(o.j && o.j.total) : product.play_price_cents || 0, tax = o.ok ? cents(o.j && o.j.tax) : 0;
    const cur = (o.ok && o.j && o.j.total && o.j.total.currencyCode) || product.play_currency || 'CAD';
    let how = null, by = null, mask = null;
    if (user) {
      const { data: st } = await db.from('purchase_starts').select('id,how').eq('user_id', user).eq('product_id', productId).is('done_at', null)
        .gt('started_at', new Date(Date.now() - 3 * 3600e3).toISOString()).order('started_at', { ascending: false }).limit(1).maybeSingle();
      if (st) { how = st.how; by = user; await db.from('purchase_starts').update({ done_at: new Date().toISOString() }).eq('id', st.id); }
      const { data: u } = await db.auth.admin.getUserById(user);
      const em = u?.user?.email || '';
      if (by && em.includes('@')) mask = em[0] + '...@' + em.split('@')[1];
    }
    const { data: ins } = await db.from('purchases').insert({ user_id: user, order_id: order, purchase_token: th, product_id: productId, product_name: product.name,
      gives: product.gives || null, currency: cur, price_cents: Math.max(0, total - tax), tax_cents: tax, total_cents: total,
      state: paid ? 'paid' : 'pending', paid_at: paid ? new Date().toISOString() : null, approved_how: how, approved_by: by, approved_mask: mask }).select('id').maybeSingle();
    pid = ins && ins.id;
  } else if (paid && had.state === 'pending') {
    await db.from('purchases').update({ state: 'paid', paid_at: new Date().toISOString() }).eq('id', had.id);
  }
  if (pid) await db.from('play_tokens').update({ purchase_id: pid }).eq('token_hash', th);
  // give, once (grant key play:<order>), only when Google says paid
  if (paid && pid) {
    const g = gives(product, S, first);
    const { data: isNew } = await db.rpc('engine_grant', { u: user, p_key: 'play:' + order, p_purchase: pid, p_product: productId, p_gems: g.gems, p_talks: g.talks, p_features: g.features });
    if (isNew) {
      await rec('purchase_completed', productId + (product.kind === 'subs' && !first ? ' renewal' : ''));
      if (user) await onePlan(user).catch(e => console.log('one plan', String(e)));
      if (product.kind === 'consumable') await play('/purchases/products/' + encodeURIComponent(productId) + '/tokens/' + encodeURIComponent(token) + ':consume', 'POST', {});
    }
  }
  return { ok: true, state: paid ? 'paid' : state };
}

// A refund (Google's notice, or the daily list): the receipt says Refunded and what was given is taken back
async function refunded(token: string | null, order: string | null) {
  let o = order;
  if (!o && token) { const { data } = await db.from('play_tokens').select('purchase_id').eq('token_hash', await sha(token)).maybeSingle(); if (data?.purchase_id) { const { data: p } = await db.from('purchases').select('order_id').eq('id', data.purchase_id).maybeSingle(); o = p?.order_id || null; } }
  if (!o) return;
  const { data: pid } = await db.rpc('purchase_refunded', { p_order: o, p_route: null });
  if (pid) { await db.rpc('engine_take_back', { p_purchase: pid }); await rec('subscription_state', 'refund'); }
}

// ---- Anthropic's monthly limit follows the game's cap ----
async function syncAnthropic(capRow: any, S: any) {
  const key = Deno.env.get('ANTHROPIC_ADMIN_KEY');
  const usdCad = num(S, 'ai_usd_cad', 1.4), amount = anthropicAmount(Number(capRow.cap_cad), usdCad, num(S, 'ai_margin', 10));
  if (!key) return { sync_state: 'no_key', limit_usd_cents: capRow.limit_usd_cents, sync_fails: capRow.sync_fails };
  if (capRow.sync_state === 'ok' && String(capRow.limit_usd_cents) === amount) return null;   // nothing changed
  const { data: ws } = await db.from('owner_text_settings').select('value').eq('key', 'ai_workspace').maybeSingle();
  const scope = ws && /^wrkspc_[A-Za-z0-9]+$/.test(ws.value) ? { type: 'workspace', workspace_id: ws.value } : { type: 'organization' };
  const r = await fetch('https://api.anthropic.com/v1/organizations/spend_limits', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ amount, scope, period: 'monthly' }) }).catch(() => null);
  if (r && r.ok) return { sync_state: 'ok', limit_usd_cents: Number(amount), sync_fails: 0, synced_at: new Date().toISOString() };
  const j = r ? await r.json().catch(() => ({})) : {};
  const code = j && j.error && j.error.details && j.error.details.error_code;
  console.log('anthropic limit', r ? r.status : 'offline', code || '');
  return { sync_state: r && r.status === 403 ? 'no_access' : 'failed', limit_usd_cents: capRow.limit_usd_cents, sync_fails: (capRow.sync_fails || 0) + 1 };
}

// ---- Google's prices in every country (SPEC-100): product_prices, read by the parents page and the sign-up steps ----
async function regionPrices(product: string, list: any[]) {
  const rows = list.filter(([c, m]) => /^[A-Z]{2}$/.test(c || '') && m && /^[A-Z]{3}$/.test(m.currencyCode || ''))
    .map(([c, m]) => ({ product_id: product, country: c, currency: m.currencyCode, cents: cents(m), checked_at: new Date().toISOString() }));
  if (rows.length) { const { error } = await db.from('product_prices').upsert(rows); if (error) console.log('region prices', product, error.message); }
}
// ---- Google's prices beside each product (Canada) ----
async function prices() {
  const { data: list } = await db.from('products').select('product_id,kind,plan_id');
  for (const p of list || []) {
    let m: any = null;
    if (p.kind === 'subs') {
      const g = await play('/subscriptions/' + encodeURIComponent(p.product_id));
      const plan = g.ok && (g.j.basePlans || []).find((b: any) => b.basePlanId === p.plan_id);
      m = plan && ((plan.regionalConfigs || []).find((c: any) => c.regionCode === 'CA') || {}).price;
      if (plan) await regionPrices(p.product_id, (plan.regionalConfigs || []).map((c: any) => [c.regionCode, c.price]));   // SPEC-100: every country
    } else {
      const g = await play('/oneTimeProducts/' + encodeURIComponent(p.product_id));
      if (!g.ok) console.log('price onetime', p.product_id, g.status, JSON.stringify(g.j || {}).slice(0, 300));
      if (g.ok) for (const o of g.j.purchaseOptions || []) { const c = (o.regionalPricingAndAvailabilityConfigs || []).find((c: any) => c.regionCode === 'CA'); if (c && c.price) { m = c.price; break; } }
      if (g.ok) { const o = (g.j.purchaseOptions || []).find((o: any) => (o.regionalPricingAndAvailabilityConfigs || []).length); if (o) await regionPrices(p.product_id, o.regionalPricingAndAvailabilityConfigs.map((c: any) => [c.regionCode, c.price])); }   // SPEC-100
      if (!m && g.ok) console.log('price onetime shape', p.product_id, JSON.stringify(g.j).slice(0, 400));
      if (!m) { const h = await play('/inappproducts/' + encodeURIComponent(p.product_id)); if (!h.ok) console.log('price inapp', p.product_id, h.status); const pr = h.ok && ((h.j.prices || {}).CA || h.j.defaultPrice); if (pr) m = { currencyCode: pr.currency, units: Math.floor(Number(pr.priceMicros) / 1e6), nanos: (Number(pr.priceMicros) % 1e6) * 1000 }; }
    }
    if (m && m.currencyCode) {
      const c = cents(m);
      await db.from('products').update({ play_price_cents: c, play_currency: m.currencyCode, play_price: new Intl.NumberFormat('en-CA', { style: 'currency', currency: m.currencyCode }).format(c / 100), play_checked_at: new Date().toISOString() }).eq('product_id', p.product_id);
    }
  }
}

async function hourly() {
  const S = await settings(), out: any = {};
  if (Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT')) {
    await prices().catch(e => console.log('prices', String(e)));
    // refunds a notice missed: Google's voided purchases of the last 2 days, once a day
    if (new Date().getUTCHours() === 10) {
      const v = await play('/purchases/voidedpurchases?type=1&startTime=' + (Date.now() - 2 * 864e5));
      for (const x of (v.ok && v.j.voidedPurchases) || []) await refunded(x.purchaseToken || null, x.orderId || null);
    }
    // subscriptions past their end that no notice changed
    const { data: late } = await db.from('subscriptions').select('token_hash,product_id').in('state', ['active', 'grace', 'cancelled', 'hold', 'paused']).lt('expires_at', new Date().toISOString()).limit(20);
    for (const s of late || []) { const { data: t } = await db.from('play_tokens').select('token').eq('token_hash', s.token_hash).maybeSingle(); if (t) await handle(t.token, s.product_id, null); }
  }
  if (new Date().getUTCHours() === 10) await db.rpc('stripe_events_purge');   // Stripe's handled notices: 60 days
  // the game's AI cap, and Anthropic's limit after it
  const { data: capRow } = await db.rpc('ai_cap_now');
  const change = await syncAnthropic(capRow, S);
  const row = { ...capRow, ...(change || {}) };
  const { data: cost } = await db.rpc('ai_month_cost');
  const w = warnings({ cost: Number(cost) || 0, cap: Number(row.cap_cad), limitUsdCents: row.sync_state === 'ok' ? row.limit_usd_cents : null, usdCad: num(S, 'ai_usd_cad', 1.4), fails: row.sync_fails || 0, warnPct: num(S, 'ai_warn', 80) });
  const fresh = w.filter(k => !(row.warned || []).includes(k));
  if (fresh.length && Deno.env.get('RESEND_API_KEY')) {
    const { data: parts } = await db.rpc('ai_month_parts');
    const m = warnEmail(fresh, String(row.month).slice(0, 7), parts || {});
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + Deno.env.get('RESEND_API_KEY'), 'content-type': 'application/json' }, body: JSON.stringify({ from: m.from, to: [m.to], subject: m.subject, text: m.text }) }).catch(() => null);
    if (!r || !r.ok) console.log('warning mail not sent');
  }
  await db.from('ai_cap').update({ ...(change || {}), warned: [...new Set([...(row.warned || []).filter((k: string) => w.includes(k)), ...w])], updated_at: new Date().toISOString() }).eq('month', capRow.month);
  // high usage: flag once a month, nothing sent to the family, nothing changed for them
  const { data: high } = await db.rpc('ai_high_usage');
  for (const h of high || []) {
    const { error } = await db.from('ai_flags').insert({ user_id: h.user_id, month: capRow.month });
    if (!error) await rec('high_usage_flagged', h.over_pct === null ? 'over' : 'over ' + h.over_pct + '%');
  }
  await planHourly(S).catch(e => console.log('plan hourly', String(e)));   // SPEC-127
  out.cap = row.cap_cad; out.sync = row.sync_state; out.warnings = w;
  return out;
}

// ---- Stripe, the second payment source (SPEC-100 version 4, part E) ----
async function stripe(path: string, body?: Record<string, unknown>, idem?: string, method?: string) {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return { ok: false, j: null as any };
  const h: Record<string, string> = { authorization: 'Bearer ' + key, 'stripe-version': STRIPE_VERSION };
  if (body) h['content-type'] = 'application/x-www-form-urlencoded';
  if (idem) h['idempotency-key'] = idem;
  const r = await fetch('https://api.stripe.com/v1' + path, { method: method || (body ? 'POST' : 'GET'), headers: h, body: body ? stripeForm(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) console.log('stripe', path, r.status, j && j.error && j.error.type);
  return { ok: r.ok, j };
}
// the grown-up's Stripe customer: only their account id goes to Stripe (Stripe's page asks for the email for the receipt)
async function stripeCustomer(user: string, make: boolean): Promise<string | null> {
  const { data } = await db.from('stripe_customers').select('customer').eq('user_id', user).maybeSingle();
  if (data) return data.customer;
  if (!make) return null;
  const c = await stripe('/customers', { metadata: { user } }, 'customer-' + user);
  if (!c.ok || !c.j?.id) return null;
  await db.from('stripe_customers').upsert({ user_id: user, customer: c.j.id }, { onConflict: 'user_id' });
  return c.j.id;
}
// the price for a country: Google Play's, kept by the hourly job (product_prices); Canada falls back on the product's own
async function priceFor(product: any, country: string): Promise<{ cents: number, currency: string } | null> {
  const { data } = await db.from('product_prices').select('cents,currency').eq('product_id', product.product_id).eq('country', country).maybeSingle();
  if (data) return { cents: data.cents, currency: data.currency };
  if (country === 'CA' && product.play_price_cents) return { cents: product.play_price_cents, currency: product.play_currency || 'CAD' };
  return null;
}
async function checkout(user: any, b: any) {
  const r = readCheckout(b);
  if (!r) return { error: 'bad' };
  const { data: product } = await db.from('products').select('*').eq('product_id', r.product).maybeSingle();
  if (!product) return { error: 'off' };
  const pr = await priceFor(product, r.country);
  if (!pr) return { error: 'price' };
  if (!Deno.env.get('STRIPE_SECRET_KEY')) return { error: 'off' };
  const { data: a } = await db.rpc('engine_web_start', { u: user.id, p_product: r.product, p_token: r.step, p_cents: pr.cents, p_currency: pr.currency,
    p_budget: r.budget, p_topup: r.topup });
  const ans = webStartAnswer(a);
  if (!ans.ok) { await rec('purchase_failed', r.product + ' web ' + ans.error); return ans; }
  const customer = await stripeCustomer(user.id, true);
  if (!customer) return { error: 'server' };
  const S = await settings();
  const s = await stripe('/checkout/sessions', checkoutParams({ product, cents: pr.cents, currency: pr.currency, customer, user: user.id,
    start: ans.start, site: SITE, tax: Number(S.stripe_tax || 0) === 1 }), 'checkout-' + ans.start);
  if (!s.ok || !s.j?.url) { await rec('purchase_failed', r.product + ' web server'); return { error: 'server' }; }
  await rec('purchase_started', r.product + ' web');
  return { ok: true, url: s.j.url };
}
async function billing(user: any) {
  const customer = await stripeCustomer(user.id, false);
  if (!customer) return { error: 'none' };
  const s = await stripe('/billing_portal/sessions', { customer, return_url: SITE + '/parents#membership', ...(await portalConfig()) });
  return s.ok && s.j?.url ? { ok: true, url: s.j.url } : { error: 'server' };
}
// paid: a one-time payment (Checkout) or a subscription's invoice (first month or a renewal). Written and given once.
async function stripePaid(n: any) {
  const { data: product } = await db.from('products').select('*').eq('product_id', n.product || '').maybeSingle();
  let user = n.user;
  if (!user && n.sub) { const { data } = await db.from('subscriptions').select('user_id,product_id').eq('stripe_sub', n.sub).maybeSingle(); user = data?.user_id || null; }
  if (!product || !user) { console.log('stripe paid: unknown product or grown-up'); return; }
  const S = await settings();
  if (n.sub) {
    const th = await sha('stripe:' + n.sub);
    const { data: was } = await db.from('subscriptions').select('state,first_order').eq('token_hash', th).maybeSingle();
    await db.from('subscriptions').upsert({ token_hash: th, source: 'stripe', stripe_sub: n.sub, user_id: user, product_id: product.product_id, state: 'active',
      expires_at: n.until ? new Date(n.until * 1000).toISOString() : null, first_order: was?.first_order || n.order, latest_order: n.order,
      updated_at: new Date().toISOString() }, { onConflict: 'token_hash' });
    if (!was || was.state !== 'active') await rec('subscription_state', product.product_id + ' active');
  }
  const { data: had } = await db.from('purchases').select('id,state').eq('order_id', n.order).maybeSingle();
  let pid = had?.id;
  if (!had) {
    let how = null, by = null, mask = null;
    const q = db.from('purchase_starts').select('id,how').eq('user_id', user).eq('product_id', product.product_id).is('done_at', null);
    const { data: st } = n.start ? await q.eq('id', n.start).maybeSingle() : await q.gt('started_at', new Date(Date.now() - 3 * 3600e3).toISOString()).order('started_at', { ascending: false }).limit(1).maybeSingle();
    if (st) { how = st.how; by = user; await db.from('purchase_starts').update({ done_at: new Date().toISOString() }).eq('id', st.id); }
    if (by) { const { data: u } = await db.auth.admin.getUserById(user); const em = u?.user?.email || ''; if (em.includes('@')) mask = em[0] + '...@' + em.split('@')[1]; }
    const { data: ins } = await db.from('purchases').insert({ user_id: user, order_id: n.order, purchase_token: n.pay, source: 'stripe', product_id: product.product_id,
      product_name: product.name, gives: product.gives || null, currency: n.currency, price_cents: Math.max(0, n.total - n.tax), tax_cents: n.tax, total_cents: n.total,
      state: 'paid', paid_at: new Date().toISOString(), approved_how: how, approved_by: by, approved_mask: mask }).select('id').maybeSingle();
    pid = ins?.id;
  }
  if (!pid) return;
  const g = gives(product, S, n.first);
  const { data: isNew } = await db.rpc('engine_grant', { u: user, p_key: 'stripe:' + n.order, p_purchase: pid, p_product: product.product_id, p_gems: g.gems, p_talks: g.talks, p_features: g.features });
  if (isNew) { await rec('purchase_completed', product.product_id + ' web' + (n.sub && !n.first ? ' renewal' : '')); await onePlan(user).catch(e => console.log('one plan', String(e))); }
}
async function stripeSub(n: any) {
  const th = await sha('stripe:' + n.sub);
  const { data: was } = await db.from('subscriptions').select('state,user_id,product_id,grace_since,pending_product').eq('token_hash', th).maybeSingle();
  const until = n.until ? new Date(n.until * 1000).toISOString() : undefined;
  // SPEC-127: the plan Stripe holds now (a move up, or a move down whose date came); a payment problem's start
  const grace = n.state === 'grace' ? (was && was.grace_since) || new Date().toISOString() : null;
  if (was) {
    const moved = n.product && n.product !== was.product_id;
    await db.from('subscriptions').update({ state: n.state, ...(until ? { expires_at: until } : {}), ...(moved ? { product_id: n.product } : {}),
      ...(moved && was.pending_product === n.product ? { pending_product: null } : {}), grace_since: grace, updated_at: new Date().toISOString() }).eq('token_hash', th);
    if (moved && was.user_id) await db.from('plan_changes').update({ state: 'done', done_at: new Date().toISOString() })
      .eq('user_id', was.user_id).eq('sub_hash', th).eq('state', 'pending').eq('kind', 'down').eq('to_product', n.product);
    if (n.state === 'ended' && was.user_id) await db.from('plan_changes').update({ state: 'done', done_at: new Date().toISOString() })
      .eq('user_id', was.user_id).eq('sub_hash', th).eq('state', 'pending');
  } else if (n.user && n.product && n.state !== 'ended') {
    await db.from('subscriptions').upsert({ token_hash: th, source: 'stripe', stripe_sub: n.sub, user_id: n.user, product_id: n.product, state: n.state,
      expires_at: until || null, grace_since: grace, updated_at: new Date().toISOString() }, { onConflict: 'token_hash' });
  }
  if (!was || was.state !== n.state) await rec('subscription_state', (n.product || 'stripe') + ' ' + n.state);
}
async function stripeRefund(n: any) {
  const keys = [n.pay, n.invoice].filter(Boolean);
  if (!keys.length) return;
  const { data: p } = await db.from('purchases').select('order_id').eq('source', 'stripe').or(keys.map(k => `order_id.eq.${k},purchase_token.eq.${k}`).join(',')).limit(1).maybeSingle();
  if (!p) return;
  const { data: pid } = await db.rpc('purchase_refunded', { p_order: p.order_id, p_route: n.dispute ? 'chargeback' : 'us' });
  if (pid) { await db.rpc('engine_take_back', { p_purchase: pid }); await rec('subscription_state', n.dispute ? 'dispute' : 'refund'); }
}
// ---- Change or cancel your plan (SPEC-127 v2, EPIC-7; migration 0063) ----
// Only the paying grown-up (the account the plan belongs to) reaches these. Perks are given and taken only after Stripe's or
// Google's confirmation. Records: plan_change (kind and a reason word), plan_email (kind): no family named.
const nowIso = () => new Date().toISOString();
const planRec = (kind: string, detail = '') => rec('plan_change', (kind + ' ' + detail).trim());
const benefits = (s: any) => !s.replaced_by && (s.state === 'active' || s.state === 'grace' || (s.state === 'cancelled' && s.expires_at && Date.parse(s.expires_at) > Date.now()));
async function liveSubs(user: string) {
  const { data } = await db.from('subscriptions').select('*').eq('user_id', user).is('replaced_by', null).in('product_id', ['supporter_monthly', 'family_monthly']);
  return (data || []).filter(benefits).sort((a: any, b: any) => String(b.expires_at || '').localeCompare(String(a.expires_at || '')));
}
async function hasLifetime(user: string) {
  const { data } = await db.from('purchases').select('id').eq('user_id', user).eq('product_id', 'supporter_lifetime').in('state', ['paid', 'refund_asked']).limit(1);
  return !!(data && data.length);
}
async function planRow(user: string, r: Record<string, unknown>) {
  const { data } = await db.from('plan_changes').insert({ user_id: user, state: 'done', done_at: r.state === 'pending' ? null : nowIso(), ...r }).select('id').maybeSingle();
  return data && data.id;
}
// One email to the payer's own confirmed sign-in address. Not sent while the owner's Parent emails switch is paused, or
// without the mailing address.
async function mailPlan(user: string, kind: string, d: Record<string, unknown>) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return false;
  const { data: t } = await db.from('owner_text_settings').select('key,value').in('key', ['mail_address', 'parent_emails']);
  const T = Object.fromEntries((t || []).map((r: any) => [r.key, r.value]));
  if (T.parent_emails === 'paused') return false;
  const { data: u } = await db.auth.admin.getUserById(user);
  const to = u?.user && u.user.email_confirmed_at && !u.user.is_anonymous ? u.user.email : null;
  const m = planMailFull(planMail(kind, d), to, T.mail_address);
  if (!m) return false;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify(m) }).catch(() => null);
  if (r && r.ok) await rec('plan_email', kind); else console.log('plan email not sent', kind);
  return !!(r && r.ok);
}
// Stripe's billing page set up once with only the card and invoices (builder question 2); its id kept as a text setting
async function portalConfig(): Promise<Record<string, string>> {
  const { data } = await db.from('owner_text_settings').select('value').eq('key', 'stripe_portal_config').maybeSingle();
  if (data && /^bpc_/.test(data.value)) return { configuration: data.value };
  const c = await stripe('/billing_portal/configurations', STRIPE_PORTAL_CONFIG as any, 'portal-config-v1');
  if (!c.ok || !c.j?.id) return {};
  await db.from('owner_text_settings').upsert({ key: 'stripe_portal_config', value: c.j.id }, { onConflict: 'key' });
  return { configuration: c.j.id };
}
// Stop a monthly plan at once with a refund of its unused days (Lifetime bought over it, or two plans at once)
async function stopWithRefund(row: any): Promise<{ cents: number | null, currency: string }> {
  let refund: number | null = null, cur = 'CAD';
  if (row.source === 'stripe' && row.stripe_sub) {
    const g = await stripe('/subscriptions/' + row.stripe_sub + '?expand[]=latest_invoice');
    if (g.ok) {
      const inv = g.j.latest_invoice || {};
      cur = String(inv.currency || 'cad').toUpperCase();
      const amt = prorate(inv.amount_paid || 0, g.j.current_period_start, g.j.current_period_end);
      if (amt > 0 && inv.payment_intent) { const r = await stripe('/refunds', { payment_intent: inv.payment_intent, amount: amt, metadata: { reason: 'plan_stopped' } }, 'plan-refund-' + row.stripe_sub); if (r.ok) refund = amt; }
      if (g.j.schedule) await stripe('/subscription_schedules/' + (g.j.schedule.id || g.j.schedule) + '/release', {});
      await stripe('/subscriptions/' + row.stripe_sub, undefined, undefined, 'DELETE');
    }
  } else {
    const { data: t } = await db.from('play_tokens').select('token').eq('token_hash', row.token_hash).maybeSingle();
    // Google refunds the unused days itself (revoke with a prorated refund; builder question 1)
    if (t) { const r = await play('/purchases/subscriptionsv2/tokens/' + encodeURIComponent(t.token) + ':revoke', 'POST', { revocationContext: { proratedRefund: {} } }); if (!r.ok) console.log('play revoke', r.status); }
  }
  await db.from('subscriptions').update({ state: 'ended', updated_at: nowIso() }).eq('token_hash', row.token_hash);
  await db.from('plan_changes').update({ state: 'undone' }).eq('user_id', row.user_id).eq('sub_hash', row.token_hash).eq('state', 'pending');
  return { cents: refund, currency: cur };
}
// One plan per family (part F): Lifetime stops every monthly plan; two monthly plans keep the larger one
async function onePlan(user: string) {
  const subs = await liveSubs(user);
  if (!subs.length) return;
  if (await hasLifetime(user)) {
    for (const s of subs) {
      const r = await stopWithRefund(s);
      await planRow(user, { source: s.source || 'play', kind: 'lifetime', from_product: s.product_id, to_product: 'supporter_lifetime', cents: r.cents, currency: r.currency, sub_hash: s.token_hash });
      await planRec('lifetime'); await mailPlan(user, 'change', { kind: 'lifetime', from: s.product_id, cents: r.cents, currency: r.currency });
    }
    return;
  }
  if (subs.length < 2) return;
  const all = subs.map((s: any) => ({ ...s, product: s.product_id, since: s.updated_at }));
  const keep = all.reduce((a: any, b: any) => planKeep(a, b));
  for (const s of all.filter((x: any) => x.token_hash !== keep.token_hash)) {
    const r = await stopWithRefund(s);
    await planRow(user, { source: s.source || 'play', kind: 'merge', from_product: s.product_id, to_product: keep.product_id, cents: r.cents, currency: r.currency, sub_hash: s.token_hash });
    await planRec('merge'); await mailPlan(user, 'change', { kind: 'merge', from: s.product_id, to: keep.product_id, cents: r.cents, currency: r.currency });
  }
}
// Google Play told us about a plan (verify, a notice or the hourly check): a replaced plan, a cancel or a restart
async function playPlanSeen(user: string, th: string, was: any, n: { state: string, product: string, expiry: string | null, pending: string | null, linked: string | null }) {
  if (n.linked && n.linked !== th) {
    const { data: old } = await db.from('subscriptions').select('product_id,replaced_by').eq('token_hash', n.linked).maybeSingle();
    if (old && !old.replaced_by) {
      await db.from('subscriptions').update({ replaced_by: th, updated_at: nowIso() }).eq('token_hash', n.linked);
      const k = n.pending ? 'down' : planMove(old.product_id, n.product);
      if (k === 'up' || k === 'down') {
        const to = n.pending || n.product;
        await planRow(user, { source: 'play', kind: k, from_product: old.product_id, to_product: to, takes_effect: k === 'down' ? n.expiry : nowIso(), state: k === 'down' ? 'pending' : 'done', sub_hash: th });
        await planRec(k); await mailPlan(user, 'change', { kind: k, from: old.product_id, to, at: n.expiry });
      }
    }
  }
  if (!was || was.state === n.state) return;
  if (n.state === 'cancelled') {
    // the grown-up cancelled in Google Play: the reason picked in Membership just before (if any) goes with it
    const { data: ask } = await db.from('plan_changes').select('id').eq('user_id', user).eq('source', 'play').eq('kind', 'cancel').eq('state', 'pending')
      .is('takes_effect', null).gt('created_at', new Date(Date.now() - 864e5).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (ask) await db.from('plan_changes').update({ takes_effect: n.expiry, sub_hash: th, from_product: n.product, to_product: 'free' }).eq('id', ask.id);
    else await planRow(user, { source: 'play', kind: 'cancel', from_product: n.product, to_product: 'free', takes_effect: n.expiry, state: 'pending', sub_hash: th });
    await planRec('cancel'); await mailPlan(user, 'change', { kind: 'cancel', from: n.product, at: n.expiry });
  } else if (n.state === 'active' && was.state === 'cancelled') {
    await db.from('plan_changes').update({ state: 'undone' }).eq('user_id', user).eq('sub_hash', th).eq('kind', 'cancel').eq('state', 'pending');
    await planRow(user, { source: 'play', kind: 'undo', from_product: n.product, sub_hash: th });
    await planRec('undo'); await mailPlan(user, 'change', { kind: 'undo', from: n.product });
  }
}
// The price of a plan in the currency the card plan is paid in (Google Play's price for that country, as Checkout)
async function priceIn(productId: string, currency: string): Promise<number | null> {
  const { data } = await db.from('product_prices').select('cents,country').eq('product_id', productId).eq('currency', currency);
  const row = (data || []).sort((a: any, b: any) => (b.country === 'CA' ? 1 : 0) - (a.country === 'CA' ? 1 : 0))[0];
  if (row) return row.cents;
  const { data: p } = await db.from('products').select('play_price_cents,play_currency').eq('product_id', productId).maybeSingle();
  return p && p.play_price_cents && (p.play_currency || 'CAD') === currency ? p.play_price_cents : null;
}
// The website's change, cancel and undo (the paying grown-up, after the money step: a new sign-in)
async function planCall(user: any, b: any) {
  const r = readPlanCall(b);
  if (!r) return { error: 'bad' };
  if (await hasLifetime(user.id)) return { error: 'lifetime' };
  const sub = (await liveSubs(user.id))[0];
  if (r.action === 'cancel' && sub && sub.source !== 'stripe') {
    // a Google Play plan: the grown-up cancels in Google Play; only the optional reason is kept here
    await planRow(user.id, { source: 'play', kind: 'cancel', from_product: sub.product_id, reason: r.reason, state: 'pending', sub_hash: sub.token_hash });
    return { ok: true, play: true };
  }
  if (!sub) return { error: 'none' };
  if (sub.source !== 'stripe') return { error: 'play' };
  if (!Deno.env.get('STRIPE_SECRET_KEY')) return { error: 'off' };
  const { data: stepOk } = await db.rpc('plan_step_use', { u: user.id, p_token: r.step || '' });
  if (!stepOk) return { error: 'step' };
  const g = await stripe('/subscriptions/' + sub.stripe_sub);
  if (!g.ok) return { error: 'server' };
  const endIso = new Date(g.j.current_period_end * 1000).toISOString(), sched = g.j.schedule ? (g.j.schedule.id || g.j.schedule) : null;
  const release = async () => { if (sched) await stripe('/subscription_schedules/' + sched + '/release', {}); };
  if (r.action === 'cancel') {
    await release();
    const u = await stripe('/subscriptions/' + sub.stripe_sub, { cancel_at_period_end: true });
    if (!u.ok) return { error: 'server' };
    await db.from('plan_changes').update({ state: 'undone' }).eq('user_id', user.id).eq('state', 'pending');
    await db.from('subscriptions').update({ state: 'cancelled', pending_product: null, updated_at: nowIso() }).eq('token_hash', sub.token_hash);
    await planRow(user.id, { source: 'stripe', kind: 'cancel', from_product: sub.product_id, to_product: 'free', takes_effect: endIso, state: 'pending', reason: r.reason, sub_hash: sub.token_hash });
    await planRec('cancel', r.reason || ''); await mailPlan(user.id, 'change', { kind: 'cancel', from: sub.product_id, at: endIso });
    return { ok: true, at: endIso };
  }
  if (r.action === 'undo') {
    await release();
    if (g.j.cancel_at_period_end) { const u = await stripe('/subscriptions/' + sub.stripe_sub, { cancel_at_period_end: false }); if (!u.ok) return { error: 'server' }; }
    await db.from('subscriptions').update({ state: 'active', pending_product: null, updated_at: nowIso() }).eq('token_hash', sub.token_hash);
    await db.from('plan_changes').update({ state: 'undone' }).eq('user_id', user.id).eq('state', 'pending');
    await planRow(user.id, { source: 'stripe', kind: 'undo', from_product: sub.product_id, sub_hash: sub.token_hash });
    await planRec('undo'); await mailPlan(user.id, 'change', { kind: 'undo', from: sub.product_id });
    return { ok: true };
  }
  const kind = planMove(sub.product_id, r.to);
  if (kind === 'lifetime') return { error: 'checkout' };   // Lifetime is bought on Stripe's page; the monthly plan then stops (onePlan)
  if (kind !== 'up' && kind !== 'down') return { error: 'bad' };
  const item = g.j.items && g.j.items.data && g.j.items.data[0];
  const cur = String((item && item.price && item.price.currency) || 'cad').toUpperCase();
  const { data: product } = await db.from('products').select('*').eq('product_id', r.to).maybeSingle();
  const cents = product && await priceIn(r.to, cur);
  if (!item || !product || !cents) return { error: 'price' };
  const price = await stripe('/prices', stripePriceParams(product, cents, cur));
  if (!price.ok || !price.j?.id) return { error: 'server' };
  if (kind === 'up') {
    // the difference for the days left, charged now; the grown-up's own limit for real money still counts
    const extra = prorate(cents - ((item.price && item.price.unit_amount) || 0), g.j.current_period_start, g.j.current_period_end);
    const { data: allow } = await db.rpc('money_allowance', { u: user.id });
    const { data: spent } = await db.rpc('money_spent_month', { u: user.id });
    if (allow !== null && allow !== undefined && Number(spent || 0) + extra > Number(allow)) return { error: 'over' };
    await release();
    const u = await stripe('/subscriptions/' + sub.stripe_sub, stripeUpParams(item.id, price.j.id, user.id, r.to), 'up-' + r.step);
    if (!u.ok) return { error: u.j && u.j.error && u.j.error.type === 'card_error' ? 'card' : 'server' };
    await db.from('plan_changes').update({ state: 'undone' }).eq('user_id', user.id).eq('state', 'pending');
    await db.from('subscriptions').update({ product_id: r.to, pending_product: null, state: 'active', updated_at: nowIso() }).eq('token_hash', sub.token_hash);
    await planRow(user.id, { source: 'stripe', kind: 'up', from_product: sub.product_id, to_product: r.to, cents: extra, currency: cur, sub_hash: sub.token_hash });
    await planRec('up'); await mailPlan(user.id, 'change', { kind: 'up', from: sub.product_id, to: r.to, cents: extra, currency: cur });
    return { ok: true, kind: 'up' };
  }
  await release();
  const sch = await stripe('/subscription_schedules', { from_subscription: sub.stripe_sub }, 'sch-' + r.step);
  const ph = sch.ok && sch.j && sch.j.phases && sch.j.phases[0];
  if (!ph) return { error: 'server' };
  const upd = await stripe('/subscription_schedules/' + sch.j.id, stripeDownPhases({ curPrice: item.price.id, start: ph.start_date, end: g.j.current_period_end, newPrice: price.j.id, user: user.id, product: r.to }));
  if (!upd.ok) { await stripe('/subscription_schedules/' + sch.j.id + '/release', {}); return { error: 'server' }; }
  await db.from('plan_changes').update({ state: 'undone' }).eq('user_id', user.id).eq('state', 'pending');
  await db.from('subscriptions').update({ pending_product: r.to, updated_at: nowIso() }).eq('token_hash', sub.token_hash);
  await planRow(user.id, { source: 'stripe', kind: 'down', from_product: sub.product_id, to_product: r.to, takes_effect: endIso, state: 'pending', sub_hash: sub.token_hash });
  await planRec('down'); await mailPlan(user.id, 'change', { kind: 'down', from: sub.product_id, to: r.to, at: endIso });
  return { ok: true, kind: 'down', at: endIso };
}
// Every hour: changes whose date came, a Google Play cancel asked but never made, reminders, payment problems
async function planHourly(S: any) {
  const now = nowIso(), days = num(S, 'plan_remind_days', 7), grace = num(S, 'plan_grace_days', 7);
  await db.from('plan_changes').update({ state: 'done', done_at: now }).eq('state', 'pending').lt('takes_effect', now);
  await db.from('plan_changes').update({ state: 'failed' }).eq('state', 'pending').is('takes_effect', null).lt('created_at', new Date(Date.now() - 864e5).toISOString());
  const { data: due } = await db.from('plan_changes').select('*').eq('state', 'pending').in('kind', ['down', 'cancel']).is('reminded_at', null)
    .gt('takes_effect', now).lte('takes_effect', new Date(Date.now() + days * 864e5).toISOString()).limit(50);
  for (const c of (due || []).filter((c: any) => remindDue(c, days))) {
    await db.from('plan_changes').update({ reminded_at: nowIso() }).eq('id', c.id);
    await mailPlan(c.user_id, 'remind', { kind: c.kind, from: c.from_product, to: c.to_product, at: c.takes_effect, days });
  }
  const { data: probs } = await db.from('subscriptions').select('token_hash,user_id,product_id,source').eq('state', 'grace').is('problem_mailed_at', null).is('replaced_by', null).limit(50);
  for (const s of probs || []) {
    await db.from('subscriptions').update({ problem_mailed_at: nowIso() }).eq('token_hash', s.token_hash);
    if (s.user_id) await mailPlan(s.user_id, 'problem', { from: s.product_id, days: grace, source: s.source || 'play' });
  }
  await db.from('subscriptions').update({ problem_mailed_at: null }).eq('state', 'active').not('problem_mailed_at', 'is', null);
}
// ---- end of change or cancel your plan ----

async function stripeNotice(raw: string, sig: string) {
  const secret = (Deno.env.get('STRIPE_WEBHOOK_SECRET') || '').trim();
  if (!await stripeSigOk(sig, raw, secret)) {
    // why a notice was turned away, without the secret or the notice: is the secret there and shaped right, is the time fresh
    const t = Number((sig.split(',').find(p => p.startsWith('t=')) || '').slice(2));
    console.log('stripe notice refused', secret ? (secret.startsWith('whsec_') ? 'secret whsec len ' + secret.length : 'secret not whsec') : 'no secret',
      'age ' + (Number.isFinite(t) ? Math.floor(Date.now() / 1000) - t : 'none'), 'v1 ' + sig.split(',').filter(p => p.startsWith('v1=')).length);
    return false;
  }
  let ev: any = null;
  try { ev = JSON.parse(raw); } catch { return false; }
  const { error } = await db.from('stripe_events').insert({ id: ev.id, kind: String(ev.type).slice(0, 60) });
  if (error) return true;   // seen before: handled once
  const n = readStripe(ev);
  try {
    if (n?.kind === 'paid') await stripePaid(n);
    else if (n?.kind === 'sub') await stripeSub(n);
    else if (n?.kind === 'refund') await stripeRefund(n);
  } catch (e) {
    await db.from('stripe_events').delete().eq('id', ev.id);   // Stripe sends it again later
    throw e;
  }
  return true;
}

Deno.serve(async req => {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors(req), 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
  if (req.method !== 'POST') return json({ error: 'bad' }, 405);
  const raw = await req.text();
  let b: any = {};
  try { b = JSON.parse(raw); } catch { /* empty */ }
  try {
    // Stripe's notice, signed with the webhook secret
    const sig = req.headers.get('stripe-signature');
    if (sig) return (await stripeNotice(raw, sig)) ? json({ ok: true }) : json({ error: 'bad' }, 400);
    // Google's notice (Pub/Sub push), signed by Google (or with the key in the address); the message is only a pointer:
    // Google is asked again
    const key = new URL(req.url).searchParams.get('key');
    if (key !== null || (b && b.message && b.subscription)) {
      const want = Deno.env.get('PLAY_RTDN_KEY');
      const ok = key !== null ? !!want && key === want : await googleSigned(req);
      if (!ok) return json({ error: 'bad' }, 403);
      if (readNotice(b)?.kind === 'test') console.log('play notice test received');
      const n = readNotice(b);
      if (n && n.kind === 'voided') await refunded(n.token || null, n.order || null);
      else if (n && (n.kind === 'subs' || n.kind === 'inapp') && n.token && n.product) await handle(n.token, n.product, null);
      return json({ ok: true });
    }
    if (b.action === 'hourly') {
      const { data: ok } = await db.rpc('purchase_engine_cron_ok', { p: req.headers.get('x-cron-secret') || '' });
      if (!ok) return json({ error: 'bad' }, 403);
      return json(await hourly());
    }
    // a grown-up signed in on the game
    const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    const { data } = tok.split('.').length === 3 ? await db.auth.getUser(tok) : { data: null as any };
    const user = data && data.user && !data.user.is_anonymous ? data.user : null;
    if (!user) return json({ error: 'signin' }, 401);
    if (b.action === 'start') {
      const r = readStart(b);
      if (!r) return json({ error: 'bad' }, 400);
      const { data: a } = await db.rpc('engine_start', { u: user.id, p_product: r.product, p_token: r.step, p_cents: r.cents, p_currency: r.currency });
      const ans = startAnswer(a);
      await rec(ans.ok ? 'purchase_started' : 'purchase_failed', r.product + (ans.ok ? '' : ' ' + ans.error));
      return json(ans);
    }
    if (b.action === 'checkout') return json(await checkout(user, b));
    if (b.action === 'billing') return json(await billing(user));
    if (b.action === 'change' || b.action === 'cancel' || b.action === 'undo') return json(await planCall(user, b));   // SPEC-127
    if (b.action === 'verify') {
      const r = readVerify(b);
      if (!r) return json({ error: 'bad' }, 400);
      const a = await handle(r.token, r.product, user.id);
      return json(a.ok ? { ok: true, state: a.state } : { error: a.state });
    }
    return json({ error: 'bad' }, 400);
  } catch (e) {
    console.log('engine', String(e));
    return json({ error: 'server' }, 500);
  }
});
