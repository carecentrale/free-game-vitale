-- 0023: Market foundation (SPEC-050 part K, game 0.6.109). Written 29 Nov 2026; NOT applied until Nick says yes in chat.
-- What it does, in plain words:
-- 1. server_now(): the database's clock, so timed things in the game (missions, the daily selling reset, the teleport wait)
--    cannot be cheated by moving the device clock. Anyone may ask; it returns the time only.
-- 2. gem_grant_claims and claim_grant(key): every gem gift from the server (a Supporter chest, a share reward, a later store
--    item) carries a one-time key. The first time a key is claimed the function says yes; every later time, from any device or
--    a restored cloud save, it says no, so the same gift is never added twice. Only signed-in grown-up accounts may claim
--    (children never sign in). The table holds the key and the time only: nothing about any player. Nobody can read it.
-- 3. market_catalog: the owner's list of goods (looks, colours, power-ups, upgrades, castle projects, mission rewards,
--    selling values): id, part, name text id, currency (gems to start), price (base and growth per step), unlock rule, on or
--    off. Everyone reads it (the game shows the shop from it); only the owner's account changes it. Starts empty: each part
--    of the Market adds its rows when it ships.

create or replace function public.server_now() returns timestamptz
  language sql stable as $$ select now() $$;
revoke all on function public.server_now() from public;
grant execute on function public.server_now() to anon, authenticated;

create table if not exists public.gem_grant_claims (
  key text primary key check (char_length(key) between 1 and 80),
  claimed_at timestamptz not null default now()
);
alter table public.gem_grant_claims enable row level security;
revoke all on public.gem_grant_claims from anon, authenticated;

create or replace function public.claim_grant(p_key text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or p_key is null or char_length(p_key) not between 1 and 80 then return false; end if;
  insert into public.gem_grant_claims (key) values (p_key) on conflict (key) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function public.claim_grant(text) from public, anon;
grant execute on function public.claim_grant(text) to authenticated;

create table if not exists public.market_catalog (
  id text primary key check (id ~ '^[a-z0-9_]{1,40}$'),
  part text not null check (char_length(part) between 1 and 20),
  name_id text not null check (char_length(name_id) between 1 and 60),
  currency text not null default 'gem' check (char_length(currency) between 1 and 40),
  base integer not null check (base >= 0),
  growth numeric not null default 1 check (growth >= 1 and growth <= 10),
  steps integer not null default 1 check (steps between 1 and 50),
  unlock text not null default '' check (char_length(unlock) <= 80),
  is_on boolean not null default true,
  changed_at timestamptz not null default now()
);
alter table public.market_catalog enable row level security;
revoke all on public.market_catalog from anon, authenticated;
grant select on public.market_catalog to anon, authenticated;
grant insert, update, delete on public.market_catalog to authenticated;
create policy "everyone reads the catalog" on public.market_catalog for select to anon, authenticated using (true);
create policy "owner changes the catalog" on public.market_catalog for all to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com') with check ((auth.jwt() ->> 'email') = 'yammay@gmail.com');
