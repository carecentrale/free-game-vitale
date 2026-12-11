-- Rollback of 0069 (waymarks, sharing and spot invites, SPEC-133), only if it must be undone. Run in the Supabase SQL Editor.
-- Puts back 0054's friend_ping (without p_marks) and friend_forget, and 0064's parent_changes_log and signin_less_safe, then
-- removes the tables, functions, triggers, the share_spots column, the waymarks_5 product and the owner's numbers.
-- Shared waymarks, spot invites and the record of bought waymarks are lost with the tables (no names in them; purchases stay
-- in purchases and family_grants). Games from 0.6.286 keep working: they send p_marks only to a server that answers wm.
-- Turn the top-up off first so nothing can be bought while the rest is undone.
update public.market_settings set value = 0 where key in ('wm_pack_live', 'prod_waymarks_5_on');
drop trigger if exists market_settings_wm_pack_live on public.market_settings;
drop trigger if exists family_grants_waymarks on public.family_grants;
drop function if exists public.wm_pack_live_follow(), public.wm_pack_grant(), public.spot_invite(uuid, text, text, text),
  public.spot_invite_answer(uuid, text, text, boolean), public.wm_packs(uuid, text), public.wm_pack_pick(uuid, text), public.wm_packs_for_parent(),
  public.wm_on(uuid), public.wm_fresh(uuid, text);
drop function if exists public.friend_ping(uuid, text, text, text, text, boolean, jsonb);
-- 0054's friend_ping and friend_forget
create or replace function public.friend_ping(p_game uuid, p_secret text, p_code text, p_doing text, p_quest text, p_show boolean) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; on_ boolean; days numeric; fr jsonb; asks jsonb; inv jsonb; here jsonb; sent jsonb; code text;
begin
  g := public.trade_game(p_game, p_secret);
  on_ := public.friend_on(g.id);
  days := public.world_set('friend_expire_days', 7);
  code := case when p_code ~ '^[A-Za-z0-9]{4,8}$' then p_code else null end;
  insert into public.friend_status (game, seen_at, show, doing, quest, world)
    values (g.id, now(), coalesce(p_show, true), case when p_doing in ('own', 'world', 'dungeon', 'quest') then p_doing else 'own' end,
      case when p_quest ~ '^[a-z]{0,12}$' then p_quest else '' end, code)
    on conflict (game) do update set seen_at = excluded.seen_at, show = excluded.show, doing = excluded.doing, quest = excluded.quest, world = excluded.world;
  if code is not null and exists (select 1 from public.world_seats w where w.world = code and w.game = g.id and w.seen_at > now() - interval '75 seconds') then
    insert into public.world_been (world, game) values (code, g.id) on conflict (world, game) do update set at = now();
  end if;
  delete from public.world_been where game = g.id and at < now() - interval '30 days';
  if not on_ then
    return jsonb_build_object('on', false, 'rule', public.friend_show_rule(g.id), 'poll', public.world_set('friend_poll_secs', 60));
  end if;
  select coalesce(jsonb_agg(v order by (v -> 'online')::boolean desc, v ->> 'name'), '[]'::jsonb) into fr from (
    select public.friend_view(g.id, o) || jsonb_build_object('h', public.friend_h(g.id, o), 'name', left(t.name, 40)) v
    from (select case when f.a = g.id then f.b else f.a end o from public.friends f where f.a = g.id or f.b = g.id) x
    join public.trade_games t on t.id = x.o where not t.frozen) y;
  select coalesce(jsonb_agg(jsonb_build_object('h', public.friend_h(g.id, k.from_game), 'name', left(t.name, 40)) order by k.made_at), '[]'::jsonb) into asks
    from public.friend_asks k join public.trade_games t on t.id = k.from_game
    where k.to_game = g.id and k.state = 'wait' and k.made_at > now() - make_interval(days => days::int)
      and not public.friend_blocked(g.id, k.from_game) and public.friend_on(k.from_game) and not t.frozen;
  select coalesce(jsonb_agg(jsonb_build_object('h', public.friend_h(g.id, i.from_game), 'name', left(t.name, 40), 'where', public.world_label(s))), '[]'::jsonb) into inv
    from public.world_invites i join public.trade_games t on t.id = i.from_game join public.world_share s on s.world = i.world
    where i.to_game = g.id and i.made_at > now() - interval '60 minutes' and public.friend_pair(g.id, i.from_game) and s.choice <> 'just_me';
  select coalesce(jsonb_agg(w.visit), '[]'::jsonb) into here from public.world_seats w
    where code is not null and w.world = code and w.game <> g.id and w.seen_at > now() - interval '75 seconds' and public.friend_pair(g.id, w.game);
  select coalesce(jsonb_agg(w.visit), '[]'::jsonb) into sent from public.world_seats w join public.friend_asks k on k.from_game = g.id and k.to_game = w.game
    where code is not null and w.world = code and w.seen_at > now() - interval '75 seconds' and k.state in ('wait', 'no') and k.made_at > now() - make_interval(days => days::int);
  return jsonb_build_object('on', true, 'rule', public.friend_show_rule(g.id), 'poll', public.world_set('friend_poll_secs', 60),
    'max', public.world_set('friend_max', 50), 'friends', fr, 'asks', asks, 'invites', inv, 'here', here, 'sent', sent);
end $$;
create or replace function public.friend_forget(p_game uuid, p_secret text) returns void
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  delete from public.friends where a = g.id or b = g.id;
  delete from public.friend_asks where from_game = g.id or to_game = g.id;
  delete from public.friend_blocks where game = g.id or blocked = g.id;
  delete from public.friend_status where game = g.id;
  delete from public.world_been where game = g.id;
  delete from public.world_invites where from_game = g.id or to_game = g.id;
end $$;
revoke all on function public.friend_ping(uuid, text, text, text, text, boolean), public.friend_forget(uuid, text) from public;
grant execute on function public.friend_ping(uuid, text, text, text, text, boolean), public.friend_forget(uuid, text) to anon, authenticated;
-- 0064's parent_changes_log and signin_less_safe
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
delete from public.parent_changes where key = 'share_spots';
alter table public.parent_settings drop column if exists share_spots;
drop table if exists public.shared_waymarks, public.spot_invites, public.waymark_pack_for, public.waymark_packs;
delete from public.products where product_id = 'waymarks_5';
delete from public.market_settings where key in ('wm_free', 'wm_guardian', 'wm_family', 'wm_lifetime', 'wm_pack', 'wm_pack_live', 'wm_move_gems',
  'wm_rest_days', 'wm_names', 'wm_colours', 'wm_gap', 'invite_secs', 'invite_per_friend_secs', 'invite_per_day',
  'prod_waymarks_5_on', 'prod_waymarks_5_gems', 'prod_waymarks_5_talks');
