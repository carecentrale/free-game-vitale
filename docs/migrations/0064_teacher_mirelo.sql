-- 0064: Teacher Mirelo's live talks (SPEC-027 version 5, approved by Nick 25 Nov 2026; "start them all now, all of those
-- approved", 10 Dec 2026). EPIC-18 (10 Dec 2026) replaces SPEC-027's 30-day passes with talks in the paid plans and a
-- tutoring pack (SPEC-138, later): this migration has no passes. Talks come from what the purchase engine already gives
-- (0043): a Supporter subscription's Mirelo talks a day, then talk sparks from the family's bank. What it does:
-- 1. A live talk: mirelo_talk_begin (the owner's switch, the grown-up's switch, the month's AI cap, then the family's talks:
--    a Supporter subscription's talks today, then talk sparks from the bank at spark_mirelo each), mirelo_talk_turn (at most
--    the owner's replies per talk), mirelo_talk_cost (one ai_costs row per talk), mirelo_talk_back (a talk whose first turn
--    failed is given back). mirelo_talks holds counts only (no words), and is cleared after 2 days.
-- 2. The grown-up's switch parent_settings.mirelo_live ('on' or 'off'; no value is Off): live talks start only after a
--    grown-up turns them on. It is in the change history (Undo) and turning it on is "less safe" (security emails).
-- 3. Flagged talks ("Something wrong?"): mirelo_flags keeps only the talk's text (Mirelo's words, the replies shown, the one
--    tapped) and the date, never the game; only the owner reads them; deleted when checked (Done) or after 90 days.
-- 4. Owner settings (market_settings): mirelo_on 1 (Teacher Mirelo for everyone; never used to hide him from a Google
--    review), mirelo_replies 12, mirelo_check2 1 (a second AI check of each turn), mirelo_price_in 0.10 and
--    mirelo_price_out 0.50 (US dollars per million tokens). The model is the castle chats' text setting chat_model (claude-haiku-5-5). The month's AI
--    cap is the automatic cap of 0043 (ai_cap).

-- ---- Owner settings ----
insert into public.market_settings (key, value) values
  ('mirelo_on', 1), ('mirelo_replies', 12), ('mirelo_check2', 1), ('mirelo_price_in', 0.10), ('mirelo_price_out', 0.50)
  on conflict (key) do nothing;

-- ---- Live talks ----
alter table public.parent_settings add column if not exists mirelo_live text check (mirelo_live in ('on', 'off'));

create table if not exists public.mirelo_talks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game uuid not null references public.trade_games(id) on delete cascade,
  kind text not null check (kind in ('daily', 'bank')),
  product_id text not null default '',
  turns integer not null default 0 check (turns >= 0),
  cost_id bigint,
  started_at timestamptz not null default now()
);
create index if not exists mirelo_talks_started on public.mirelo_talks (started_at);
alter table public.mirelo_talks enable row level security;
revoke all on public.mirelo_talks from anon, authenticated;

-- A Supporter subscription's Mirelo talks today (0043's daily allowance), and its product
create or replace function public.mirelo_sub(u uuid) returns table (product_id text, allow integer) language sql stable security definer set search_path = public as $$
  select s.product_id, public.gate_num('prod_' || s.product_id || '_talks', 0)::int from public.subscriptions s
    where s.user_id = u and public.sub_benefits(s) and public.gate_num('prod_' || s.product_id || '_talks', 0) > 0
    order by public.gate_num('prod_' || s.product_id || '_talks', 0) desc limit 1 $$;
create or replace function public.mirelo_live_on(u uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select mirelo_live = 'on' from public.parent_settings where user_id = u), false) $$;
-- Talks left today for a family: a Supporter subscription's talks, then talk sparks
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

-- For the game, at most once a minute: may Mirelo teach (the family has any talks: a Supporter subscription with
-- talks, or talk sparks), are live talks on, and how many talks are left today. No price, plan or pass words.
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

