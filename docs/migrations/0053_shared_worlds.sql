-- 0053: Worlds tab, My World tab, Open worlds and the Dreneric worlds (SPEC-113 version 3, EPIC-12). Waits for Nick's privacy
-- review before it is applied (the hand-off "Before the live database is changed").
-- Nick, 9 Dec 2026: stay on the free plan, 10 players per world, 4 Dreneric shared worlds of 32 players, no game-wide limit
-- (world_all_max 0; the owner can set one).
-- Nothing about a child: rows hold a game's id (trade_games, made by the game), a visit code (as in the records today), the
-- world code, a number, game words and times. Never a typed name. The list function never returns a world code.
--
-- 1. world_share: one row per shared world: its number (WorldGame-NNN, from world_num_seq: never used twice, even after a
--    world is deleted), the owner's game, the sharing choice (just_me, private, open), whether it is the Dreneric world, who
--    took it off the list, the owner's pause. A world with no row (made before this version) counts as Private (SPEC-113
--    question 2); its owner is the game that made it (the oldest game whose world is that code), claimed on first use.
-- 2. world_seats: who is in a world now (game, visit code, last call). The game calls world_seat every 30 seconds while in a
--    shared world; the counts, the player limits and the game-wide limit come from here, never from the live channel.
--    A seat is fresh for 75 seconds; seats are deleted after 10 minutes.
-- 3. world_sent_home: Send home (5 minutes or 24 hours), checked on the server for every device of that game. Kept 30 days
--    for the grown-up's "Sent home lately" counts, then deleted.
-- 4. Grown-up switches in parent_settings (all On when empty): join_worlds, join_open, share_world, open_worlds. Logged in
--    parent_changes like the other controls.
-- 5. Functions for the game (p_game, p_secret as in trading): world_info, world_share_set, world_seat, world_leave,
--    world_list, world_list_join, world_send_home. For grown-ups: world_parent_list, world_parent_set. For the owner:
--    world_admin_list, world_admin_set, world_dreneric_make.
-- 6. The owner's numbers (market_settings, part "worlds"): world_lim_free 4, world_lim_guardian 8, world_lim_family 10
--    (32 in the spec; Nick: at most 10 per world for now), world_lim_dreneric 32 (Nick: 4 Dreneric worlds, 32 each), world_all_max 0 (game-wide; 0 = no limit, Nick 9 Dec 2026), world_msgs_sec 90 (the live messages a second
--    the game aims for; devices throttle to it), world_move_ms 500 and world_ws_ms 330 (fastest), world_slow_ms 60000 (slowest: high enough that the game stays within the budget), world_home_short
--    5 and world_home_long 1440 (minutes), world_prompt_min 15, world_list_max 20, world_pause 0, world_list_secs 30, world_msgs_month_k 1900 (thousands, as market_settings values stop at 1,000,000: the month's guard: Nick, "maximize free").

create sequence if not exists public.world_num_seq start 100 minvalue 100 no cycle;

create table if not exists public.world_share (
  world text primary key references public.worlds(id) on delete cascade,
  num integer not null unique,
  owner_game uuid references public.trade_games(id) on delete cascade,
  choice text not null default 'private' check (choice in ('just_me', 'private', 'open')),
  dreneric boolean not null default false,
  dreneric_name text check (dreneric_name is null or (char_length(dreneric_name) <= 40 and dreneric_name !~ '[<>{}]')),
  unlisted_by text check (unlisted_by in ('grownup', 'owner')),
  paused boolean not null default false,
  opened_at timestamptz,
  changed_at timestamptz not null default now()
);
create index if not exists world_share_open on public.world_share (choice) where choice = 'open';
create index if not exists world_share_owner on public.world_share (owner_game);

create table if not exists public.world_seats (
  world text not null references public.worlds(id) on delete cascade,
  game uuid not null references public.trade_games(id) on delete cascade,
  visit text not null check (visit ~ '^[a-z0-9]{6,40}$'),
  seen_at timestamptz not null default now(),
  primary key (world, game)
);
create index if not exists world_seats_seen on public.world_seats (seen_at);

create table if not exists public.world_sent_home (
  id bigint generated always as identity primary key,
  world text not null,
  game uuid not null references public.trade_games(id) on delete cascade,
  by_game uuid references public.trade_games(id) on delete set null,
  by_owner boolean not null default false,
  minutes integer not null check (minutes between 1 and 10080),
  until_at timestamptz not null,
  made_at timestamptz not null default now()
);
create index if not exists world_sent_home_game on public.world_sent_home (game, world);

alter table public.world_share enable row level security;
alter table public.world_seats enable row level security;
alter table public.world_sent_home enable row level security;
revoke all on public.world_share, public.world_seats, public.world_sent_home from anon, authenticated;
revoke all on sequence public.world_num_seq from anon, authenticated;

alter table public.parent_settings add column if not exists join_worlds text check (join_worlds in ('on', 'off'));
alter table public.parent_settings add column if not exists join_open text check (join_open in ('on', 'off'));
alter table public.parent_settings add column if not exists share_world text check (share_world in ('on', 'off'));
alter table public.parent_settings add column if not exists open_worlds text check (open_worlds in ('on', 'off'));

insert into public.market_settings (key, value) values
  ('world_lim_free', 4), ('world_lim_guardian', 8), ('world_lim_family', 10), ('world_lim_dreneric', 32), ('world_all_max', 0),
  ('world_home_short', 5), ('world_home_long', 1440), ('world_prompt_min', 15), ('world_list_max', 20), ('world_pause', 0),
  ('world_list_secs', 30), ('world_move_ms', 500), ('world_ws_ms', 330), ('world_msgs_sec', 90), ('world_slow_ms', 60000),
  ('world_msgs_month_k', 1900)
on conflict (key) do nothing;

-- ---- Helpers (not callable from outside) ----
create or replace function public.world_set(k text, d numeric) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.market_settings where key = k), d) $$;

