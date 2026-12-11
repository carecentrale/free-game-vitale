-- Undo of 0071_tutoring_talks.sql (SPEC-138). Not a step: run only to take 0071 back out of the database.
-- Deletes the tutoring lots (the talks in them are lost: refund or re-grant them by hand first if any were bought), the
-- tutoring pack product and its settings, the plans' talk numbers, the expiry schedule and tutor_mine; puts back 0043's
-- engine_grant, 0044's engine_take_back, 0064's Mirelo talk functions (talk sparks at spark_mirelo) and 0043's AI costs card.
select cron.unschedule(jobid) from cron.job where jobname = 'tutor_expire_daily';
drop function if exists public.tutor_mine(), public.tutor_expire();
delete from public.market_settings where key in ('prod_tutoring_pack_100_on', 'prod_tutoring_pack_100_gems', 'prod_tutoring_pack_100_talks', 'prod_tutoring_pack_100_days',
  'prod_supporter_monthly_talks', 'prod_family_monthly_talks', 'prod_supporter_lifetime_talks', 'tutor_note_days', 'tutor_plan_cost');
delete from public.products where product_id = 'tutoring_pack_100' and not exists (select 1 from public.purchases p where p.product_id = 'tutoring_pack_100');
update public.mirelo_talks set kind = 'bank' where kind = 'pack';
alter table public.mirelo_talks drop constraint if exists mirelo_talks_kind_check;
alter table public.mirelo_talks add constraint mirelo_talks_kind_check check (kind in ('daily', 'bank'));
alter table public.mirelo_talks drop column if exists lot_id;
create or replace function public.engine_grant(u uuid, p_key text, p_purchase bigint, p_product text, p_gems integer, p_talks integer, p_features text[])
  returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.family_grants (user_id, grant_key, purchase_id, product_id, gems, talks, features)
    values (u, p_key, p_purchase, p_product, greatest(0, coalesce(p_gems, 0)), greatest(0, coalesce(p_talks, 0)), coalesce(p_features, '{}'))
    on conflict (grant_key) do nothing;
  if not found then return false; end if;
  if coalesce(p_talks, 0) > 0 and u is not null then
    insert into public.talk_balances (user_id, bank) values (u, p_talks)
      on conflict (user_id) do update set bank = talk_balances.bank + excluded.bank, updated_at = now();
  end if;
  return true;
end $$;
create or replace function public.engine_take_back(p_purchase bigint) returns integer language plpgsql security definer set search_path = public as $$
declare g record; n int := 0; p public.purchases; nxt timestamptz;
begin
  for g in update public.family_grants set taken_back_at = now() where purchase_id = p_purchase and taken_back_at is null returning * loop
    n := n + 1;
    if g.talks > 0 and g.user_id is not null then
      update public.talk_balances set bank = greatest(0, bank - g.talks), updated_at = now() where user_id = g.user_id;
    end if;
  end loop;
  select * into p from public.purchases where id = p_purchase;
  if p.user_id is not null and p.paid_at is not null and p.product_id in ('supporter_monthly', 'supporter_lifetime') then
    select min(paid_at) into nxt from public.purchases where user_id = p.user_id and product_id = p.product_id and paid_at > p.paid_at;
    update public.supporter_chests set taken_back_at = now()
      where user_id = p.user_id and taken_back_at is null and opened_at >= p.paid_at and opened_at < coalesce(nxt, now());
  end if;
  return n;
end $$;
create or replace function public.mirelo_sub(u uuid) returns table (product_id text, allow integer) language sql stable security definer set search_path = public as $$
  select s.product_id, public.gate_num('prod_' || s.product_id || '_talks', 0)::int from public.subscriptions s
    where s.user_id = u and public.sub_benefits(s) and public.gate_num('prod_' || s.product_id || '_talks', 0) > 0
    order by public.gate_num('prod_' || s.product_id || '_talks', 0) desc limit 1 $$;