-- For the server function: start a live talk. Answers { ok, talk, kind } or { ok: false, why: off | owner | cap | none }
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
-- One more turn of a talk: its number, or 0 when the talk is unknown, another game's, older than 2 hours or over the
-- owner's replies per talk (the first turn and one per reply)
create or replace function public.mirelo_talk_turn(p_talk uuid, p_game uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.mirelo_talks set turns = turns + 1 where id = p_talk and game = p_game and started_at > now() - interval '2 hours'
    and turns <= greatest(4, least(30, public.world_set('mirelo_replies', 12)::int)) returning turns into n;
  if n is not null then perform public.mirelo_count(0, 1, 0); end if;
  return coalesce(n, 0);
end $$;
-- A turn's cost, added to the talk's one ai_costs row (made with the first turn)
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
-- A talk whose first turn failed (checks, the AI not answering) is given back: the talk it took is returned and its row
-- removed (its cost stays in ai_costs). Only a talk of one turn, from the last 10 minutes.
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
-- Delete my data: this game's talk counts
create or replace function public.mirelo_forget(p_game uuid, p_secret text) returns integer language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); n int;
begin
  delete from public.mirelo_talks where game = g.id; get diagnostics n = row_count;
  return n;
end $$;

-- ---- For grown-ups: the switch and today's talks ----
create or replace function public.mirelo_mine() returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); l jsonb;
begin
  if u is null then return null; end if;
  l := public.mirelo_left(u);
  return jsonb_build_object('left', (l ->> 'left')::int, 'sub_left', (l ->> 'sub_left')::int, 'bank', (l ->> 'bank')::int,
    'live', public.mirelo_live_on(u), 'owner_on', public.world_set('mirelo_on', 1) > 0);
end $$;

-- ---- Flagged talks ----
create table if not exists public.mirelo_flags (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  talk jsonb not null check (jsonb_typeof(talk) = 'array' and pg_column_size(talk) < 12000),
  done_at timestamptz
);
create index if not exists mirelo_flags_at on public.mirelo_flags (at);
alter table public.mirelo_flags enable row level security;
revoke all on public.mirelo_flags from anon, authenticated;
-- The game sends the talk's turns: [{ say, replies: [labels], tapped }]; the game itself is checked but not kept
create or replace function public.mirelo_flag(p_game uuid, p_secret text, p_talk jsonb) returns boolean language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); clean jsonb;
begin
  if jsonb_typeof(p_talk) <> 'array' or jsonb_array_length(p_talk) = 0 or jsonb_array_length(p_talk) > 30 then return false; end if;
  select jsonb_agg(jsonb_build_object('say', left(coalesce(e ->> 'say', ''), 400),
      'replies', coalesce((select jsonb_agg(left(r, 60)) from jsonb_array_elements_text(case when jsonb_typeof(e -> 'replies') = 'array' then e -> 'replies' else '[]' end) with ordinality x(r, i) where i <= 4), '[]'),
      'tapped', case when (e ->> 'tapped') ~ '^[0-3]$' then (e ->> 'tapped')::int else null end))
    into clean from jsonb_array_elements(p_talk) e;
  insert into public.mirelo_flags (talk) values (clean);
  return true;
end $$;
create or replace function public.mirelo_flags_owner() returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.trade_is_owner() then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', at, 'talk', talk) order by at desc)
    from public.mirelo_flags where done_at is null), '[]'::jsonb) end $$;
create or replace function public.mirelo_flag_done(p_id bigint) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then return false; end if;
  delete from public.mirelo_flags where id = p_id;
  return found;
end $$;
-- This month's counts for the owner's card (nothing about any player)
create table if not exists public.mirelo_month (
  month date primary key,
  talks integer not null default 0,
  turns integer not null default 0,
  cost_cad numeric(12, 6) not null default 0
);
alter table public.mirelo_month enable row level security;
revoke all on public.mirelo_month from anon, authenticated;
create or replace function public.mirelo_count(p_talks integer, p_turns integer, p_cost numeric) returns void language sql security definer set search_path = public as $$
  insert into public.mirelo_month (month, talks, turns, cost_cad) values (public.engine_month(), p_talks, p_turns, p_cost)
    on conflict (month) do update set talks = mirelo_month.talks + excluded.talks, turns = mirelo_month.turns + excluded.turns, cost_cad = mirelo_month.cost_cad + excluded.cost_cad $$;
