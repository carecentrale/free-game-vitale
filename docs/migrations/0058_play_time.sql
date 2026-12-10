-- 0058: Play time and goodnight (SPEC-092; Nick's yes of 10 Dec 2026 to keep minutes played per day on the server, counts
-- only, 90 days, for the parent's Activity page; "off by default", any number of minutes or none, by day of the week or
-- weekdays and weekends, and the grown-up chooses all devices or each device). What it does, in plain words:
-- 1. Four grown-up controls in parent_settings (one row per grown-up, like every other control, so the change history, Undo
--    and the security emails work as for the others):
--    play_mode   'same' (every day the same), 'weekend' (weekdays and weekends) or 'days' (each day of the week); how the
--                controls are shown only;
--    play_mins   7 numbers, Sunday to Saturday: the minutes a day (0 = no limit); with no value there is no limit at all;
--    play_bedtime minutes after midnight, 18:00 to 22:00 in 15-minute steps (0 or no value = no bedtime);
--    play_scope  'all' (one daily total over all the child's devices) or 'each' (each device counts by itself).
--    With no row or no values Play time is off: no limit and no bedtime.
-- 2. play_days: per game (one child's saved game, trade_games), per day: seconds played, the times a grown-up added 15
--    minutes and how often time ran out. Counts only. Written only while Play time is on for the game's grown-up, and only
--    through play_time_add. Kept 90 days (a nightly job); Delete my data deletes a game's rows at once (play_time_forget).
-- 3. Functions: play_time_add (the game: adds the seconds played since its last call and returns the day's totals, so a
--    limit for all devices works across devices), play_time_forget (Delete my data), play_days_parent (a grown-up's own
--    children's days, 90 days).

-- ---- 1. The grown-up's controls ----
alter table public.parent_settings add column if not exists play_mode text check (play_mode in ('same', 'weekend', 'days'));
alter table public.parent_settings add column if not exists play_mins integer[] check (play_mins is null or (array_length(play_mins, 1) = 7
  and 0 <= all (play_mins) and 720 >= all (play_mins)));
alter table public.parent_settings add column if not exists play_bedtime integer check (play_bedtime is null or play_bedtime = 0
  or (play_bedtime between 1080 and 1320 and play_bedtime % 15 = 0));
alter table public.parent_settings add column if not exists play_scope text check (play_scope in ('all', 'each'));

-- ---- 2. Minutes played per day, per game ----
create table if not exists public.play_days (
  game uuid not null references public.trade_games(id) on delete cascade,
  day date not null,
  secs integer not null default 0 check (secs between 0 and 86400),
  added integer not null default 0 check (added between 0 and 4),
  ups integer not null default 0 check (ups between 0 and 50),
  updated_at timestamptz not null default now(),
  primary key (game, day)
);
alter table public.play_days enable row level security;
revoke all on public.play_days from anon, authenticated;

create or replace function public.play_on(g uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (p.play_mins is not null and exists (select 1 from unnest(p.play_mins) m where m > 0)) or coalesce(p.play_bedtime, 0) > 0
    from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g), false) $$;

-- ---- 3. For the game (p_game, p_secret as in trading) ----
-- p_day: the device's own date (the family's time zone), at most a day either side of the server's; p_secs: seconds played
-- since the last call (at most 15 minutes); p_added: 1 when a grown-up just added 15 minutes; p_up: true when time just ran out.
-- Returns { on, secs, added } for that day (on false: Play time is off for this game's grown-up, and nothing is kept).
create or replace function public.play_time_add(p_game uuid, p_secret text, p_day date, p_secs integer, p_added integer, p_up boolean)
  returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); d public.play_days;
begin
  if g.parent is null or not public.play_on(g.id) then return jsonb_build_object('on', false); end if;
  if p_day is null or abs(p_day - (now() at time zone 'UTC')::date) > 1 then raise exception 'bad_day'; end if;
  insert into public.play_days as x (game, day, secs, added, ups) values (g.id, p_day, least(greatest(coalesce(p_secs, 0), 0), 900),
      least(greatest(coalesce(p_added, 0), 0), 1), case when p_up then 1 else 0 end)
    on conflict (game, day) do update set secs = least(x.secs + least(greatest(coalesce(p_secs, 0), 0), 900), 86400),
      added = least(x.added + least(greatest(coalesce(p_added, 0), 0), 1), 4), ups = least(x.ups + case when p_up then 1 else 0 end, 50), updated_at = now()
    returning * into d;
  return jsonb_build_object('on', true, 'secs', d.secs, 'added', d.added);
end $$;
create or replace function public.play_time_forget(p_game uuid, p_secret text) returns integer language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); n int;
begin
  delete from public.play_days where game = g.id; get diagnostics n = row_count;
  return n;
end $$;

-- ---- For grown-ups: each of their games, the last 90 days ----
create or replace function public.play_days_parent() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'days',
      coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'mins', round(d.secs / 60.0), 'added', d.added, 'ups', d.ups) order by d.day desc)
        from public.play_days d where d.game = t.id and d.day > (now() at time zone 'UTC')::date - 90), '[]'::jsonb)) order by t.created_at), '[]'::jsonb)
    from public.trade_games t where t.parent = auth.uid() $$;

-- ---- The nightly clean-up: days are kept 90 days ----
create or replace function public.play_days_purge() returns integer language sql security definer set search_path = public as $$
  with d as (delete from public.play_days where day < (now() at time zone 'UTC')::date - 90 returning 1) select count(*)::int from d $$;
select cron.unschedule(jobid) from cron.job where jobname = 'play_days_purge_daily';
select cron.schedule('play_days_purge_daily', '55 5 * * *', $$select public.play_days_purge()$$);

-- ---- The change history and the security emails know the four new controls (0057's lists plus these) ----
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

-- A day's minutes: 0 or no value is no limit (the least safe); more minutes on any day is less safe
create or replace function public.play_mins_less_safe(o text, n text) returns boolean language sql immutable set search_path = public as $$
  select exists (select 1 from generate_series(1, 7) i
    where coalesce(nullif((coalesce(nullif(n, ''), '[0,0,0,0,0,0,0]')::jsonb ->> (i - 1))::int, 0), 100000)
        > coalesce(nullif((coalesce(nullif(o, ''), '[0,0,0,0,0,0,0]')::jsonb ->> (i - 1))::int, 0), 100000)) $$;
revoke all on function public.play_mins_less_safe(text, text) from public, anon;

create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit', 'play_bedtime') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'play_mins' then public.play_mins_less_safe(o, n)
    when k = 'play_scope' then coalesce(o, 'all') = 'all' and n = 'each'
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
  foreach f in array array['play_on(uuid)', 'play_days_purge()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['play_time_add(uuid,text,date,integer,integer,boolean)', 'play_time_forget(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  execute 'revoke all on function public.play_days_parent() from public, anon';
  execute 'grant execute on function public.play_days_parent() to authenticated';
end $$;
