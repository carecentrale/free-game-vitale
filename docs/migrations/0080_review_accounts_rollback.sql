-- Rollback of 0080 (reviewer accounts): dungeon_board_top and world_list as before, then the mark itself removed.

create or replace function public.dungeon_board_top(p_period text)
 returns table(place bigint, name text, points integer)
 language sql stable security definer set search_path = public as $$
  select row_number() over (order by b.points desc, b.game), g.tag, b.points
  from public.dungeon_board b join public.trade_games g on g.id = b.game join public.parent_settings s on s.user_id = g.parent
  where b.period = p_period and b.starts = public.dungeon_period_start(p_period) and s.leaderboard_on and g.tag is not null
  order by b.points desc, b.game limit (public.dungeon_num('lb_top', 100))::int $$;

create or replace function public.world_list(p_game uuid, p_secret text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; out jsonb;
begin
  if p_game is not null then   -- the start wizard asks before the game exists: no game, no grown-up yet
    g := public.trade_game(p_game, p_secret);
    if not public.world_switch(g.id, 'join_worlds') then return jsonb_build_object('off', true, 'worlds', '[]'::jsonb); end if;
  end if;
  select coalesce(jsonb_agg(x order by x.ord, x.cnt_has desc, x.opened desc), '[]'::jsonb) into out from (
    select (case when s.dreneric then 0 else 1 end) ord, s.num n, public.world_label(s) name,
      case when s.dreneric then '' else coalesce((select left(t.name, 40) from public.trade_games t where t.id = s.owner_game), '') end hero,
      public.world_count(s.world) cnt, public.world_limit(s) lim, (public.world_count(s.world) > 0) cnt_has, s.opened_at opened,
      s.dreneric dreneric, case when g.id is null then null else public.world_home_until(s.world, g.id) end home_until, coalesce(s.owner_game = g.id, false) mine,
      (s.paused or public.world_set('world_pause', 0) > 0) paused
    from public.world_share s
    where (s.dreneric and s.unlisted_by is null)
       or (not s.dreneric and s.choice = 'open' and s.unlisted_by is null and public.world_switch(s.owner_game, 'open_worlds')
           and (g.id is null or public.world_switch(g.id, 'join_open')))
    order by (case when s.dreneric then 0 else 1 end), (public.world_count(s.world) > 0) desc, s.opened_at desc nulls last
    limit (public.world_set('world_list_max', 20)::int + 2)) x;
  return jsonb_build_object('off', false, 'open_ok', g.id is null or public.world_switch(g.id, 'join_open'), 'worlds',
    (select coalesce(jsonb_agg(jsonb_build_object('n', e -> 'n', 'name', e -> 'name', 'hero', e -> 'hero', 'count', e -> 'cnt', 'limit', e -> 'lim',
      'dreneric', e -> 'dreneric', 'home_until', e -> 'home_until', 'mine', e -> 'mine', 'paused', e -> 'paused')), '[]'::jsonb) from jsonb_array_elements(out) e));
end $$;

drop function if exists public.review_me();
drop function if exists public.review_account_set(uuid, boolean);
drop function if exists public.is_review_account(uuid);
drop table if exists public.review_accounts;
