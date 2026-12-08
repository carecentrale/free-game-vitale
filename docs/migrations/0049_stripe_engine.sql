-- 0049: Stripe as the purchase engine's second payment source (SPEC-100 version 4, part E; game 0.6.206). Approved by Nick
-- on 8 Dec 2026 (the hand-off "Parent portal and Supporter, SPEC-098, SPEC-084, SPEC-100", and "Yes, apply as each part ships").
-- Nothing about a child. The card details stay with Stripe: the server keeps only Stripe's ids, amounts and states.
-- 1. purchases.source may be 'stripe'; subscriptions know their source and Stripe's subscription id (the token_hash of a
--    Stripe subscription is the hash of 'stripe:<subscription id>').
-- 2. stripe_customers: the grown-up's Stripe customer id (one per grown-up), made by the server at the first checkout.
-- 3. stripe_events: the ids of Stripe's notices already handled, so a notice sent twice is handled once (kept 60 days).
-- 4. parent_settings.money_topup / money_topup_month: the grown-up's one-time top-up (SPEC-100 E), counted on top of the
--    monthly budget in the month it was set. Raising it needs a fresh money step, like the budget (money_budget_guard).
-- 5. The Family plan's product (Google Play family_monthly, base plan monthly), off until the owner switches it on.
-- 6. One active plan per family: engine_have(u). engine_start refuses a second plan ('have'), and engine_web_start does the
--    website's checks (money step, the limit set in the pay step, budget with top-up, one plan) in one transaction.
-- 7. supporter_now counts the Family plan like Supporter Monthly, and says which product.

alter table public.purchases drop constraint if exists purchases_source_check;
alter table public.purchases add constraint purchases_source_check check (source in ('play', 'stripe'));

alter table public.subscriptions add column if not exists source text not null default 'play' check (source in ('play', 'stripe'));
alter table public.subscriptions add column if not exists stripe_sub text unique check (stripe_sub is null or stripe_sub ~ '^sub_[A-Za-z0-9]{6,80}$');

create table if not exists public.stripe_customers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  customer text not null unique check (customer ~ '^cus_[A-Za-z0-9]{6,80}$'),
  made_at timestamptz not null default now()
);
alter table public.stripe_customers enable row level security;
revoke all on public.stripe_customers from anon, authenticated;

create table if not exists public.stripe_events (
  id text primary key check (id ~ '^evt_[A-Za-z0-9]{6,80}$'),
  kind text not null check (char_length(kind) <= 60),
  seen_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

alter table public.parent_settings add column if not exists money_topup integer check (money_topup is null or money_topup between 0 and 10000000);
alter table public.parent_settings add column if not exists money_topup_month date;

insert into public.products (product_id, kind, plan_id, name, gives, sort, display_price) values
  ('family_monthly', 'subs', 'monthly', 'Family', 'Supporter for up to 3 grown-ups and 6 children', 3, 'CA$8.99')
  on conflict (product_id) do nothing;

-- this month's allowance: the budget, plus the one-time top-up if it was set this month
create or replace function public.money_allowance(u uuid) returns integer language sql stable security definer set search_path = public as $$
  select case when s.money_budget is null then null else s.money_budget +
    case when s.money_topup_month = date_trunc('month', now() at time zone coalesce(s.money_tz, 'America/Toronto'))::date then coalesce(s.money_topup, 0) else 0 end end
  from public.parent_settings s where s.user_id = u $$;

-- the plans (Supporter Monthly, Family, Lifetime): does this family already have one that is paid?
create or replace function public.engine_have(u uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select p.source from public.purchases p where p.user_id = u and p.product_id = 'supporter_lifetime' and p.state in ('paid', 'refund_asked') limit 1),
    (select s.source from public.subscriptions s where s.user_id = u and s.product_id in ('supporter_monthly', 'family_monthly') and public.sub_benefits(s) limit 1)) $$;

create or replace function public.engine_is_plan(p text) returns boolean language sql immutable as $$
  select p in ('supporter_monthly', 'family_monthly', 'supporter_lifetime') $$;

