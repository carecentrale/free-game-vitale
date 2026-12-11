-- 0069: Waymarks, sharing and spot invites (SPEC-133 version 2, EPIC-17). Nick approved the epic on 10 Dec 2026 ("approved"),
-- which covers its database changes; Nick (10 Dec 2026): run migrations without asking, as long as there is a rollback
-- (0069_waymarks_rollback.sql).
-- A hero's waymarks live in the saved game. Only shared ones come here, and only what a friend needs: the world code, the
-- spot (whole blocks), the name number (0 to 11, from the game's list) and the colour number (0 to 7). Nothing typed, no
-- name, no device location.
-- 1. shared_waymarks: one row per shared waymark (game, world, the waymark's number in that saved game). Written only by
--    friend_ping (p_marks: this world's shared waymarks, sent when they change); read only through friend_ping by accepted
--    friends who hold a fresh seat in the same world while the owner does too, with both grown-ups' switches On.
--    Deleted when unshared (the next p_marks), after wm_rest_days without a refresh, and by Delete my data (friend_forget).
-- 2. spot_invites: Invite to my spot. Kept one day for the limits (invite_per_friend_secs, invite_per_day); shown to the
--    friend for invite_secs. The inviter's visit code comes from world_seats (so the friend's device finds the hero to stand
--    beside); never a place.
-- 3. waymark_packs: extra waymarks bought by a grown-up (product waymarks_5) for one game (one hero), and waymark_pack_for:
--    the game the grown-up picked just before buying. A trigger on family_grants (the purchase engine's one grant table)
--    gives the pack to that game; a refund (taken_back_at) takes it back. The game reads its count with wm_packs.
-- 4. parent_settings.share_spots ('on'/'off', On when empty): Share waymarks and travel invites with friends (a safety
--    control in the Friends group). Off: nothing is stored or shown, and no invites either way.
-- 5. friend_ping gains p_marks (default null, so games before 0.6.286 call it as before) and answers wm (sharing may be
--    used), marks (friends' shared waymarks here), spots (invites waiting) and, per friend, same (in this world too).
--    friend_forget also deletes this game's shared waymarks and invites.
-- 6. The product waymarks_5 (consumable, off), the owner's numbers, and wm_pack_live kept equal to prod_waymarks_5_on.
-- 7. parent_changes_log and signin_less_safe know share_spots (0064's lists plus share_spots).

-- ---- 1. Shared waymarks ----
create table if not exists public.shared_waymarks (
  game uuid not null references public.trade_games(id) on delete cascade,
  world text not null references public.worlds(id) on delete cascade,
  k integer not null check (k between 1 and 1000000),
  x integer not null, y integer not null check (y between 0 and 400), z integer not null,
  n smallint not null check (n between 0 and 11),
  c smallint not null check (c between 0 and 7),
  at timestamptz not null default now(),
  primary key (game, world, k)
);
create index if not exists shared_waymarks_world on public.shared_waymarks (world);

-- ---- 2. Spot invites ----
create table if not exists public.spot_invites (
  id bigint generated always as identity primary key,
  from_game uuid not null references public.trade_games(id) on delete cascade,
  to_game uuid not null references public.trade_games(id) on delete cascade,
  world text not null references public.worlds(id) on delete cascade,
  visit text not null check (visit ~ '^[a-z0-9]{6,40}$'),
  made_at timestamptz not null default now(),
  state text not null default 'wait' check (state in ('wait', 'go', 'no'))
);
create index if not exists spot_invites_to on public.spot_invites (to_game, made_at desc);
create index if not exists spot_invites_from on public.spot_invites (from_game, made_at desc);

-- ---- 3. Extra waymarks ----
create table if not exists public.waymark_pack_for (
  user_id uuid primary key references auth.users(id) on delete cascade,
  game uuid not null references public.trade_games(id) on delete cascade,
  at timestamptz not null default now()
);
create table if not exists public.waymark_packs (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  game uuid references public.trade_games(id) on delete set null,
  grant_key text not null unique check (char_length(grant_key) between 3 and 80),
  n integer not null check (n between 1 and 100),
  given_at timestamptz not null default now(),
  taken_back_at timestamptz
);
create index if not exists waymark_packs_game on public.waymark_packs (game);

alter table public.shared_waymarks enable row level security;
alter table public.spot_invites enable row level security;
alter table public.waymark_pack_for enable row level security;
alter table public.waymark_packs enable row level security;
revoke all on public.shared_waymarks, public.spot_invites, public.waymark_pack_for, public.waymark_packs from anon, authenticated;

-- ---- 4. The grown-up's switch ----
alter table public.parent_settings add column if not exists share_spots text check (share_spots in ('on', 'off'));

-- ---- 6. The owner's numbers and the product ----
insert into public.market_settings (key, value) values
  ('wm_free', 3), ('wm_guardian', 5), ('wm_family', 10), ('wm_lifetime', 10), ('wm_pack', 5), ('wm_pack_live', 0),
  ('wm_move_gems', 10), ('wm_rest_days', 30), ('wm_names', 12), ('wm_colours', 8), ('wm_gap', 5),
  ('invite_secs', 120), ('invite_per_friend_secs', 120), ('invite_per_day', 20),
  ('prod_waymarks_5_on', 0), ('prod_waymarks_5_gems', 0), ('prod_waymarks_5_talks', 0)
on conflict (key) do nothing;
insert into public.products (product_id, kind, plan_id, name, gives, sort, display_price) values
  ('waymarks_5', 'consumable', null, '5 extra waymarks', '5 more waymarks for one hero. They never run out.', 5, 'CA$1.99')
  on conflict (product_id) do nothing;
-- wm_pack_live is the owner's switch for the top-up; the purchase engine checks prod_waymarks_5_on: kept the same
create or replace function public.wm_pack_live_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.key = 'wm_pack_live' then
    insert into public.market_settings (key, value) values ('prod_waymarks_5_on', case when new.value = 1 then 1 else 0 end)
      on conflict (key) do update set value = excluded.value;
  end if;
  return new;
end $$;
drop trigger if exists market_settings_wm_pack_live on public.market_settings;
create trigger market_settings_wm_pack_live after insert or update of value on public.market_settings
  for each row when (new.key = 'wm_pack_live') execute function public.wm_pack_live_follow();
revoke all on function public.wm_pack_live_follow() from public, anon, authenticated;

-- ---- Helpers (not callable from outside) ----
-- Sharing may be used by a game: Friends on (friend_on: Playing together and Friends) and the grown-up's share_spots
create or replace function public.wm_on(g uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if not public.friend_on(g) then return false; end if;
  return coalesce((select p.share_spots from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g), 'on') <> 'off';
end $$;
create or replace function public.wm_fresh(g uuid, w text) returns boolean language sql stable security definer set search_path = public as $$
  select w is not null and exists (select 1 from public.world_seats s where s.world = w and s.game = g and s.seen_at > now() - interval '75 seconds') $$;
revoke all on function public.wm_on(uuid), public.wm_fresh(uuid, text) from public, anon, authenticated;

-- A pack given by the purchase engine goes to the game the grown-up picked (a pick older than a day, or none: it waits
-- for the next pick); a refund takes it back
create or replace function public.wm_pack_grant() returns trigger language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  if new.product_id <> 'waymarks_5' then return new; end if;
  if tg_op = 'INSERT' then
    select game into g from public.waymark_pack_for where user_id = new.user_id and at > now() - interval '1 day';
    insert into public.waymark_packs (user_id, game, grant_key, n, taken_back_at)
      values (new.user_id, g, new.grant_key, greatest(1, least(100, public.gate_num('wm_pack', 5)::int)), new.taken_back_at)
      on conflict (grant_key) do nothing;
    if g is not null then delete from public.waymark_pack_for where user_id = new.user_id; end if;
  elsif new.taken_back_at is distinct from old.taken_back_at then
    update public.waymark_packs set taken_back_at = new.taken_back_at where grant_key = new.grant_key;
  end if;
  return new;
end $$;
drop trigger if exists family_grants_waymarks on public.family_grants;
create trigger family_grants_waymarks after insert or update of taken_back_at on public.family_grants
  for each row execute function public.wm_pack_grant();
revoke all on function public.wm_pack_grant() from public, anon, authenticated;

-- ---- 5. The friends status call, with shared waymarks and spot invites (0054's friend_ping plus p_marks) ----
drop function if exists public.friend_ping(uuid, text, text, text, text, boolean);
create or replace function public.friend_ping(p_game uuid, p_secret text, p_code text, p_doing text, p_quest text, p_show boolean, p_marks jsonb default null) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; on_ boolean; days numeric; fr jsonb; asks jsonb; inv jsonb; here jsonb; sent jsonb; code text;
  wm boolean; marks jsonb := '[]'::jsonb; spots jsonb := '[]'::jsonb; fresh boolean; m jsonb; secs int;
begin
  g := public.trade_game(p_game, p_secret);
  on_ := public.friend_on(g.id);
  days := public.world_set('friend_expire_days', 7);
  code := case when p_code ~ '^[A-Za-z0-9]{4,8}$' then p_code else null end;
  insert into public.friend_status (game, seen_at, show, doing, quest, world)
    values (g.id, now(), coalesce(p_show, true), case when p_doing in ('own', 'world', 'dungeon', 'quest') then p_doing else 'own' end,
      case when p_quest ~ '^[a-z]{0,12}$' then p_quest else '' end, code)
    on conflict (game) do update set seen_at = excluded.seen_at, show = excluded.show, doing = excluded.doing, quest = excluded.quest, world = excluded.world;
  fresh := public.wm_fresh(g.id, code);
  if fresh then
    insert into public.world_been (world, game) values (code, g.id) on conflict (world, game) do update set at = now();
  end if;
  delete from public.world_been where game = g.id and at < now() - interval '30 days';
  wm := on_ and public.wm_on(g.id);
  -- this game's shared waymarks in this world: replaced when sent (an empty list unshares them all)
  if p_marks is not null and code is not null and jsonb_typeof(p_marks) = 'array' then
    delete from public.shared_waymarks where game = g.id and world = code;
    if wm and fresh then
      for m in select * from jsonb_array_elements(p_marks) limit 60 loop
        begin
          insert into public.shared_waymarks (game, world, k, x, y, z, n, c)
            values (g.id, code, (m ->> 'k')::int, (m ->> 'x')::int, (m ->> 'y')::int, (m ->> 'z')::int, (m ->> 'n')::smallint, (m ->> 'c')::smallint)
            on conflict (game, world, k) do update set x = excluded.x, y = excluded.y, z = excluded.z, n = excluded.n, c = excluded.c, at = now();
        exception when others then null;   -- a malformed entry is left out
        end;
      end loop;
    end if;
  elsif code is not null and fresh then
    update public.shared_waymarks set at = now() where game = g.id and world = code and at < now() - interval '1 day';
  end if;
  delete from public.shared_waymarks where game = g.id and at < now() - make_interval(days => public.world_set('wm_rest_days', 30)::int);
  if not on_ then
    return jsonb_build_object('on', false, 'rule', public.friend_show_rule(g.id), 'poll', public.world_set('friend_poll_secs', 60), 'wm', false);
  end if;
  select coalesce(jsonb_agg(v order by (v -> 'online')::boolean desc, v ->> 'name'), '[]'::jsonb) into fr from (
    select public.friend_view(g.id, o) || jsonb_build_object('h', public.friend_h(g.id, o), 'name', left(t.name, 40),
      'same', fresh and public.wm_fresh(o, code)) v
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
  -- friends' shared waymarks in this world, and invites waiting: only while sharing may be used and both are here
  if wm and fresh then
    select coalesce(jsonb_agg(jsonb_build_object('h', public.friend_h(g.id, s.game), 'name', left(t.name, 40), 'k', s.k, 'x', s.x, 'y', s.y, 'z', s.z, 'n', s.n, 'c', s.c)
      order by s.game, s.k), '[]'::jsonb) into marks
      from public.shared_waymarks s join public.trade_games t on t.id = s.game
      where s.world = code and s.game <> g.id and not t.frozen and public.friend_pair(g.id, s.game) and not public.friend_blocked(g.id, s.game)
        and public.wm_on(s.game) and public.wm_fresh(s.game, code);
    secs := public.world_set('invite_secs', 120)::int;
    select coalesce(jsonb_agg(jsonb_build_object('h', public.friend_h(g.id, i.from_game), 'name', left(t.name, 40), 'visit', i.visit,
      'at', floor(extract(epoch from i.made_at))::bigint, 'age', floor(extract(epoch from now() - i.made_at))::int) order by i.made_at), '[]'::jsonb) into spots
      from public.spot_invites i join public.trade_games t on t.id = i.from_game
      where i.to_game = g.id and i.world = code and i.state = 'wait' and i.made_at > now() - make_interval(secs => secs)
        and not t.frozen and public.friend_pair(g.id, i.from_game) and not public.friend_blocked(g.id, i.from_game)
        and public.wm_on(i.from_game) and public.wm_fresh(i.from_game, code);
  end if;
  return jsonb_build_object('on', true, 'rule', public.friend_show_rule(g.id), 'poll', public.world_set('friend_poll_secs', 60),
    'max', public.world_set('friend_max', 50), 'friends', fr, 'asks', asks, 'invites', inv, 'here', here, 'sent', sent,
    'wm', wm, 'marks', marks, 'spots', spots);
end $$;

-- Invite to my spot: an online friend in this world. Answers ok, or why not: off (sharing or Friends off, on either side),
-- gone (not both here), wait (this friend was invited less than invite_per_friend_secs ago), many (invite_per_day today)
create or replace function public.spot_invite(p_game uuid, p_secret text, p_code text, p_h text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid; v text;
begin
  g := public.trade_game(p_game, p_secret);
  o := public.friend_of(g.id, p_h);
  if o is null or not public.friend_pair(g.id, o) or public.friend_blocked(g.id, o) or not public.wm_on(g.id) or not public.wm_on(o) then
    return jsonb_build_object('ok', false, 'why', 'off'); end if;
  select visit into v from public.world_seats where world = p_code and game = g.id and seen_at > now() - interval '75 seconds';
  if v is null or not public.wm_fresh(o, p_code) then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if exists (select 1 from public.spot_invites where from_game = g.id and to_game = o
      and made_at > now() - make_interval(secs => public.world_set('invite_per_friend_secs', 120)::int)) then
    return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  if (select count(*) from public.spot_invites where from_game = g.id and made_at > now() - interval '1 day') >= public.world_set('invite_per_day', 20) then
    return jsonb_build_object('ok', false, 'why', 'many'); end if;
  delete from public.spot_invites where made_at < now() - interval '1 day';
  update public.spot_invites set state = 'no' where from_game = g.id and to_game = o and state = 'wait';
  insert into public.spot_invites (from_game, to_game, world, visit) values (g.id, o, p_code, v);
  return jsonb_build_object('ok', true);
end $$;

-- Go or Not now: the invite ends either way; the inviter is told nothing
create or replace function public.spot_invite_answer(p_game uuid, p_secret text, p_h text, p_go boolean) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid;
begin
  g := public.trade_game(p_game, p_secret);
  o := public.friend_of(g.id, p_h);
  if o is null then return jsonb_build_object('ok', false); end if;
  update public.spot_invites set state = case when p_go then 'go' else 'no' end where from_game = o and to_game = g.id and state = 'wait';
  return jsonb_build_object('ok', true);
end $$;

-- The waymarks bought for this game (not taken back)
create or replace function public.wm_packs(p_game uuid, p_secret text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return jsonb_build_object('n', coalesce((select sum(n) from public.waymark_packs where game = g.id and taken_back_at is null), 0)::int);
end $$;

-- A grown-up picks the hero (game) the next pack is for: one of their own games (parent portal), or the game being played on
-- this device (For grown-ups: the game's own secret). Packs already bought and waiting for a pick go to it too.
create or replace function public.wm_pack_pick(p_game uuid, p_secret text default null) returns text
  language plpgsql security definer set search_path = public as $$
declare t public.trade_games;
begin
  if auth.uid() is null then return 'signin'; end if;
  select * into t from public.trade_games where id = p_game;
  if t.id is null or t.frozen then return 'gone'; end if;
  if t.parent is distinct from auth.uid() then
    if p_secret is null then return 'not_yours'; end if;
    begin perform public.trade_game(p_game, p_secret); exception when others then return 'not_yours'; end;
  end if;
  insert into public.waymark_pack_for (user_id, game, at) values (auth.uid(), t.id, now())
    on conflict (user_id) do update set game = excluded.game, at = now();
  update public.waymark_packs set game = t.id where user_id = auth.uid() and game is null;
  return 'ok';
end $$;

-- For the parent portal: each of this grown-up's games with the extra waymarks it has
create or replace function public.wm_packs_for_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name,
    'extra', coalesce((select sum(n) from public.waymark_packs p where p.game = t.id and p.taken_back_at is null), 0)) order by t.created_at), '[]'::jsonb)
  from public.trade_games t where t.parent = auth.uid() and not t.frozen $$;

-- Delete my data (and a deleted game): 0054's friend_forget, plus this game's shared waymarks and invites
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
  delete from public.shared_waymarks where game = g.id;
  delete from public.spot_invites where from_game = g.id or to_game = g.id;
end $$;

-- ---- 7. The change history and the security emails know share_spots (0064's lists plus share_spots) ----
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose","castle_chats":"off","chat_spark_cap":10,"play_mode":"same","play_mins":null,"play_bedtime":0,"play_scope":"all","subjects":null,"mirelo_live":"off","share_spots":"on"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show', 'castle_chats', 'chat_spark_cap', 'play_mode', 'play_mins', 'play_bedtime', 'play_scope', 'subjects', 'mirelo_live', 'share_spots'] loop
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
  foreach f in array array['friend_ping(uuid,text,text,text,text,boolean,jsonb)', 'spot_invite(uuid,text,text,text)', 'spot_invite_answer(uuid,text,text,boolean)',
    'wm_packs(uuid,text)', 'friend_forget(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['wm_pack_pick(uuid,text)', 'wm_packs_for_parent()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
