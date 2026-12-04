-- 0044: Supporter packages (SPEC-083 v2, EPIC-7; game 0.6.160). Built on the purchase engine (0043): no purchase code here.
-- Approved by Nick on 3 Dec 2026 at 22:42 (the hand-off "SPEC-079 to SPEC-083", approved with its database changes).
-- Builder question 3: the table is called supporters (0008_guardian_packages was never applied and is not used).
-- Nothing about a child: grown-up account, states, dates, a free-grant reason from a list; chests as counts per player
-- (the player is a scrambled code of the hero's random id, the same id the game already uses for one-time gem keys).
-- 1. supporter_now(u): 'lifetime' (a paid Supporter Lifetime, not refunded) wins over 'monthly' (Supporter Monthly with
--    benefits: active, grace, or cancelled to the end of the paid month), which wins over 'free' (the owner's grant).
-- 2. supporters: one row per grown-up who is or was a Supporter: the owner's free grant (reason cost, school, tester,
--    other; end date or none), when Supporter ended, and until when the extra saves are held (sup_hold days, 365).
-- 3. supporter_heroes and supporter_chests: the daily chest. A player counts from the day after the game first asks
--    ("from the next day"); Monthly's unopened days build up while subscribed (sup_buildup 1, no limit); Lifetime's and
--    free Supporter's do not. Days are the server's days (Toronto). A refund marks the chests opened in that paid period
--    taken back; the game takes their gems back with back:<key>, never below zero.
-- 4. cloud_save_slots: up to sup_slots (10) extra cloud saves for Supporters; locked when Supporter ends, deleted after
--    the hold (notes in Activity 30 and 7 days before: hold_until is shown). Delete my data deletes them (cascade).
-- 5. The owner's numbers are market_settings (who, when, Undo, chart marker): sup_chest 50, sup_buildup 1, sup_slots 10,
--    sup_history 180, sup_hold 365; the Lifetime first gift and the talks are the products' rows (0043).
-- 6. supporter_daily (05:45 UTC): starts and ends holds, ends a free grant once a purchase covers the family, deletes
--    saves past their hold. engine_take_back (0043) now also takes back the chests of a refunded Supporter period.

create table if not exists public.supporters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  free_reason text check (free_reason in ('cost', 'school', 'tester', 'other')),
  free_from timestamptz,
  free_until timestamptz,
  free_ended_at timestamptz,
  ended_at timestamptz,
  hold_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.supporters enable row level security;
revoke all on public.supporters from anon, authenticated;

create table if not exists public.supporter_heroes (
  user_id uuid not null references auth.users(id) on delete cascade,
  hero_hash text not null check (hero_hash ~ '^[0-9a-f]{64}$'),
  first_day date not null,
  last_day date,
  primary key (user_id, hero_hash)
);
alter table public.supporter_heroes enable row level security;
revoke all on public.supporter_heroes from anon, authenticated;

create table if not exists public.supporter_chests (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  hero_hash text not null,
  day date not null,
  days integer not null check (days >= 1),
  gems integer not null check (gems >= 0),
  grant_key text not null unique,
  opened_at timestamptz not null default now(),
  taken_back_at timestamptz
);
create index if not exists supporter_chests_user on public.supporter_chests (user_id, opened_at);
alter table public.supporter_chests enable row level security;
revoke all on public.supporter_chests from anon, authenticated;

create table if not exists public.cloud_save_slots (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot integer not null check (slot between 1 and 50),
  save text not null check (char_length(save) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);
alter table public.cloud_save_slots enable row level security;
revoke all on public.cloud_save_slots from anon, authenticated;

-- ---- 1. Is this family a Supporter? ----
create or replace function public.supporter_now(u uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare life timestamptz; mon public.subscriptions; f public.supporters; since timestamptz;
begin
  if u is null then return null; end if;
  select min(paid_at) into life from public.purchases where user_id = u and product_id = 'supporter_lifetime' and state in ('paid', 'refund_asked');
  select * into mon from public.subscriptions s where s.user_id = u and s.product_id = 'supporter_monthly' and public.sub_benefits(s) order by s.expires_at desc nulls last limit 1;
  select * into f from public.supporters where user_id = u;
  if life is not null then
    return jsonb_build_object('kind', 'lifetime', 'since', life, 'both', mon.token_hash is not null);
  end if;
  if mon.token_hash is not null then
    select min(paid_at) into since from public.purchases where user_id = u and product_id = 'supporter_monthly' and state in ('paid', 'refund_asked')
      and paid_at > coalesce(f.ended_at, '-infinity'::timestamptz);
    return jsonb_build_object('kind', 'monthly', 'since', coalesce(since, mon.updated_at), 'until', mon.expires_at, 'state', mon.state);
  end if;
  if f.free_from is not null and f.free_from <= now() and f.free_ended_at is null and (f.free_until is null or f.free_until > now()) then
    return jsonb_build_object('kind', 'free', 'since', f.free_from, 'until', f.free_until);
  end if;
  return jsonb_build_object('kind', null, 'hold_until', f.hold_until);
end $$;

-- For the game and the website: this grown-up's Supporter state, extra save slots and history days
create or replace function public.supporter_mine() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else public.supporter_now(auth.uid()) || jsonb_build_object(
    'slots', public.gate_num('sup_slots', 10)::int, 'history', public.gate_num('sup_history', 180)::int,
    'hold_until', (select hold_until from public.supporters where user_id = auth.uid()),
    'saved', (select coalesce(jsonb_agg(jsonb_build_object('slot', slot, 'at', updated_at, 'world', substring(save from '"worldId":"([A-Za-z0-9-]{1,40})"')) order by slot), '[]')
              from public.cloud_save_slots where user_id = auth.uid())) end $$;

-- ---- 3. The daily chest ----
-- The game asks with the hero's random id (scrambled here). Answers { gems, days, key } when a chest is waiting, { none }
-- when not (or not a Supporter). Opening is once per hero and day: a second call the same day gives nothing.
create or replace function public.supporter_chest_open(p_hero text) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); s jsonb; h text; today date := (now() at time zone 'America/Toronto')::date; r public.supporter_heroes;
  since date; n int; g int := public.gate_num('sup_chest', 50)::int; k text;
begin
  if u is null or coalesce(p_hero, '') !~ '^[a-z0-9]{6,40}$' then return jsonb_build_object('none', true); end if;
  s := public.supporter_now(u);
  if s ->> 'kind' is null then return jsonb_build_object('none', true); end if;
  h := encode(extensions.digest('hero:' || p_hero, 'sha256'), 'hex');
  select * into r from public.supporter_heroes where user_id = u and hero_hash = h for update;
  if not found then
    insert into public.supporter_heroes (user_id, hero_hash, first_day) values (u, h, today);   -- a new player: from the next day
    return jsonb_build_object('none', true, 'from', today + 1);
  end if;
  if r.first_day >= today or r.last_day >= today then return jsonb_build_object('none', true); end if;
  if s ->> 'kind' = 'monthly' and public.gate_num('sup_buildup', 1) = 1 then
    since := greatest(coalesce(r.last_day, r.first_day) + 1, r.first_day + 1, ((s ->> 'since')::timestamptz at time zone 'America/Toronto')::date);
    n := greatest(1, today - since + 1);
  else
    n := 1;
  end if;
  k := 'supchest:' || substr(h, 1, 16) || ':' || to_char(today, 'YYYYMMDD');
  insert into public.supporter_chests (user_id, hero_hash, day, days, gems, grant_key) values (u, h, today, n, n * g, k);
  update public.supporter_heroes set last_day = today where user_id = u and hero_hash = h;
  insert into public.game_events (kind, version, detail) values ('supporter_chest_opened', 'server', n::text || ' day' || case when n = 1 then '' else 's' end);
  return jsonb_build_object('gems', n * g, 'days', n, 'key', k);
end $$;

-- The game: chests of this grown-up taken back after a refund (the game takes back their gems once, with back:<key>)
create or replace function public.supporter_chests_back() returns table (grant_key text, gems integer) language sql stable security definer set search_path = public as $$
  select grant_key, gems from public.supporter_chests where user_id = auth.uid() and taken_back_at is not null $$;

-- ---- 4. Extra cloud saves ----
create or replace function public.supporter_slot_put(p_slot integer, p_save text) returns text language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then return 'signin'; end if;
  if public.supporter_now(u) ->> 'kind' is null then return 'locked'; end if;
  if p_slot is null or p_slot < 1 or p_slot > public.gate_num('sup_slots', 10) then return 'slot'; end if;
  if p_save is null or char_length(p_save) > 200000 then return 'size'; end if;
  insert into public.cloud_save_slots (user_id, slot, save) values (u, p_slot, p_save)
    on conflict (user_id, slot) do update set save = excluded.save, updated_at = now();
  return 'ok';
end $$;
create or replace function public.supporter_slot_get(p_slot integer) returns text language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or public.supporter_now(auth.uid()) ->> 'kind' is null then return null; end if;   -- locked
  return (select save from public.cloud_save_slots where user_id = auth.uid() and slot = p_slot);
end $$;
-- deleting your own saves is always allowed (a privacy right, never paid)
create or replace function public.supporter_slot_drop(p_slot integer) returns boolean language sql security definer set search_path = public as $$
  with d as (delete from public.cloud_save_slots where user_id = auth.uid() and slot = p_slot returning 1) select exists (select 1 from d) $$;

-- ---- 2. The owner's free Supporter ----
create or replace function public.supporter_free_set(p_email text, p_until date, p_reason text) returns text language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return 'owner'; end if;
  if p_reason not in ('cost', 'school', 'tester', 'other') then return 'reason'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email)) and not coalesce(is_anonymous, false) limit 1;
  if u is null then return 'not_found'; end if;
  insert into public.supporters (user_id, free_reason, free_from, free_until, free_ended_at)
    values (u, p_reason, now(), case when p_until is null then null else (p_until + 1)::timestamp at time zone 'America/Toronto' end, null)
    on conflict (user_id) do update set free_reason = excluded.free_reason, free_from = excluded.free_from, free_until = excluded.free_until,
      free_ended_at = null, ended_at = null, hold_until = null, updated_at = now();
  insert into public.game_events (kind, version, detail) values ('supporter_free', 'server', 'granted ' || p_reason);
  return 'ok';