-- The owner's card: this month's talks, turns and cost, families with live talks on, flagged talks waiting
create or replace function public.mirelo_owner() returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.trade_is_owner() then jsonb_build_object(
    'talks', coalesce((select talks from public.mirelo_month where month = public.engine_month()), 0),
    'turns', coalesce((select turns from public.mirelo_month where month = public.engine_month()), 0),
    'cost', coalesce((select round(cost_cad, 2) from public.mirelo_month where month = public.engine_month()), 0),
    'live_on', (select count(*) from public.parent_settings where mirelo_live = 'on'),
    'flags', (select count(*) from public.mirelo_flags where done_at is null)) end $$;

-- ---- Clean-up: talk counts after 2 days, flagged talks after 90 days ----
create or replace function public.mirelo_purge() returns integer language plpgsql security definer set search_path = public as $$
declare a int; b int;
begin
  delete from public.mirelo_talks where started_at < now() - interval '2 days'; get diagnostics a = row_count;
  delete from public.mirelo_flags where at < now() - interval '90 days'; get diagnostics b = row_count;
  return a + b;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'mirelo_purge_daily';
select cron.schedule('mirelo_purge_daily', '55 5 * * *', $$select public.mirelo_purge()$$);

-- ---- The change history and the security emails know the new control (0061's list and 0058's rules, plus mirelo_live) ----
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all","subjects":null,"mirelo_live":"off"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope', 'subjects', 'mirelo_live'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, case when k = 'subjects' then 6000 else 300 end), left(n ->> k, case when k = 'subjects' then 6000 else 300 end),
          coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit', 'play_bedtime') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'play_mins' then public.play_mins_less_safe(o, n)
    when k = 'play_scope' then coalesce(o, 'all') = 'all' and n = 'each'
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'friends') then coalesce(o, 'on') = 'off' and n = 'on'
    when k in ('castle_chats', 'mirelo_live') then coalesce(o, 'off') = 'off' and n = 'on'
    when k = 'chat_spark_cap' then n::numeric > coalesce(o, '10')::numeric
    when k = 'friends_show' then coalesce(o, 'choose') = 'off' and n in ('choose', 'on')
    when k = 'dragons' then array_position(array['off', 'high', 'on'], n) > array_position(array['off', 'high', 'on'], coalesce(o, 'on'))
    when k = 'dungeon_max' then array_position(array['gentle', 'bold', 'daring'], n) > array_position(array['gentle', 'bold', 'daring'], coalesce(o, 'bold'))
    when k in ('trading_on', 'own_names', 'power_ups', 'sky_on', 'sky_gems', 'dungeons_on', 'leaderboard_on') then coalesce(o, 'false') = 'false' and n = 'true'
    when k in ('big_trade_on', 'ask_all') then coalesce(o, 'true') = 'true' and n = 'false'
    else false end $$;
revoke all on function public.signin_less_safe(text, text, text) from public, anon;

-- ---- Who may call what ----
do $$
declare f text;
begin
  foreach f in array array['mirelo_sub(uuid)', 'mirelo_live_on(uuid)', 'mirelo_left(uuid)', 'mirelo_purge()', 'mirelo_count(integer,integer,numeric)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['mirelo_talk_begin(uuid,text)', 'mirelo_talk_turn(uuid,uuid)', 'mirelo_talk_cost(uuid,text,integer,integer)', 'mirelo_talk_back(uuid,uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['mirelo_status(uuid,text)', 'mirelo_flag(uuid,text,jsonb)', 'mirelo_forget(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['mirelo_mine()', 'mirelo_flags_owner()', 'mirelo_flag_done(bigint)', 'mirelo_owner()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
