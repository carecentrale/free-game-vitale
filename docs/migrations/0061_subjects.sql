-- 0061: What to teach, a subject switch for each child (SPEC-121, EPIC-14; game 0.6.268). Nick's build request for EPIC-14
-- (10 Dec 2026, "all of those approved") covers the epic's database changes; Nick, 10 Dec 2026: run migrations without asking
-- as long as there is a rollback file (0061_subjects_rollback.sql).
-- What it does, in plain words:
-- 1. parent_settings.subjects: which subjects quiz friends ask, for each of the grown-up's games (one child's saved game,
--    trade_games), plus "new": the set the sign-up step keeps for children connected later. Each entry holds four yes/no
--    switches and the time it was set (ms): { "maths": true, "words_en": true, "fr": false, "speak": false, "at": 1765400000000 }.
--    Nothing else about a child: no age, school or grade. Speaking practice can only be on while French is on, and at least
--    one of Maths, English words and French stays on (subjects_entry_ok). Same access rules as the other grown-up controls
--    (the row is the grown-up's own); the change history (Undo) knows the new control.
-- 2. parent_profiles.step may be 9: the sign-up step "What would you like to teach?", shown after step 6 (Your child's
--    spending) and before step 7 (You're all set). Steps 1 to 8 keep their numbers (8 is still "done").
-- 3. Functions for the game (p_game, p_secret as in trading): subjects_get (the entry for this game, else the grown-up's
--    "new" set, else null) and subjects_put (a grown-up's change in For grown-ups on a game connected to them).
-- 4. Owner settings (market_settings, Market prices, logged with who, when and Undo): which subjects are offered to players
--    (subj_*_on; French off until the owner turns it on), the default for a new child (subj_*_default), the quiz friends' mix
--    (subject_weight_*), and SPEC-122's and SPEC-123's French numbers (fr_*).

-- ---- 1. The grown-up's control ----
create or replace function public.subjects_entry_ok(e jsonb) returns boolean language sql immutable set search_path = public as $$
  select jsonb_typeof(e) = 'object'
    and coalesce((select bool_and(k in ('maths', 'words_en', 'fr', 'speak', 'at')) from jsonb_object_keys(e) k), true)
    and coalesce((select bool_and(jsonb_typeof(e -> k) = 'boolean') from unnest(array['maths', 'words_en', 'fr', 'speak']) k where e ? k), true)
    and (not e ? 'at' or jsonb_typeof(e -> 'at') = 'number')
    and not (coalesce((e ->> 'speak')::boolean, false) and not coalesce((e ->> 'fr')::boolean, false))
    and (coalesce((e ->> 'maths')::boolean, true) or coalesce((e ->> 'words_en')::boolean, true) or coalesce((e ->> 'fr')::boolean, false)) $$;
create or replace function public.subjects_ok(s jsonb) returns boolean language sql immutable set search_path = public as $$
  select s is null or (jsonb_typeof(s) = 'object' and pg_column_size(s) < 6000
    and coalesce((select bool_and((k = 'new' or k ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      and public.subjects_entry_ok(s -> k)) from jsonb_object_keys(s) k), true)) $$;
alter table public.parent_settings add column if not exists subjects jsonb;
alter table public.parent_settings drop constraint if exists parent_settings_subjects_check;
alter table public.parent_settings add constraint parent_settings_subjects_check check (public.subjects_ok(subjects));

-- ---- 2. The sign-up step "What would you like to teach?" ----
alter table public.parent_profiles drop constraint if exists parent_profiles_step_check;
alter table public.parent_profiles add constraint parent_profiles_step_check check (step between 1 and 9);

-- ---- 3. For the game ----
create or replace function public.subjects_get(p_game uuid, p_secret text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); s jsonb;
begin
  if g.parent is null then return null; end if;
  select subjects into s from public.parent_settings where user_id = g.parent;
  if s is null then return null; end if;
  return coalesce(s -> g.id::text, s -> 'new');
end $$;
create or replace function public.subjects_put(p_game uuid, p_secret text, p_val jsonb, p_device text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret);
  v jsonb := jsonb_strip_nulls(jsonb_build_object('maths', p_val -> 'maths', 'words_en', p_val -> 'words_en', 'fr', p_val -> 'fr',
    'speak', p_val -> 'speak', 'at', p_val -> 'at'));
begin
  if g.parent is null then return false; end if;
  if not public.subjects_entry_ok(v) then raise exception 'bad_subjects'; end if;
  insert into public.parent_settings (user_id, subjects, changed_from, changed_device, updated_at)
    values (g.parent, jsonb_build_object(g.id::text, v), 'game', left(coalesce(p_device, ''), 20), now())
    on conflict (user_id) do update set subjects = coalesce(parent_settings.subjects, '{}'::jsonb) || jsonb_build_object(g.id::text, v),
      changed_from = 'game', changed_device = left(coalesce(p_device, ''), 20), updated_at = now();
  return true;
end $$;

-- ---- The change history knows the new control (0058's list plus subjects) ----
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all","subjects":null}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope', 'subjects'] loop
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

-- ---- 4. Owner settings ----
insert into public.market_settings (key, value) values
  ('subj_maths_on', 1), ('subj_words_en_on', 1), ('subj_fr_on', 0),
  ('subj_maths_default', 1), ('subj_words_en_default', 1), ('subj_fr_default', 0),
  ('subject_weight_maths', 1), ('subject_weight_words_en', 1), ('subject_weight_fr', 1),
  ('fr_voice_rate', 0.9), ('fr_speak_tries', 2), ('fr_band_below_share', 0.25), ('fr_world_names', 1),
  ('fr_kind_1', 1), ('fr_kind_2', 1), ('fr_kind_3', 1), ('fr_kind_4', 1), ('fr_kind_5', 1), ('fr_kind_6', 1), ('fr_kind_7', 1)
  on conflict (key) do nothing;

-- ---- Who may call what ----
do $$
declare f text;
begin
  foreach f in array array['subjects_entry_ok(jsonb)', 'subjects_ok(jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['subjects_get(uuid,text)', 'subjects_put(uuid,text,jsonb,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