create or replace function public.mirelo_left(u uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.talk_balances; s record; per int := greatest(1, public.world_set('spark_mirelo', 10)::int); sub_left int := 0; bank int := 0;
begin
  select * into s from public.mirelo_sub(u);
  select * into b from public.talk_balances where user_id = u;
  if s.product_id is not null then
    sub_left := greatest(0, s.allow - (case when b.day = (now() at time zone 'America/Toronto')::date then b.day_used else 0 end));
  end if;
  bank := coalesce(b.bank, 0) / per;
  return jsonb_build_object('sub_left', sub_left, 'bank', bank, 'left', sub_left + bank);
end $$;
create or replace function public.mirelo_status(p_game uuid, p_secret text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); l jsonb; owner_on boolean := public.world_set('mirelo_on', 1) > 0;
begin
  if g.parent is null or not owner_on then return jsonb_build_object('teacher', false); end if;
  l := public.mirelo_left(g.parent);
  if (l ->> 'sub_left')::int = 0 and (l ->> 'bank')::int = 0
    and not exists (select 1 from public.mirelo_sub(g.parent)) then return jsonb_build_object('teacher', false); end if;
  return jsonb_build_object('teacher', true, 'live', public.mirelo_live_on(g.parent) and not public.chat_ai_capped(), 'left', (l ->> 'left')::int,
    'replies', greatest(4, least(30, public.world_set('mirelo_replies', 12)::int)));
end $$;
create or replace function public.mirelo_talk_begin(p_game uuid, p_secret text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); u uuid := g.parent; b public.talk_balances; s record;
  today date := (now() at time zone 'America/Toronto')::date; per int := greatest(1, public.world_set('spark_mirelo', 10)::int); k text; prod text; t uuid; n int;
begin
  if u is null then return jsonb_build_object('ok', false, 'why', 'none'); end if;
  if public.world_set('mirelo_on', 1) <= 0 then return jsonb_build_object('ok', false, 'why', 'owner'); end if;
  if not public.mirelo_live_on(u) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  if public.chat_ai_capped() then return jsonb_build_object('ok', false, 'why', 'cap'); end if;
    select * into s from public.mirelo_sub(u);
    insert into public.talk_balances (user_id) values (u) on conflict (user_id) do nothing;
    select * into b from public.talk_balances where user_id = u for update;
    if b.day is distinct from today then update public.talk_balances set day = today, day_used = 0 where user_id = u; b.day_used := 0; end if;
    if s.product_id is not null and b.day_used < s.allow then
      update public.talk_balances set day_used = day_used + 1, updated_at = now() where user_id = u; k := 'daily'; prod := s.product_id;
    else
      update public.talk_balances set bank = bank - per, updated_at = now() where user_id = u and bank >= per;
      get diagnostics n = row_count;
      if n = 0 then return jsonb_build_object('ok', false, 'why', 'none'); end if;
      k := 'bank'; prod := 'talk_bank';
    end if;
  insert into public.mirelo_talks (user_id, game, kind, product_id) values (u, g.id, k, prod) returning id into t;
  perform public.mirelo_count(1, 0, 0);
  return jsonb_build_object('ok', true, 'talk', t, 'kind', k);
end $$;
create or replace function public.mirelo_talk_cost(p_talk uuid, p_model text, p_in integer, p_out integer) returns numeric
  language plpgsql security definer set search_path = public as $$
declare t public.mirelo_talks; usd numeric := (greatest(0, coalesce(p_in, 0)) * public.gate_num('mirelo_price_in', 0.10) + greatest(0, coalesce(p_out, 0)) * public.gate_num('mirelo_price_out', 0.50)) / 1000000.0;
  cad numeric := usd * public.gate_num('ai_usd_cad', 1.40); cid bigint;
begin
  select * into t from public.mirelo_talks where id = p_talk for update;
  if t.id is null then return 0; end if;
  if t.cost_id is null then
    insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
      values (t.user_id, t.product_id, case t.kind when 'bank' then 'bank' else 'daily' end, left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad)
      returning id into cid;
    update public.mirelo_talks set cost_id = cid where id = p_talk;
    insert into public.game_events (kind, version, detail) values ('ai_talk_cost', 'server', 'mirelo');
  else
    update public.ai_costs set input_tokens = input_tokens + greatest(0, coalesce(p_in, 0)), output_tokens = output_tokens + greatest(0, coalesce(p_out, 0)),
      cost_usd = cost_usd + usd, cost_cad = cost_cad + cad where id = t.cost_id;
  end if;
  perform public.mirelo_count(0, 0, cad);
  return cad;
end $$;
create or replace function public.mirelo_talk_back(p_talk uuid, p_game uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare t public.mirelo_talks; per int := greatest(1, public.world_set('spark_mirelo', 10)::int);
begin
  delete from public.mirelo_talks where id = p_talk and game = p_game and turns <= 1 and started_at > now() - interval '10 minutes' returning * into t;
  if t.id is null then return false; end if;
  if t.kind = 'daily' then update public.talk_balances set day_used = greatest(0, day_used - 1), updated_at = now() where user_id = t.user_id;
  else update public.talk_balances set bank = bank + per, updated_at = now() where user_id = t.user_id; end if;
  perform public.mirelo_count(-1, -1, 0);
  return true;
end $$;
create or replace function public.mirelo_mine() returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); l jsonb;
begin
  if u is null then return null; end if;
  l := public.mirelo_left(u);
  return jsonb_build_object('left', (l ->> 'left')::int, 'sub_left', (l ->> 'sub_left')::int, 'bank', (l ->> 'bank')::int,
    'live', public.mirelo_live_on(u), 'owner_on', public.world_set('mirelo_on', 1) > 0);
end $$;
create or replace function public.ai_costs_owner() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cap public.ai_cap;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  select * into cap from public.ai_cap where month = public.engine_month();
  return jsonb_build_object(
    'models', (select coalesce(jsonb_agg(jsonb_build_object('model', model, 'talks', n, 'per_talk', per)), '[]') from
      (select model, count(*) n, round(avg(cost_cad), 4) per from public.ai_costs where at > now() - interval '30 days' group by model order by 2 desc) m),
    'last_month', (select coalesce(jsonb_agg(jsonb_build_object('model', model, 'talks', n, 'per_talk', per)), '[]') from
      (select model, count(*) n, round(avg(cost_cad), 4) per from public.ai_costs
        where at >= (date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month') at time zone 'America/Toronto'
          and at < date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' group by model) l),
    'products', (select coalesce(jsonb_agg(to_jsonb(k)), '[]') from public.ai_product_kept() k),
    'high', (select coalesce(jsonb_agg(jsonb_build_object('family', family, 'talks', talks, 'cost', cost_cad, 'earned', earned_cad, 'over', over_pct)), '[]') from public.ai_high_usage()),
    'month_cost', round(public.ai_month_cost(), 2),
    'cap', to_jsonb(cap),
    'model', (select value from public.owner_text_settings where key = 'ai_model'),
    'workspace', (select value from public.owner_text_settings where key = 'ai_workspace'),
    'pricing_check', (select value from public.owner_text_settings where key = 'pricing_check'),
    'month', to_char(public.engine_month(), 'YYYY-MM'));
end $$;
drop function if exists public.tutor_lot_live(public.tutor_lots);
drop table if exists public.tutor_lots;
alter table public.products drop column if exists talk_kind;
