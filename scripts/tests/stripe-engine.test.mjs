// SPEC-100 version 4, part E (game 0.6.206): Stripe as the purchase engine's second payment source. The rules are in
// docs/functions/purchase-engine/logic.mjs; the database side is migration 0049.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import * as L from '../../docs/functions/purchase-engine/logic.mjs';

const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const sign = (raw, secret, t) => 't=' + t + ',v1=' + createHmac('sha256', secret).update(t + '.' + raw).digest('hex');

test('E: Stripe\'s signature is checked (secret, body, 5 minutes), and a wrong one is refused', async () => {
  const raw = '{"id":"evt_123456","type":"invoice.paid"}', now = 1796745600;
  assert.equal(await L.stripeSigOk(sign(raw, 'whsec_x', now), raw, 'whsec_x', now), true);
  assert.equal(await L.stripeSigOk(sign(raw, 'whsec_x', now - 299), raw, 'whsec_x', now), true);
  assert.equal(await L.stripeSigOk(sign(raw, 'whsec_x', now - 301), raw, 'whsec_x', now), false, 'older than 5 minutes');
  assert.equal(await L.stripeSigOk(sign(raw, 'whsec_y', now), raw, 'whsec_x', now), false, 'another secret');
  assert.equal(await L.stripeSigOk(sign(raw, 'whsec_x', now), raw + ' ', 'whsec_x', now), false, 'a changed body');
  assert.equal(await L.stripeSigOk(sign(raw, 'whsec_x', now), raw, '', now), false, 'no secret set: nothing is accepted');
  assert.equal(await L.stripeSigOk('t=' + now + ',v1=00,' + sign(raw, 'whsec_x', now).split(',')[1], raw, 'whsec_x', now), true, 'any v1 may match');
});

