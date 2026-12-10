-- 0063: Change or cancel your plan (SPEC-127 v2, EPIC-7; Nick's "start them all now, all of those approved", 10 Dec 2026).
-- What it does, in plain words:
-- 1. subscriptions gets four columns: grace_since (when a payment problem started), pending_product (a move down Google
--    Play or Stripe will make at the next payment date), replaced_by (a Google Play plan replaced by a newer one) and
--    problem_mailed_at (the payer was emailed about this payment problem).
-- 2. plan_changes: one row for each change the paying grown-up asks for (move up, move down, cancel, undo, Lifetime over
--    a monthly plan, two plans merged): the plans, when it takes effect, its state, and for a cancel an optional reason
--    from a fixed list of four (never typed). Grown-up data only, nothing from children. Read through plan_mine (own rows)
--    and plan_counts_owner (counts only, no family named). Written only by the server function purchase-engine.
-- 3. plan_choices: the payer's choices for a move to a smaller plan: which game keeps full learning reports (its game-made
--    user name) and which grown-up keeps the second place for safety controls. Set by the payer (plan_choice_set).
-- 4. sub_benefits: a plan in a payment problem keeps its perks for the owner's plan_grace_days (7) only.
-- 5. engine_may_buy: one plan per family, with the changes SPEC-127 allows: Lifetime over a monthly plan (the monthly plan
--    is then stopped with a refund of its unused days), and in the app a Google Play plan replaced by another Google Play
--    plan (move up or down). engine_start and engine_web_start use it in place of the plain 'have' check.
-- 6. plan_step_use: the website's money step (a new sign-in) for a plan change, used once.
-- 7. plan_mine (the grown-up's plan card), plan_choice_set, plan_counts_owner (owner admin, weekly counts).
-- 8. Owner settings (Market prices rows, logged with who, when and Undo): plan_grace_days 7, plan_remind_days 7 and the
--    four cancel reasons plan_reason_cost, plan_reason_use, plan_reason_stopped, plan_reason_other (1 shown, 0 hidden).
--    Extra cloud saves stay locked for sup_hold days (365, since 0044). Text setting stripe_portal_config: the id of
--    Stripe's billing page setup with only the card and invoices turned on (made by the server the first time).
-- Undo: 0063_plan_changes_rollback.sql.

alter table public.subscriptions add column if not exists grace_since timestamptz;
alter table public.subscriptions add column if not exists pending_product text;
alter table public.subscriptions add column if not exists replaced_by text;
alter table public.subscriptions add column if not exists problem_mailed_at timestamptz;

create table if not exists public.plan_changes (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('stripe', 'play')),
  kind text not null check (kind in ('up', 'down', 'cancel', 'undo', 'lifetime', 'merge')),
  from_product text,
  to_product text,
  takes_effect timestamptz,
  state text not null default 'pending' check (state in ('pending', 'done', 'undone', 'failed')),
  reason text check (reason in ('cost', 'use', 'stopped', 'other')),
  cents integer,
  currency text check (currency ~ '^[A-Z]{3}$'),
  sub_hash text,
  reminded_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists plan_changes_user on public.plan_changes (user_id, created_at desc);
create index if not exists plan_changes_due on public.plan_changes (state, takes_effect);
alter table public.plan_changes enable row level security;
revoke all on public.plan_changes from anon, authenticated;

create table if not exists public.plan_choices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  report_game text check (report_game ~ '^[A-Za-z0-9 _.-]{1,40}$'),
  seat_user uuid,
  updated_at timestamptz not null default now()
);
alter table public.plan_choices enable row level security;
revoke all on public.plan_choices from anon, authenticated;

insert into public.market_settings (key, value) values ('plan_grace_days', 7), ('plan_remind_days', 7), ('plan_reason_cost', 1),
  ('plan_reason_use', 1), ('plan_reason_stopped', 1), ('plan_reason_other', 1)
  on conflict (key) do nothing;

alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model', 'tr_model',
    'tr_check_model', 'stripe_portal_config'));

