-- 0040: a real grown-up check before the PIN, and a stronger check for money (SPEC-079 v4, EPIC-4; game 0.6.156).
-- Approved by Nick on 3 Dec 2026 at 22:42 (the hand-off "SPEC-079 to SPEC-083", approved with its database changes).
-- Nothing here is about a child. Codes are kept only as SHA-256 hashes.
--
-- 1. pin_devices: a random device code (made on the device, kept here only as a hash) linked to the grown-up account that
--    signed in behind the PIN on that device. It lets "Email me a code" reach that grown-up's own sign-in address, and lets
--    the parent portal's "Reset a game's grown-up PIN" check that the device is theirs. pin_device_link: the signed-in
--    grown-up only, for their own account.
-- 2. pin_reset_codes: each reset code a device shows (hash) with its device (hash) and one yes or no: does that device
--    have a grown-up account? The owner's PIN reset card shows the yes or no (pin_reset_linked, owner only).
--    pin_portal_unlock: in the parent portal (signed in, with the second step), a reset code from a device linked to this
--    grown-up becomes an unlock code (pin_resets, made_by 'portal'), checked by the game with pin_unlock_check as before.
-- 3. pin_email_codes: the emailed 6-digit code (hash only), for one device, once, for gate_email_min minutes; at most
--    gate_email_hour emails a device an hour. Made only by the server function grownup-pin (service role); checked by the
--    game with pin_email_check.
-- 4. money_steps: the money level. The game (or the website) starts a step (money_step_begin) and the grown-up signs in
--    again; money_step_finish reads the sign-in time from the signed sign-in token (amr timestamps), so a sign-in cannot be
--    faked on the device: it must be after the step started (gate_money_fresh 0: every time). money_step_pin: the PIN only,
--    when the grown-up turned on Fewer requests within my budget and the purchase keeps the month within the budget.
-- 5. Monthly budget for real money: parent_settings gets money_budget (cents, null: no budget), money_currency,
--    money_fewer and money_tz. A trigger refuses a first budget, a higher budget or Fewer requests turned on unless this
--    grown-up finished a money step by signing in again in the last 10 minutes (the step is used up); lowering needs
--    nothing more. Every change goes into parent_changes (the change history with Undo).
-- 6. money_spent_month / money_status: spent and left this calendar month in the grown-up's time zone. Spent is 0 until the
--    purchase record exists (SPEC-080 replaces money_spent_month).
-- 7. The owner's numbers are market_settings rows (who, when, undo, chart marker): gate_words 3, gate_word_lo 11,
--    gate_word_hi 99, gate_words_tries 3, gate_words_rest 5, gate_money_fresh 0, gate_budget_max 200, gate_email_min 15,
--    gate_email_hour 3. The ones the database needs are read here with defaults.

create or replace function public.gate_num(k text, d numeric) returns numeric language sql stable set search_path = public as $$
  select coalesce((select value from public.market_settings where key = k), d) $$;
create or replace function public.gate_sha(t text) returns text language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(t, 'sha256'), 'hex') $$;

-- ---- 1. Devices linked to a grown-up ----
create table if not exists public.pin_devices (
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  linked_at timestamptz not null default now(),
  primary key (device_hash, user_id)
);
alter table public.pin_devices enable row level security;
revoke all on public.pin_devices from anon, authenticated;

