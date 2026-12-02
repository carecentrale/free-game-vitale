-- 0036: the grown-up PIN's reset by support (SPEC-061, game 0.6.146). Approved by Nick on 1 Dec 2026 (spec question 6:
-- the record grownup_gate, the owner's admin card that makes unlock codes, the live database change for it) and the
-- EPIC-4 build of 2 Dec 2026 ("go ahead").
-- The PIN itself never reaches the database: it is kept on the device only. Here only the codes of a reset:
--   pin_resets: one row per reset code the owner answered. The reset code and the unlock code are kept as SHA-256 hashes
--   only (never the codes); when it was made, by whom ('owner'), when it was used, and wrong tries. No device, no player,
--   no email address. Row-level security on with no policies: only the three functions below reach it.
--   pin_unlock_make(reset)          the owner's account only: makes a new random unlock code for a reset code (a new
--                                   one replaces an older answer for the same reset code) and returns it once.
--   pin_unlock_check(resets, unlock) anyone (the game, before any sign-in): 'ok' once, for a matching reset code made
--                                   within the owner's gate_days (market_settings, 7 to start); 'used', 'old' or 'no'.
--                                   After 10 wrong tries a reset code answers 'no' for good (a new one must be emailed).
--   pin_resets_recent()             the owner's account only: made and used times of the last 50 (never a code).
-- A random unlock code kept on the server (as a hash) does what the spec's "made with a secret never in the game" asks:
-- it cannot be worked out from the game's code, and no secret has to be set up.
create table if not exists public.pin_resets (
  id bigint generated always as identity primary key,
  reset_hash text not null unique check (reset_hash ~ '^[0-9a-f]{64}$'),
  unlock_hash text not null check (unlock_hash ~ '^[0-9a-f]{64}$'),
  made_at timestamptz not null default now(),
  made_by text not null default 'owner' check (made_by in ('owner')),
  used_at timestamptz,
  tries int not null default 0
);
alter table public.pin_resets enable row level security;
revoke all on public.pin_resets from anon, authenticated;

create or replace function public.pin_unlock_make(p_reset text) returns text
  language plpgsql security definer set search_path = public as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  r text := upper(regexp_replace(coalesce(p_reset, ''), '[^A-Za-z0-9]', '', 'g'));
  b bytea := extensions.gen_random_bytes(8);
  u text := '';
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  if r !~ '^[A-Z0-9]{8}$' then return null; end if;
  for i in 0..7 loop u := u || substr(abc, (get_byte(b, i) % 32) + 1, 1); end loop;
  insert into public.pin_resets (reset_hash, unlock_hash)
    values (encode(extensions.digest(r, 'sha256'), 'hex'), encode(extensions.digest(u, 'sha256'), 'hex'))
    on conflict (reset_hash) do update set unlock_hash = excluded.unlock_hash, made_at = now(), used_at = null, tries = 0;
  return u;
end $$;

create or replace function public.pin_unlock_check(p_resets text[], p_unlock text) returns text
  language plpgsql security definer set search_path = public as $$
declare
  days int := coalesce((select value::int from public.market_settings where key = 'gate_days'), 7);
  u text := upper(regexp_replace(coalesce(p_unlock, ''), '[^A-Za-z0-9]', '', 'g'));
  hashes text[];
  pr public.pin_resets;
begin
  if u !~ '^[A-Z0-9]{8}$' or p_resets is null or cardinality(p_resets) = 0 or cardinality(p_resets) > 5 then return 'no'; end if;
  select array_agg(encode(extensions.digest(upper(x), 'sha256'), 'hex')) into hashes from unnest(p_resets) x where x ~ '^[A-Za-z0-9]{8}$';
  if hashes is null then return 'no'; end if;
  -- the reset code this unlock code belongs to, if any
  select * into pr from public.pin_resets where reset_hash = any(hashes) and unlock_hash = encode(extensions.digest(u, 'sha256'), 'hex') limit 1;
  if not found then
    update public.pin_resets set tries = tries + 1 where reset_hash = any(hashes);
    return 'no';
  end if;
  if pr.tries >= 10 then return 'no'; end if;
  if pr.used_at is not null then return 'used'; end if;
  if pr.made_at < now() - make_interval(days => days) then return 'old'; end if;
  update public.pin_resets set used_at = now() where id = pr.id;
  return 'ok';
end $$;

create or replace function public.pin_resets_recent() returns table (made_at timestamptz, used_at timestamptz)
  language sql security definer set search_path = public as $$
  select made_at, used_at from public.pin_resets
  where coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com'
  order by made_at desc limit 50
$$;

revoke all on function public.pin_unlock_make(text) from public;
revoke all on function public.pin_unlock_check(text[], text) from public;
revoke all on function public.pin_resets_recent() from public;
grant execute on function public.pin_unlock_make(text) to authenticated;
grant execute on function public.pin_unlock_check(text[], text) to anon, authenticated;
grant execute on function public.pin_resets_recent() to authenticated;
