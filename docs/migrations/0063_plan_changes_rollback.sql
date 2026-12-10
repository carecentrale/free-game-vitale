-- Rollback of 0063 (SPEC-127 plan changes), only if it must be undone. Run in the Supabase SQL Editor.
-- It puts back 0043's sub_benefits and 0049's engine_start and engine_web_start (one plan per family, no changes), then
-- removes the new functions, the two tables, the settings and the three columns. Plans themselves are untouched.
create or replace function public.sub_benefits(s public.subscriptions) returns boolean language sql stable as $$
  select s.state in ('active', 'grace') or (s.state = 'cancelled' and s.expires_at > now()) $$;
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
drop function if exists public.engine_may_buy(uuid, text, text), public.plan_step_use(uuid, text), public.plan_mine(),
  public.plan_choice_set(text, uuid), public.plan_counts_owner();
drop table if exists public.plan_changes, public.plan_choices;
delete from public.market_settings where key in ('plan_grace_days', 'plan_remind_days', 'plan_reason_cost', 'plan_reason_use', 'plan_reason_stopped', 'plan_reason_other');
delete from public.owner_text_settings where key = 'stripe_portal_config';
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model', 'tr_model', 'tr_check_model'));
alter table public.subscriptions drop column if exists grace_since, drop column if exists pending_product, drop column if exists replaced_by,
  drop column if exists problem_mailed_at;