end $$;
create or replace function public.supporter_free_end(p_email text) returns text language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return 'owner'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  update public.supporters set free_ended_at = now(), updated_at = now() where user_id = u and free_from is not null and free_ended_at is null;
  if not found then return 'not_found'; end if;
  insert into public.game_events (kind, version, detail) values ('supporter_free', 'server', 'ended');
  return 'ok';
end $$;
-- The owner's Supporters card: counts, and the free grants with their account address (owner only)
create or replace function public.supporters_owner() returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then null else jsonb_build_object(
    'lifetime', (select count(distinct user_id) from public.purchases where product_id = 'supporter_lifetime' and state in ('paid', 'refund_asked')),
    'monthly', (select count(distinct user_id) from public.subscriptions s where s.product_id = 'supporter_monthly' and public.sub_benefits(s)),
    'free', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'reason', s.free_reason, 'from', s.free_from, 'until', s.free_until,
                'ended', s.free_ended_at) order by s.free_from desc), '[]')
             from public.supporters s join auth.users u on u.id = s.user_id where s.free_from is not null),
    'held', (select count(*) from public.supporters where hold_until is not null)) end $$;

-- ---- 6. Daily: holds, overlaps, deletion after the hold ----
create or replace function public.supporter_daily() returns integer language plpgsql security definer set search_path = public as $$
declare r record; k text; n int := 0;
begin
  -- everyone who is or was a Supporter, or keeps extra saves
  insert into public.supporters (user_id)
    select distinct user_id from (
      select user_id from public.cloud_save_slots union select user_id from public.subscriptions where product_id = 'supporter_monthly'
      union select user_id from public.purchases where product_id in ('supporter_monthly', 'supporter_lifetime')) x
    where user_id is not null on conflict (user_id) do nothing;
  for r in select * from public.supporters loop
    k := public.supporter_now(r.user_id) ->> 'kind';
    if k is null and r.ended_at is null then
      update public.supporters set ended_at = now(), hold_until = now() + make_interval(days => public.gate_num('sup_hold', 365)::int), updated_at = now() where user_id = r.user_id;
    elsif k is not null and r.ended_at is not null then
      update public.supporters set ended_at = null, hold_until = null, updated_at = now() where user_id = r.user_id;
    end if;
    -- a purchase covers the family: the free grant ends
    if k in ('lifetime', 'monthly') and r.free_from is not null and r.free_ended_at is null then
      update public.supporters set free_ended_at = now(), updated_at = now() where user_id = r.user_id;
    end if;
  end loop;
  with d as (delete from public.cloud_save_slots c using public.supporters s
             where s.user_id = c.user_id and s.hold_until is not null and s.hold_until < now() returning 1)
  select count(*) into n from d;
  update public.supporters set hold_until = null where hold_until is not null and hold_until < now();
  return n;
