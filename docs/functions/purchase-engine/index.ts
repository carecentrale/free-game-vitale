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
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { ORIGINS, PACKAGE, readStart, readVerify, startAnswer, readNotice, oneTimeState, subState, subPaid, subExpiry, buyerOf, gives,
  cents, capCad, anthropicAmount, warnings, warnEmail, pushClaimsOk, SITE, STRIPE_VERSION, stripeForm, stripeSigOk, readCheckout, webStartAnswer,
  checkoutParams, readStripe } from './logic.mjs';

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
  if (!product) return { ok: false, state: 'unknown' };
  const th = await sha(token), S = await settings();
  let state = 'none', order: string | null = null, buyer: string | null = null, first = true, expiry: string | null = null;
  if (product.kind === 'subs') {
    const g = await play('/purchases/subscriptionsv2/tokens/' + encodeURIComponent(token));
    if (!g.ok) return { ok: false, state: 'google' };
    state = subState(g.j); order = g.j.latestOrderId || null; buyer = buyerOf(g.j); expiry = subExpiry(g.j);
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
    const { data: was } = await db.from('subscriptions').select('state,first_order').eq('token_hash', th).maybeSingle();
    first = !was || !was.first_order || was.first_order === order;
    await db.from('subscriptions').upsert({ token_hash: th, user_id: user, product_id: productId, state, expires_at: expiry,
      first_order: was && was.first_order || order, latest_order: order, updated_at: new Date().toISOString() }, { onConflict: 'token_hash' });
    if (!was || was.state !== state) await rec('subscription_state', productId + ' ' + state);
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
    const m = warnEmail(fresh, String(row.month).slice(0, 7));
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
  out.cap = row.cap_cad; out.sync = row.sync_state; out.warnings = w;
  return out;
}

// ---- Stripe, the second payment source (SPEC-100 version 4, part E) ----
async function stripe(path: string, body?: Record<string, unknown>, idem?: string) {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return { ok: false, j: null as any };
  const h: Record<string, string> = { authorization: 'Bearer ' + key, 'stripe-version': STRIPE_VERSION };
  if (body) h['content-type'] = 'application/x-www-form-urlencoded';
  if (idem) h['idempotency-key'] = idem;
  const r = await fetch('https://api.stripe.com/v1' + path, { method: body ? 'POST' : 'GET', headers: h, body: body ? stripeForm(body) : undefined });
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
  const s = await stripe('/billing_portal/sessions', { customer, return_url: SITE + '/parents?part=support' });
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
  if (isNew) await rec('purchase_completed', product.product_id + ' web' + (n.sub && !n.first ? ' renewal' : ''));
}
async function stripeSub(n: any) {
  const th = await sha('stripe:' + n.sub);
  const { data: was } = await db.from('subscriptions').select('state,user_id').eq('token_hash', th).maybeSingle();
  const until = n.until ? new Date(n.until * 1000).toISOString() : undefined;
  if (was) {
    await db.from('subscriptions').update({ state: n.state, ...(until ? { expires_at: until } : {}), updated_at: new Date().toISOString() }).eq('token_hash', th);
  } else if (n.user && n.product && n.state !== 'ended') {
    await db.from('subscriptions').upsert({ token_hash: th, source: 'stripe', stripe_sub: n.sub, user_id: n.user, product_id: n.product, state: n.state,
      expires_at: until || null, updated_at: new Date().toISOString() }, { onConflict: 'token_hash' });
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
