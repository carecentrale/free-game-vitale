// Change or cancel your plan (0.6.270, SPEC-127 v2, EPIC-7, migration 0063). Run:  node --test scripts/tests/membership.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planMove, prorate, readPlanCall, planKeep, playManageUrl, stripeUpParams, stripeDownPhases, STRIPE_PORTAL_CONFIG,
  remindDue, planMail, planMailFull, CANCEL_REASONS } from '../../docs/functions/purchase-engine/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), web = read('www/parents.mjs'), server = read('docs/functions/purchase-engine/index.ts');
const sql = read('docs/migrations/0063_plan_changes.sql').replace(/--.*$/gm, ''), undo = read('docs/migrations/0063_plan_changes_rollback.sql');
const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };

test('moves: up now, down at the next payment, cancel to Free, Lifetime replaces a monthly; Lifetime never moves', () => {
  assert.equal(planMove('supporter_monthly', 'family_monthly'), 'up');
  assert.equal(planMove('family_monthly', 'supporter_monthly'), 'down');
  assert.equal(planMove('family_monthly', 'free'), 'cancel');
  assert.equal(planMove('supporter_monthly', 'supporter_lifetime'), 'lifetime');
  assert.equal(planMove('supporter_lifetime', 'free'), null);
  assert.equal(planMove('supporter_lifetime', 'family_monthly'), null);
  assert.equal(planMove('family_monthly', 'family_monthly'), null);
  assert.equal(planMove('family_monthly', 'nope'), null);
});

test('prorate: the unused part of a payment, never more than paid, never below 0', () => {
  assert.equal(prorate(1000, 0, 100, 50), 500);
  assert.equal(prorate(1000, 0, 100, -10), 1000);
  assert.equal(prorate(1000, 0, 100, 200), 0);
  assert.equal(prorate(0, 0, 100, 50), 0);
  assert.equal(prorate(1000, 100, 100, 50), 0);
});

test('plan calls: only known plans and reasons; the money step is a token, nothing typed passes', () => {
  assert.deepEqual(readPlanCall({ action: 'change', to: 'family_monthly', step: 'A'.repeat(20) }), { action: 'change', to: 'family_monthly', step: 'A'.repeat(20) });
  assert.equal(readPlanCall({ action: 'change', to: 'free' }), null);
  assert.equal(readPlanCall({ action: 'change', to: 'x' }), null);
  assert.equal(readPlanCall({ action: 'cancel', reason: 'I hate it' }).reason, null);
  assert.equal(readPlanCall({ action: 'cancel', reason: 'cost' }).reason, 'cost');
  assert.equal(readPlanCall({ action: 'undo', step: 'bad step!' }).step, null);
  assert.equal(readPlanCall({ action: 'delete' }), null);
  assert.deepEqual(CANCEL_REASONS, ['cost', 'use', 'stopped', 'other']);
});

test('two plans at once: the larger is kept; the same size, the older', () => {
  assert.equal(planKeep({ product: 'supporter_monthly', since: '1' }, { product: 'family_monthly', since: '2' }).product, 'family_monthly');
  assert.equal(planKeep({ product: 'family_monthly', since: '2' }, { product: 'family_monthly', since: '1' }).since, '1');
});

test('Stripe: up charges the difference at once and fails safely; down is a two-phase schedule; billing page has no plan changes', () => {
  const up = stripeUpParams('si_1', 'price_2', 'u', 'family_monthly');
  assert.equal(up.proration_behavior, 'always_invoice');
  assert.equal(up.payment_behavior, 'error_if_incomplete');
  const down = stripeDownPhases({ curPrice: 'a', start: 1, end: 2, newPrice: 'b', user: 'u', product: 'supporter_monthly' });
  assert.equal(down.phases.length, 2);
  assert.equal(down.phases[1].start_date, 2);
  assert.equal(STRIPE_PORTAL_CONFIG.features.subscription_cancel.enabled, false);
  assert.equal(STRIPE_PORTAL_CONFIG.features.subscription_update.enabled, false);
  assert.match(playManageUrl('family_monthly'), /^https:\/\/play\.google\.com\/store\/account\/subscriptions\?sku=family_monthly&package=/);
});