end $$;

-- ---- engine_take_back (0043) now also takes back the chests of a refunded Supporter period ----
create or replace function public.engine_take_back(p_purchase bigint) returns integer language plpgsql security definer set search_path = public as $$
declare g record; n int := 0; p public.purchases; nxt timestamptz;
begin
  for g in update public.family_grants set taken_back_at = now() where purchase_id = p_purchase and taken_back_at is null returning * loop
    n := n + 1;
    if g.talks > 0 and g.user_id is not null then
      update public.talk_balances set bank = greatest(0, bank - g.talks), updated_at = now() where user_id = g.user_id;
    end if;
  end loop;
  select * into p from public.purchases where id = p_purchase;
  if p.user_id is not null and p.paid_at is not null and p.product_id in ('supporter_monthly', 'supporter_lifetime') then
    select min(paid_at) into nxt from public.purchases where user_id = p.user_id and product_id = p.product_id and paid_at > p.paid_at;
    update public.supporter_chests set taken_back_at = now()
      where user_id = p.user_id and taken_back_at is null and opened_at >= p.paid_at and opened_at < coalesce(nxt, now());
  end if;
  return n;
end $$;

revoke all on function public.supporter_now(uuid), public.supporter_mine(), public.supporter_chest_open(text), public.supporter_chests_back(),
  public.supporter_slot_put(integer, text), public.supporter_slot_get(integer), public.supporter_slot_drop(integer),
  public.supporter_free_set(text, date, text), public.supporter_free_end(text), public.supporters_owner(), public.supporter_daily(),
  public.engine_take_back(bigint) from public, anon, authenticated;