-- A grown-up's switch for a game: true unless the game's grown-up turned it (or Playing together) off
create or replace function public.world_switch(g uuid, k text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare s jsonb;
begin
  select to_jsonb(p) into s from public.parent_settings p join public.trade_games t on t.parent = p.user_id where t.id = g;
  if s is null then return true; end if;
  if coalesce(s ->> 'together', 'on') = 'off' then return false; end if;
  return coalesce(s ->> k, 'on') <> 'off';
end $$;

-- The share row of a world, made on first use: a world from before this version is Private, owned by the game that made it
create or replace function public.world_row(p_code text) returns public.world_share language plpgsql security definer set search_path = public as $$
declare r public.world_share; o uuid;
begin
  select * into r from public.world_share where world = p_code;
  if found then return r; end if;
  if not exists (select 1 from public.worlds where id = p_code) then return null; end if;
  select id into o from public.trade_games where world = p_code order by created_at limit 1;
  insert into public.world_share (world, num, owner_game, choice) values (p_code, nextval('public.world_num_seq'), o, 'private')
    on conflict (world) do nothing;
  select * into r from public.world_share where world = p_code;
  return r;
end $$;

create or replace function public.world_label(r public.world_share) returns text language sql stable as $$
  select case when r.dreneric then coalesce(r.dreneric_name, 'Dreneric shared world') else 'WorldGame-' || r.num end $$;

-- Players a world may hold at once, owner included: the Dreneric world, else the plan of the owner's grown-up
create or replace function public.world_limit(r public.world_share) returns integer language plpgsql stable security definer set search_path = public as $$
declare u uuid; s jsonb;
begin
  if r.dreneric then return public.world_set('world_lim_dreneric', 32)::int; end if;
  select parent into u from public.trade_games where id = r.owner_game;
  s := public.supporter_now(u);
  if s is not null and (s ->> 'kind' = 'lifetime' or s ->> 'product' = 'family_monthly') then return public.world_set('world_lim_family', 10)::int; end if;
  if s is not null and s ->> 'kind' in ('monthly', 'free') then return public.world_set('world_lim_guardian', 8)::int; end if;
  return public.world_set('world_lim_free', 4)::int;
end $$;

create or replace function public.world_count(p_code text) returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.world_seats where world = p_code and seen_at > now() - interval '75 seconds' $$;

-- Players in shared worlds with company (2 or more fresh seats) across the game: the game-wide safety limit counts these
create or replace function public.world_all_count() returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(c), 0)::int from (select count(*) c from public.world_seats where seen_at > now() - interval '75 seconds' group by world having count(*) >= 2) x $$;