-- Buy in the app (0043's, plus 'have': a family with a plan cannot buy a second; the budget counts the top-up)
create or replace function public.engine_start(u uuid, p_product text, p_token text, p_cents integer, p_currency text) returns text
  language plpgsql security definer set search_path = public as $$
declare how text; s public.parent_settings; sid uuid;
begin
  if not exists (select 1 from public.products p where p.product_id = p_product)
     or public.gate_num('buy_live', 0) <> 1 or public.gate_num('prod_' || p_product || '_on', 0) <> 1 then return 'off'; end if;
  if p_cents is null or p_cents < 0 or coalesce(p_currency, '') !~ '^[A-Z]{3}$' then return 'off'; end if;
  if public.engine_is_plan(p_product) and public.engine_have(u) is not null then return 'have'; end if;
  select * into s from public.parent_settings where user_id = u;
  if s.money_budget is null then return 'no_budget'; end if;
  if upper(coalesce(s.money_currency, 'CAD')) <> p_currency then return 'currency'; end if;
  if public.money_spent_month(u) + p_cents > public.money_allowance(u) then return 'over'; end if;
  how := public.money_step_use(u, p_token);
  if how is null then return 'step'; end if;
  insert into public.purchase_starts (user_id, product_id, cents, currency, how) values (u, p_product, p_cents, p_currency, how) returning id into sid;
  return 'ok:' || sid || ':' || public.engine_buyer(u);
end $$;

-- Buy on the website (SPEC-100 E): the money step just finished (a fresh sign-in), the limit the grown-up chose on the pay
-- step (a monthly budget, and an optional one-time top-up this month), then the same checks as the app. Raising the
-- limit goes through money_budget_guard, which takes the same fresh step. 'ok:<start id>', or 'off', 'have', 'step',
-- 'no_budget', 'currency', 'over'.
create or replace function public.engine_web_start(u uuid, p_product text, p_token text, p_cents integer, p_currency text,
  p_budget integer, p_topup integer) returns text
  language plpgsql security definer set search_path = public as $$
declare st public.money_steps; s public.parent_settings; sid uuid; m date;
begin
  if not exists (select 1 from public.products p where p.product_id = p_product)
     or public.gate_num('buy_live', 0) <> 1 or public.gate_num('web_pay', 0) <> 1 or public.gate_num('prod_' || p_product || '_on', 0) <> 1 then return 'off'; end if;
  if p_cents is null or p_cents < 0 or coalesce(p_currency, '') !~ '^[A-Z]{3}$' then return 'off'; end if;
  if public.engine_is_plan(p_product) and public.engine_have(u) is not null then return 'have'; end if;
  select * into st from public.money_steps where token_hash = public.gate_sha(coalesce(p_token, ''));
  if not found or st.user_id is distinct from u or st.how <> 'signin' or st.done_at is null or st.used_at is not null
     or st.done_at < now() - interval '10 minutes' then return 'step'; end if;
  select * into s from public.parent_settings where user_id = u;
  if s.money_currency is not null and upper(s.money_currency) <> p_currency then return 'currency'; end if;
  -- the limit chosen on the pay step (only ever what the grown-up typed or picked; nothing is raised by itself)
  if p_budget is not null or p_topup is not null then
    m := date_trunc('month', now() at time zone coalesce(s.money_tz, 'America/Toronto'))::date;
    insert into public.parent_settings (user_id, money_budget, money_currency, money_topup, money_topup_month, changed_from)
      values (u, coalesce(p_budget, s.money_budget), p_currency, case when p_topup > 0 then p_topup end, case when p_topup > 0 then m end, 'website')
      on conflict (user_id) do update set money_budget = coalesce(p_budget, parent_settings.money_budget), money_currency = p_currency,
        money_topup = case when p_topup is not null then nullif(p_topup, 0) else parent_settings.money_topup end,
        money_topup_month = case when p_topup is not null then case when p_topup > 0 then m end else parent_settings.money_topup_month end,
        changed_from = 'website';
  end if;
  if public.money_allowance(u) is null then return 'no_budget'; end if;
  if public.money_spent_month(u) + p_cents > public.money_allowance(u) then return 'over'; end if;
  update public.money_steps set used_at = coalesce(used_at, now()) where token_hash = st.token_hash;
  insert into public.purchase_starts (user_id, product_id, cents, currency, how) values (u, p_product, p_cents, p_currency, 'signin') returning id into sid;
  return 'ok:' || sid;
end $$;
revoke all on function public.engine_web_start(uuid, text, text, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.engine_have(uuid) from public, anon, authenticated;
revoke all on function public.money_allowance(uuid) from public, anon, authenticated;

-- the budget guard also guards the top-up: a raise of either needs a fresh money step
create or replace function public.money_topup_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.money_topup, 0) > coalesce(case when tg_op = 'UPDATE' then old.money_topup end, 0)
     and auth.role() <> 'service_role' and not public.money_step_take(new.user_id) then raise exception 'money_signin' using errcode = 'insufficient_privilege'; end if;
  if coalesce(new.money_topup, 0) > public.gate_num('gate_budget_max', 200) * 100 then raise exception 'money_budget_max' using errcode = 'check_violation'; end if;
  return new;
end $$;
drop trigger if exists money_topup_guard on public.parent_settings;
create trigger money_topup_guard before insert or update of money_topup on public.parent_settings for each row execute function public.money_topup_guard();

-- Supporter: the Family plan counts like Supporter Monthly; 'product' says which
create or replace function public.supporter_now(u uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare life timestamptz; mon public.subscriptions; f public.supporters; since timestamptz;
begin
  if u is null then return null; end if;
  select min(paid_at) into life from public.purchases where user_id = u and product_id = 'supporter_lifetime' and state in ('paid', 'refund_asked');
  select * into mon from public.subscriptions s where s.user_id = u and s.product_id in ('supporter_monthly', 'family_monthly') and public.sub_benefits(s)
    order by (s.product_id = 'family_monthly') desc, s.expires_at desc nulls last limit 1;
  select * into f from public.supporters where user_id = u;
  if life is not null then
    return jsonb_build_object('kind', 'lifetime', 'product', 'supporter_lifetime', 'since', life, 'both', mon.token_hash is not null,
      'source', (select source from public.purchases where user_id = u and product_id = 'supporter_lifetime' and state in ('paid', 'refund_asked') order by paid_at limit 1));
  end if;
  if mon.token_hash is not null then
    select min(paid_at) into since from public.purchases where user_id = u and product_id = mon.product_id and state in ('paid', 'refund_asked')
      and paid_at > coalesce(f.ended_at, '-infinity'::timestamptz);
    return jsonb_build_object('kind', 'monthly', 'product', mon.product_id, 'source', mon.source, 'since', coalesce(since, mon.updated_at),
      'until', mon.expires_at, 'state', mon.state);
  end if;
  if f.free_from is not null and f.free_from <= now() and f.free_ended_at is null and (f.free_until is null or f.free_until > now()) then
    return jsonb_build_object('kind', 'free', 'since', f.free_from, 'until', f.free_until);
  end if;
  return jsonb_build_object('kind', null, 'hold_until', f.hold_until);
end $$;

-- Stripe's notices already handled are kept 60 days
create or replace function public.stripe_events_purge() returns integer language sql security definer set search_path = public as $$
  with d as (delete from public.stripe_events where seen_at < now() - interval '60 days' returning 1) select count(*)::int from d $$;
revoke all on function public.money_topup_guard() from public, anon, authenticated;
revoke all on function public.stripe_events_purge() from public, anon, authenticated;

-- money_status (0040's) also tells the top-up of this month, and Left counts it
create or replace function public.money_status() returns jsonb
  language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'budget', s.money_budget, 'currency', coalesce(s.money_currency, 'CAD'), 'fewer', coalesce(s.money_fewer, false), 'tz', s.money_tz,
    'spent', public.money_spent_month(auth.uid()),
    'topup', case when s.money_topup_month = date_trunc('month', now() at time zone coalesce(s.money_tz, 'America/Toronto'))::date then coalesce(s.money_topup, 0) else 0 end,
    'left', case when s.money_budget is null then null else greatest(0, public.money_allowance(auth.uid()) - public.money_spent_month(auth.uid())) end,
    'max', public.gate_num('gate_budget_max', 200) * 100) end
  from (select 1) one left join public.parent_settings s on s.user_id = auth.uid() $$;
