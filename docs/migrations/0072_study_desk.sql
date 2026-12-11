-- 0072: Mirelo's study desk (SPEC-137 version 2, EPIC-18 Mirelo the tutor). Approved by Nick with the epic on 10 Dec 2026
-- (his yes to the hand-off covers its database changes). Nothing heard by a microphone is ever stored: only Mirelo's words,
-- the buttons shown and which one was chosen (by tap or by voice), for the child's grown-ups, 30 days.
-- What it does:
-- 1. parent_settings.tutor_mins (Study time a day: 0 = no limit, 10, 15, 20, 30, 45 or 60; no value = the owner's
--    tutor_mins_start) and parent_settings.tutor_voice (Answer by voice, per device: { "<device code>": { "on": true|false,
--    "kind": "android", "at": time } }; the code is a random code the game makes on the device). Both are in the change history,
--    and more study time or voice turned on is "less safe" (security emails), like the other controls.
-- 2. tutor_status(game, secret, device, minutes): what the desk needs (mirelo_status plus the grown-up's switch, the month's
--    AI cap, the study time a day, this device's voice switch, the owner's numbers and the server's Toronto day). It also
--    keeps today's desk minutes (tutor_days, counts only) for the grown-up's weekly summary.
-- 3. tutor_transcripts: each study-desk talk with live turns, written only by the server function mirelo-talk (service role):
--    Mirelo's words, the buttons shown (with their meanings), the one chosen (meaning, which answer, tap or voice), and how
--    many turns failed the checks. The game adds only the last turn's choice (tutor_tap). Grown-ups read their games' talks
--    (tutor_parent) and delete them (tutor_parent_delete); Delete my data calls tutor_forget; the nightly purge deletes
--    talks after 30 days and the day counts after 60.
-- 4. Owner settings: tutor_mins_start 20, tutor_listen_secs 30, tutor_steps_max 2 (market_settings).

-- ---- Owner settings ----
insert into public.market_settings (key, value) values
  ('tutor_mins_start', 20), ('tutor_listen_secs', 30), ('tutor_steps_max', 2)
  on conflict (key) do nothing;

-- ---- 1. The grown-up's controls ----
alter table public.parent_settings add column if not exists tutor_mins smallint check (tutor_mins in (0, 10, 15, 20, 30, 45, 60));
alter table public.parent_settings add column if not exists tutor_voice jsonb not null default '{}'::jsonb;

-- ---- 2. Desk minutes and talks a day (counts only) ----
create table if not exists public.tutor_days (
  game uuid not null references public.trade_games(id) on delete cascade,
  day date not null,
  mins smallint not null default 0 check (mins between 0 and 1440),
  talks smallint not null default 0 check (talks between 0 and 1000),
  primary key (game, day)
);
alter table public.tutor_days enable row level security;
revoke all on public.tutor_days from anon, authenticated;

-- ---- 3. What was said with Mirelo ----
create table if not exists public.tutor_transcripts (
  id bigint generated always as identity primary key,
  talk uuid not null unique,
  game uuid not null references public.trade_games(id) on delete cascade,
  at timestamptz not null default now(),
  subject text not null check (subject in ('math', 'words', 'fr')),
  turns jsonb not null default '[]'::jsonb,
  failed smallint not null default 0 check (failed between 0 and 100),
  done boolean not null default false
);
create index if not exists tutor_transcripts_game on public.tutor_transcripts (game, at desc);
create index if not exists tutor_transcripts_at on public.tutor_transcripts (at);
alter table public.tutor_transcripts enable row level security;
revoke all on public.tutor_transcripts from anon, authenticated;

-- The Toronto day of the server (as Play time)
create or replace function public.tutor_day() returns date language sql stable set search_path = public as $$
  select (now() at time zone 'America/Toronto')::date $$;

-- The study time a day of a grown-up (0 = no limit)
create or replace function public.tutor_mins_of(u uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select tutor_mins::int from public.parent_settings where user_id = u),
    greatest(0, least(60, public.world_set('tutor_mins_start', 20)::int))) $$;

-- What a chosen button may hold: a meaning from the list, which answer (0 to 2) and how it was chosen
create or replace function public.tutor_chose_ok(c jsonb) returns boolean language sql immutable set search_path = public as $$
  select c is not null and jsonb_typeof(c) = 'object' and coalesce(c ->> 'mean', '') ~ '^[a-z_]{2,12}$'
    and coalesce(c ->> 'via', '') in ('tap', 'voice')
    and (c -> 'pick' is null or jsonb_typeof(c -> 'pick') = 'null' or (jsonb_typeof(c -> 'pick') = 'number' and (c ->> 'pick')::numeric in (0, 1, 2)))
    and (select count(*) from jsonb_object_keys(c)) <= 3 $$;