create or replace function public.world_home_until(p_code text, g uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select max(until_at) from public.world_sent_home where world = p_code and game = g and until_at > now() $$;

-- ---- For the game ----
-- My World: the world's name, choice, players out of the limit, whether this game owns it, and the grown-up's switches
create or replace function public.world_info(p_game uuid, p_secret text, p_code text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  r := public.world_row(p_code);
  if r.world is null then return null; end if;
  if r.owner_game is null and not r.dreneric then update public.world_share set owner_game = g.id where world = p_code and owner_game is null; r.owner_game := g.id; end if;
  return jsonb_build_object('name', public.world_label(r), 'choice', r.choice, 'owner', r.owner_game = g.id, 'dreneric', r.dreneric,
    'count', public.world_count(p_code), 'limit', public.world_limit(r), 'unlisted', r.unlisted_by,
    'can_share', public.world_switch(g.id, 'share_world'), 'can_open', public.world_switch(g.id, 'open_worlds'),
    'can_join', public.world_switch(g.id, 'join_worlds'), 'can_join_open', public.world_switch(g.id, 'join_open'),
    'home_short', public.world_set('world_home_short', 5), 'home_long', public.world_set('world_home_long', 1440),
    'prompt_min', public.world_set('world_prompt_min', 15), 'list_secs', public.world_set('world_list_secs', 30));
end $$;

-- The owner chooses Just me, Private or Open world. Just me sends every visitor home (their next seat call).
create or replace function public.world_share_set(p_game uuid, p_secret text, p_code text, p_choice text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  if p_choice not in ('just_me', 'private', 'open') then raise exception 'bad_choice'; end if;
  r := public.world_row(p_code);
  if r.world is null or r.dreneric then raise exception 'not_owner'; end if;
  if r.owner_game is null then update public.world_share set owner_game = g.id where world = p_code; r.owner_game := g.id; end if;
  if r.owner_game <> g.id then raise exception 'not_owner'; end if;
  if p_choice <> 'just_me' and not public.world_switch(g.id, 'share_world') then return jsonb_build_object('ok', false, 'why', 'share_off'); end if;
  if p_choice = 'open' and not public.world_switch(g.id, 'open_worlds') then return jsonb_build_object('ok', false, 'why', 'open_off'); end if;
  update public.world_share set choice = p_choice, unlisted_by = null, changed_at = now(),
    opened_at = case when p_choice = 'open' and choice <> 'open' then now() else opened_at end where world = p_code;
  if p_choice = 'just_me' then delete from public.world_seats where world = p_code and game <> g.id; end if;
  return jsonb_build_object('ok', true, 'name', public.world_label(r), 'choice', p_choice);
end $$;

-- The month's guard (Nick, 9 Dec 2026: "maximize free"): an estimate of the live messages used this month (counts only),
-- added up while heroes play together, and the messages a second the game may use so the month lasts. A world of n players
-- sends about 2.5 x n x (n + 1) messages a second at full speed (each one counts once sent and once per receiver).
create table if not exists public.world_msg_month (
  month text primary key,                                  -- 'YYYY-MM' (UTC)
  est bigint not null default 0,                           -- estimated messages so far
  bud numeric not null default 90,                         -- the last budget given
  at timestamptz not null default now()
);
alter table public.world_msg_month enable row level security;
revoke all on public.world_msg_month from anon, authenticated;

create or replace function public.world_msg_budget() returns numeric language plpgsql security definer set search_path = public as $$
declare m text := to_char(now() at time zone 'UTC', 'YYYY-MM'); b numeric := public.world_set('world_msgs_sec', 90);
  cap numeric := greatest(1, 1000 * public.world_set('world_msgs_month_k', 1900)); r public.world_msg_month; rate numeric;
  t0 timestamptz; t1 timestamptz; left_t numeric; left_m numeric; out numeric;
begin
  insert into public.world_msg_month (month, bud) values (m, b) on conflict (month) do nothing;
  select * into r from public.world_msg_month where month = m;
  if r.at > now() - interval '15 seconds' then return r.bud; end if;
  select coalesce(sum(2.5 * c * (c + 1)), 0) into rate from (select count(*) c from public.world_seats
    where seen_at > now() - interval '75 seconds' group by world having count(*) >= 2) x;
  rate := least(rate, r.bud);
  t0 := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'; t1 := t0 + interval '1 month';
  left_t := greatest(0.001, extract(epoch from t1 - now()) / extract(epoch from t1 - t0));
  left_m := greatest(0, 1 - (r.est + rate * least(60, extract(epoch from now() - r.at))) / cap);
  out := greatest(1, round(b * least(1, left_m / left_t)));
  update public.world_msg_month set est = est + round(rate * least(60, extract(epoch from now() - at))), bud = out, at = now()
    where month = m and at <= now() - interval '15 seconds';
  return out;
end $$;

-- Every 30 seconds while in a shared world (and once before joining): takes or keeps a seat. Answers ok, or why not in the
-- world's words: home (sent home, with until), full, busy (game-wide limit), paused, closed (Just me), off (a grown-up's switch)
create or replace function public.world_seat(p_game uuid, p_secret text, p_code text, p_visit text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share; mine boolean; had boolean; n int; lim int; u timestamptz;
begin
  g := public.trade_game(p_game, p_secret);
  delete from public.world_seats where seen_at < now() - interval '10 minutes';
  r := public.world_row(p_code);
  if r.world is null then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  mine := r.owner_game = g.id;
  if mine then
    insert into public.world_seats (world, game, visit) values (p_code, g.id, p_visit)
      on conflict (world, game) do update set seen_at = now(), visit = excluded.visit;
    return jsonb_build_object('ok', true, 'count', public.world_count(p_code), 'limit', public.world_limit(r), 'name', public.world_label(r), 'choice', r.choice, 'all', public.world_all_count(), 'budget', public.world_msg_budget());
  end if;
  if not public.world_switch(g.id, 'join_worlds') then delete from public.world_seats where world = p_code and game = g.id; return jsonb_build_object('ok', false, 'why', 'off'); end if;
  if r.choice = 'just_me' or (r.owner_game is not null and not r.dreneric and not public.world_switch(r.owner_game, 'share_world')) then
    delete from public.world_seats where world = p_code and game = g.id; return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  u := public.world_home_until(p_code, g.id);
  if u is not null then delete from public.world_seats where world = p_code and game = g.id; return jsonb_build_object('ok', false, 'why', 'home', 'until', u); end if;
  select exists (select 1 from public.world_seats where world = p_code and game = g.id and seen_at > now() - interval '75 seconds') into had;
  if had then
    update public.world_seats set seen_at = now(), visit = p_visit where world = p_code and game = g.id;
    return jsonb_build_object('ok', true, 'count', public.world_count(p_code), 'limit', public.world_limit(r), 'name', public.world_label(r), 'choice', r.choice, 'all', public.world_all_count(), 'budget', public.world_msg_budget());
  end if;
  if r.paused or public.world_set('world_pause', 0) > 0 then return jsonb_build_object('ok', false, 'why', 'paused'); end if;
  perform pg_advisory_xact_lock(hashtext('world_seat'));   -- two heroes for the last place: one gets it
  lim := public.world_limit(r);
  n := public.world_count(p_code);
  if n >= lim then return jsonb_build_object('ok', false, 'why', 'full', 'name', public.world_label(r)); end if;
  if public.world_set('world_all_max', 0) > 0 and public.world_all_count() + (case when n = 1 then 2 else 1 end) > public.world_set('world_all_max', 0) then return jsonb_build_object('ok', false, 'why', 'busy'); end if;
  insert into public.world_seats (world, game, visit) values (p_code, g.id, p_visit)
    on conflict (world, game) do update set seen_at = now(), visit = excluded.visit;
  return jsonb_build_object('ok', true, 'count', n + 1, 'limit', lim, 'name', public.world_label(r), 'choice', r.choice, 'new', true, 'all', public.world_all_count(), 'budget', public.world_msg_budget());
end $$;

create or replace function public.world_leave(p_game uuid, p_secret text, p_code text) returns void
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  delete from public.world_seats where world = p_code and game = g.id;
end $$;

-- The Worlds tab and the start list: the Dreneric world first, then Open worlds (with players first, then newest).
-- Only the world's name, the owner's game-made hero name, the count, the limit and this game's own gates closed time.
-- Never a world code, a typed name or anything about a child. Each row has a number (`n`) for world_list_join.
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

-- Join from the list: the seat checks first; only then the world code, so the device can load the world
create or replace function public.world_list_join(p_game uuid, p_secret text, p_num integer, p_visit text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share; a jsonb;
begin
  g := public.trade_game(p_game, p_secret);
  select * into r from public.world_share where num = p_num and (dreneric or (choice = 'open' and unlisted_by is null));
  if not found then return jsonb_build_object('ok', false, 'why', 'gone'); end if;
  if not r.dreneric and not public.world_switch(g.id, 'join_open') then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  a := public.world_seat(p_game, p_secret, r.world, p_visit);
  if (a ->> 'ok')::boolean then a := a || jsonb_build_object('code', r.world, 'dreneric', r.dreneric); end if;
  return a;
end $$;

-- The world's owner sends a visitor home for the short or the long time. The visitor is never told who.
create or replace function public.world_send_home(p_game uuid, p_secret text, p_code text, p_visit text, p_long boolean) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share; v uuid; m int;
begin
  g := public.trade_game(p_game, p_secret);
  select * into r from public.world_share where world = p_code;
  if not found or r.dreneric or r.owner_game is distinct from g.id then raise exception 'not_owner'; end if;
  select game into v from public.world_seats where world = p_code and visit = p_visit;
  if v is null or v = g.id then return jsonb_build_object('ok', false); end if;
  m := public.world_set(case when p_long then 'world_home_long' else 'world_home_short' end, case when p_long then 1440 else 5 end)::int;
  insert into public.world_sent_home (world, game, by_game, minutes, until_at) values (p_code, v, g.id, m, now() + make_interval(mins => m));
  delete from public.world_seats where world = p_code and game = v;
  delete from public.world_sent_home where made_at < now() - interval '30 days';
  return jsonb_build_object('ok', true, 'minutes', m);
end $$;

-- ---- For grown-ups (signed in) ----
-- Each of their games' world: name, choice, players inside, and Sent home lately (30 days: by and of this game)
create or replace function public.world_parent_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('game', t.id, 'hero', left(t.name, 40), 'world', public.world_label(s), 'choice', s.choice,
      'count', public.world_count(s.world), 'limit', public.world_limit(s), 'unlisted', s.unlisted_by,
      'sent_by', (select count(*) from public.world_sent_home h where h.by_game = t.id and h.made_at > now() - interval '30 days'),
      'sent_of', (select count(*) from public.world_sent_home h where h.game = t.id and h.made_at > now() - interval '30 days'))), '[]'::jsonb)
    from public.trade_games t left join public.world_share s on s.owner_game = t.id and not s.dreneric
    where t.parent = auth.uid());
end $$;

-- Take off the list (Private) or Close it now (Just me) for one of their games' worlds
create or replace function public.world_parent_set(p_game uuid, p_choice text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in'; end if;
  if p_choice not in ('private', 'just_me') then raise exception 'bad_choice'; end if;
  if not exists (select 1 from public.trade_games where id = p_game and parent = auth.uid()) then raise exception 'not_yours'; end if;
  update public.world_share set choice = case when p_choice = 'just_me' then 'just_me' when choice = 'open' then 'private' else choice end,
    unlisted_by = case when choice = 'open' then 'grownup' else unlisted_by end, changed_at = now()
    where owner_game = p_game and not dreneric;
  if p_choice = 'just_me' then delete from public.world_seats w using public.world_share s where s.world = w.world and s.owner_game = p_game and w.game <> p_game; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---- For the owner (trade_is_owner) ----
create or replace function public.world_admin_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  return jsonb_build_object(
    'worlds', (select coalesce(jsonb_agg(jsonb_build_object('code', s.world, 'name', public.world_label(s), 'dreneric', s.dreneric, 'choice', s.choice,
        'paused', s.paused, 'unlisted', s.unlisted_by, 'count', public.world_count(s.world), 'limit', public.world_limit(s),
        'players', (select coalesce(jsonb_agg(w.visit), '[]'::jsonb) from public.world_seats w where w.world = s.world and w.seen_at > now() - interval '75 seconds'))
        order by s.dreneric desc, s.opened_at desc nulls last), '[]'::jsonb)
      from public.world_share s where s.dreneric or s.choice = 'open'),
    'all_count', public.world_all_count(),
    'month', (select jsonb_build_object('est', est, 'budget', bud, 'cap', 1000 * public.world_set('world_msgs_month_k', 1900)) from public.world_msg_month
      where month = to_char(now() at time zone 'UTC', 'YYYY-MM')),
    'shared_30', (select count(*) from public.world_share where changed_at > now() - interval '30 days' and choice <> 'just_me'),
    'sent_30', (select count(*) from public.world_sent_home where made_at > now() - interval '30 days'));
end $$;

-- p_action: unlist, pause, resume, home_short, home_long (p_visit: the visitor's visit code)
create or replace function public.world_admin_set(p_code text, p_action text, p_visit text default null) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare v uuid; m int;
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  if p_action = 'unlist' then update public.world_share set choice = case when dreneric then choice else 'private' end, unlisted_by = 'owner', changed_at = now() where world = p_code;
  elsif p_action = 'relist' then update public.world_share set unlisted_by = null, changed_at = now() where world = p_code and dreneric;
  elsif p_action = 'pause' then update public.world_share set paused = true where world = p_code;
  elsif p_action = 'resume' then update public.world_share set paused = false where world = p_code;
  elsif p_action in ('home_short', 'home_long') then
    select game into v from public.world_seats where world = p_code and visit = p_visit;
    if v is null then return jsonb_build_object('ok', false); end if;
    m := public.world_set(case when p_action = 'home_long' then 'world_home_long' else 'world_home_short' end, case when p_action = 'home_long' then 1440 else 5 end)::int;
    insert into public.world_sent_home (world, game, by_owner, minutes, until_at) values (p_code, v, true, m, now() + make_interval(mins => m));
    delete from public.world_seats where world = p_code and game = v;
  else raise exception 'bad_action'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- The Dreneric world, made once by the owner at release from the owner's account (a world made with the game's own
-- createWorld, then marked here)
create or replace function public.world_dreneric_make(p_code text, p_name text) returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.world_share;
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  r := public.world_row(p_code);
  if r.world is null then raise exception 'no_world'; end if;
  update public.world_share set dreneric = true, owner_game = null, choice = 'open', dreneric_name = left(p_name, 40), unlisted_by = null, opened_at = now() where world = p_code;
  return jsonb_build_object('ok', true, 'num', r.num);
end $$;

-- Grown-up switches are logged like the other controls (0047's list plus the four new keys)
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold","leaderboard_on":false,"join_worlds":"on","join_open":"on","share_world":"on","open_worlds":"on"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max', 'leaderboard_on', 'join_worlds', 'join_open', 'share_world', 'open_worlds'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

-- The four switches are safety controls (SPEC-068): turning one On again asks for the second step and sends the security email
create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds') then coalesce(o, 'on') = 'off' and n = 'on'
    when k = 'dragons' then array_position(array['off', 'high', 'on'], n) > array_position(array['off', 'high', 'on'], coalesce(o, 'on'))
    when k = 'dungeon_max' then array_position(array['gentle', 'bold', 'daring'], n) > array_position(array['gentle', 'bold', 'daring'], coalesce(o, 'bold'))
    when k in ('trading_on', 'own_names', 'power_ups', 'sky_on', 'sky_gems', 'dungeons_on', 'leaderboard_on') then coalesce(o, 'false') = 'false' and n = 'true'
    when k in ('big_trade_on', 'ask_all') then coalesce(o, 'true') = 'true' and n = 'false'
    else false end $$;
revoke all on function public.signin_less_safe(text, text, text) from public, anon;

-- A grown-up switching Open worlds off makes every world of their games Private; Share my child's world off makes them Just me
create or replace function public.world_switch_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.open_worlds, 'on') = 'off' or coalesce(new.together, 'on') = 'off' then
    update public.world_share s set choice = 'private', unlisted_by = 'grownup', changed_at = now()
      from public.trade_games t where t.id = s.owner_game and t.parent = new.user_id and s.choice = 'open' and not s.dreneric;
  end if;
  if coalesce(new.share_world, 'on') = 'off' or coalesce(new.together, 'on') = 'off' then
    update public.world_share s set choice = 'just_me', changed_at = now()
      from public.trade_games t where t.id = s.owner_game and t.parent = new.user_id and s.choice <> 'just_me' and not s.dreneric;
  end if;
  return new;
end $$;
revoke all on function public.world_switch_follow() from public, anon, authenticated;
drop trigger if exists world_switch_follow on public.parent_settings;
create trigger world_switch_follow after insert or update on public.parent_settings for each row execute function public.world_switch_follow();

-- New worlds: world_create (0007) is unchanged; the game calls world_info right after it, which makes the share row with
-- this game as owner. A new world starts as Just me (the start wizard then asks Who can join).
create or replace function public.world_new_mine(p_game uuid, p_secret text, p_code text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  select * into r from public.world_share where world = p_code;
  if found then raise exception 'taken'; end if;
  if not exists (select 1 from public.worlds where id = p_code and updated_at > now() - interval '10 minutes') then raise exception 'no_world'; end if;
  insert into public.world_share (world, num, owner_game, choice) values (p_code, nextval('public.world_num_seq'), g.id, 'just_me') returning * into r;
  return jsonb_build_object('name', public.world_label(r), 'choice', r.choice);
end $$;

do $$
declare f text;
begin
  foreach f in array array['world_set(text,numeric)', 'world_switch(uuid,text)', 'world_row(text)', 'world_limit(public.world_share)',
    'world_count(text)', 'world_all_count()', 'world_home_until(text,uuid)', 'world_msg_budget()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['world_info(uuid,text,text)', 'world_share_set(uuid,text,text,text)', 'world_seat(uuid,text,text,text)',
    'world_leave(uuid,text,text)', 'world_list(uuid,text)', 'world_list_join(uuid,text,integer,text)',
    'world_send_home(uuid,text,text,text,boolean)', 'world_new_mine(uuid,text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['world_parent_list()', 'world_parent_set(uuid,text)', 'world_admin_list()', 'world_admin_set(text,text,text)',
    'world_dreneric_make(text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

