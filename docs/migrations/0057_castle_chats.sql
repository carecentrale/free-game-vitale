-- 0057: Castle chats (SPEC-110, EPIC-10; Nick's "epic 10 approved", 10 Dec 2026, covers the epic's database changes; the
-- privacy wording was approved on 10 Dec 2026). What it does, in plain words:
-- 1. Two grown-up controls in parent_settings (one row per grown-up, like every other control, so the change history, Undo
--    and the security emails work as for the others): castle_chats ('on' or 'off'; with no row or no value it is Off) and
--    chat_spark_cap (the most talk sparks a child may use in a day, 0 to 40; with no value the owner's spark_cap_default).
-- 2. castle_chat_kids: per game (one child's game, trade_games): today's chats from the plan and from sparks. Counts only.
-- 3. castle_chats: what was said, only for a child whose grown-up turned Castle chats on: the date, the castle's number, the
--    staff member (game words: name and job), the preset question's number, the answer the AI wrote and the action. The
--    child cannot type. Deleted after 30 days (a nightly job); Delete my data deletes a game's rows at once (castle_chat_forget).
--    Only the server function staff-talk writes it; a grown-up reads their own children's rows with castle_chats_parent.
-- 4. Talk sparks are the family's talk bank of the purchase engine (talk_balances.bank, migration 0043): the product
--    talk_sparks_500 gives 500 there through engine_grant, like every product with talks. A castle chat takes spark_chat (1).
--    The product is off (prod_talk_sparks_500_on 0) and offers stay off (buy_live) until the lawyer review.
-- 5. Functions:
--    for the game (p_game, p_secret as in trading): chat_status (on or off and chats left today: no plan or price words),
--      chat_ask_grownup (Ask a grown-up: a request in the parent portal, kind 'chats', at most 5 waiting as before),
--      castle_chat_forget (Delete my data);
--    for the server function only (service_role): chat_take (the AI cap, the switch, the plan's chats, then sparks up to the
--      grown-up's daily cap), chat_give_back (a reply that failed the check uses nothing), chat_recent (today's last 3
--      questions and answers with that staff member), chat_save, chat_cost (the cost in ai_costs, product castle_chat);
--    for grown-ups: castle_chats_parent (what was said, 30 days), castle_chat_kids_parent (each game's chats today and the
--      family's sparks left).
-- 6. Owner settings (market_settings): chat_free 3, chat_guardian 20, chat_family 40, chat_lifetime 40, spark_chat 1,
--    spark_mirelo 10, spark_cap_default 10, chat_max_len 160, chat_price_in 0.10, chat_price_out 0.50, and the
--    product's rows prod_talk_sparks_500_on 0, _gems 0, _talks 500 (the sparks in a pack); the text setting chat_model (claude-haiku-5-5).

-- ---- 1. The grown-up's controls ----
alter table public.parent_settings add column if not exists castle_chats text check (castle_chats in ('on', 'off'));
alter table public.parent_settings add column if not exists chat_spark_cap integer check (chat_spark_cap between 0 and 40);

-- ---- 2. Chats today, per game ----
create table if not exists public.castle_chat_kids (
  game uuid primary key references public.trade_games(id) on delete cascade,
  day date,
  plan_used integer not null default 0 check (plan_used >= 0),
  spark_used integer not null default 0 check (spark_used >= 0),
  updated_at timestamptz not null default now()
);
alter table public.castle_chat_kids enable row level security;
revoke all on public.castle_chat_kids from anon, authenticated;

-- ---- 3. What was said ----
create table if not exists public.castle_chats (
  id bigint generated always as identity primary key,
  game uuid not null references public.trade_games(id) on delete cascade,
  at timestamptz not null default now(),
  castle integer not null check (castle between 0 and 100000000),
  slot smallint not null check (slot between 0 and 99),
  staff text not null check (char_length(staff) between 1 and 60 and staff !~ '[<>{}]'),
  question smallint not null check (question between 0 and 20),
  answer text not null check (char_length(answer) between 1 and 200),
  action text not null default '' check (action ~ '^[a-z]{0,12}$')
);
create index if not exists castle_chats_game on public.castle_chats (game, at desc);
create index if not exists castle_chats_at on public.castle_chats (at);
alter table public.castle_chats enable row level security;
revoke all on public.castle_chats from anon, authenticated;

alter table public.parent_requests drop constraint if exists parent_requests_kind_check;
alter table public.parent_requests add constraint parent_requests_kind_check check (kind in ('purchase', 'trade', 'name', 'chats'));

-- ---- Helpers (not callable from outside) ----
-- The plan's castle chats a day for a game: the plan of the game's grown-up (as world_limit, 0053)
create or replace function public.chat_allow(g uuid) returns integer language plpgsql stable security definer set search_path = public as $$
declare u uuid; s jsonb;
begin
  select parent into u from public.trade_games where id = g;
  s := public.supporter_now(u);
  if s is not null and s ->> 'kind' = 'lifetime' then return public.world_set('chat_lifetime', 40)::int; end if;
  if s is not null and s ->> 'product' = 'family_monthly' then return public.world_set('chat_family', 40)::int; end if;
  if s is not null and s ->> 'kind' in ('monthly', 'free') then return public.world_set('chat_guardian', 20)::int; end if;
  return public.world_set('chat_free', 3)::int;
end $$;
-- Castle chats on for this game: its grown-up turned them on (no grown-up: off)
create or replace function public.chat_on(g uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.castle_chats = 'on' from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g), false) $$;
create or replace function public.chat_cap_of(g uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select p.chat_spark_cap from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g),
    public.world_set('spark_cap_default', 10)::int) $$;
create or replace function public.chat_ai_capped() returns boolean language sql stable security definer set search_path = public as $$
  select public.ai_month_cost() >= coalesce((select cap_cad from public.ai_cap where month = public.engine_month()), public.gate_num('ai_base', 20)) $$;
-- Today's row (a new Toronto day starts from 0)
create or replace function public.chat_today(g uuid) returns public.castle_chat_kids language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/Toronto')::date; k public.castle_chat_kids;
begin
  insert into public.castle_chat_kids (game, day) values (g, today) on conflict (game) do nothing;
  select * into k from public.castle_chat_kids where game = g for update;
  if k.day is distinct from today then
    update public.castle_chat_kids set day = today, plan_used = 0, spark_used = 0, updated_at = now() where game = g returning * into k;
  end if;
  return k;
end $$;
-- Chats left today: the plan's, then sparks within the grown-up's daily cap (and the family's bank)
create or replace function public.chat_left(g uuid) returns integer language plpgsql security definer set search_path = public as $$
declare k public.castle_chat_kids := public.chat_today(g); u uuid; bank int; per int := greatest(1, public.world_set('spark_chat', 1)::int);
begin
  select parent into u from public.trade_games where id = g;
  select coalesce(b.bank, 0) into bank from public.talk_balances b where b.user_id = u;
  return greatest(0, public.chat_allow(g) - k.plan_used) + least(greatest(0, public.chat_cap_of(g) - k.spark_used), coalesce(bank, 0) / per);
end $$;

-- ---- For the game ----
create or replace function public.chat_status(p_game uuid, p_secret text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret);
begin
  if not public.chat_on(g.id) then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'left', public.chat_left(g.id), 'asked', exists (select 1 from public.parent_requests
    where user_id = g.parent and kind = 'chats' and what = 'chats:' || g.id and status = 'waiting'),
    'no', exists (select 1 from public.parent_requests where user_id = g.parent and kind = 'chats' and what = 'chats:' || g.id and status = 'no'
      and answered_at >= date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto'));
end $$;
create or replace function public.chat_ask_grownup(p_game uuid, p_secret text) returns text language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret);
begin
  if g.parent is null or not public.chat_on(g.id) then return 'none'; end if;
  if exists (select 1 from public.parent_requests where user_id = g.parent and kind = 'chats' and what = 'chats:' || g.id and status = 'waiting') then return 'waiting'; end if;
  begin
    insert into public.parent_requests (user_id, kind, what, label, gems) values (g.parent, 'chats', 'chats:' || g.id, 'More castle chats', 0);
  exception when others then return 'full'; end;
  return 'sent';
end $$;
create or replace function public.castle_chat_forget(p_game uuid, p_secret text) returns integer language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); n int;
begin
  delete from public.castle_chats where game = g.id; get diagnostics n = row_count;
  delete from public.castle_chat_kids where game = g.id;
  return n;
end $$;

-- ---- For the server function (service_role) ----
-- 'off', 'cap' (the month's AI cap), 'plan', 'spark' or 'none' (nothing left today)
create or replace function public.chat_take(p_game uuid, p_secret text) returns text language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); k public.castle_chat_kids; per int := greatest(1, public.world_set('spark_chat', 1)::int); n int;
begin
  if not public.chat_on(g.id) then return 'off'; end if;
  if public.chat_ai_capped() then return 'cap'; end if;
  k := public.chat_today(g.id);
  if k.plan_used < public.chat_allow(g.id) then
    update public.castle_chat_kids set plan_used = plan_used + 1, updated_at = now() where game = g.id;
    return 'plan';
  end if;
  if k.spark_used < public.chat_cap_of(g.id) then
    update public.talk_balances set bank = bank - per, updated_at = now() where user_id = g.parent and bank >= per;
    get diagnostics n = row_count;
    if n > 0 then
      update public.castle_chat_kids set spark_used = spark_used + 1, updated_at = now() where game = g.id;
      return 'spark';
    end if;
  end if;
  return 'none';
end $$;
create or replace function public.chat_give_back(p_game uuid, p_kind text) returns void language plpgsql security definer set search_path = public as $$
declare u uuid; per int := greatest(1, public.world_set('spark_chat', 1)::int);
begin
  select parent into u from public.trade_games where id = p_game;
  if p_kind = 'plan' then update public.castle_chat_kids set plan_used = greatest(0, plan_used - 1), updated_at = now() where game = p_game;
  elsif p_kind = 'spark' then
    update public.castle_chat_kids set spark_used = greatest(0, spark_used - 1), updated_at = now() where game = p_game;
    update public.talk_balances set bank = bank + per, updated_at = now() where user_id = u;
  end if;
end $$;
create or replace function public.chat_recent(p_game uuid, p_castle integer, p_slot integer) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('q', question, 'a', answer) order by at), '[]'::jsonb) from (
    select question, answer, at from public.castle_chats where game = p_game and castle = p_castle and slot = p_slot
      and at >= date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto' order by at desc limit 3) x $$;
create or replace function public.chat_save(p_game uuid, p_castle integer, p_slot integer, p_staff text, p_question integer, p_answer text, p_action text) returns void
  language sql security definer set search_path = public as $$
  insert into public.castle_chats (game, castle, slot, staff, question, answer, action) values (p_game, p_castle, p_slot, left(p_staff, 60), p_question, left(p_answer, 200), coalesce(p_action, '')) $$;
-- A chat's cost (US dollars from the owner's chat prices, US dollars per million tokens), in Canadian dollars too
create or replace function public.chat_cost(p_game uuid, p_kind text, p_model text, p_in integer, p_out integer) returns numeric
  language plpgsql security definer set search_path = public as $$