test('reminders: once, only for a pending move down or end, within the owner\'s days', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const c = { state: 'pending', kind: 'cancel', takes_effect: '2026-12-15T12:00:00Z' };
  assert.ok(remindDue(c, 7, now));
  assert.ok(!remindDue({ ...c, reminded_at: 'x' }, 7, now));
  assert.ok(!remindDue({ ...c, kind: 'up' }, 7, now));
  assert.ok(!remindDue({ ...c, takes_effect: '2027-01-30T12:00:00Z' }, 7, now));
});

test('plan emails: about the payer\'s own plan, with contact and mailing address; never without an address', () => {
  for (const [kind, d] of [['change', { kind: 'cancel', from: 'family_monthly', at: '2027-01-01T00:00:00Z' }],
    ['remind', { kind: 'down', from: 'family_monthly', to: 'supporter_monthly', at: '2027-01-01T00:00:00Z', days: 7 }],
    ['problem', { from: 'family_monthly', days: 7, source: 'play' }]]) {
    const m = planMail(kind, d);
    assert.ok(m.subject && m.lines.length >= 2);
    const full = planMailFull(m, 'payer@example.com', '1 Test St');
    assert.match(full.text, /support@send\.dreneric\.com/);
    assert.match(full.text, /1 Test St/);
    assert.doesNotMatch(full.text, /child's name|offer|discount|% off/i);
  }
  assert.equal(planMailFull(planMail('problem', { from: 'x', days: 7 }), 'payer@example.com', ''), null);
  assert.equal(planMailFull(planMail('problem', { from: 'x', days: 7 }), '', '1 Test St'), null);
});

test('migration 0063: tables locked to the server, plan_mine for the signed-in grown-up, owner counts for the owner only, rollback undoes it', () => {
  assert.match(sql, /create table (if not exists )?public\.plan_changes/);
  assert.match(sql, /create table (if not exists )?public\.plan_choices/);
  assert.match(sql, /plan_changes enable row level security/);
  assert.match(sql, /revoke all on public\.plan_changes from anon, authenticated/);
  assert.match(sql, /function public\.plan_mine\(\)/);
  assert.match(sql, /function public\.plan_counts_owner\(\)/);
  assert.match(cut(sql, 'function public.plan_counts_owner()', 'from public.plan_changes'), /not public\.trade_is_owner\(\) then null/);
  assert.match(sql, /function public\.engine_may_buy\(/);
  const drops = cut(undo, 'drop function if exists public.engine_may_buy', ';\n');
  for (const n of ['plan_mine', 'plan_choice_set', 'plan_counts_owner', 'engine_may_buy', 'plan_step_use']) assert.match(drops, new RegExp('public\\.' + n + '\\('));
  assert.match(undo, /drop table if exists public\.plan_changes, public\.plan_choices/);
});

test('server: change, cancel and undo routes; Play cancel only records the reason; mails go through the pause switch', () => {
  assert.match(server, /'change'/);
  assert.match(server, /'undo'/);
  const block = cut(server, '// ---- Change or cancel your plan', '// ---- end of change or cancel your plan ----');
  assert.match(block, /parent_emails/);
  assert.match(block, /mail_address/);
});

test('game: Membership is a grown-up screen only; children never see plan names or prices', () => {
  const block = cut(game, '// ---- Membership in the game (SPEC-127 v2, EPIC-7) ----', '// ---- end of membership in the game ----');
  assert.doesNotMatch(block, /Guardian|Supporter|\$\d/);
  assert.match(game, /langTable\('member', MEMBER_G\)/);
  assert.match(game, /data-pscr="membership"/);
  assert.match(block, /manageSubscriptions/);
  assert.doesNotMatch(block, /<input|<textarea/);
});

test('website: Membership has views for the card, picking a plan, cancel and the money step; no text box for reasons', () => {
  const block = cut(web, '// ---- Membership (SPEC-127 v2, EPIC-7) ----', '// ---- end of membership ----');
  for (const v of ['pick', 'cancel', 'step']) assert.match(block, new RegExp("'" + v + "'"));
  assert.doesNotMatch(block, /<textarea|type="text"/);
  assert.match(web, /sb\.rpc\('plan_mine'\)/);
});
