-- 0078: one hero, one entry on the parents page (Nick's bug report of 12 Dec 2026: "Your child's friends" showed the
-- same hero about 48 times; builder note of 12 Dec 2026 in the PM folder, approved by Nicola on 12 Dec 2026).
-- Written 12 Dec 2026. Undo: 0078_trade_games_retired_rollback.sql.
-- Why: before 0.6.236 a saved game lost its server identity on every start (`var tradeGame = null`), so every start
-- registered the same hero again (trade_register). Those leftover rows have been linked to the grown-up ever since, and
-- every parents-page list that reads "trade_games where parent = auth.uid()" showed one entry per row. None has been made
-- since the 10 Dec fix: only old rows remain.
-- What it does, in plain words:
-- 1. A small table trade_games_retired (id, kept_id, parent before, what was moved, at), nobody but the server can read it.
-- 2. One-time clean-up: for each group of trade_games rows with the same device_hash and name, the row seen most recently
--    is kept. Every row that points at another row of the group (chest lines, trades, friends, blocks, worlds, seats,
--    waymarks, play days and the rest: every foreign key to trade_games, plus trade_alerts and trade_rate) is moved to the
--    kept row, one row at a time; a move that would clash with a row the kept game already has is skipped (that row stays
--    with the retired one, nothing is deleted). The other rows are unlinked from the grown-up (parent = null) and listed in
--    trade_games_retired. No row is deleted.
-- 3. Guard: parent_games() gives a signed-in grown-up one row per device and hero name (the most recently seen), and the
--    parents-page lists read it: friend_parent_list, world_parent_list, hero_tags_for_parent, play_days_parent,
--    wm_packs_for_parent, castle_chat_kids_parent. trade_family (the game's own list of the family's heroes) leaves
--    retired rows out. Nothing new is collected; no column is added to trade_games.

create table if not exists public.trade_games_retired (
  id uuid primary key,
  kept_id uuid not null,
  parent uuid,
  moved jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
alter table public.trade_games_retired enable row level security;
revoke all on public.trade_games_retired from anon, authenticated;

do $$
declare r record; f record; row_ tid; n int; skip int; m jsonb;
begin
  for r in
    with x as (select t.id, t.parent, first_value(t.id) over w as kept, row_number() over w as rn
      from public.trade_games t where t.device_hash <> ''
      window w as (partition by t.device_hash, t.name order by t.seen_at desc nulls last, t.created_at desc, t.id))
    select x.id, x.parent, x.kept from x where x.rn > 1 and not exists (select 1 from public.trade_games_retired d where d.id = x.id)
  loop
    m := '{}'::jsonb;
    for f in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
        from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f' and c.confrelid = 'public.trade_games'::regclass and array_length(c.conkey, 1) = 1
          and c.conrelid <> 'public.trade_games_retired'::regclass
      union
      select v.tbl, v.col from (values ('trade_alerts', 'game'), ('trade_rate', 'game')) v(tbl, col)
        where to_regclass('public.' || v.tbl) is not null
    loop
      n := 0; skip := 0;
      for row_ in execute format('select ctid from %s where %I = $1', f.tbl, f.col) using r.id loop
        begin
          execute format('update %s set %I = $1 where ctid = $2', f.tbl, f.col) using r.kept, row_;
          n := n + 1;
        exception when unique_violation or check_violation then skip := skip + 1;
        end;
      end loop;
      if n > 0 then m := m || jsonb_build_object(f.tbl || '.' || f.col, n); end if;
      if skip > 0 then m := m || jsonb_build_object(f.tbl || '.' || f.col || ' kept here', skip); end if;
    end loop;
    insert into public.trade_games_retired (id, kept_id, parent, moved) values (r.id, r.kept, r.parent, m);
    update public.trade_games set parent = null where id = r.id;
  end loop;
end $$;

-- One row per device and hero name for the signed-in grown-up. Only the server's own functions may call it.
create or replace function public.parent_games() returns setof public.trade_games
  language sql stable security definer set search_path = public as $$
  select distinct on (case when t.device_hash <> '' then t.device_hash else t.id::text end, t.name) t.*
    from public.trade_games t
    where auth.uid() is not null and t.parent = auth.uid()
    order by case when t.device_hash <> '' then t.device_hash else t.id::text end, t.name, t.seen_at desc nulls last, t.created_at desc, t.id $$;
revoke all on function public.parent_games() from public, anon, authenticated;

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
    from public.parent_games() t);
end $$;

create or replace function public.world_parent_list() returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('game', t.id, 'hero', left(t.name, 40), 'world', public.world_label(s), 'choice', s.choice,
      'count', public.world_count(s.world), 'limit', public.world_limit(s), 'unlisted', s.unlisted_by,
      'sent_by', (select count(*) from public.world_sent_home h where h.by_game = t.id and h.made_at > now() - interval '30 days'),
      'sent_of', (select count(*) from public.world_sent_home h where h.game = t.id and h.made_at > now() - interval '30 days'))), '[]'::jsonb)
    from public.parent_games() t left join public.world_share s on s.owner_game = t.id and not s.dreneric);
end $$;

create or replace function public.hero_tags_for_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'own', t.own_name) order by t.created_at), '[]'::jsonb)
    from public.parent_games() t $$;

create or replace function public.play_days_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'days',
      coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'mins', round(d.secs / 60.0), 'added', d.added, 'ups', d.ups) order by d.day desc)
        from public.play_days d where d.game = t.id and d.day > (now() at time zone 'UTC')::date - 90), '[]'::jsonb)) order by t.created_at), '[]'::jsonb)
    from public.parent_games() t $$;

create or replace function public.wm_packs_for_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
    'extra', coalesce((select sum(n) from public.waymark_packs p where p.game = t.id and p.taken_back_at is null), 0)) order by t.created_at), '[]'::jsonb)
  from public.parent_games() t where not t.frozen $$;

create or replace function public.castle_chat_kids_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sparks', coalesce((select bank from public.talk_balances where user_id = auth.uid()), 0),
    'per', greatest(1, public.world_set('spark_chat', 1)::int),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'tag', t.tag, 'allow', public.chat_allow(t.id),
      'plan_used', case when k.day = (now() at time zone 'America/Toronto')::date then k.plan_used else 0 end,
      'spark_used', case when k.day = (now() at time zone 'America/Toronto')::date then k.spark_used else 0 end) order by t.created_at)
      from public.parent_games() t left join public.castle_chat_kids k on k.game = t.id), '[]'::jsonb))
  where auth.uid() is not null $$;

create or replace function public.trade_family(p_game uuid, p_secret text) returns table(id uuid, name text, world text)
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query select t.id, t.name, t.world from public.trade_games t where t.id <> g.id
    and not exists (select 1 from public.trade_games_retired d where d.id = t.id)
    and ((g.parent is not null and t.parent = g.parent) or (auth.uid() is not null and t.parent = auth.uid()) or (g.device_hash <> '' and t.device_hash = g.device_hash))
    order by t.seen_at desc limit 30;
end $$;