declare u uuid; usd numeric := (greatest(0, coalesce(p_in, 0)) * public.gate_num('chat_price_in', 0.10) + greatest(0, coalesce(p_out, 0)) * public.gate_num('chat_price_out', 0.50)) / 1000000.0;
  cad numeric := usd * public.gate_num('ai_usd_cad', 1.40);
begin
  select parent into u from public.trade_games where id = p_game;
  insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
    values (u, 'castle_chat', case when p_kind = 'spark' then 'bank' else 'daily' end, left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad);
  return cad;
end $$;

-- ---- For grown-ups ----
create or replace function public.castle_chats_parent(p_game uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', c.at, 'castle', c.castle, 'staff', c.staff, 'question', c.question, 'answer', c.answer, 'action', c.action) order by c.at desc), '[]'::jsonb)
    from public.castle_chats c join public.trade_games t on t.id = c.game
    where c.game = p_game and t.parent = auth.uid() and c.at > now() - interval '30 days' $$;
create or replace function public.castle_chat_kids_parent() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sparks', coalesce((select bank from public.talk_balances where user_id = auth.uid()), 0),
    'per', greatest(1, public.world_set('spark_chat', 1)::int),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'allow', public.chat_allow(t.id),
      'plan_used', case when k.day = (now() at time zone 'America/Toronto')::date then k.plan_used else 0 end,
      'spark_used', case when k.day = (now() at time zone 'America/Toronto')::date then k.spark_used else 0 end) order by t.created_at)
      from public.trade_games t left join public.castle_chat_kids k on k.game = t.id where t.parent = auth.uid()), '[]'::jsonb))
  where auth.uid() is not null $$;

