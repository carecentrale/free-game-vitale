-- 0073: Wanderers and Companions (SPEC-140 and SPEC-141, EPIC-19). Nick's yes to the epic (11 Dec 2026) covers it.
-- 1. parent_settings.wanderers and parent_settings.companions ('on'/'off', On when empty): the grown-up's switches
--    in Limits and safety, Shows. Wanderers off: no wanderers in this child's world. Companions off: no hearts or companions.
-- 2. parent_changes_log and signin_less_safe know them (0072's lists plus wanderers and companions; Off to On asks again).
-- Rollback: 0073_wanderers_rollback.sql.

alter table public.parent_settings add column if not exists wanderers text check (wanderers in ('on', 'off'));
alter table public.parent_settings add column if not exists companions text check (companions in ('on', 'off'));

create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all","subjects":null,"mirelo_live":"off","share_spots":"on","tutor_mins":null,"tutor_voice":{},"wanderers":"on","companions":"on"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope', 'subjects', 'mirelo_live', 'share_spots',
    'tutor_mins', 'tutor_voice', 'wanderers', 'companions'] loop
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
    when k in ('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'friends', 'share_spots', 'wanderers', 'companions') then coalesce(o, 'on') = 'off' and n = 'on'
    when k in ('castle_chats', 'mirelo_live') then coalesce(o, 'off') = 'off' and n = 'on'
    when k = 'chat_spark_cap' then n::numeric > coalesce(o, '10')::numeric
    when k = 'friends_show' then coalesce(o, 'choose') = 'off' and n in ('choose', 'on')
    when k = 'dragons' then array_position(array['off', 'high', 'on'], n) > array_position(array['off', 'high', 'on'], coalesce(o, 'on'))
    when k = 'dungeon_max' then array_position(array['gentle', 'bold', 'daring'], n) > array_position(array['gentle', 'bold', 'daring'], coalesce(o, 'bold'))
    when k in ('trading_on', 'own_names', 'power_ups', 'sky_on', 'sky_gems', 'dungeons_on', 'leaderboard_on') then coalesce(o, 'false') = 'false' and n = 'true'
    when k in ('big_trade_on', 'ask_all') then coalesce(o, 'true') = 'true' and n = 'false'
    else false end $$;
revoke all on function public.signin_less_safe(text, text, text) from public, anon;
