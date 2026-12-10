-- Rollback of 0061 (SPEC-121 subjects), only if it must be undone. Run in the Supabase SQL Editor.
-- Grown-ups in the middle of the sign-up step "What would you like to teach?" (step 9) go on to You're all set (7).
-- The subject switches are lost with the column; games keep their last known switches on the device, and with no answer
-- from the server quiz friends ask Maths and English words as before. Nothing about any player is in the column.
update public.parent_profiles set step = 7 where step = 9;
alter table public.parent_profiles drop constraint if exists parent_profiles_step_check;
alter table public.parent_profiles add constraint parent_profiles_step_check check (step between 1 and 8);
drop function if exists public.subjects_get(uuid, text), public.subjects_put(uuid, text, jsonb, text);
alter table public.parent_settings drop constraint if exists parent_settings_subjects_check;
alter table public.parent_settings drop column if exists subjects;
drop function if exists public.subjects_ok(jsonb), public.subjects_entry_ok(jsonb);
delete from public.parent_changes where key = 'subjects';
delete from public.market_settings where key in ('subj_maths_on', 'subj_words_en_on', 'subj_fr_on', 'subj_maths_default', 'subj_words_en_default',
  'subj_fr_default', 'subject_weight_maths', 'subject_weight_words_en', 'subject_weight_fr', 'fr_voice_rate', 'fr_speak_tries',
  'fr_band_below_share', 'fr_world_names', 'fr_kind_1', 'fr_kind_2', 'fr_kind_3', 'fr_kind_4', 'fr_kind_5', 'fr_kind_6', 'fr_kind_7');
-- The change history as 0058 left it (without subjects):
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
