-- 0055: Only a world's owner or its maker saves over it (compliance finding CF-010, Nick's design of 9 Dec 2026).
-- Waits for Nick's yes in chat before it is applied.
--
-- The problem: world_save (0007) took only the 4-letter code, with no sign-in and no secret. Joining an Open or Dreneric
-- world hands that code to the device (world_list_join), so any player could learn a world's code and save a different
-- world over it.
-- Nick's design: the 4 letters are only a reference to the world: they let a child in to play (load the world and play live
-- with the others), never control it. The world is controlled by its owner, tied to the character's id (the game id of
-- trade_games, made by the game and checked with its secret): "either the owner or the originally maker of the saved world".
--
-- 1. world_share.maker_game: the character that made the world (owner_game stays the one who controls sharing; today they
--    are the same game). Filled for every world now, so no visitor can become a world's owner later. A device signed in to
--    the grown-up account of the owner or maker also saves (Nick, 9 Dec 2026: "or the parents associated accounts").
-- 2. world_save_mine(p_game, p_secret, p_code, p_grid, p_stamp): saves only for the world's owner or maker. The old
--    world_save(p_code, ...) is closed to the game (older game versions can no longer save shared worlds: they ask to update).
-- 3. world_info no longer hands an unowned world to whoever asks first; it answers can_save (owner or maker).
-- 4. Support for a lost world (owner only): give a world to another character by its user name, or delete it.
-- 5. A limit on wrong world-code tries (world_get_mine, world_get, world_seat).
-- Nothing new is collected: the same world, the same game id the Worlds functions already send.

alter table public.world_share add column if not exists maker_game uuid references public.trade_games(id) on delete set null;
create index if not exists world_share_maker on public.world_share (maker_game);

-- Every world gets its share row now, with its owner and maker from the oldest character whose world it is (as world_row
-- did on first use). Rows made since 0053 keep their owner; their maker is that owner.
insert into public.world_share (world, num, owner_game, maker_game, choice)
  select w.id, nextval('public.world_num_seq'), o.id, o.id, 'private'
  from public.worlds w
  left join lateral (select t.id from public.trade_games t where t.world = w.id order by t.created_at limit 1) o on true
  where not exists (select 1 from public.world_share s where s.world = w.id)
on conflict (world) do nothing;
update public.world_share s set owner_game = (select t.id from public.trade_games t where t.world = s.world order by t.created_at limit 1)
  where s.owner_game is null and not s.dreneric;
update public.world_share set maker_game = owner_game where maker_game is null and owner_game is not null;
-- The Dreneric worlds have no owner game and no maker: only the game's owner account saves them (signed in on its game),
-- so children's building there lasts while they play and the land is kept as the owner left it.

-- A world made by an older game version (world_create, then no world_new_mine): its row on first use, owner and maker
-- the same character
create or replace function public.world_row(p_code text) returns public.world_share language plpgsql security definer set search_path = public as $$
declare r public.world_share; o uuid;
begin
  select * into r from public.world_share where world = p_code;
  if found then return r; end if;
  if not exists (select 1 from public.worlds where id = p_code) then return null; end if;
  select id into o from public.trade_games where world = p_code order by created_at limit 1;
  insert into public.world_share (world, num, owner_game, maker_game, choice) values (p_code, nextval('public.world_num_seq'), o, o, 'private')
    on conflict (world) do nothing;
  select * into r from public.world_share where world = p_code;
  return r;
end $$;

-- The character id and its secret, checked without counting against trading's actions a minute (saves come every 4 seconds)
create or replace function public.world_game_ok(p_game uuid, p_secret text) returns uuid
  language sql stable security definer set search_path = public, extensions as $$
  select id from public.trade_games where id = p_game and secret_hash = encode(digest(coalesce(p_secret, ''), 'sha256'), 'hex') $$;

