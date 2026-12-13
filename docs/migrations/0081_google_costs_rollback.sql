-- Rollback of 0081: the AI cap counts every row again, tr_cost counts Google at full price, this month's Google rows at full price.
create or replace function public.ai_month_cost() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_cad), 0) from public.ai_costs where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' $$;

create or replace function public.ai_talk_take(u uuid) returns text language plpgsql security definer set search_path = public as $function$
declare today date := (now() at time zone 'America/Toronto')::date; allow int := 0; prod text; b public.talk_balances; cap numeric;
begin
  select cap_cad into cap from public.ai_cap where month = public.engine_month();
  if (select coalesce(sum(cost_cad), 0) from public.ai_costs where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
     >= coalesce(cap, public.gate_num('ai_base', 20)) then return 'cap'; end if;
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
declare usd numeric := greatest(0, coalesce(p_usd, 0)); cad numeric := usd * public.gate_num('ai_usd_cad', 1.40);
begin
  if usd = 0 and coalesce(p_in, 0) = 0 and coalesce(p_out, 0) = 0 then return 0; end if;
  insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
    values (null, 'translate', 'owner', left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad);
  return cad;
end $function$;

update public.ai_costs set cost_usd = input_tokens * 20 / 1e6, cost_cad = input_tokens * 20 / 1e6 * public.gate_num('ai_usd_cad', 1.40)
where model like 'google%' and at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto';

drop function if exists public.ai_month_parts();