-- ---- For the game ----
create or replace function public.tutor_status(p_game uuid, p_secret text, p_device text, p_mins integer) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); s jsonb; d date := public.tutor_day(); used int := 0; v jsonb;
begin
  s := public.mirelo_status(p_game, p_secret);
  if p_mins is not null and p_mins between 1 and 1440 then
    insert into public.tutor_days (game, day, mins) values (g.id, d, p_mins)
      on conflict (game, day) do update set mins = greatest(public.tutor_days.mins, excluded.mins);
  end if;
  select mins into used from public.tutor_days where game = g.id and day = d;
  if g.parent is not null and p_device ~ '^[a-z0-9]{8,40}$' then
    select tutor_voice -> p_device into v from public.parent_settings where user_id = g.parent;
  end if;
  return s || jsonb_build_object(
    'on', g.parent is not null and public.world_set('mirelo_on', 1) > 0 and public.mirelo_live_on(g.parent),
    'cap', public.chat_ai_capped(),
    'mins', case when g.parent is null then 0 else public.tutor_mins_of(g.parent) end,
    'used', coalesce(used, 0),
    'voice', coalesce((v ->> 'on')::boolean, false),
    'steps', greatest(1, least(4, public.world_set('tutor_steps_max', 2)::int)),
    'listen', greatest(10, least(120, public.world_set('tutor_listen_secs', 30)::int)),
    'day', d);
end $$;

-- The last turn's choice of a talk (the earlier ones come with the next turn through the server function)
create or replace function public.tutor_tap(p_game uuid, p_secret text, p_talk uuid, p_chose jsonb) returns boolean
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); n int;
begin
  if not public.tutor_chose_ok(p_chose) then return false; end if;
  update public.tutor_transcripts t set done = true,
      turns = case when jsonb_array_length(t.turns) > 0 and t.turns -> (jsonb_array_length(t.turns) - 1) -> 'chose' is null
        then jsonb_set(t.turns, array[(jsonb_array_length(t.turns) - 1)::text, 'chose'], p_chose) else t.turns end
    where t.talk = p_talk and t.game = g.id;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.tutor_forget(p_game uuid, p_secret text) returns integer language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); n int;
begin
  delete from public.tutor_transcripts where game = g.id; get diagnostics n = row_count;
  delete from public.tutor_days where game = g.id;
  return n;
end $$;

-- ---- For the server function (service role only) ----
-- One live turn of a study-desk talk: Mirelo's words and the buttons shown; p_prev is what the child chose on the turn before
create or replace function public.tutor_turn_save(p_talk uuid, p_game uuid, p_subject text, p_n integer, p_say text, p_buttons jsonb, p_prev jsonb)
  returns void language plpgsql security definer set search_path = public as $$
declare fresh int := 0;
begin
  if p_subject not in ('math', 'words', 'fr') or jsonb_typeof(p_buttons) <> 'array' or jsonb_array_length(p_buttons) > 8 then return; end if;
  insert into public.tutor_transcripts (talk, game, subject) values (p_talk, p_game, p_subject) on conflict (talk) do nothing;
  get diagnostics fresh = row_count;
  if fresh > 0 then
    insert into public.tutor_days (game, day, talks) values (p_game, public.tutor_day(), 1)
      on conflict (game, day) do update set talks = least(1000, public.tutor_days.talks + 1);
  end if;
  update public.tutor_transcripts t set turns =
      (case when public.tutor_chose_ok(p_prev) and jsonb_array_length(t.turns) > 0
        then jsonb_set(t.turns, array[(jsonb_array_length(t.turns) - 1)::text, 'chose'], p_prev) else t.turns end)
      || jsonb_build_array(jsonb_build_object('n', p_n, 'say', left(p_say, 400), 'buttons', p_buttons))
    where t.talk = p_talk and t.game = p_game and jsonb_array_length(t.turns) < 40;
end $$;
-- A turn that failed the checks: the talk is marked ("Mirelo lost his words once")
create or replace function public.tutor_turn_fail(p_talk uuid, p_game uuid, p_subject text) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_talk is null or p_subject not in ('math', 'words', 'fr') then return; end if;
  insert into public.tutor_transcripts (talk, game, subject, failed) values (p_talk, p_game, p_subject, 1)
    on conflict (talk) do update set failed = least(100, public.tutor_transcripts.failed + 1);
end $$;