-- True when this character may save over the world: its owner or its maker, or a game played on a device signed in to the
-- grown-up account those characters belong to (Nick: "or the parents associated accounts"); a Dreneric world: the game's
-- owner account. A lost device: the cloud save brings the character id (and its secret) back with the saved game.
create or replace function public.world_can_save(g uuid, p_code text) returns boolean language sql stable security definer set search_path = public as $$
  select g is not null and exists (select 1 from public.world_share s where s.world = p_code
    and (s.owner_game = g or s.maker_game = g or (s.dreneric and public.trade_is_owner())
      or (auth.uid() is not null and exists (select 1 from public.trade_games t
            where t.id in (s.owner_game, s.maker_game) and t.parent = auth.uid())))) $$;

create or replace function public.world_save_mine(p_game uuid, p_secret text, p_code text, p_grid text, p_stamp timestamptz)
  returns boolean language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  g := public.world_game_ok(p_game, p_secret);
  if g is null then raise exception 'unknown_game'; end if;
  if p_code is null or p_code !~ '^[A-Za-z0-9]{4}$' then raise exception 'bad world code'; end if;
  if p_grid is null or char_length(p_grid) > 2000000 then raise exception 'world too large'; end if;
  if not public.world_can_save(g, p_code) then raise exception 'not_owner'; end if;
  update public.worlds set grid = p_grid, updated_at = least(coalesce(p_stamp, now()), now() + interval '1 minute') where id = p_code;
  return found;
end $$;

