-- 0054: Friends (SPEC-116 version 2, EPIC-12). Nick's yes on the decision card of 9 Dec 2026 ("Yes, apply when it ships").
-- A child adds a friend only while both are in the same shared world (both hold a fresh seat in world_seats), the other child
-- accepts in their Worlds tab, and friends see each other's game-made hero name, Online or Offline, and one activity word from
-- a fixed list. No chat, no typed text, no world code and no place is ever returned to a friend.
-- Nothing about a child: rows hold games' ids (trade_games, made by the game), game words and times.
-- 1. friends: one row per pair (a < b). friend_asks: requests (wait, no, yes), deleted after friend_expire_days.
--    friend_blocks: a grown-up blocked another game for their child's game. friend_status: each game's last status call
--    (time, the child's Show me as, one activity word, a quest word, the world it is in: the code stays on the server).
--    world_been: Private worlds this game held a seat in (so Join works for worlds whose code it used), kept 30 days.
--    world_invites: an invite from a world's owner to a friend, kept 60 minutes. friend_counts: the owner's counts (30 days).
-- 2. Grown-up switches in parent_settings: friends ('on'/'off', On when empty) and friends_show ('choose', 'off', 'on';
--    Let my child choose when empty). Playing together Off also turns Friends off (SPEC-116 question 1).
-- 3. Functions for the game (p_game, p_secret): friend_ping (every friend_poll_secs: writes this game's status, answers the
--    friends, requests and invites), friend_ask, friend_answer, friend_remove, friend_invite, friend_join, friend_forget
--    (Delete my data). For grown-ups: friend_parent_list, friend_parent_set. For the owner: friend_admin_counts.
-- 4. The owner's numbers (market_settings, part "worlds"): friend_max 50, friend_expire_days 7, friend_asks_day 20,
--    friend_poll_secs 60 (30 at the lowest).
-- A friend is named to the other side only by a handle: the first 12 letters of md5 of the two games' ids, never a game id.

create table if not exists public.friends (
  a uuid not null references public.trade_games(id) on delete cascade,
  b uuid not null references public.trade_games(id) on delete cascade,
  made_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index if not exists friends_b on public.friends (b);

create table if not exists public.friend_asks (
  from_game uuid not null references public.trade_games(id) on delete cascade,
  to_game uuid not null references public.trade_games(id) on delete cascade,
  state text not null default 'wait' check (state in ('wait', 'no', 'yes')),
  made_at timestamptz not null default now(),
  primary key (from_game, to_game)
);
create index if not exists friend_asks_to on public.friend_asks (to_game, state);

create table if not exists public.friend_blocks (
  game uuid not null references public.trade_games(id) on delete cascade,
  blocked uuid not null references public.trade_games(id) on delete cascade,
  made_at timestamptz not null default now(),
  primary key (game, blocked)
);
create index if not exists friend_blocks_blocked on public.friend_blocks (blocked);

create table if not exists public.friend_status (
  game uuid primary key references public.trade_games(id) on delete cascade,
  seen_at timestamptz not null default now(),
  show boolean not null default true,
  doing text not null default 'own' check (doing in ('own', 'world', 'dungeon', 'quest')),
  quest text not null default '' check (quest ~ '^[a-z]{0,12}$'),
  world text
);

create table if not exists public.world_been (
  world text not null references public.worlds(id) on delete cascade,
  game uuid not null references public.trade_games(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (world, game)
);

create table if not exists public.world_invites (
  world text not null references public.worlds(id) on delete cascade,
  from_game uuid not null references public.trade_games(id) on delete cascade,
  to_game uuid not null references public.trade_games(id) on delete cascade,
  made_at timestamptz not null default now(),
  primary key (world, to_game)
);
create index if not exists world_invites_to on public.world_invites (to_game);

create table if not exists public.friend_counts (
  day date not null,
  kind text not null check (kind in ('request', 'accept', 'decline', 'remove', 'block', 'invite')),
  n integer not null default 0,
  primary key (day, kind)
);

alter table public.friends enable row level security;
alter table public.friend_asks enable row level security;
alter table public.friend_blocks enable row level security;
alter table public.friend_status enable row level security;
alter table public.world_been enable row level security;
alter table public.world_invites enable row level security;
alter table public.friend_counts enable row level security;
revoke all on public.friends, public.friend_asks, public.friend_blocks, public.friend_status, public.world_been, public.world_invites,
  public.friend_counts from anon, authenticated;

alter table public.parent_settings add column if not exists friends text check (friends in ('on', 'off'));
alter table public.parent_settings add column if not exists friends_show text check (friends_show in ('choose', 'off', 'on'));

insert into public.market_settings (key, value) values
  ('friend_max', 50), ('friend_expire_days', 7), ('friend_asks_day', 20), ('friend_poll_secs', 60)
on conflict (key) do nothing;

-- ---- Helpers (not callable from outside) ----
create or replace function public.friend_h(me uuid, other uuid) returns text language sql immutable as $$
  select left(md5(me::text || ':' || other::text), 12) $$;
-- The other game of a friendship, a request or a block, found by its handle
create or replace function public.friend_of(me uuid, h text) returns uuid language sql stable security definer set search_path = public as $$
  select o from (
    select case when a = me then b else a end o from public.friends where a = me or b = me
    union select from_game from public.friend_asks where to_game = me
    union select to_game from public.friend_asks where from_game = me
    union select blocked from public.friend_blocks where game = me) x
  where public.friend_h(me, o) = h limit 1 $$;
create or replace function public.friend_pair(x uuid, y uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friends where a = least(x, y) and b = greatest(x, y)) $$;
create or replace function public.friend_blocked(x uuid, y uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friend_blocks where (game = x and blocked = y) or (game = y and blocked = x)) $$;
create or replace function public.friend_n(g uuid) returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.friends where a = g or b = g $$;
-- Friends on for a game: Playing together and the Friends switch (On when no grown-up chose)
create or replace function public.friend_on(g uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
declare s jsonb;
begin
  select to_jsonb(p) into s from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g;
  if s is null then return true; end if;
  return coalesce(s ->> 'together', 'on') <> 'off' and coalesce(s ->> 'friends', 'on') <> 'off';
end $$;
-- The grown-up's Show as: choose (the child's choice), off (always offline), on (always online)
create or replace function public.friend_show_rule(g uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select p.friends_show from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g), 'choose') $$;
create or replace function public.friend_count_add(k text) returns void language sql security definer set search_path = public as $$
  insert into public.friend_counts (day, kind, n) values (current_date, k, 1) on conflict (day, kind) do update set n = friend_counts.n + 1 $$;
-- What a friend sees of a game: online, the activity word, the shared world's name (only for a Private, Open or Dreneric
-- world) and whether `me` may join that world
create or replace function public.friend_view(me uuid, o uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.friend_status; r public.world_share; on_ boolean; rule text; doing text; wname text := ''; can boolean := false; secs numeric;
begin
  secs := public.world_set('friend_poll_secs', 60);
  select * into s from public.friend_status where game = o;
  rule := public.friend_show_rule(o);
  on_ := s.game is not null and s.seen_at > now() - make_interval(secs => greatest(60, 2 * secs)) and public.friend_on(o)
    and (rule = 'on' or (rule = 'choose' and s.show));
  if not on_ then return jsonb_build_object('online', false); end if;
  doing := s.doing;
  if doing = 'world' then
    select * into r from public.world_share where world = s.world;
    if r.world is null or (not r.dreneric and r.choice = 'just_me') then doing := 'own';
    else
      wname := public.world_label(r);
      can := s.world is distinct from (select world from public.friend_status where game = me)
        and public.world_switch(me, 'join_worlds')
        and (r.dreneric or (r.choice = 'open' and r.unlisted_by is null and public.world_switch(me, 'join_open'))
          or (r.choice in ('private', 'open') and (exists (select 1 from public.world_invites i where i.world = r.world and i.to_game = me and i.made_at > now() - interval '60 minutes')
            or exists (select 1 from public.world_been b where b.world = r.world and b.game = me))));
    end if;
  end if;
  return jsonb_build_object('online', true, 'doing', doing, 'quest', case when doing = 'quest' then s.quest else '' end, 'where', wname, 'join', can);
end $$;

-- ---- For the game ----
-- Every friend_poll_secs while playing (and when the Worlds tab opens): this game's status, then its friends (online first),
-- the requests waiting for it, its invites, and which players in its world are friends already or asked (by visit code)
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

-- Add friend on another player in the same world. Answers ok (asked, or friends at once when the other already asked),
-- or why not: full (this child's list), off (the other can't add friends right now: no reason given), many (today's asks),
-- already, gone (not both in this world)
create or replace function public.friend_ask(p_game uuid, p_secret text, p_code text, p_visit text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid; lim int; days numeric;
begin
  g := public.trade_game(p_game, p_secret);
  if not public.friend_on(g.id) then return jsonb_build_object('ok', false, 'why', 'self_off'); end if;
  if not exists (select 1 from public.world_seats where world = p_code and game = g.id and seen_at > now() - interval '75 seconds') then
    return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  select game into o from public.world_seats where world = p_code and visit = p_visit and seen_at > now() - interval '75 seconds';
  if o is null or o = g.id then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if public.friend_pair(g.id, o) then return jsonb_build_object('ok', false, 'why', 'already'); end if;
  lim := public.world_set('friend_max', 50)::int;
  if public.friend_n(g.id) >= lim then return jsonb_build_object('ok', false, 'why', 'full'); end if;
  if not public.friend_on(o) or public.friend_blocked(g.id, o) or public.friend_n(o) >= lim then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  days := public.world_set('friend_expire_days', 7);
  delete from public.friend_asks where made_at < now() - make_interval(days => days::int);
  if exists (select 1 from public.friend_asks where from_game = o and to_game = g.id and state = 'wait') then
    insert into public.friends (a, b) values (least(g.id, o), greatest(g.id, o)) on conflict do nothing;
    update public.friend_asks set state = 'yes' where from_game = o and to_game = g.id;
    perform public.friend_count_add('accept');
    return jsonb_build_object('ok', true, 'friends', true);
  end if;
  if (select count(*) from public.friend_asks where from_game = g.id and made_at > now() - interval '1 day') >= public.world_set('friend_asks_day', 20) then
    return jsonb_build_object('ok', false, 'why', 'many'); end if;
  insert into public.friend_asks (from_game, to_game, state, made_at) values (g.id, o, 'wait', now())
    on conflict (from_game, to_game) do update set state = case when friend_asks.state = 'no' then 'no' else 'wait' end, made_at = case when friend_asks.state = 'no' then friend_asks.made_at else now() end;
  perform public.friend_count_add('request');
  return jsonb_build_object('ok', true, 'friends', false);
end $$;

-- Accept or No thanks. No thanks tells the sender nothing; the request just ends.
create or replace function public.friend_answer(p_game uuid, p_secret text, p_h text, p_yes boolean) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid; lim int;
begin
  g := public.trade_game(p_game, p_secret);
  o := public.friend_of(g.id, p_h);
  if o is null or not exists (select 1 from public.friend_asks where from_game = o and to_game = g.id and state = 'wait') then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if not p_yes then
    update public.friend_asks set state = 'no' where from_game = o and to_game = g.id;
    perform public.friend_count_add('decline');
    return jsonb_build_object('ok', true);
  end if;
  lim := public.world_set('friend_max', 50)::int;
  if public.friend_n(g.id) >= lim then return jsonb_build_object('ok', false, 'why', 'full'); end if;
  if public.friend_n(o) >= lim or public.friend_blocked(g.id, o) or not public.friend_on(g.id) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  insert into public.friends (a, b) values (least(g.id, o), greatest(g.id, o)) on conflict do nothing;
  update public.friend_asks set state = 'yes' where from_game = o and to_game = g.id;
  perform public.friend_count_add('accept');
  return jsonb_build_object('ok', true);
end $$;

-- The child removes a friend: it goes from both lists; the other child is not told
create or replace function public.friend_remove(p_game uuid, p_secret text, p_h text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid;
begin
  g := public.trade_game(p_game, p_secret);
  o := public.friend_of(g.id, p_h);
  if o is null then return jsonb_build_object('ok', false); end if;
  delete from public.friends where a = least(g.id, o) and b = greatest(g.id, o);
  delete from public.friend_asks where (from_game = g.id and to_game = o) or (from_game = o and to_game = g.id);
  delete from public.world_invites where (from_game = g.id and to_game = o) or (from_game = o and to_game = g.id);
  perform public.friend_count_add('remove');
  return jsonb_build_object('ok', true);
end $$;

-- Invite an online friend to this child's own shared world (Private or Open). Kept 60 minutes.
create or replace function public.friend_invite(p_game uuid, p_secret text, p_code text, p_h text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  o := public.friend_of(g.id, p_h);
  if o is null or not public.friend_pair(g.id, o) or not public.friend_on(g.id) or not public.friend_on(o) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  select * into r from public.world_share where world = p_code;
  if r.world is null or r.dreneric or r.owner_game is distinct from g.id or r.choice = 'just_me' or not public.world_switch(g.id, 'share_world') then
    return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  delete from public.world_invites where made_at < now() - interval '60 minutes';
  insert into public.world_invites (world, from_game, to_game) values (p_code, g.id, o)
    on conflict (world, to_game) do update set made_at = now(), from_game = excluded.from_game;
  perform public.friend_count_add('invite');
  return jsonb_build_object('ok', true);
end $$;

-- Join a friend: their world, if this child may join it (friend_view's rule); the seat checks as always, then the code
create or replace function public.friend_join(p_game uuid, p_secret text, p_h text, p_visit text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; o uuid; v jsonb; w text; a jsonb; d boolean;
begin
  g := public.trade_game(p_game, p_secret);
  o := public.friend_of(g.id, p_h);
  if o is null or not public.friend_pair(g.id, o) or not public.friend_on(g.id) then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  v := public.friend_view(g.id, o);
  if not coalesce((v ->> 'join')::boolean, false) then
    -- an invite works even while the friend shows offline
    select i.world into w from public.world_invites i where i.from_game = o and i.to_game = g.id and i.made_at > now() - interval '60 minutes';
    if w is null then return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  else
    select world into w from public.friend_status where game = o;
  end if;
  a := public.world_seat(p_game, p_secret, w, p_visit);
  if (a ->> 'ok')::boolean then
    select dreneric into d from public.world_share where world = w;
    a := a || jsonb_build_object('code', w, 'dreneric', coalesce(d, false));
    delete from public.world_invites where world = w and to_game = g.id;
  end if;
  return a;
end $$;

-- Delete my data (and a deleted game): this game leaves every friends list, request, block and invite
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

-- ---- For grown-ups (signed in) ----
-- Each of their games: its friends (game-made name, date added, new this week) and the players they blocked
create or replace function public.friend_parent_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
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

-- Remove, Block or Unblock for one of their games
create or replace function public.friend_parent_set(p_game uuid, p_h text, p_action text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  if p_action not in ('remove', 'block', 'unblock') then raise exception 'bad_action'; end if;
  if not exists (select 1 from public.trade_games where id = p_game and parent = auth.uid()) then raise exception 'not_yours'; end if;
  o := public.friend_of(p_game, p_h);
  if o is null then return jsonb_build_object('ok', false); end if;
  if p_action = 'unblock' then delete from public.friend_blocks where game = p_game and blocked = o; return jsonb_build_object('ok', true); end if;
  delete from public.friends where a = least(p_game, o) and b = greatest(p_game, o);
  delete from public.friend_asks where (from_game = p_game and to_game = o) or (from_game = o and to_game = p_game);
  delete from public.world_invites where (from_game = p_game and to_game = o) or (from_game = o and to_game = p_game);
  if p_action = 'block' then
    insert into public.friend_blocks (game, blocked) values (p_game, o) on conflict do nothing;
    perform public.friend_count_add('block');
  else perform public.friend_count_add('remove'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---- For the owner (trade_is_owner): counts for 30 days, and friends lists in use ----
create or replace function public.friend_admin_counts() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  return jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, sum(n)::int n from public.friend_counts where day > current_date - 30 group by kind) x),
    'pairs', (select count(*) from public.friends),
    'online', (select count(*) from public.friend_status where seen_at > now() - make_interval(secs => greatest(60, 2 * public.world_set('friend_poll_secs', 60)))));
end $$;

-- Grown-up switches are logged like the other controls (0053's list plus friends and friends_show)
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on","friends":"on","friends_show":"choose"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds',
    'friends', 'friends_show'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

-- Friends and Show as are safety controls (SPEC-068): turning Friends On again, or Show as away from Always offline, asks for
-- the second step and sends the security email
create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'friends') then coalesce(o, 'on') = 'off' and n = 'on'
    when k = 'friends_show' then coalesce(o, 'choose') = 'off' and n in ('choose', 'on')
    when k = 'dragons' then array_position(array['off', 'high', 'on'], n) > array_position(array['off', 'high', 'on'], coalesce(o, 'on'))
    when k = 'dungeon_max' then array_position(array['gentle', 'bold', 'daring'], n) > array_position(array['gentle', 'bold', 'daring'], coalesce(o, 'bold'))
    when k in ('trading_on', 'own_names', 'power_ups', 'sky_on', 'sky_gems', 'dungeons_on', 'leaderboard_on') then coalesce(o, 'false') = 'false' and n = 'true'
    when k in ('big_trade_on', 'ask_all') then coalesce(o, 'true') = 'true' and n = 'false'
    else false end $$;
revoke all on function public.signin_less_safe(text, text, text) from public, anon;

do $$
declare f text;
begin
  foreach f in array array['friend_h(uuid,uuid)', 'friend_of(uuid,text)', 'friend_pair(uuid,uuid)', 'friend_blocked(uuid,uuid)', 'friend_n(uuid)',
    'friend_on(uuid)', 'friend_show_rule(uuid)', 'friend_count_add(text)', 'friend_view(uuid,uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['friend_ping(uuid,text,text,text,text,boolean)', 'friend_ask(uuid,text,text,text)', 'friend_answer(uuid,text,text,boolean)',
    'friend_remove(uuid,text,text)', 'friend_invite(uuid,text,text,text)', 'friend_join(uuid,text,text,text)', 'friend_forget(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['friend_parent_list()', 'friend_parent_set(uuid,text,text)', 'friend_admin_counts()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