grant execute on function public.supporter_mine(), public.supporter_chest_open(text), public.supporter_chests_back(), public.supporter_slot_put(integer, text),
  public.supporter_slot_get(integer), public.supporter_slot_drop(integer), public.supporter_free_set(text, date, text), public.supporter_free_end(text),
  public.supporters_owner() to authenticated;
grant execute on function public.supporter_now(uuid), public.engine_take_back(bigint) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'supporter_daily';
select cron.schedule('supporter_daily', '45 5 * * *', $job$ select public.supporter_daily(); $job$);

-- ---- 7. Is a chest waiting? (applied as a second part, 0044_supporters_peek) ----
-- The game asks when the hero comes into the world, to show the chest; it opens nothing. A new player is noted here too
-- (the chest comes from the next day).
create or replace function public.supporter_chest_peek(p_hero text) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); h text; today date := (now() at time zone 'America/Toronto')::date; r public.supporter_heroes;
begin
  if u is null or coalesce(p_hero, '') !~ '^[a-z0-9]{6,40}$' or public.supporter_now(u) ->> 'kind' is null then return jsonb_build_object('waiting', false); end if;
  h := encode(extensions.digest('hero:' || p_hero, 'sha256'), 'hex');
  select * into r from public.supporter_heroes where user_id = u and hero_hash = h;
  if not found then
    insert into public.supporter_heroes (user_id, hero_hash, first_day) values (u, h, today) on conflict do nothing;
    return jsonb_build_object('waiting', false, 'from', today + 1);
  end if;
  return jsonb_build_object('waiting', r.first_day < today and (r.last_day is null or r.last_day < today));
end $$;
revoke all on function public.supporter_chest_peek(text) from public, anon, authenticated;
grant execute on function public.supporter_chest_peek(text) to authenticated;