-- world_new_mine (0053) for a world just made: sets the maker too; asked again by its owner, it answers as before
create or replace function public.world_new_mine(p_game uuid, p_secret text, p_code text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  select * into r from public.world_share where world = p_code;
  if found then
    if r.owner_game = g.id then return jsonb_build_object('name', public.world_label(r), 'choice', r.choice); end if;
    raise exception 'taken';
  end if;
  if not exists (select 1 from public.worlds where id = p_code and updated_at > now() - interval '10 minutes') then raise exception 'no_world'; end if;
  insert into public.world_share (world, num, owner_game, maker_game, choice) values (p_code, nextval('public.world_num_seq'), g.id, g.id, 'just_me') returning * into r;
  return jsonb_build_object('name', public.world_label(r), 'choice', r.choice);
end $$;

-- My World (0053), without the hand-over of an unowned world to whoever asks first; answers can_save
create or replace function public.world_info(p_game uuid, p_secret text, p_code text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  r := public.world_row(p_code);
  if r.world is null then return null; end if;
  return jsonb_build_object('name', public.world_label(r), 'choice', r.choice, 'owner', r.owner_game = g.id, 'dreneric', r.dreneric,
    'can_save', public.world_can_save(g.id, p_code),
    'count', public.world_count(p_code), 'limit', public.world_limit(r), 'unlisted', r.unlisted_by,
    'can_share', public.world_switch(g.id, 'share_world'), 'can_open', public.world_switch(g.id, 'open_worlds'),
    'can_join', public.world_switch(g.id, 'join_worlds'), 'can_join_open', public.world_switch(g.id, 'join_open'),
    'home_short', public.world_set('world_home_short', 5), 'home_long', public.world_set('world_home_long', 1440),
    'prompt_min', public.world_set('world_prompt_min', 15), 'list_secs', public.world_set('world_list_secs', 30));
end $$;

-- world_share_set (0053) without the hand-over either: only the owner chooses
create or replace function public.world_share_set(p_game uuid, p_secret text, p_code text, p_choice text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share;
begin
  g := public.trade_game(p_game, p_secret);
  if p_choice not in ('just_me', 'private', 'open') then raise exception 'bad_choice'; end if;
  r := public.world_row(p_code);
  if r.world is null or r.dreneric or r.owner_game is distinct from g.id then raise exception 'not_owner'; end if;
  if p_choice <> 'just_me' and not public.world_switch(g.id, 'share_world') then return jsonb_build_object('ok', false, 'why', 'share_off'); end if;
  if p_choice = 'open' and not public.world_switch(g.id, 'open_worlds') then return jsonb_build_object('ok', false, 'why', 'open_off'); end if;
  update public.world_share set choice = p_choice, unlisted_by = null, changed_at = now(),
    opened_at = case when p_choice = 'open' and choice <> 'open' then now() else opened_at end where world = p_code;
  if p_choice = 'just_me' then delete from public.world_seats where world = p_code and game <> g.id; end if;
  return jsonb_build_object('ok', true, 'name', public.world_label(r), 'choice', p_choice);
end $$;

-- ---- A limit on world-code tries (CF-010: "no try limit") ----
-- 4 letters make about 457,000 codes, so a device could guess its way into Private worlds. Now every code that finds no
-- world counts as a wrong try: per character (owner setting world_code_tries, 10 an hour), for the start screen and older
-- game versions together (world_code_tries_start, 100 an hour: they have no character yet), and for the whole game
-- (world_code_tries_all, 300 an hour, as new characters are cheap to make). Over a limit, codes are refused for a while,
-- except a world this character owns, made, or held a seat in (its own world and friends' worlds keep working).
-- Only counts: who is a character id or 'start', never a code or anything about a child; rows older than 2 hours are deleted.
create table if not exists public.world_code_miss (
  who text not null,
  at_hour timestamptz not null,
  n integer not null default 0,
  primary key (who, at_hour)
);
alter table public.world_code_miss enable row level security;
revoke all on public.world_code_miss from anon, authenticated;
insert into public.market_settings (key, value) values ('world_code_tries', 10), ('world_code_tries_start', 100), ('world_code_tries_all', 300)
on conflict (key) do nothing;

create or replace function public.world_misses(p_who text) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(n), 0)::int from public.world_code_miss where who = p_who and at_hour >= date_trunc('hour', now()) - interval '1 hour' $$;

create or replace function public.world_try_miss(p_who text) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.world_code_miss (who, at_hour, n) values (p_who, date_trunc('hour', now()), 1), ('*all*', date_trunc('hour', now()), 1)
    on conflict (who, at_hour) do update set n = world_code_miss.n + 1;
  delete from public.world_code_miss where at_hour < date_trunc('hour', now()) - interval '2 hours';
end $$;

-- May this caller look a code up now? g: the character (null on the start screen and for older versions)
create or replace function public.world_try_ok(p_who text, g uuid, p_code text) returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if g is not null and (public.world_can_save(g, p_code)
      or exists (select 1 from public.world_seats s where s.world = p_code and s.game = g)
      or exists (select 1 from public.world_been b where b.world = p_code and b.game = g)) then return true; end if;
  if public.world_misses(p_who) >= public.world_set(case when g is null then 'world_code_tries_start' else 'world_code_tries' end, case when g is null then 100 else 10 end) then return false; end if;
  return public.world_misses('*all*') < public.world_set('world_code_tries_all', 300);
end $$;

-- Opening a world by its code, with the try limit (newer game versions). p_game null: the start screen (no character yet).
create or replace function public.world_get_mine(p_game uuid, p_secret text, p_code text) returns table(grid text, updated_at timestamptz)
  language plpgsql security definer set search_path = public as $$
declare g uuid; who text;
begin
  if p_game is not null then
    g := public.world_game_ok(p_game, p_secret);
    if g is null then raise exception 'unknown_game'; end if;
  end if;
  who := coalesce(g::text, 'start');
  if p_code is null or p_code !~ '^[A-Za-z0-9]{4}$' then raise exception 'bad world code'; end if;
  if not public.world_try_ok(who, g, p_code) then raise exception 'too_many_tries'; end if;
  if not exists (select 1 from public.worlds w where w.id = p_code) then perform public.world_try_miss(who); return; end if;
  return query select w.grid, w.updated_at from public.worlds w where w.id = p_code;
end $$;

-- The old lookup by code (older game versions) counts in the start screen's limit
create or replace function public.world_get(p_code text) returns table(grid text, updated_at timestamptz)
  language plpgsql security definer set search_path = public as $$
begin
  if p_code is null or char_length(p_code) not between 1 and 8 then return; end if;
  if not public.world_try_ok('start', null, p_code) then return; end if;
  if not exists (select 1 from public.worlds w where w.id = p_code) then perform public.world_try_miss('start'); return; end if;
  return query select w.grid, w.updated_at from public.worlds w where w.id = p_code;
end $$;

-- world_seat (0053) with the try limit: an unknown code counts as a wrong try; over the limit it answers 'tries'
create or replace function public.world_seat(p_game uuid, p_secret text, p_code text, p_visit text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.world_share; mine boolean; had boolean; n int; lim int; u timestamptz;
begin
  g := public.trade_game(p_game, p_secret);
  delete from public.world_seats where seen_at < now() - interval '10 minutes';
  if not public.world_try_ok(g.id::text, g.id, p_code) then return jsonb_build_object('ok', false, 'why', 'tries'); end if;   -- 0055
  r := public.world_row(p_code);
  if r.world is null then perform public.world_try_miss(g.id::text); return jsonb_build_object('ok', false, 'why', 'gone'); end if;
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

-- ---- Support for a lost world (Nick, 9 Dec 2026: "They can contact support and with some proof we can destroy or retrieve
-- the game"; no fee for now, a fee later goes to the PM) ----
-- Owner only (trade_is_owner), from the admin page's Shared worlds card, after support has checked the family's proof.
-- Give: the world's owner and maker become the character with this user name (hero tag, made by the game), so the lost
-- device can no longer save over it. Delete: the world is removed for everyone. Each step is kept in world_support_log
-- (world code, step, the character's id, time: no names, nothing typed).
create table if not exists public.world_support_log (
  id bigint generated always as identity primary key,
  world text not null,
  action text not null check (action in ('give', 'delete')),
  to_game uuid,
  made_at timestamptz not null default now()
);
alter table public.world_support_log enable row level security;
revoke all on public.world_support_log from anon, authenticated;

create or replace function public.world_support_give(p_code text, p_tag text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; r public.world_share;
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  select id into g from public.trade_games where tag = lower(trim(p_tag));
  if g is null then return jsonb_build_object('ok', false, 'why', 'no_such_user_name'); end if;
  r := public.world_row(p_code);
  if r.world is null then return jsonb_build_object('ok', false, 'why', 'no_world'); end if;
  if r.dreneric then return jsonb_build_object('ok', false, 'why', 'dreneric'); end if;
  update public.world_share set owner_game = g, maker_game = g, changed_at = now() where world = p_code;
  insert into public.world_support_log (world, action, to_game) values (p_code, 'give', g);
  return jsonb_build_object('ok', true, 'name', public.world_label(r));
end $$;

create or replace function public.world_support_delete(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  if exists (select 1 from public.world_share where world = p_code and dreneric) then return jsonb_build_object('ok', false, 'why', 'dreneric'); end if;
  delete from public.worlds where id = p_code;
  if not found then return jsonb_build_object('ok', false, 'why', 'no_world'); end if;
  insert into public.world_support_log (world, action) values (p_code, 'delete');
  return jsonb_build_object('ok', true);
end $$;

-- The old save by code alone is closed to the game
revoke all on function public.world_save(text, text, timestamptz) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['world_game_ok(uuid,text)', 'world_can_save(uuid,text)', 'world_row(text)', 'world_misses(text)',
    'world_try_miss(text)', 'world_try_ok(text,uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array['world_save_mine(uuid,text,text,text,timestamptz)',
    'world_new_mine(uuid,text,text)', 'world_info(uuid,text,text)', 'world_share_set(uuid,text,text,text)',
    'world_get_mine(uuid,text,text)', 'world_get(text)', 'world_seat(uuid,text,text,text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  foreach f in array array['world_support_give(text,text)', 'world_support_delete(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
