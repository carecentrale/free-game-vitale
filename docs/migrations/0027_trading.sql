-- 0027: Trading posts and the Keeper's chest (SPEC-051, SPEC-054, game 0.6.121). Written 29 Nov 2026; applied under Nick's
-- yes ("do spec 51 and 54 all push and approvals go ahead", 29 Nov 2026).
-- What it does, in plain words:
-- 1. trade_games: one row per saved game that has used the chest or trading: a random id and the hash of a random secret
--    the game keeps (no name typed by anyone: the preset player name only), its shared world code if any, and, when a
--    grown-up is signed in on that device, their account (for My games and big-trade requests). Nothing else.
-- 2. chest_lines (SPEC-054): the Keeper's chest of each game. "waiting" lines (things owed to the child, never expire) and
--    "storage" lines (30 spaces). Each line: the thing (game id of the item and how many, and for gear its level and uses),
--    where it came from (a reason code) and when.
-- 3. trade_listings, trade_offers, trade_log: what children put up at a post, offers waiting for a grown-up, and every
--    finished trade (preset names only, no messages). trade_owed: gems a seller is owed, added to their gem count the next
--    time their game opens (with a one-time key, so never twice).
-- 4. trade_world_links: up to 5 other shared-world codes added to a world's trading posts (by a grown-up).
-- 5. trade_settings and trade_pauses: the owner's Trading card (fee, caps, shelf size...) and pauses at four levels.
-- 6. Functions (one transaction each, with one-time keys): register a game, the chest, listing, buying, swapping, taking
--    back, moving between a family's games, the owner's pause, resume and undo, and the counts for the admin card.
-- 7. Daily and weekly jobs: listings older than 7 days go to the seller's chest; offers not answered in 3 days return;
--    ledger and trade lines older than 90 days are deleted; the fee moves at most one step a week.
-- Every table: row-level security on, no direct access for anyone; everything goes through the functions.

