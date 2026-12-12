-- 0079: Daytime only (SPEC-156, EPIC-20). Nick's yes to the epic (12 Dec 2026, "Yes awesome yes go ahead") covers it.
-- 1. parent_settings.daytime_only ('on'/'off', Off when empty): the grown-up's switch in Limits and safety, Play time.
--    On: this child always sees the day sky and day light. Free on every plan. Not a safety control (no second sign-in step).
-- 2. parent_changes_log knows it (0073's list plus daytime_only), so a change is in the settings history with Undo.
-- Rollback: 0079_daytime_only_rollback.sql.

alter table public.parent_settings add column if not exists daytime_only text check (daytime_only in ('on', 'off'));

create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all","subjects":null,"mirelo_live":"off","share_spots":"on","tutor_mins":null,"tutor_voice":{},"wanderers":"on","companions":"on","daytime_only":"off"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope', 'subjects', 'mirelo_live', 'share_spots',
    'tutor_mins', 'tutor_voice', 'wanderers', 'companions', 'daytime_only'] loop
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
