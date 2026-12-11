-- 0071: Tutoring talks in every paid plan, and the Tutoring pack (SPEC-138 version 2, EPIC-18 Mirelo the tutor).
-- Approved by Nick on 10 Dec 2026 at 3:35 PM Toronto (the hand-off "EPIC-18 SPEC-137 and SPEC-138", his yes to the epic covers
-- its database changes). Nothing about a child: grown-up account, product, counts and dates only.
-- Builder question 3 (SPEC-138): tutoring talks are their own balance, apart from Castle chats' talk sparks. Each product says
-- which kind it fills (products.talk_kind: 'sparks' or 'tutoring'). Sparks stay in talk_balances.bank as before. Tutoring talks
-- bought once (a Tutoring pack, Lifetime's 365) are lots in tutor_lots: one row per grant, with its own use-by date (the
-- owner's prod_<id>_days; 0 means none) and the talks left in it. A refund finds its lot through the grant and takes back only
-- that lot's unused talks (never below zero; talks used before are not taken from the plan). The oldest use-by is used first.
-- A plan's talks a day (Guardian 1, Family 2) are tutoring talks: talk_balances.day / day_used count them (Castle chats keep
-- their own plan numbers, chat_guardian / chat_family / chat_lifetime).
-- What it does:
-- 1. products.talk_kind; the plans and the new product tutoring_pack_100 (consumable, "Tutoring pack, 100 talks", CA$19.99
--    base) fill tutoring. Owner settings: prod_tutoring_pack_100_on 0 (the owner turns it on once the product is active in
--    Play Console; offers also wait for buy_live), _gems 0, _talks 100, _days 365; prod_supporter_monthly_talks 1 (Guardian),
--    prod_family_monthly_talks 2 (Family, shared by the family's children), prod_supporter_lifetime_talks 365 (once);
--    tutor_note_days 30 (the grown-up's note before a lot's use-by date).
-- 2. tutor_lots; engine_grant and engine_take_back know the kind (sparks to the bank as before, tutoring to a lot).
--    A tutoring grant records talks_bought (counts only).
-- 3. Mirelo's talks (0064) now come from tutoring talks: the plan's talks today, then the lot with the oldest use-by.
--    mirelo_talks.kind gains 'pack' and the lot's id; mirelo_talk_back gives a talk back to the lot it came from.
--    mirelo_status, mirelo_left and mirelo_mine answer tutoring talks (no sparks).
-- 4. tutor_mine(): the grown-up's Tutoring talks line (today's plan talks used and left, pack talks left, each lot's use-by,
--    and the lots whose use-by is within tutor_note_days). tutor_expire(): daily, records talk_expired (counts only) once per
--    lot that passed its use-by with talks left. Expired talks are not refunded.
-- 5. ai_costs_owner() gains 'kinds' (each product's talk kind) and 'tutor_per' (this month's AI cost per tutoring talk, from
--    0064's mirelo_month; the card uses the planning figure tutor_plan_cost, CAD 0.13, until there are talks).
-- Undo: 0071_tutoring_talks_rollback.sql.

-- ---- 1. Which balance a product fills; the products and the owner's numbers ----
alter table public.products add column if not exists talk_kind text not null default 'sparks' check (talk_kind in ('sparks', 'tutoring'));
update public.products set talk_kind = 'tutoring' where product_id in ('supporter_monthly', 'family_monthly', 'supporter_lifetime');
insert into public.products (product_id, kind, plan_id, name, gives, sort, display_price, talk_kind) values
  ('tutoring_pack_100', 'consumable', null, 'Tutoring pack, 100 talks', '100 tutoring talks with Mirelo for all the children on your account, used within 12 months', 6, 'CA$19.99', 'tutoring')
  on conflict (product_id) do update set talk_kind = 'tutoring';
insert into public.market_settings (key, value) values
  ('prod_tutoring_pack_100_on', 0), ('prod_tutoring_pack_100_gems', 0), ('prod_tutoring_pack_100_talks', 100), ('prod_tutoring_pack_100_days', 365),
  ('prod_supporter_monthly_talks', 1), ('prod_family_monthly_talks', 2), ('prod_supporter_lifetime_talks', 365),
  ('tutor_note_days', 30), ('tutor_plan_cost', 0.13)
  on conflict (key) do nothing;

-- ---- 2. Tutoring lots ----
create table if not exists public.tutor_lots (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  grant_id bigint references public.family_grants(id) on delete set null,
  product_id text not null,
  talks integer not null check (talks >= 0),
  talks_left integer not null check (talks_left >= 0),
  given_at timestamptz not null default now(),
  use_by timestamptz,
  taken_back_at timestamptz,
  expired_noted boolean not null default false
);
create index if not exists tutor_lots_user on public.tutor_lots (user_id);
alter table public.tutor_lots enable row level security;
revoke all on public.tutor_lots from anon, authenticated;
-- A lot that can still be used now
create or replace function public.tutor_lot_live(l public.tutor_lots) returns boolean language sql stable as $$
  select l.taken_back_at is null and l.talks_left > 0 and (l.use_by is null or l.use_by > now()) $$;

create or replace function public.engine_grant(u uuid, p_key text, p_purchase bigint, p_product text, p_gems integer, p_talks integer, p_features text[])
  returns boolean language plpgsql security definer set search_path = public as $$
declare gid bigint; kind text := coalesce((select talk_kind from public.products where product_id = p_product), 'sparks');
  days int := public.gate_num('prod_' || p_product || '_days', 0)::int;
begin
  insert into public.family_grants (user_id, grant_key, purchase_id, product_id, gems, talks, features)
    values (u, p_key, p_purchase, p_product, greatest(0, coalesce(p_gems, 0)), greatest(0, coalesce(p_talks, 0)), coalesce(p_features, '{}'))
    on conflict (grant_key) do nothing returning id into gid;
  if gid is null then return false; end if;
  if coalesce(p_talks, 0) > 0 and u is not null then
    if kind = 'tutoring' then
      insert into public.tutor_lots (user_id, grant_id, product_id, talks, talks_left, use_by)
        values (u, gid, p_product, p_talks, p_talks, case when days > 0 then now() + make_interval(days => days) end);
      insert into public.game_events (kind, version, detail) values ('talks_bought', 'server', p_product || ' ' || p_talks);
    else
      insert into public.talk_balances (user_id, bank) values (u, p_talks)
        on conflict (user_id) do update set bank = talk_balances.bank + excluded.bank, updated_at = now();
    end if;
  end if;
  return true;
end $$;

-- 0044's take-back (chests of a refunded Supporter period) plus the tutoring lot of the refunded grant
create or replace function public.engine_take_back(p_purchase bigint) returns integer language plpgsql security definer set search_path = public as $$
declare g record; n int := 0; p public.purchases; nxt timestamptz; k int;
begin
  for g in update public.family_grants set taken_back_at = now() where purchase_id = p_purchase and taken_back_at is null returning * loop
    n := n + 1;
    update public.tutor_lots set taken_back_at = now(), talks_left = 0 where grant_id = g.id and taken_back_at is null;
    get diagnostics k = row_count;
    if k = 0 and g.talks > 0 and g.user_id is not null then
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

-- ---- 3. Mirelo's talks come from tutoring talks ----
alter table public.mirelo_talks drop constraint if exists mirelo_talks_kind_check;
alter table public.mirelo_talks add constraint mirelo_talks_kind_check check (kind in ('daily', 'bank', 'pack'));
alter table public.mirelo_talks add column if not exists lot_id bigint;

-- A plan's tutoring talks a day (Guardian, Family; a subscription whose product fills tutoring)
create or replace function public.mirelo_sub(u uuid) returns table (product_id text, allow integer) language sql stable security definer set search_path = public as $$
  select s.product_id, public.gate_num('prod_' || s.product_id || '_talks', 0)::int from public.subscriptions s
    join public.products p on p.product_id = s.product_id and p.talk_kind = 'tutoring'
    where s.user_id = u and public.sub_benefits(s) and public.gate_num('prod_' || s.product_id || '_talks', 0) > 0
    order by public.gate_num('prod_' || s.product_id || '_talks', 0) desc limit 1 $$;
-- Tutoring talks left: the plan's talks today, then the lots
create or replace function public.mirelo_left(u uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.talk_balances; s record; sub_left int := 0; pack int := 0;
begin
  select * into s from public.mirelo_sub(u);
  select * into b from public.talk_balances where user_id = u;
  if s.product_id is not null then
    sub_left := greatest(0, s.allow - (case when b.day = (now() at time zone 'America/Toronto')::date then b.day_used else 0 end));
  end if;
  select coalesce(sum(l.talks_left), 0) into pack from public.tutor_lots l where l.user_id = u and public.tutor_lot_live(l);
  return jsonb_build_object('sub_left', sub_left, 'bank', pack, 'pack', pack, 'left', sub_left + pack, 'plan', s.product_id is not null);
end $$;

-- For the game, at most once a minute: may Mirelo tutor (the family's plan gives tutoring talks, or a lot has talks left),
-- is tutoring on, and how many talks are left today (one number). No price, plan, pack or buy words.
create or replace function public.mirelo_status(p_game uuid, p_secret text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); l jsonb; owner_on boolean := public.world_set('mirelo_on', 1) > 0;
begin
  if g.parent is null or not owner_on then return jsonb_build_object('teacher', false); end if;
  l := public.mirelo_left(g.parent);
  if (l ->> 'left')::int = 0 and not (l ->> 'plan')::boolean then return jsonb_build_object('teacher', false); end if;
  return jsonb_build_object('teacher', true, 'live', public.mirelo_live_on(g.parent) and not public.chat_ai_capped(), 'left', (l ->> 'left')::int,
    'replies', greatest(4, least(30, public.world_set('mirelo_replies', 12)::int)));
end $$;

-- For the server function: start a live talk: the plan's talks today, then the lot with the oldest use-by.
-- Answers { ok, talk, kind } or { ok: false, why: off | owner | cap | none }
create or replace function public.mirelo_talk_begin(p_game uuid, p_secret text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); u uuid := g.parent; b public.talk_balances; s record;
  today date := (now() at time zone 'America/Toronto')::date; k text; prod text; t uuid; lot public.tutor_lots;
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
    select * into lot from public.tutor_lots l where l.user_id = u and public.tutor_lot_live(l)
      order by l.use_by asc nulls last, l.given_at limit 1 for update;
    if lot.id is null then return jsonb_build_object('ok', false, 'why', 'none'); end if;
    update public.tutor_lots set talks_left = talks_left - 1 where id = lot.id;
    k := 'pack'; prod := lot.product_id;
  end if;
  insert into public.mirelo_talks (user_id, game, kind, product_id, lot_id) values (u, g.id, k, prod, lot.id) returning id into t;
  perform public.mirelo_count(1, 0, 0);
  return jsonb_build_object('ok', true, 'talk', t, 'kind', k);
end $$;

-- A talk whose first turn failed is given back to where it came from (today's plan talks, or its lot)
create or replace function public.mirelo_talk_back(p_talk uuid, p_game uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare t public.mirelo_talks; per int := greatest(1, public.world_set('spark_mirelo', 10)::int);
begin
  delete from public.mirelo_talks where id = p_talk and game = p_game and turns <= 1 and started_at > now() - interval '10 minutes' returning * into t;
  if t.id is null then return false; end if;
  if t.kind = 'daily' then update public.talk_balances set day_used = greatest(0, day_used - 1), updated_at = now() where user_id = t.user_id;
  elsif t.kind = 'pack' then update public.tutor_lots set talks_left = talks_left + 1 where id = t.lot_id and taken_back_at is null;
  else update public.talk_balances set bank = bank + per, updated_at = now() where user_id = t.user_id; end if;
  perform public.mirelo_count(-1, -1, 0);
  return true;
end $$;

-- A turn's cost (0064), with a pack talk counted as a one-time product's ('bank')
create or replace function public.mirelo_talk_cost(p_talk uuid, p_model text, p_in integer, p_out integer) returns numeric
  language plpgsql security definer set search_path = public as $$
declare t public.mirelo_talks; usd numeric := (greatest(0, coalesce(p_in, 0)) * public.gate_num('mirelo_price_in', 0.10) + greatest(0, coalesce(p_out, 0)) * public.gate_num('mirelo_price_out', 0.50)) / 1000000.0;
  cad numeric := usd * public.gate_num('ai_usd_cad', 1.40); cid bigint;
begin
  select * into t from public.mirelo_talks where id = p_talk for update;
  if t.id is null then return 0; end if;
  if t.cost_id is null then
    insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
      values (t.user_id, t.product_id, case when t.kind in ('bank', 'pack') then 'bank' else 'daily' end, left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad)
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

create or replace function public.mirelo_mine() returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); l jsonb;
begin
  if u is null then return null; end if;
  l := public.mirelo_left(u);
  return jsonb_build_object('left', (l ->> 'left')::int, 'sub_left', (l ->> 'sub_left')::int, 'bank', (l ->> 'pack')::int,
    'live', public.mirelo_live_on(u), 'owner_on', public.world_set('mirelo_on', 1) > 0);
end $$;

-- ---- 4. For grown-ups: the Tutoring talks line ----
create or replace function public.tutor_mine() returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); s record; b public.talk_balances; used int := 0; note int := greatest(0, public.world_set('tutor_note_days', 30)::int);
begin
  if u is null then return null; end if;
  select * into s from public.mirelo_sub(u);
  select * into b from public.talk_balances where user_id = u;
  if b.day = (now() at time zone 'America/Toronto')::date then used := b.day_used; end if;
  return jsonb_build_object(
    'plan_day', coalesce(s.allow, 0), 'plan_used', least(used, coalesce(s.allow, 0)), 'plan_left', greatest(0, coalesce(s.allow, 0) - used),
    'pack_left', (select coalesce(sum(l.talks_left), 0) from public.tutor_lots l where l.user_id = u and public.tutor_lot_live(l)),
    'lots', (select coalesce(jsonb_agg(jsonb_build_object('product', l.product_id, 'talks', l.talks, 'left', l.talks_left, 'use_by', l.use_by,
        'soon', l.use_by is not null and l.use_by < now() + make_interval(days => note)) order by l.use_by nulls last), '[]')
      from public.tutor_lots l where l.user_id = u and public.tutor_lot_live(l)),
    'live', public.mirelo_live_on(u), 'owner_on', public.world_set('mirelo_on', 1) > 0);
end $$;

-- Daily: lots past their use-by with talks left are noted once (talk_expired, counts only). Expired talks are not refunded.
create or replace function public.tutor_expire() returns integer language plpgsql security definer set search_path = public as $$
declare l record; n int := 0;
begin
  for l in update public.tutor_lots set expired_noted = true
    where not expired_noted and taken_back_at is null and use_by is not null and use_by <= now() and talks_left > 0 returning product_id, talks_left loop
    insert into public.game_events (kind, version, detail) values ('talk_expired', 'server', l.product_id || ' ' || l.talks_left);
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'tutor_expire_daily';
select cron.schedule('tutor_expire_daily', '20 6 * * *', $$select public.tutor_expire()$$);

-- ---- 5. The AI costs card: each product's kind, and the cost of a tutoring talk this month ----
create or replace function public.ai_costs_owner() returns jsonb language plpgsql stable security definer set search_path = public as $$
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
end $$;

-- ---- Who may call what ----
do $$
declare f text;
begin
  foreach f in array array['tutor_expire()', 'tutor_lot_live(public.tutor_lots)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  execute 'revoke all on function public.tutor_mine() from public, anon';
  execute 'grant execute on function public.tutor_mine() to authenticated';
end $$;