create table if not exists public.trade_games (
  id uuid primary key default gen_random_uuid(),
  secret_hash text not null,
  name text not null default 'A player' check (char_length(name) <= 40),
  world text check (world is null or world ~ '^[A-Za-z0-9]{4,8}$'),
  parent uuid references auth.users(id) on delete set null,
  starter text not null default '',
  device_hash text not null default '',
  rest_until timestamptz,
  frozen boolean not null default false,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists trade_games_parent on public.trade_games (parent);
create index if not exists trade_games_device on public.trade_games (device_hash);

create table if not exists public.chest_lines (
  id bigserial primary key,
  game uuid not null references public.trade_games(id) on delete cascade,
  space text not null check (space in ('waiting', 'storage')),
  item text not null check (item ~ '^[a-z0-9_]{1,40}$'),
  n integer not null check (n between 1 and 10000),
  data jsonb not null default '{}'::jsonb,
  reason text not null check (reason ~ '^[a-z_]{1,30}$'),
  frozen boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists chest_lines_game on public.chest_lines (game, space);

create table if not exists public.trade_keys (key text primary key, at timestamptz not null default now());

create table if not exists public.trade_listings (
  id bigserial primary key,
  game uuid not null references public.trade_games(id) on delete cascade,
  world text not null,
  post text not null check (post ~ '^[a-z0-9_:-]{1,40}$'),
  item text not null check (item ~ '^[a-z0-9_]{1,40}$'),
  n integer not null check (n between 1 and 10000),
  data jsonb not null default '{}'::jsonb,
  want_gems integer check (want_gems is null or want_gems between 1 and 100000),
  want_item text check (want_item is null or want_item ~ '^[a-z0-9_]{1,40}$'),
  want_n integer not null default 1 check (want_n between 1 and 10000),
  usual integer not null default 0 check (usual between 0 and 1000000),
  seller_name text not null default 'A player',
  turn bigint not null default 0,
  status text not null default 'listed' check (status in ('listed', 'offer', 'sold', 'swapped', 'back', 'expired', 'paused')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (want_gems is not null or want_item is not null)
);
create index if not exists trade_listings_post on public.trade_listings (world, post, status, turn);
create index if not exists trade_listings_game on public.trade_listings (game, status);

create table if not exists public.trade_offers (
  id bigserial primary key,
  listing bigint not null references public.trade_listings(id) on delete cascade,
  buyer uuid not null references public.trade_games(id) on delete cascade,
  gems integer not null default 0,
  item text, n integer not null default 0, data jsonb not null default '{}'::jsonb,
  request bigint,
  status text not null default 'waiting' check (status in ('waiting', 'done', 'returned')),
  created_at timestamptz not null default now()
);

create table if not exists public.trade_owed (
  id bigserial primary key,
  game uuid not null references public.trade_games(id) on delete cascade,
  gems integer not null,
  reason text not null,
  line text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists trade_owed_game on public.trade_owed (game);

create table if not exists public.trade_log (
  id bigserial primary key,
  kind text not null check (kind in ('sale', 'swap', 'move', 'reversed')),
  seller uuid references public.trade_games(id) on delete set null,
  buyer uuid references public.trade_games(id) on delete set null,
  seller_name text not null default '', buyer_name text not null default '',
  world text not null default '',
  item text not null, n integer not null, data jsonb not null default '{}'::jsonb,
  gems integer not null default 0, fee integer not null default 0,
  swap_item text, swap_n integer not null default 0, swap_data jsonb not null default '{}'::jsonb,
  given_away integer not null default 0,
  reversed boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists trade_log_at on public.trade_log (at);
create index if not exists trade_log_seller on public.trade_log (seller, at);
create index if not exists trade_log_buyer on public.trade_log (buyer, at);

create table if not exists public.trade_world_links (
  world text not null, code text not null, added_at timestamptz not null default now(),
  primary key (world, code)
);

create table if not exists public.trade_settings (
  key text primary key check (key ~ '^[a-z0-9_]{1,40}$'),
  value numeric not null,
  changed_at timestamptz not null default now()
);
insert into public.trade_settings (key, value) values
  ('fee_pct', 5), ('fee_auto', 1), ('fee_min', 2), ('fee_max', 15), ('trim_pct', 5), ('giveaway_cap', 500), ('rare_line', 1000),
  ('shelf_size', 20), ('per_player', 5), ('shelf_days', 7), ('moves_per_day', 50), ('chest_storage', 30), ('actions_per_min', 30), ('big_trade_default', 200)
on conflict (key) do nothing;

create table if not exists public.trade_pauses (
  id bigserial primary key,
  level text not null check (level in ('game', 'post', 'world', 'all')),
  key text not null default '',
  why text not null default '',
  by_whom text not null default 'owner',
  at timestamptz not null default now(),
  ended_at timestamptz
);
create table if not exists public.trade_alerts (
  id bigserial primary key,
  kind text not null check (kind in ('hard', 'look')),
  what text not null,
  game uuid,
  at timestamptz not null default now(),
  done boolean not null default false
);
create table if not exists public.trade_rate (game uuid not null, minute timestamptz not null, n integer not null default 0, primary key (game, minute));

do $$ declare t text; begin
  foreach t in array array['trade_games','chest_lines','trade_keys','trade_listings','trade_offers','trade_owed','trade_log','trade_world_links','trade_settings','trade_pauses','trade_alerts','trade_rate'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---- Helpers ----
create or replace function public.trade_setting(p_key text) returns numeric language sql stable security definer set search_path = public as $$
  select value from public.trade_settings where key = p_key $$;
create or replace function public.trade_is_owner() returns boolean language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com' $$;
-- the game, if the id and secret match (raises otherwise); counts actions for the rate limit
create or replace function public.trade_game(p_game uuid, p_secret text) returns public.trade_games
  language plpgsql security definer set search_path = public, extensions as $$
declare g public.trade_games; m timestamptz := date_trunc('minute', now()); k integer;
begin
  select * into g from public.trade_games where id = p_game and secret_hash = encode(digest(coalesce(p_secret, ''), 'sha256'), 'hex');
  if g.id is null then raise exception 'unknown_game'; end if;
  insert into public.trade_rate (game, minute, n) values (g.id, m, 1) on conflict (game, minute) do update set n = trade_rate.n + 1 returning n into k;
  if k > coalesce(public.trade_setting('actions_per_min'), 30) then raise exception 'slow_down'; end if;
  update public.trade_games set seen_at = now() where id = g.id;
  return g;
end $$;
create or replace function public.trade_key(p_key text) returns boolean language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if p_key is null or char_length(p_key) not between 8 and 80 then raise exception 'bad_key'; end if;
  insert into public.trade_keys (key) values (p_key) on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
create or replace function public.trade_paused(p_world text, p_post text, p_game uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trade_pauses where ended_at is null and (level = 'all' or (level = 'world' and key = coalesce(p_world, '')) or (level = 'post' and key = coalesce(p_world, '') || '/' || coalesce(p_post, '')) or (level = 'game' and key = p_game::text))) $$;
create or replace function public.trade_today() returns date language sql stable as $$ select (now() at time zone 'America/Toronto')::date $$;
create or replace function public.chest_send_to(p_game uuid, p_item text, p_n integer, p_data jsonb, p_reason text) returns void
  language sql security definer set search_path = public as $$
  insert into public.chest_lines (game, space, item, n, data, reason) values (p_game, 'waiting', p_item, p_n, coalesce(p_data, '{}'::jsonb), p_reason) $$;

-- ---- A game joins (once): returns its id; the game keeps the secret it made ----
create or replace function public.trade_register(p_secret text, p_name text, p_world text, p_starter text, p_device text) returns uuid
  language plpgsql security definer set search_path = public, extensions as $$
declare id uuid;
begin
  if p_secret is null or char_length(p_secret) < 24 then raise exception 'bad_secret'; end if;
  insert into public.trade_games (secret_hash, name, world, parent, starter, device_hash)
    values (encode(digest(p_secret, 'sha256'), 'hex'), left(coalesce(p_name, 'A player'), 40), nullif(p_world, ''), auth.uid(), left(coalesce(p_starter, ''), 200), encode(digest(coalesce(p_device, ''), 'sha256'), 'hex'))
    returning trade_games.id into id;
  return id;
end $$;
-- Each time the game opens: its world, its name, its grown-up (when signed in), and the gems it is owed
create or replace function public.trade_hello(p_game uuid, p_secret text, p_name text, p_world text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; owed jsonb;
begin
  g := public.trade_game(p_game, p_secret);
  update public.trade_games set name = left(coalesce(p_name, name), 40), world = nullif(p_world, ''), parent = coalesce(auth.uid(), parent) where id = g.id;
  with d as (delete from public.trade_owed where game = g.id returning id, gems, reason, line)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'gems', gems, 'reason', reason, 'line', line)), '[]'::jsonb) into owed from d;
  return jsonb_build_object('owed', owed,
    'waiting', (select count(*) from public.chest_lines where game = g.id and space = 'waiting'),
    'rest', g.rest_until is not null and g.rest_until > now(),
    'paused', public.trade_paused(p_world, null, g.id),
    'fee', public.trade_setting('fee_pct'),
    'settings', (select jsonb_object_agg(key, value) from public.trade_settings));
end $$;

-- ---- The Keeper's chest (SPEC-054) ----
create or replace function public.chest_list(p_game uuid, p_secret text) returns setof public.chest_lines
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query select * from public.chest_lines where game = g.id order by space, created_at desc, id desc;
end $$;
-- Take one line out (into the bag): it is deleted, so two taps or two devices can never take it twice
create or replace function public.chest_take(p_game uuid, p_secret text, p_line bigint) returns public.chest_lines
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; l public.chest_lines;
begin
  g := public.trade_game(p_game, p_secret);
  delete from public.chest_lines where id = p_line and game = g.id and not frozen returning * into l;
  return l;
end $$;
-- Put a thing from the bag into storage (30 spaces), or send what does not fit in the bag to Waiting for you
create or replace function public.chest_put(p_game uuid, p_secret text, p_item text, p_n integer, p_data jsonb, p_space text, p_reason text, p_key text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  if not public.trade_key(p_key) then return true; end if;
  if p_space = 'storage' and (select count(*) from public.chest_lines where game = g.id and space = 'storage') >= coalesce(public.trade_setting('chest_storage'), 30) then raise exception 'chest_full'; end if;
  if p_space not in ('storage', 'waiting') or p_reason !~ '^(storage|bag_full_purchase|keeper_reward|mission_reward)$' then raise exception 'bad_space'; end if;
  insert into public.chest_lines (game, space, item, n, data, reason) values (g.id, p_space, p_item, p_n, coalesce(p_data, '{}'::jsonb), p_reason);
  return true;
end $$;

-- ---- Listings (SPEC-051 part B) ----
create or replace function public.trade_list_put(p_game uuid, p_secret text, p_world text, p_post text, p_item text, p_n integer, p_data jsonb,
  p_want_gems integer, p_want_item text, p_want_n integer, p_usual integer, p_key text) returns bigint
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; id bigint;
begin
  g := public.trade_game(p_game, p_secret);
  if not public.trade_key(p_key) then return 0; end if;
  if g.frozen or (g.rest_until is not null and g.rest_until > now()) then raise exception 'resting'; end if;
  if public.trade_paused(p_world, p_post, g.id) then raise exception 'paused'; end if;
  if p_item = 'gem' or p_want_item = 'gem' then raise exception 'no_gems'; end if;
  if p_usual >= coalesce(public.trade_setting('rare_line'), 1000) then raise exception 'rare'; end if;
  if coalesce(p_data ->> 'uid', '') <> '' and position(',' || (p_data ->> 'uid') || ',' in ',' || g.starter || ',') > 0 then raise exception 'starter'; end if;
  if (select count(*) from public.trade_listings where game = g.id and status in ('listed', 'offer')) >= coalesce(public.trade_setting('per_player'), 5) then raise exception 'too_many'; end if;
  if (select count(*) from public.trade_listings where world = p_world and post = p_post and status in ('listed', 'offer')) >= coalesce(public.trade_setting('shelf_size'), 20) then raise exception 'shelf_full'; end if;
  insert into public.trade_listings (game, world, post, item, n, data, want_gems, want_item, want_n, usual, seller_name, turn)
    values (g.id, p_world, p_post, p_item, p_n, coalesce(p_data, '{}'::jsonb), p_want_gems, p_want_item, coalesce(p_want_n, 1), coalesce(p_usual, 0), g.name,
      coalesce((select min(turn) from public.trade_listings where game = g.id and item = p_item and status = 'back' and ended_at > now() - interval '7 days'), (extract(epoch from now()) * 1000)::bigint))
    returning trade_listings.id into id;
  return id;
end $$;
-- The shelf at a post: this world's listings there, and every listing from added world codes ("From other worlds"); in turn
create or replace function public.trade_shelf(p_game uuid, p_secret text, p_world text, p_post text, p_from integer) returns table(
  id bigint, item text, n integer, data jsonb, want_gems integer, want_item text, want_n integer, usual integer, seller_name text, world text, mine boolean, status text, other boolean)
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query
    select l.id, l.item, l.n, l.data, l.want_gems, l.want_item, l.want_n, l.usual, l.seller_name, l.world, l.game = g.id, l.status, l.world <> p_world
    from public.trade_listings l
    where l.status in ('listed', 'offer') and ((l.world = p_world and l.post = p_post) or l.world in (select code from public.trade_world_links where trade_world_links.world = p_world))
    order by (l.world <> p_world), (l.turn + (extract(epoch from now()) * 1000)::bigint) % 86400000
    offset greatest(0, coalesce(p_from, 0)) limit 20;
end $$;
create or replace function public.trade_mine(p_game uuid, p_secret text) returns setof public.trade_listings
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query select * from public.trade_listings where game = g.id and (status in ('listed', 'offer') or ended_at > now() - interval '7 days') order by id desc limit 20;
end $$;
create or replace function public.trade_take_back(p_game uuid, p_secret text, p_listing bigint) returns public.trade_listings
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; l public.trade_listings;
begin
  g := public.trade_game(p_game, p_secret);
  update public.trade_listings set status = 'back', ended_at = now() where id = p_listing and game = g.id and status = 'listed' returning * into l;
  return l;   -- the game puts it back in the bag (or its chest if full)
end $$;

-- What a child gave away today (usual value of what left minus what came back), for the give-away cap
create or replace function public.trade_given_today(p_game uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(given_away), 0)::integer from public.trade_log where (seller = p_game or buyer = p_game) and kind in ('sale', 'swap')
    and (at at time zone 'America/Toronto')::date = public.trade_today() and not reversed $$;

-- Finish a trade: one step. The buyer's gems or item were taken by the game before the call (escrow on the server side is
-- the listing's item, which no one else can take). The seller is paid through trade_owed; the buyer's new thing waits in
-- their chest (the game takes it straight into the bag when there is room).
create or replace function public.trade_finish(p_listing bigint, p_buyer uuid, p_gems integer, p_item text, p_n integer, p_data jsonb) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare l public.trade_listings; b public.trade_games; fee integer := 0; pct numeric := coalesce(public.trade_setting('fee_pct'), 5); kind text; tid bigint; given integer;
begin
  select * into l from public.trade_listings where id = p_listing for update;
  select * into b from public.trade_games where id = p_buyer;
  if l.want_gems is not null then
    kind := 'sale'; fee := greatest(1, round(l.want_gems * pct / 100.0)::integer);
    insert into public.trade_owed (game, gems, reason, line) values (l.game, l.want_gems - fee, 'trade', 'Sold your ' || replace(l.item, '_', ' ') || ' for ' || l.want_gems || ' gems!');
    given := greatest(0, l.usual - l.want_gems);
  else
    kind := 'swap'; fee := 1;
    perform public.chest_send_to(l.game, p_item, p_n, p_data, 'trade_swap');
    insert into public.trade_owed (game, gems, reason, line) values (l.game, -1, 'trade', 'Swapped your ' || replace(l.item, '_', ' ') || '!');
    given := 0;
  end if;
  perform public.chest_send_to(p_buyer, l.item, l.n, l.data, case when kind = 'sale' then 'trade_buy' else 'trade_swap' end);
  update public.trade_listings set status = case when kind = 'sale' then 'sold' else 'swapped' end, ended_at = now() where id = l.id;
  insert into public.trade_log (kind, seller, buyer, seller_name, buyer_name, world, item, n, data, gems, fee, swap_item, swap_n, swap_data, given_away)
    values (kind, l.game, p_buyer, l.seller_name, b.name, l.world, l.item, l.n, l.data, coalesce(l.want_gems, 0), fee, p_item, coalesce(p_n, 0), coalesce(p_data, '{}'::jsonb), given) returning id into tid;
  perform public.trade_check(l.game); perform public.trade_check(p_buyer);
  return jsonb_build_object('ok', true, 'trade', tid, 'kind', kind, 'fee', case when kind = 'swap' then 1 else 0 end);
end $$;
revoke all on function public.trade_finish(bigint, uuid, integer, text, integer, jsonb) from public, anon, authenticated;

-- Buy or swap. p_value: the bigger usual value of what moves (for Ask a grown-up). Returns { ok } or { ask } or { error }.
create or replace function public.trade_buy(p_game uuid, p_secret text, p_listing bigint, p_item text, p_n integer, p_data jsonb, p_value integer, p_key text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; l public.trade_listings; ps public.parent_settings; big integer; rid bigint; oid bigint; given integer;
begin
  g := public.trade_game(p_game, p_secret);
  if not public.trade_key(p_key) then return jsonb_build_object('error', 'again'); end if;
  if g.frozen or (g.rest_until is not null and g.rest_until > now()) then return jsonb_build_object('error', 'resting'); end if;
  select * into l from public.trade_listings where id = p_listing for update;
  if l.id is null or l.status <> 'listed' then return jsonb_build_object('error', 'already_sold'); end if;
  if l.game = g.id then return jsonb_build_object('error', 'yours'); end if;
  if public.trade_paused(l.world, l.post, g.id) or public.trade_paused(l.world, l.post, l.game) then return jsonb_build_object('error', 'paused'); end if;
  if l.want_item is not null and (p_item is distinct from l.want_item or coalesce(p_n, 0) < l.want_n) then return jsonb_build_object('error', 'wrong_swap'); end if;
  given := case when l.want_gems is not null then greatest(0, l.usual - l.want_gems) else 0 end;
  if public.trade_given_today(l.game) + given > coalesce(public.trade_setting('giveaway_cap'), 500) then return jsonb_build_object('error', 'giveaway_cap'); end if;
  -- the buyer's grown-up: trading switch, Ask me for every purchase, big trades
  if g.parent is not null then
    select * into ps from public.parent_settings where user_id = g.parent;
    if ps.user_id is not null and not ps.trading_on then return jsonb_build_object('error', 'trading_off'); end if;
    big := coalesce(ps.big_trade_amount, public.trade_setting('big_trade_default')::integer, 200);
    if ps.user_id is not null and (ps.ask_all or (ps.big_trade_on and p_value >= big)) then
      if (select count(*) from public.parent_requests where user_id = g.parent and status = 'waiting') >= 5 then return jsonb_build_object('error', 'too_many_requests'); end if;
      insert into public.parent_requests (user_id, kind, what, label, gems) values (g.parent, 'trade', 'trade:' || l.id, left('Swap or buy: ' || replace(l.item, '_', ' ') || coalesce(' for ' || l.want_gems || ' gems', ' for ' || l.want_n || ' ' || replace(l.want_item, '_', ' ')), 80), coalesce(l.want_gems, 0)) returning id into rid;
      insert into public.trade_offers (listing, buyer, gems, item, n, data, request) values (l.id, g.id, coalesce(l.want_gems, 0), p_item, coalesce(p_n, 0), coalesce(p_data, '{}'::jsonb), rid) returning id into oid;
      update public.trade_listings set status = 'offer' where id = l.id;
      return jsonb_build_object('ask', true, 'offer', oid);
    end if;
  elsif p_value >= coalesce(public.trade_setting('big_trade_default'), 200) then
    return jsonb_build_object('error', 'connect');   -- no grown-up connected: a big trade cannot happen
  end if;
  return public.trade_finish(l.id, g.id, coalesce(l.want_gems, 0), p_item, p_n, p_data);
end $$;
-- A grown-up's answer to a trade request (from the portal): yes finishes it, no returns the buyer's gems or item
create or replace function public.trade_answer() returns trigger language plpgsql security definer set search_path = public as $$
declare o public.trade_offers;
begin
  if new.kind <> 'trade' or new.status = old.status then return new; end if;
  select * into o from public.trade_offers where request = new.id and status = 'waiting';
  if o.id is null then return new; end if;
  if new.status = 'yes' and (select status from public.trade_listings where id = o.listing) = 'offer' then
    perform public.trade_finish(o.listing, o.buyer, o.gems, o.item, o.n, o.data);
    update public.trade_offers set status = 'done' where id = o.id;
    insert into public.trade_owed (game, gems, reason, line) values (o.buyer, 0, 'trade', 'A grown-up said yes! Trade done.');
  elsif new.status in ('no', 'cancelled') then
    perform public.trade_return_offer(o.id, case when new.status = 'no' then 'A grown-up said not this time.' else '' end);
  end if;
  return new;
end $$;
create or replace function public.trade_return_offer(p_offer bigint, p_line text) returns void language plpgsql security definer set search_path = public as $$
declare o public.trade_offers;
begin
  update public.trade_offers set status = 'returned' where id = p_offer and status = 'waiting' returning * into o;
  if o.id is null then return; end if;
  if o.gems > 0 then insert into public.trade_owed (game, gems, reason, line) values (o.buyer, o.gems, 'trade_return', p_line);
  elsif o.item is not null then perform public.chest_send_to(o.buyer, o.item, o.n, o.data, 'trade_return'); if p_line <> '' then insert into public.trade_owed (game, gems, reason, line) values (o.buyer, 0, 'trade_return', p_line); end if; end if;
  update public.trade_listings set status = 'listed' where id = o.listing and status = 'offer';
end $$;
drop trigger if exists trade_answer_trigger on public.parent_requests;
create trigger trade_answer_trigger after update on public.parent_requests for each row execute function public.trade_answer();

-- ---- My games (part C): the family's games, and moving a thing to one of them (never gems; no fee; 50 a day a family) ----
create or replace function public.trade_family(p_game uuid, p_secret text) returns table(id uuid, name text, world text)
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query select t.id, t.name, t.world from public.trade_games t where t.id <> g.id and ((g.parent is not null and t.parent = g.parent) or (auth.uid() is not null and t.parent = auth.uid()) or (g.device_hash <> '' and t.device_hash = g.device_hash)) order by t.seen_at desc limit 30;
end $$;
create or replace function public.trade_move(p_game uuid, p_secret text, p_to uuid, p_item text, p_n integer, p_data jsonb, p_key text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; t public.trade_games; moved integer;
begin
  g := public.trade_game(p_game, p_secret);
  if not public.trade_key(p_key) then return true; end if;
  if p_item = 'gem' then raise exception 'no_gems'; end if;
  select * into t from public.trade_games where id = p_to;
  if t.id is null or t.id = g.id then raise exception 'no_game'; end if;
  if not ((g.parent is not null and t.parent = g.parent) or (g.device_hash <> '' and t.device_hash = g.device_hash)) then raise exception 'not_family'; end if;
  if coalesce(p_data ->> 'uid', '') <> '' and position(',' || (p_data ->> 'uid') || ',' in ',' || g.starter || ',') > 0 then raise exception 'starter'; end if;
  select coalesce(sum(n), 0) into moved from public.trade_log where kind = 'move' and (seller = g.id or (g.parent is not null and seller in (select id from public.trade_games where parent = g.parent))) and (at at time zone 'America/Toronto')::date = public.trade_today();
  if moved + p_n > coalesce(public.trade_setting('moves_per_day'), 50) then raise exception 'moves_today'; end if;
  perform public.chest_send_to(t.id, p_item, p_n, p_data, 'game_move');
  insert into public.trade_log (kind, seller, buyer, seller_name, buyer_name, world, item, n, data) values ('move', g.id, t.id, g.name, t.name, coalesce(g.world, ''), p_item, p_n, coalesce(p_data, '{}'::jsonb));
  return true;
end $$;
-- A grown-up adds or removes another world's code for a world's posts (up to 5; codes do not chain)
create or replace function public.trade_link_world(p_world text, p_code text, p_on boolean) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'grown_up_only'; end if;
  if p_code !~ '^[A-Za-z0-9]{4,8}$' or p_world !~ '^[A-Za-z0-9]{4,8}$' or p_code = p_world then raise exception 'bad_code'; end if;
  if not p_on then delete from public.trade_world_links where world = p_world and code = p_code; return true; end if;
  if (select count(*) from public.trade_world_links where world = p_world) >= 5 then raise exception 'too_many_codes'; end if;
  insert into public.trade_world_links (world, code) values (p_world, p_code) on conflict do nothing;
  return true;
end $$;
create or replace function public.trade_links(p_world text) returns setof text language sql stable security definer set search_path = public as $$
  select code from public.trade_world_links where world = p_world order by added_at $$;
-- A child's trade history (in My gems) and the parent portal's list
create or replace function public.trade_history(p_game uuid, p_secret text) returns setof public.trade_log
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  return query select * from public.trade_log where (seller = g.id or buyer = g.id) order by at desc limit 50;
end $$;
create or replace function public.parent_trades() returns setof public.trade_log language sql stable security definer set search_path = public as $$
  select l.* from public.trade_log l where auth.uid() is not null and (l.seller in (select id from public.trade_games where parent = auth.uid()) or l.buyer in (select id from public.trade_games where parent = auth.uid()))
  order by l.at desc limit 200 $$;

-- ---- Safety and balance (part E) ----
-- After every trade (and nightly for all): an item id in two places is hard evidence; a game sending lots of value to one
-- other game is only "worth a look"
create or replace function public.trade_check(p_game uuid) returns void language plpgsql security definer set search_path = public as $$
declare dup text;
begin
  select d.uid into dup from (
    select data ->> 'gid' as uid from public.trade_listings where game = p_game and status in ('listed', 'offer') and data ? 'gid'
    union all select data ->> 'gid' from public.chest_lines where game = p_game and data ? 'gid'
  ) d group by d.uid having count(*) > 1 limit 1;
  if dup is not null then
    update public.chest_lines set frozen = true where game = p_game and data ->> 'gid' = dup;
    update public.trade_games set frozen = true where id = p_game;
    insert into public.trade_alerts (kind, what, game) values ('hard', 'same item id ' || dup || ' in two places', p_game);
    insert into public.trade_pauses (level, key, why, by_whom) select 'world', coalesce(world, ''), 'automatic: item in two places', 'automatic' from public.trade_games where id = p_game and world is not null;
  end if;
  if (select count(distinct seller) from public.trade_log where buyer = p_game and at > now() - interval '1 day' and given_away > 100) >= 5 then
    insert into public.trade_alerts (kind, what, game) values ('look', 'many players sending value to one game', p_game);
  end if;
end $$;
-- The owner: pause and resume (a pause returns waiting offers), undo a trade within 30 days, lock the fee, see counts
create or replace function public.trade_pause(p_level text, p_key text, p_why text) returns bigint language plpgsql security definer set search_path = public as $$
declare id bigint; o record;
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  insert into public.trade_pauses (level, key, why) values (p_level, coalesce(p_key, ''), left(coalesce(p_why, ''), 200)) returning trade_pauses.id into id;
  for o in select f.id from public.trade_offers f join public.trade_listings l on l.id = f.listing where f.status = 'waiting'
    and (p_level = 'all' or (p_level = 'world' and l.world = p_key) or (p_level = 'game' and (l.game::text = p_key or f.buyer::text = p_key)) or (p_level = 'post' and l.world || '/' || l.post = p_key)) loop
    perform public.trade_return_offer(o.id, '');
  end loop;
  return id;
end $$;
create or replace function public.trade_resume(p_pause bigint) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  update public.trade_pauses set ended_at = now() where id = p_pause and ended_at is null;
  update public.chest_lines set frozen = false where frozen;
  update public.trade_games set frozen = false where frozen;
  return true;
end $$;
create or replace function public.trade_reverse(p_trade bigint, p_rest_both boolean) returns boolean language plpgsql security definer set search_path = public as $$
declare t public.trade_log;
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  update public.trade_log set reversed = true where id = p_trade and not reversed and kind in ('sale', 'swap') and at > now() - interval '30 days' returning * into t;
  if t.id is null then return false; end if;
  perform public.chest_send_to(t.seller, t.item, t.n, t.data, 'trade_return');
  if t.kind = 'sale' then
    insert into public.trade_owed (game, gems, reason, line) values (t.buyer, t.gems, 'trade_reversed', 'A trade was undone. Your gems are back.');
    insert into public.trade_owed (game, gems, reason, line) values (t.seller, -(t.gems - t.fee), 'trade_reversed', 'A trade was undone. Your thing is back in your Keeper''s chest.');
  else
    perform public.chest_send_to(t.buyer, t.swap_item, t.swap_n, t.swap_data, 'trade_return');
  end if;
  update public.trade_games set rest_until = now() + interval '7 days' where id = t.buyer or (p_rest_both and id = t.seller);
  insert into public.trade_log (kind, seller, buyer, seller_name, buyer_name, world, item, n, gems) values ('reversed', t.seller, t.buyer, t.seller_name, t.buyer_name, t.world, t.item, t.n, t.gems);
  return true;
end $$;
create or replace function public.trade_set(p_key text, p_value numeric) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  update public.trade_settings set value = p_value, changed_at = now() where key = p_key;
  insert into public.market_settings_log (key, old_value, new_value, who, auto) values ('trade_' || p_key, null, p_value, 'owner', false);
  return found;
end $$;
create or replace function public.trade_counts(p_days integer default 14) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.trade_is_owner() then raise exception 'owner_only'; end if;
  return jsonb_build_object(
    'per_day', (select coalesce(jsonb_agg(x order by x.day), '[]'::jsonb) from (select (at at time zone 'America/Toronto')::date as day, count(*) filter (where kind in ('sale', 'swap')) trades, count(*) filter (where kind = 'move') moves, coalesce(sum(gems) filter (where kind = 'sale'), 0) gems, coalesce(sum(fee), 0) fees from public.trade_log where at > now() - make_interval(days => p_days) group by 1) x),
    'listings', (select count(*) from public.trade_listings where status in ('listed', 'offer')),
    'shelves', (select count(distinct world || post) from public.trade_listings where status in ('listed', 'offer')),
    'chest_waiting', (select count(*) from public.chest_lines where space = 'waiting'),
    'alerts', (select coalesce(jsonb_agg(a order by a.at desc), '[]'::jsonb) from (select id, kind, what, at from public.trade_alerts where not done order by at desc limit 30) a),
    'pauses', (select coalesce(jsonb_agg(p order by p.at desc), '[]'::jsonb) from (select id, level, key, why, by_whom, at from public.trade_pauses where ended_at is null) p),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]'::jsonb) from (select id, kind, seller_name, buyer_name, world, item, gems, fee, reversed, at from public.trade_log order by at desc limit 30) r),
    'settings', (select jsonb_object_agg(key, value) from public.trade_settings));
end $$;

-- ---- Daily and weekly jobs ----
create or replace function public.trade_daily() returns void language plpgsql security definer set search_path = public as $$
declare l record; o record;
begin
  for l in select * from public.trade_listings where status = 'listed' and created_at < now() - make_interval(days => coalesce(public.trade_setting('shelf_days'), 7)::integer) loop
    update public.trade_listings set status = 'expired', ended_at = now() where id = l.id;
    perform public.chest_send_to(l.game, l.item, l.n, l.data, 'listing_expired');
  end loop;
  for o in select id from public.trade_offers where status = 'waiting' and created_at < now() - interval '3 days' loop perform public.trade_return_offer(o.id, ''); end loop;
  delete from public.trade_log where at < now() - interval '90 days';
  delete from public.trade_keys where at < now() - interval '30 days';
  delete from public.trade_rate where minute < now() - interval '1 hour';
  delete from public.trade_listings where status in ('sold', 'swapped', 'back', 'expired') and ended_at < now() - interval '90 days';
  for o in select id from public.trade_games loop perform public.trade_check(o.id); end loop;
end $$;
-- Weekly: the fee follows gems held per active player (the trimmed average in the snapshots), one step at most, 2 to 15%
create or replace function public.trade_weekly_fee() returns void language plpgsql security definer set search_path = public as $$
declare this_w numeric; last_w numeric; active integer; f numeric := public.trade_setting('fee_pct'); nf numeric;
begin
  if coalesce(public.trade_setting('fee_auto'), 1) = 0 then return; end if;
  select avg(held_avg), sum(sessions) into this_w, active from public.economy_snapshots where day > current_date - 7;
  select avg(held_avg) into last_w from public.economy_snapshots where day <= current_date - 7 and day > current_date - 14;
  if coalesce(active, 0) < 50 or this_w is null or last_w is null then return; end if;
  nf := case when this_w > last_w then f + 1 when this_w < last_w then f - 1 else f end;
  nf := greatest(coalesce(public.trade_setting('fee_min'), 2), least(coalesce(public.trade_setting('fee_max'), 15), nf));
  if nf <> f then
    update public.trade_settings set value = nf, changed_at = now() where key = 'fee_pct';
    insert into public.market_settings_log (key, old_value, new_value, who, auto) values ('trade_fee_pct', f, nf, 'automatic', true);
  end if;
end $$;
revoke all on function public.trade_daily() from public, anon, authenticated;
revoke all on function public.trade_weekly_fee() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname in ('trade_daily', 'trade_weekly_fee');
select cron.schedule('trade_daily', '50 5 * * *', $$select public.trade_daily()$$);
select cron.schedule('trade_weekly_fee', '10 6 * * 1', $$select public.trade_weekly_fee()$$);

-- The economy snapshot now counts trades and fees too
create or replace function public.economy_snapshot_trades(p_day date) returns void language sql security definer set search_path = public as $$
  update public.economy_snapshots s set traded = coalesce((select sum(gems) from public.trade_log where kind = 'sale' and (at at time zone 'America/Toronto')::date = p_day), 0),
    fees = coalesce((select sum(fee) from public.trade_log where kind in ('sale', 'swap') and (at at time zone 'America/Toronto')::date = p_day), 0) where s.day = p_day $$;
select cron.unschedule(jobid) from cron.job where jobname = 'economy_snapshot_trades';
select cron.schedule('economy_snapshot_trades', '25 5 * * *', $$select public.economy_snapshot_trades(((now() at time zone 'America/Toronto') - interval '1 day')::date)$$);

-- Who may call what: games (anon or signed in) call the game functions with their id and secret; the owner functions check
-- the owner's account; the parent functions read only the signed-in grown-up's games
do $$ declare f text; begin
  foreach f in array array['trade_register(text,text,text,text,text)', 'trade_hello(uuid,text,text,text)', 'chest_list(uuid,text)', 'chest_take(uuid,text,bigint)',
    'chest_put(uuid,text,text,integer,jsonb,text,text,text)', 'trade_list_put(uuid,text,text,text,text,integer,jsonb,integer,text,integer,integer,text)',
    'trade_shelf(uuid,text,text,text,integer)', 'trade_mine(uuid,text)', 'trade_take_back(uuid,text,bigint)', 'trade_buy(uuid,text,bigint,text,integer,jsonb,integer,text)',
    'trade_family(uuid,text)', 'trade_move(uuid,text,uuid,text,integer,jsonb,text)', 'trade_history(uuid,text)', 'trade_links(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['trade_link_world(text,text,boolean)', 'parent_trades()', 'trade_pause(text,text,text)', 'trade_resume(bigint)', 'trade_reverse(bigint,boolean)', 'trade_set(text,numeric)', 'trade_counts(integer)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['trade_game(uuid,text)', 'trade_key(text)', 'chest_send_to(uuid,text,integer,jsonb,text)', 'trade_return_offer(bigint,text)', 'trade_check(uuid)', 'trade_given_today(uuid)', 'economy_snapshot_trades(date)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