test('E: the checkout page is Stripe\'s, with the server\'s price, tax by Stripe Tax, and only ids sent', () => {
  const sub = L.checkoutParams({ product: { product_id: 'family_monthly', kind: 'subs', name: 'Family' }, cents: 899, currency: 'CAD', customer: 'cus_abcdef',
    user: '11111111-2222-3333-4444-555555555555', start: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', site: 'https://dreneric.com', tax: true });
  assert.equal(sub.mode, 'subscription');
  assert.equal(sub.line_items[0].price_data.unit_amount, 899);
  assert.equal(sub.line_items[0].price_data.currency, 'cad');
  assert.deepEqual(sub.line_items[0].price_data.recurring, { interval: 'month' });
  assert.equal(sub.line_items[0].price_data.product_data.tax_code, L.STRIPE_TAX_CODE);
  assert.deepEqual(sub.automatic_tax, { enabled: true });
  assert.equal(sub.subscription_data.metadata.product, 'family_monthly');
  assert.equal(sub.success_url, 'https://dreneric.com/parents?paid=1');
  assert.equal(sub.cancel_url, 'https://dreneric.com/parents?paid=0');
  const once = L.checkoutParams({ product: { product_id: 'supporter_lifetime', kind: 'inapp', name: 'Supporter Lifetime' }, cents: 9999, currency: 'CAD',
    customer: 'cus_abcdef', user: 'u', start: 's', site: 'https://dreneric.com', tax: false });
  assert.equal(once.mode, 'payment');
  assert.equal(once.line_items[0].price_data.recurring, undefined);
  assert.equal(once.payment_intent_data.metadata.product, 'supporter_lifetime');
  assert.deepEqual(once.automatic_tax, { enabled: false });
  const form = L.stripeForm(sub);
  assert.match(form, /line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=899/);
  assert.doesNotMatch(form, /email|name%5D=[^&]*%40/, 'no email goes to Stripe from us');
});

test('E: the website\'s Pay request is read strictly (product, country, money step, limit)', () => {
  const ok = { product: 'family_monthly', currency: 'cad', cents: 899, step: 'a'.repeat(36), country: 'ca' };
  assert.deepEqual(L.readCheckout(ok), { product: 'family_monthly', currency: 'CAD', cents: 899, step: 'a'.repeat(36), country: 'CA', budget: null, topup: null });
  assert.equal(L.readCheckout({ ...ok, country: 'CAN' }), null);
  assert.equal(L.readCheckout({ ...ok, step: 'x' }), null);
  assert.equal(L.readCheckout({ ...ok, budget: 50 }), null, 'a budget under 1.00 is refused');
  assert.equal(L.readCheckout({ ...ok, budget: 2000, topup: 8000 }).topup, 8000);
  assert.deepEqual(L.webStartAnswer('ok:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'), { ok: true, start: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' });
  assert.deepEqual(L.webStartAnswer('over'), { error: 'budget' });
  assert.deepEqual(L.webStartAnswer('have'), { error: 'have' });
  assert.deepEqual(L.startAnswer('have'), { error: 'have' }, 'the app refuses a second plan too');
});

test('E: Stripe\'s notices become paid, subscription states and refunds', () => {
  const ev = (type, object) => ({ id: 'evt_abcdef1', type, data: { object } });
  const once = L.readStripe(ev('checkout.session.completed', { mode: 'payment', payment_status: 'paid', payment_intent: 'pi_abc123', currency: 'cad',
    amount_total: 11299, total_details: { amount_tax: 1300 }, metadata: { user: 'u1', product: 'supporter_lifetime', start: 's1' } }));
  assert.deepEqual(once, { kind: 'paid', order: 'pi_abc123', pay: 'pi_abc123', user: 'u1', product: 'supporter_lifetime', start: 's1', currency: 'CAD', total: 11299, tax: 1300, first: true });
  assert.equal(L.readStripe(ev('checkout.session.completed', { mode: 'subscription', payment_status: 'paid' })), null, 'subscriptions are paid by their invoice');
  assert.equal(L.readStripe(ev('checkout.session.completed', { mode: 'payment', payment_status: 'unpaid', payment_intent: 'pi_1' })), null, 'not paid yet: nothing given');
  const inv = L.readStripe(ev('invoice.paid', { id: 'in_abc123', subscription: 'sub_abc123', payment_intent: 'pi_def456', currency: 'cad', amount_paid: 1016, tax: 117,
    billing_reason: 'subscription_cycle', subscription_details: { metadata: { user: 'u1', product: 'family_monthly' } }, lines: { data: [{ period: { end: 1799424000 } }] } }));
  assert.equal(inv.order, 'in_abc123'); assert.equal(inv.sub, 'sub_abc123'); assert.equal(inv.first, false); assert.equal(inv.until, 1799424000); assert.equal(inv.product, 'family_monthly');
  assert.equal(L.readStripe(ev('customer.subscription.updated', { id: 'sub_abc123', status: 'active', cancel_at_period_end: true, metadata: {} })).state, 'cancelled');
  assert.equal(L.readStripe(ev('customer.subscription.updated', { id: 'sub_abc123', status: 'past_due', metadata: {} })).state, 'grace');
  assert.equal(L.readStripe(ev('customer.subscription.deleted', { id: 'sub_abc123', status: 'canceled', metadata: {} })).state, 'ended');
  assert.deepEqual(L.readStripe(ev('charge.refunded', { refunded: true, payment_intent: 'pi_abc123', invoice: null })), { kind: 'refund', pay: 'pi_abc123', invoice: null });
  assert.equal(L.readStripe(ev('charge.refunded', { refunded: false, payment_intent: 'pi_abc123' })), null, 'a part refund keeps the purchase');
  assert.equal(L.readStripe(ev('charge.dispute.created', { payment_intent: 'pi_abc123' })).dispute, true);
  assert.equal(L.readStripe(ev('customer.created', {})), null);
  for (const t of L.STRIPE_EVENTS) assert.ok(t === 'customer.subscription.created' || L.readStripe(ev(t, {})) !== undefined);
});

test('E: the engine function and the database keep the rules (secrets, signed notices once, one plan per family, the limit)', () => {
  const fn = read('docs/functions/purchase-engine/index.ts'), mig = read('docs/migrations/0049_stripe_engine.sql');
  assert.match(fn, /Deno\.env\.get\('STRIPE_SECRET_KEY'\)/); assert.match(fn, /Deno\.env\.get\('STRIPE_WEBHOOK_SECRET'\)/);
  assert.doesNotMatch(fn + read('www/parents.mjs'), /sk_(live|test)_[A-Za-z0-9]|whsec_[A-Za-z0-9]{8}|rk_(live|test)_/, 'no Stripe key in the code');
  assert.match(fn, /'stripe-version': STRIPE_VERSION/);
  assert.match(fn, /from\('stripe_events'\)\.insert/, 'a notice is handled once');
  assert.match(fn, /p_key: 'stripe:' \+ n\.order/, 'given once, like play:<order>');
  assert.match(fn, /engine_web_start/);
  assert.match(mig, /source in \('play', 'stripe'\)/);
  assert.match(mig, /if public\.engine_is_plan\(p_product\) and public\.engine_have\(u\) is not null then return 'have'/);
  assert.match(mig, /gate_num\('web_pay', 0\) <> 1/, 'website payments stay off until the owner switches them on');
  assert.match(mig, /'family_monthly', 'subs', 'monthly'/);
  assert.match(mig, /money_topup_guard/);
});