create or replace function public.pin_device_link(p_device text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then return false; end if;
  if coalesce(p_device, '') !~ '^[0-9a-f]{32,64}$' then return false; end if;
  insert into public.pin_devices (device_hash, user_id) values (public.gate_sha(p_device), auth.uid())
    on conflict (device_hash, user_id) do update set linked_at = now();
  return true;
end $$;

-- ---- 2. Reset codes shown on a device ----
create table if not exists public.pin_reset_codes (
  reset_hash text primary key check (reset_hash ~ '^[0-9a-f]{64}$'),
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  linked boolean not null,
  made_at timestamptz not null default now()
);
alter table public.pin_reset_codes enable row level security;
revoke all on public.pin_reset_codes from anon, authenticated;

create or replace function public.pin_reset_note(p_device text, p_reset text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare
  d text; r text := upper(regexp_replace(coalesce(p_reset, ''), '[^A-Za-z0-9]', '', 'g')); l boolean;
begin
  if coalesce(p_device, '') !~ '^[0-9a-f]{32,64}$' or r !~ '^[A-Z0-9]{8}$' then return false; end if;
  d := public.gate_sha(p_device);
  if (select count(*) from public.pin_reset_codes where device_hash = d and made_at > now() - interval '1 day') >= 20 then
    return exists (select 1 from public.pin_devices where device_hash = d);
  end if;
  l := exists (select 1 from public.pin_devices where device_hash = d);
  insert into public.pin_reset_codes (reset_hash, device_hash, linked) values (public.gate_sha(r), d, l)
    on conflict (reset_hash) do update set linked = excluded.linked, device_hash = excluded.device_hash;
  delete from public.pin_reset_codes where made_at < now() - interval '30 days';
  return l;
end $$;

-- the owner's card: does the device that showed this reset code have a grown-up account? ('yes', 'no', 'unknown')
create or replace function public.pin_reset_linked(p_reset text) returns text
  language sql stable security definer set search_path = public as $$
  select case when coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then null
    else coalesce((select case when linked then 'yes' else 'no' end from public.pin_reset_codes
      where reset_hash = public.gate_sha(upper(regexp_replace(coalesce(p_reset, ''), '[^A-Za-z0-9]', '', 'g')))), 'unknown') end $$;

alter table public.pin_resets drop constraint if exists pin_resets_made_by_check;
alter table public.pin_resets add constraint pin_resets_made_by_check check (made_by in ('owner', 'portal'));

-- the parent portal's "Reset a game's grown-up PIN": an unlock code for a reset code from a device linked to this grown-up
create or replace function public.pin_portal_unlock(p_reset text) returns text
  language plpgsql security definer set search_path = public as $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  r text := upper(regexp_replace(coalesce(p_reset, ''), '[^A-Za-z0-9]', '', 'g'));
  b bytea := extensions.gen_random_bytes(8);
  u text := '';
  rc public.pin_reset_codes;
begin
  if auth.uid() is null or not public.step2_ok() then return 'sign_in'; end if;
  if r !~ '^[A-Z0-9]{8}$' then return 'not_linked'; end if;
  select * into rc from public.pin_reset_codes where reset_hash = public.gate_sha(r);
  if not found or not exists (select 1 from public.pin_devices where device_hash = rc.device_hash and user_id = auth.uid()) then return 'not_linked'; end if;
  for i in 0..7 loop u := u || substr(abc, (get_byte(b, i) % 32) + 1, 1); end loop;
  insert into public.pin_resets (reset_hash, unlock_hash, made_by)
    values (public.gate_sha(r), public.gate_sha(u), 'portal')
    on conflict (reset_hash) do update set unlock_hash = excluded.unlock_hash, made_at = now(), used_at = null, tries = 0, made_by = 'portal';
  return u;
end $$;

-- ---- 3. Emailed codes ----
create table if not exists public.pin_email_codes (
  id bigint generated always as identity primary key,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  made_at timestamptz not null default now(),
  used_at timestamptz,
  tries int not null default 0
);
create index if not exists pin_email_codes_device on public.pin_email_codes (device_hash, made_at desc);
alter table public.pin_email_codes enable row level security;
revoke all on public.pin_email_codes from anon, authenticated;

-- the server function grownup-pin only (service role): 'limit', 'none' (no grown-up on this device) or the user id to email
create or replace function public.pin_email_make(p_device text, p_code_hash text) returns text
  language plpgsql security definer set search_path = public as $$
declare d text; u uuid;
begin
  if coalesce(p_device, '') !~ '^[0-9a-f]{32,64}$' or coalesce(p_code_hash, '') !~ '^[0-9a-f]{64}$' then return 'none'; end if;
  d := public.gate_sha(p_device);
  select user_id into u from public.pin_devices where device_hash = d order by linked_at desc limit 1;
  if u is null then return 'none'; end if;
  if (select count(*) from public.pin_email_codes where device_hash = d and made_at > now() - interval '1 hour') >= public.gate_num('gate_email_hour', 3) then return 'limit'; end if;
  insert into public.pin_email_codes (device_hash, user_id, code_hash) values (d, u, p_code_hash);
  delete from public.pin_email_codes where made_at < now() - interval '1 day';
  return u::text;
end $$;

-- the game: 'ok' once, for this device's newest code, within gate_email_min minutes; 'used', 'old' or 'no'
create or replace function public.pin_email_check(p_device text, p_code text) returns text
  language plpgsql security definer set search_path = public as $$
declare d text; c public.pin_email_codes; code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
begin
  if coalesce(p_device, '') !~ '^[0-9a-f]{32,64}$' or code !~ '^[0-9]{6}$' then return 'no'; end if;
  d := public.gate_sha(p_device);
  select * into c from public.pin_email_codes where device_hash = d order by made_at desc limit 1;
  if not found then return 'no'; end if;
  if c.used_at is not null then return 'used'; end if;
  if c.made_at < now() - make_interval(mins => public.gate_num('gate_email_min', 15)::int) then return 'old'; end if;
  if c.tries >= 5 then return 'no'; end if;
  if c.code_hash <> public.gate_sha(d || ':' || code) then
    update public.pin_email_codes set tries = tries + 1 where id = c.id;
    return 'no';
  end if;
  update public.pin_email_codes set used_at = now() where id = c.id;
  return 'ok';
end $$;

-- ---- 4. The money level ----
create table if not exists public.money_steps (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  started_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete cascade,
  done_at timestamptz,
  how text check (how in ('signin', 'pin')),
  used_at timestamptz
);
alter table public.money_steps enable row level security;
revoke all on public.money_steps from anon, authenticated;

create or replace function public.money_step_begin() returns text
  language plpgsql security definer set search_path = public as $$
declare t text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  insert into public.money_steps (token_hash) values (public.gate_sha(t));
  delete from public.money_steps where started_at < now() - interval '1 day';
  return t;
end $$;

-- the newest sign-in time in this sign-in token (seconds), from the signed amr claim: it cannot be set on the device
create or replace function public.money_signin_at() returns bigint language sql stable set search_path = public as $$
  select max((a ->> 'timestamp')::bigint) from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
  where jsonb_typeof(a) = 'object' and a ->> 'method' in ('oauth', 'otp', 'magiclink', 'password', 'email/signup', 'mfa/totp') $$;

-- after the grown-up signed in again: 'ok', 'old' (the sign-in was before the step) or 'no'
create or replace function public.money_step_finish(p_token text) returns text
  language plpgsql security definer set search_path = public as $$
declare s public.money_steps; at bigint := public.money_signin_at(); fresh int := public.gate_num('gate_money_fresh', 0)::int;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then return 'no'; end if;
  select * into s from public.money_steps where token_hash = public.gate_sha(coalesce(p_token, ''));
  if not found or s.used_at is not null or s.started_at < now() - interval '30 minutes' then return 'no'; end if;
  if at is null or at > extract(epoch from now()) + 5 then return 'no'; end if;
  if not (at >= extract(epoch from s.started_at) - 2 or (fresh > 0 and at >= extract(epoch from now()) - fresh * 60)) then return 'old'; end if;
  update public.money_steps set user_id = auth.uid(), done_at = now(), how = 'signin' where token_hash = s.token_hash;
  return 'ok';
end $$;

-- ---- 5. The monthly budget for real money ----
alter table public.parent_settings add column if not exists money_budget integer check (money_budget is null or money_budget between 100 and 10000000);
alter table public.parent_settings add column if not exists money_currency text check (money_currency is null or money_currency ~ '^[A-Z]{3}$');
alter table public.parent_settings add column if not exists money_fewer boolean not null default false;
alter table public.parent_settings add column if not exists money_tz text check (money_tz is null or money_tz ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$');

-- a money step this grown-up finished by signing in again in the last 10 minutes, used up now (true) or none (false)
create or replace function public.money_step_take(u uuid) returns boolean
  language plpgsql security definer set search_path = public as $$
declare t text;
begin
  -- an upsert runs the BEFORE INSERT and then the BEFORE UPDATE trigger: the step taken by the first counts for the second
  -- in the same transaction (used_at = now(), the transaction's time). Applied live as 0040b_money_step_take_upsert.
  select token_hash into t from public.money_steps
    where user_id = u and how = 'signin' and (used_at is null or used_at = now()) and done_at > now() - interval '10 minutes'
    order by used_at nulls last, done_at limit 1;
  if t is null then return false; end if;
  update public.money_steps set used_at = now() where token_hash = t;
  return true;
end $$;

create or replace function public.money_budget_guard() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  ob integer := case when tg_op = 'UPDATE' then old.money_budget end;
  ofw boolean := case when tg_op = 'UPDATE' then old.money_fewer else false end;
  raise_it boolean := new.money_budget is not null and (ob is null or new.money_budget > ob);
  fewer_on boolean := coalesce(new.money_fewer, false) and not coalesce(ofw, false);
begin
  if new.money_budget is not null and new.money_budget > public.gate_num('gate_budget_max', 200) * 100 then
    raise exception 'money_budget_max' using errcode = 'check_violation';
  end if;
  if new.money_budget is not null and new.money_currency is null then
    new.money_currency := coalesce(case when tg_op = 'UPDATE' then old.money_currency end, 'CAD');
  end if;
  if tg_op = 'UPDATE' and new.money_budget is not null and old.money_currency is not null and new.money_currency is distinct from old.money_currency then
    raise_it := true;   -- another currency counts as a new budget
  end if;
  if new.money_budget is null and coalesce(new.money_fewer, false) then new.money_fewer := false; fewer_on := false; end if;
  if (raise_it or fewer_on) and auth.role() <> 'service_role' and not public.money_step_take(new.user_id) then
    raise exception 'money_signin' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
revoke all on function public.money_budget_guard() from public, anon, authenticated;
drop trigger if exists money_budget_guard on public.parent_settings;
create trigger money_budget_guard before insert or update on public.parent_settings
  for each row execute function public.money_budget_guard();

-- the change history lists the budget and the switch too (the same function as migration 0037, two keys added)
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

-- ---- 6. Spent and left this month ----
-- the first moment of this calendar month in the grown-up's time zone
create or replace function public.money_month_start(tz text) returns timestamptz language sql stable set search_path = public as $$
  select date_trunc('month', now() at time zone coalesce(nullif(tz, ''), 'America/Toronto')) at time zone coalesce(nullif(tz, ''), 'America/Toronto') $$;
-- cents spent this month (SPEC-080 replaces this with the purchase record; no purchases exist before it)
create or replace function public.money_spent_month(u uuid) returns integer language sql stable security definer set search_path = public as $$
  select 0 $$;
create or replace function public.money_status() returns jsonb
  language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'budget', s.money_budget, 'currency', coalesce(s.money_currency, 'CAD'), 'fewer', coalesce(s.money_fewer, false), 'tz', s.money_tz,
    'spent', public.money_spent_month(auth.uid()),
    'left', case when s.money_budget is null then null else greatest(0, s.money_budget - public.money_spent_month(auth.uid())) end,
    'max', public.gate_num('gate_budget_max', 200) * 100) end
  from (select 1) one left join public.parent_settings s on s.user_id = auth.uid() $$;

-- a purchase with Fewer requests within my budget on: the PIN alone is enough when it keeps the month within the budget.
-- 'ok' (the step is done, how 'pin'), 'signin' (a new sign-in is needed), 'over' (past the budget: no purchase), 'no_budget'
create or replace function public.money_step_pin(p_token text, p_cents integer) returns text
  language plpgsql security definer set search_path = public as $$
declare s public.parent_settings; t text := public.gate_sha(coalesce(p_token, ''));
begin
  if auth.uid() is null or p_cents is null or p_cents < 0 then return 'signin'; end if;
  select * into s from public.parent_settings where user_id = auth.uid();
  if s.money_budget is null then return 'no_budget'; end if;
  if public.money_spent_month(auth.uid()) + p_cents > s.money_budget then return 'over'; end if;
  if not coalesce(s.money_fewer, false) then return 'signin'; end if;
  update public.money_steps set user_id = auth.uid(), done_at = now(), how = 'pin'
    where token_hash = t and used_at is null and done_at is null and started_at > now() - interval '30 minutes';
  return case when found then 'ok' else 'signin' end;
end $$;

-- for the purchase engine (SPEC-082): a finished money step of this grown-up, used once
create or replace function public.money_step_use(u uuid, p_token text) returns text
  language plpgsql security definer set search_path = public as $$
declare s public.money_steps;
begin
  select * into s from public.money_steps where token_hash = public.gate_sha(coalesce(p_token, ''));
  if not found or s.user_id is distinct from u or s.done_at is null or s.used_at is not null or s.done_at < now() - interval '10 minutes' then return null; end if;
  update public.money_steps set used_at = now() where token_hash = s.token_hash;
  return s.how;
end $$;

revoke all on function public.gate_num(text, numeric), public.gate_sha(text), public.pin_device_link(text), public.pin_reset_note(text, text),
  public.pin_reset_linked(text), public.pin_portal_unlock(text), public.pin_email_make(text, text), public.pin_email_check(text, text),
  public.money_step_begin(), public.money_signin_at(), public.money_step_finish(text), public.money_step_take(uuid), public.money_month_start(text),
  public.money_spent_month(uuid), public.money_status(), public.money_step_pin(text, integer), public.money_step_use(uuid, text) from public, anon, authenticated;
grant execute on function public.pin_reset_note(text, text), public.pin_email_check(text, text), public.money_step_begin() to anon, authenticated;
grant execute on function public.pin_device_link(text), public.pin_reset_linked(text), public.pin_portal_unlock(text), public.money_step_finish(text),
  public.money_status(), public.money_step_pin(text, integer) to authenticated;
grant execute on function public.pin_email_make(text, text), public.money_step_use(uuid, text) to service_role;

-- The same check as pin_unlock_check (0036), answering 'ok:owner' or 'ok:portal' so the game's record says which way the
-- PIN came back (reset by support, or from the parent portal). pin_unlock_check stays for games before 0.6.156.
create or replace function public.pin_unlock_check_by(p_resets text[], p_unlock text) returns text
  language plpgsql security definer set search_path = public as $$
declare
  days int := coalesce((select value::int from public.market_settings where key = 'gate_days'), 7);
  u text := upper(regexp_replace(coalesce(p_unlock, ''), '[^A-Za-z0-9]', '', 'g'));
  hashes text[];
  pr public.pin_resets;
begin
  if u !~ '^[A-Z0-9]{8}$' or p_resets is null or cardinality(p_resets) = 0 or cardinality(p_resets) > 5 then return 'no'; end if;
  select array_agg(public.gate_sha(upper(x))) into hashes from unnest(p_resets) x where x ~ '^[A-Za-z0-9]{8}$';
  if hashes is null then return 'no'; end if;
  select * into pr from public.pin_resets where reset_hash = any(hashes) and unlock_hash = public.gate_sha(u) limit 1;
  if not found then
    update public.pin_resets set tries = tries + 1 where reset_hash = any(hashes);
    return 'no';
  end if;
  if pr.tries >= 10 then return 'no'; end if;
  if pr.used_at is not null then return 'used'; end if;
  if pr.made_at < now() - make_interval(days => days) then return 'old'; end if;
  update public.pin_resets set used_at = now() where id = pr.id;
  return 'ok:' || pr.made_by;
end $$;
revoke all on function public.pin_unlock_check_by(text[], text) from public;
grant execute on function public.pin_unlock_check_by(text[], text) to anon, authenticated;