-- ---- For grown-ups ----
create or replace function public.tutor_parent(p_game uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'talks', coalesce((select jsonb_agg(jsonb_build_object('at', c.at, 'subject', c.subject, 'turns', c.turns, 'failed', c.failed) order by c.at desc)
      from public.tutor_transcripts c where c.game = t.id and c.at > now() - interval '30 days'), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'mins', d.mins, 'talks', d.talks) order by d.day desc)
      from public.tutor_days d where d.game = t.id and d.day > public.tutor_day() - 7), '[]'::jsonb))
  from public.trade_games t where t.id = p_game and t.parent = auth.uid() $$;
create or replace function public.tutor_parent_delete(p_game uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if auth.uid() is null then return 0; end if;
  delete from public.tutor_transcripts c using public.trade_games t where c.game = t.id and t.id = p_game and t.parent = auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;
-- Answer by voice for one device: the game turns it on (behind the PIN, after the microphone permission); the website can
-- only turn it off (its page has no On button)
create or replace function public.tutor_voice_set(p_device text, p_on boolean, p_from text) returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); cur jsonb;
begin
  if u is null or p_device !~ '^[a-z0-9]{8,40}$' or p_from not in ('website', 'game') then return false; end if;
  insert into public.parent_settings (user_id) values (u) on conflict (user_id) do nothing;
  select tutor_voice into cur from public.parent_settings where user_id = u;
  if not p_on and not (coalesce(cur, '{}'::jsonb) ? p_device) then return true; end if;
  if p_on and (select count(*) from jsonb_object_keys(coalesce(cur, '{}'::jsonb))) >= 20 and not (coalesce(cur, '{}'::jsonb) ? p_device) then return false; end if;
  update public.parent_settings set changed_from = p_from, changed_device = null,
      tutor_voice = coalesce(tutor_voice, '{}'::jsonb) || jsonb_build_object(p_device, jsonb_build_object('on', p_on, 'kind', 'android', 'at', now()))
    where user_id = u;
  return true;
end $$;

-- ---- The nightly clean-up ----
create or replace function public.tutor_purge() returns integer language plpgsql security definer set search_path = public as $$
declare a int; b int;
begin
  delete from public.tutor_transcripts where at < now() - interval '30 days'; get diagnostics a = row_count;
  delete from public.tutor_days where day < public.tutor_day() - 60; get diagnostics b = row_count;
  return a + b;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'tutor_purge_daily';
select cron.schedule('tutor_purge_daily', '45 5 * * *', $$select public.tutor_purge()$$);

-- ---- The change history and the security emails know the two new controls (0069's versions, plus tutor_mins, tutor_voice) ----
create or replace function public.tutor_voice_less_safe(o text, n text) returns boolean language plpgsql immutable set search_path = public as $$
declare oj jsonb; nj jsonb; k text;
begin
  begin oj := coalesce(o, '{}')::jsonb; nj := coalesce(n, '{}')::jsonb; exception when others then return false; end;
  for k in select jsonb_object_keys(nj) loop
    if coalesce((nj -> k ->> 'on')::boolean, false) and not coalesce((oj -> k ->> 'on')::boolean, false) then return true; end if;
  end loop;
  return false;
end $$;

create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all","subjects":null,"mirelo_live":"off","share_spots":"on","tutor_mins":null,"tutor_voice":{}}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope', 'subjects', 'mirelo_live', 'share_spots',
    'tutor_mins', 'tutor_voice'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, case when k in ('subjects', 'tutor_voice') then 6000 else 300 end), left(n ->> k, case when k in ('subjects', 'tutor_voice') then 6000 else 300 end),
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
    when k = 'tutor_mins' then (case when n = '0' then 1e12 else n::numeric end) > (case when o is null then 20 when o = '0' then 1e12 else o::numeric end)
    when k = 'tutor_voice' then public.tutor_voice_less_safe(o, n)
    when k = 'play_mins' then public.play_mins_less_safe(o, n)
    when k = 'play_scope' then coalesce(o, 'all') = 'all' and n = 'each'
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'friends', 'share_spots') then coalesce(o, 'on') = 'off' and n = 'on'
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
  foreach f in array array['tutor_status(uuid,text,text,integer)', 'tutor_tap(uuid,text,uuid,jsonb)', 'tutor_forget(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['tutor_parent(uuid)', 'tutor_parent_delete(uuid)', 'tutor_voice_set(text,boolean,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['tutor_turn_save(uuid,uuid,text,integer,text,jsonb,jsonb)', 'tutor_turn_fail(uuid,uuid,text)', 'tutor_purge()',
    'tutor_mins_of(uuid)', 'tutor_day()', 'tutor_chose_ok(jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $$;