-- ---- The nightly clean-up: what was said is kept 30 days ----
create or replace function public.castle_chats_purge() returns integer language sql security definer set search_path = public as $$
  with d as (delete from public.castle_chats where at < now() - interval '30 days' returning 1) select count(*)::int from d $$;
select cron.unschedule(jobid) from cron.job where jobname = 'castle_chats_purge_daily';
select cron.schedule('castle_chats_purge_daily', '50 5 * * *', $$select public.castle_chats_purge()$$);

-- ---- The owner's numbers, the product and the model ----
insert into public.market_settings (key, value) values ('chat_free', 3), ('chat_guardian', 20), ('chat_family', 40), ('chat_lifetime', 40),
  ('spark_chat', 1), ('spark_mirelo', 10), ('spark_cap_default', 10), ('chat_max_len', 160), ('chat_price_in', 0.10), ('chat_price_out', 0.50),
  ('prod_talk_sparks_500_on', 0), ('prod_talk_sparks_500_gems', 0), ('prod_talk_sparks_500_talks', 500) on conflict (key) do nothing;
insert into public.products (product_id, kind, plan_id, name, gives, sort, display_price) values
  ('talk_sparks_500', 'consumable', null, 'Talk sparks, 500', '500 talk sparks for castle chats', 4, 'CA$1.99')
  on conflict (product_id) do nothing;
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model'));
insert into public.owner_text_settings (key, value) values ('chat_model', 'claude-haiku-5-5') on conflict (key) do nothing;

-- ---- The change history and the security emails know the two new controls (0054's lists plus these) ----
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'friends') then coalesce(o, 'on') = 'off' and n = 'on'
    when k = 'castle_chats' then coalesce(o, 'off') = 'off' and n = 'on'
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
  foreach f in array array['chat_allow(uuid)', 'chat_on(uuid)', 'chat_cap_of(uuid)', 'chat_ai_capped()', 'chat_today(uuid)', 'castle_chats_purge()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['chat_left(uuid)', 'chat_take(uuid,text)', 'chat_give_back(uuid,text)', 'chat_recent(uuid,integer,integer)',
    'chat_save(uuid,integer,integer,text,integer,text,text)', 'chat_cost(uuid,text,text,integer,integer)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['chat_status(uuid,text)', 'chat_ask_grownup(uuid,text)', 'castle_chat_forget(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['castle_chats_parent(uuid)', 'castle_chat_kids_parent()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