-- a payment problem keeps the plan for plan_grace_days (Google Play's own grace period is set to the same 7 days)
create or replace function public.sub_benefits(s public.subscriptions) returns boolean language sql stable as $$
  select s.replaced_by is null and (s.state = 'active'
    or (s.state = 'grace' and (s.grace_since is null or s.grace_since > now() - make_interval(days => public.gate_num('plan_grace_days', 7)::int)))
    or (s.state = 'cancelled' and s.expires_at > now())) $$;

-- One plan per family (SPEC-127 part F). null: this purchase may go on; 'have': the family already has a plan this cannot
-- replace. Lifetime replaces a monthly plan (from either source; the server then stops the monthly plan with a refund of
-- its unused days). In the app, a Google Play monthly plan may be replaced by another Google Play plan (Google's
-- replacement modes: move up now, move down at renewal). Card plans are changed on the website (purchase-engine 'change').
create or replace function public.engine_may_buy(u uuid, p_product text, p_source text) returns text
  language plpgsql stable security definer set search_path = public as $$
declare s public.subscriptions;
begin
  if not public.engine_is_plan(p_product) then return null; end if;
  if exists (select 1 from public.purchases p where p.user_id = u and p.product_id = 'supporter_lifetime' and p.state in ('paid', 'refund_asked')) then return 'have'; end if;
  select * into s from public.subscriptions x where x.user_id = u and x.product_id in ('supporter_monthly', 'family_monthly') and public.sub_benefits(x)
    order by x.expires_at desc nulls last limit 1;
  if s.token_hash is null then return null; end if;
  if p_product = 'supporter_lifetime' then return null; end if;
  if p_source = 'play' and coalesce(s.source, 'play') = 'play' and s.product_id <> p_product then return null; end if;
  return 'have';
end $$;

create or replace function public.engine_start(u uuid, p_product text, p_token text, p_cents integer, p_currency text) returns text
  language plpgsql security definer set search_path = public as $$
declare how text; s public.parent_settings; sid uuid;
begin
  if not exists (select 1 from public.products p where p.product_id = p_product)
     or public.gate_num('buy_live', 0) <> 1 or public.gate_num('prod_' || p_product || '_on', 0) <> 1 then return 'off'; end if;
  if p_cents is null or p_cents < 0 or coalesce(p_currency, '') !~ '^[A-Z]{3}$' then return 'off'; end if;
  if public.engine_may_buy(u, p_product, 'play') is not null then return 'have'; end if;
  select * into s from public.parent_settings where user_id = u;
  if s.money_budget is null then return 'no_budget'; end if;
  if upper(coalesce(s.money_currency, 'CAD')) <> p_currency then return 'currency'; end if;
  if public.money_spent_month(u) + p_cents > public.money_allowance(u) then return 'over'; end if;
  how := public.money_step_use(u, p_token);
  if how is null then return 'step'; end if;
  insert into public.purchase_starts (user_id, product_id, cents, currency, how) values (u, p_product, p_cents, p_currency, how) returning id into sid;
  return 'ok:' || sid || ':' || public.engine_buyer(u);
end $$;

create or replace function public.engine_web_start(u uuid, p_product text, p_token text, p_cents integer, p_currency text,
  p_budget integer, p_topup integer) returns text
  language plpgsql security definer set search_path = public as $$
declare st public.money_steps; s public.parent_settings; sid uuid; m date;
begin
  if not exists (select 1 from public.products p where p.product_id = p_product)
     or public.gate_num('buy_live', 0) <> 1 or public.gate_num('web_pay', 0) <> 1 or public.gate_num('prod_' || p_product || '_on', 0) <> 1 then return 'off'; end if;
  if p_cents is null or p_cents < 0 or coalesce(p_currency, '') !~ '^[A-Z]{3}$' then return 'off'; end if;
  if public.engine_may_buy(u, p_product, 'stripe') is not null then return 'have'; end if;
  select * into st from public.money_steps where token_hash = public.gate_sha(coalesce(p_token, ''));
  if not found or st.user_id is distinct from u or st.how <> 'signin' or st.done_at is null or st.used_at is not null
     or st.done_at < now() - interval '10 minutes' then return 'step'; end if;
  select * into s from public.parent_settings where user_id = u;
  if s.money_currency is not null and upper(s.money_currency) <> p_currency then return 'currency'; end if;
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

-- the website's money step for a plan change (a new sign-in in the last 10 minutes), used once: true when it passed
create or replace function public.plan_step_use(u uuid, p_token text) returns boolean language plpgsql security definer set search_path = public as $$
declare st public.money_steps;
begin
  select * into st from public.money_steps where token_hash = public.gate_sha(coalesce(p_token, ''));
  if not found or st.user_id is distinct from u or st.how <> 'signin' or st.done_at is null or st.used_at is not null
     or st.done_at < now() - interval '10 minutes' then return false; end if;
  update public.money_steps set used_at = now() where token_hash = st.token_hash;
  return true;
end $$;

-- The Your plan card (website and game): the plan held now, how it is paid, its state and end, a change waiting for its
-- date, the payer's choices and the cancel reasons the owner shows. Never another family's rows.
create or replace function public.plan_mine() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'now', public.supporter_now(auth.uid()),
    'sub', (select jsonb_build_object('product', s.product_id, 'source', coalesce(s.source, 'play'), 'state', s.state, 'until', s.expires_at,
              'pending', s.pending_product, 'grace_since', s.grace_since)
            from public.subscriptions s where s.user_id = auth.uid() and s.replaced_by is null and s.state not in ('ended', 'pending')
            order by public.sub_benefits(s) desc, s.expires_at desc nulls last limit 1),
    'lifetime', exists (select 1 from public.purchases p where p.user_id = auth.uid() and p.product_id = 'supporter_lifetime' and p.state in ('paid', 'refund_asked')),
    'change', (select jsonb_build_object('id', c.id, 'kind', c.kind, 'to', c.to_product, 'at', c.takes_effect, 'source', c.source)
               from public.plan_changes c where c.user_id = auth.uid() and c.state = 'pending' order by c.created_at desc limit 1),
    'choices', (select jsonb_build_object('game', report_game, 'seat', seat_user) from public.plan_choices where user_id = auth.uid()),
    'reasons', (select coalesce(jsonb_agg(substring(key from 13) order by key), '[]') from public.market_settings
                where key in ('plan_reason_cost', 'plan_reason_use', 'plan_reason_stopped', 'plan_reason_other') and value = 1),
    'grace_days', public.gate_num('plan_grace_days', 7)::int,
    'web_pay', public.gate_num('web_pay', 0)::int) end $$;

