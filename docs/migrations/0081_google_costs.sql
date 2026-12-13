-- 0081 (13 Dec 2026, bug: "AI costs: 1 warning" said Mirelo's talks used 80% of the cap, but Google Translate did).
-- Google Cloud Translation is not Anthropic money and must never stop a child's Mirelo talk or castle chat:
--  1. The game's AI cap (ai_month_cost, ai_talk_take) leaves out rows whose model starts with "google". The translation job
--     keeps its own limit (tr_cap_month, through tr_month_usd, which still counts them).
--  2. tr_cost counts Google's free first 500,000 characters a month (Basic edition) at nothing, then US$20 a million.
--  3. The rows written on 13 Dec are counted again the same way (they were all at full price).
--  4. ai_month_parts(): this month's cost by product, for the owner's warning email (service role only).
-- Rollback: 0081_google_costs_rollback.sql.

create or replace function public.ai_month_cost() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_cad), 0) from public.ai_costs
  where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto'
    and model not like 'google%' $$;

create or replace function public.ai_talk_take(u uuid) returns text language plpgsql security definer set search_path = public as $function$
declare today date := (now() at time zone 'America/Toronto')::date; allow int := 0; prod text; b public.talk_balances; cap numeric;
begin
  select cap_cad into cap from public.ai_cap where month = public.engine_month();
  if public.ai_month_cost() >= coalesce(cap, public.gate_num('ai_base', 20)) then return 'cap'; end if;
  select s.product_id, public.gate_num('prod_' || s.product_id || '_talks', 0)::int into prod, allow
    from public.subscriptions s where s.user_id = u and public.sub_benefits(s) order by public.gate_num('prod_' || s.product_id || '_talks', 0) desc limit 1;
  insert into public.talk_balances (user_id) values (u) on conflict (user_id) do nothing;
  select * into b from public.talk_balances where user_id = u for update;
  if b.day is distinct from today then update public.talk_balances set day = today, day_used = 0 where user_id = u; b.day_used := 0; end if;
  if coalesce(allow, 0) > b.day_used then
    update public.talk_balances set day_used = day_used + 1, updated_at = now() where user_id = u;
    return 'daily:' || prod;
  end if;
  if b.bank > 0 then
    update public.talk_balances set bank = bank - 1, updated_at = now() where user_id = u;
    return 'bank:' || coalesce((select product_id from public.family_grants where user_id = u and talks > 0 and taken_back_at is null order by given_at limit 1), 'none');
  end if;
  return 'none';
end $function$;

create or replace function public.tr_cost(p_model text, p_in integer, p_out integer, p_usd numeric) returns numeric
  language plpgsql security definer set search_path = public as $function$
declare usd numeric := greatest(0, coalesce(p_usd, 0)); cad numeric; before bigint;
begin
  if usd = 0 and coalesce(p_in, 0) = 0 and coalesce(p_out, 0) = 0 then return 0; end if;
  if coalesce(p_model, '') like 'google%' then
    -- Google: characters this month before this request; only those past the free 500,000 cost US$20 a million
    select coalesce(sum(input_tokens), 0) into before from public.ai_costs where model like 'google%'
      and at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto';
    usd := (greatest(0, before + greatest(0, coalesce(p_in, 0)) - 500000) - greatest(0, before - 500000)) * 20 / 1e6;
  end if;
  cad := usd * public.gate_num('ai_usd_cad', 1.40);
  insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
    values (null, 'translate', 'owner', left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad);
  return cad;
end $function$;

-- 3. this month's Google rows, counted again in order
with g as (select id, input_tokens, sum(input_tokens) over (order by id) - input_tokens as before from public.ai_costs
  where model like 'google%' and at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
update public.ai_costs a set cost_usd = (greatest(0, g.before + g.input_tokens - 500000) - greatest(0, g.before - 500000)) * 20 / 1e6,
  cost_cad = (greatest(0, g.before + g.input_tokens - 500000) - greatest(0, g.before - 500000)) * 20 / 1e6 * public.gate_num('ai_usd_cad', 1.40)
from g where a.id = g.id;

create or replace function public.ai_month_parts() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, cad), '{}'::jsonb) from (
    select case when model like 'google%' then 'google_translate' when product_id in ('castle_chat', 'staff_lives', 'translate') then product_id else 'mirelo_talk' end k, round(sum(cost_cad), 2) cad
    from public.ai_costs where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto'
    group by 1) x $$;
revoke all on function public.ai_month_parts() from public, anon, authenticated;
grant execute on function public.ai_month_parts() to service_role;
