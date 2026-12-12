-- Undo of 0078_trade_games_retired.sql (one hero, one entry on the parents page). Not a step: run only to undo it.
-- 1. Every retired row is linked to its grown-up again (the parent it had before), so the parents page shows the old
--    repeats again. Rows that were moved to the kept game (see trade_games_retired.moved) stay with the kept game: it is
--    the same hero on the same device.
-- 2. The parents-page lists and trade_family read trade_games directly again; parent_games() and trade_games_retired go.
update public.trade_games t set parent = d.parent from public.trade_games_retired d where t.id = d.id and t.parent is null;

create or replace function public.friend_parent_list() returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('game', t.id, 'hero', left(t.name, 40),
      'friends', (select coalesce(jsonb_agg(jsonb_build_object('h', public.friend_h(t.id, o.id), 'name', left(o.name, 40), 'added', f.made_at,
          'new', f.made_at > now() - interval '7 days') order by f.made_at desc), '[]'::jsonb)
        from public.friends f join public.trade_games o on o.id = case when f.a = t.id then f.b else f.a end where f.a = t.id or f.b = t.id),
      'blocked', (select coalesce(jsonb_agg(jsonb_build_object('h', public.friend_h(t.id, o.id), 'name', left(o.name, 40), 'at', k.made_at) order by k.made_at desc), '[]'::jsonb)
        from public.friend_blocks k join public.trade_games o on o.id = k.blocked where k.game = t.id)) order by t.created_at), '[]'::jsonb)
    from public.trade_games t where t.parent = auth.uid());
end $$;

create or replace function public.world_parent_list() returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('game', t.id, 'hero', left(t.name, 40), 'world', public.world_label(s), 'choice', s.choice,
      'count', public.world_count(s.world), 'limit', public.world_limit(s), 'unlisted', s.unlisted_by,
      'sent_by', (select count(*) from public.world_sent_home h where h.by_game = t.id and h.made_at > now() - interval '30 days'),
      'sent_of', (select count(*) from public.world_sent_home h where h.game = t.id and h.made_at > now() - interval '30 days'))), '[]'::jsonb)
    from public.trade_games t left join public.world_share s on s.owner_game = t.id and not s.dreneric
    where t.parent = auth.uid());
end $$;

create or replace function public.hero_tags_for_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'own', t.own_name) order by t.created_at), '[]'::jsonb)
    from public.trade_games t where t.parent = auth.uid() $$;

create or replace function public.play_days_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'days',
      coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'mins', round(d.secs / 60.0), 'added', d.added, 'ups', d.ups) order by d.day desc)
        from public.play_days d where d.game = t.id and d.day > (now() at time zone 'UTC')::date - 90), '[]'::jsonb)) order by t.created_at), '[]'::jsonb)
    from public.trade_games t where t.parent = auth.uid() $$;

create or replace function public.wm_packs_for_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
    'extra', coalesce((select sum(n) from public.waymark_packs p where p.game = t.id and p.taken_back_at is null), 0)) order by t.created_at), '[]'::jsonb)
  from public.trade_games t where t.parent = auth.uid() and not t.frozen $$;

create or replace function public.castle_chat_kids_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sparks', coalesce((select bank from public.talk_balances where user_id = auth.uid()), 0),
    'per', greatest(1, public.world_set('spark_chat', 1)::int),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'allow', public.chat_allow(t.id),
      'plan_used', case when k.day = (now() at time zone 'America/Toronto')::date then k.plan_used else 0 end,
      'spark_used', case when k.day = (now() at time zone 'America/Toronto')::date then k.spark_used else 0 end) order by t.created_at)
      from public.trade_games t left join public.castle_chat_kids k on k.game = t.id where t.parent = auth.uid()), '[]'::jsonb))
  where auth.uid() is not null $$;

create or replace function public.trade_family(p_game uuid, p_secret text) returns table(id uuid, name text, world text)
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query select t.id, t.name, t.world from public.trade_games t where t.id <> g.id
    and ((g.parent is not null and t.parent = g.parent) or (auth.uid() is not null and t.parent = auth.uid()) or (g.device_hash <> '' and t.device_hash = g.device_hash))
    order by t.seen_at desc limit 30;
end $$;

drop function if exists public.parent_games();
drop table if exists public.trade_games_retired;
