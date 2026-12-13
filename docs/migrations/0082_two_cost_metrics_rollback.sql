-- Rollback of 0082: ai_costs_owner as before (no translation numbers, translation rows in the cost-per-talk lists).
create or replace function public.ai_costs_owner() returns jsonb language plpgsql stable security definer set search_path = public as $function$
declare cap public.ai_cap; m public.mirelo_month;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  select * into cap from public.ai_cap where month = public.engine_month();
  select * into m from public.mirelo_month where month = public.engine_month();
  return jsonb_build_object(
    'models', (select coalesce(jsonb_agg(jsonb_build_object('model', model, 'talks', n, 'per_talk', per)), '[]') from
      (select model, count(*) n, round(avg(cost_cad), 4) per from public.ai_costs where at > now() - interval '30 days' group by model order by 2 desc) m),
    'last_month', (select coalesce(jsonb_agg(jsonb_build_object('model', model, 'talks', n, 'per_talk', per)), '[]') from
      (select model, count(*) n, round(avg(cost_cad), 4) per from public.ai_costs
        where at >= (date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month') at time zone 'America/Toronto'
          and at < date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' group by model) l),
    'products', (select coalesce(jsonb_agg(to_jsonb(k)), '[]') from public.ai_product_kept() k),
    'kinds', (select coalesce(jsonb_object_agg(product_id, talk_kind), '{}') from public.products),
    'tutor_per', case when coalesce(m.talks, 0) > 0 then round(m.cost_cad / m.talks, 4) end,
    'tutor_talks', coalesce(m.talks, 0),
    'high', (select coalesce(jsonb_agg(jsonb_build_object('family', family, 'talks', talks, 'cost', cost_cad, 'earned', earned_cad, 'over', over_pct)), '[]') from public.ai_high_usage()),
    'month_cost', round(public.ai_month_cost(), 2),
    'cap', to_jsonb(cap),
    'model', (select value from public.owner_text_settings where key = 'ai_model'),
    'workspace', (select value from public.owner_text_settings where key = 'ai_workspace'),
    'pricing_check', (select value from public.owner_text_settings where key = 'pricing_check'),
    'month', to_char(public.engine_month(), 'YYYY-MM'));
end $function$;