create or replace function public.plan_choice_set(p_game text, p_seat uuid) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if p_game is not null and p_game !~ '^[A-Za-z0-9 _.-]{1,40}$' then return false; end if;
  insert into public.plan_choices (user_id, report_game, seat_user, updated_at) values (auth.uid(), p_game, p_seat, now())
    on conflict (user_id) do update set report_game = excluded.report_game, seat_user = excluded.seat_user, updated_at = now();
  return true;
end $$;

-- Owner admin: counts per week (last 12 weeks) of each kind of change and of each cancel reason. No family is named.
create or replace function public.plan_counts_owner() returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.trade_is_owner() then null else coalesce((select jsonb_agg(w order by w->>'week' desc) from (
    select jsonb_build_object('week', to_char(date_trunc('week', created_at), 'YYYY-MM-DD'),
      'up', count(*) filter (where kind = 'up'), 'down', count(*) filter (where kind = 'down'), 'cancel', count(*) filter (where kind = 'cancel'),
      'undo', count(*) filter (where kind = 'undo'), 'lifetime', count(*) filter (where kind = 'lifetime'), 'merge', count(*) filter (where kind = 'merge'),
      'cost', count(*) filter (where reason = 'cost'), 'use', count(*) filter (where reason = 'use'),
      'stopped', count(*) filter (where reason = 'stopped'), 'other', count(*) filter (where reason = 'other')) w
    from public.plan_changes where created_at > now() - interval '84 days' group by date_trunc('week', created_at)) x), '[]'::jsonb) end $$;

revoke all on function public.engine_may_buy(uuid, text, text), public.plan_step_use(uuid, text) from public, anon, authenticated;
revoke all on function public.plan_mine(), public.plan_choice_set(text, uuid), public.plan_counts_owner() from public, anon;
grant execute on function public.plan_mine(), public.plan_choice_set(text, uuid), public.plan_counts_owner() to authenticated;
