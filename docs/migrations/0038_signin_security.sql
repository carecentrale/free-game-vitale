-- 0038: sign-in with a second step, and account security for grown-ups (SPEC-068 version 3, game 0.6.150). Approved by
-- Nick on 1 Dec 2026 (spec question 3: the record parent_signin, the security emails and the owner's reset card; "approved
-- specs") and the EPIC-4 build of 2 Dec 2026 ("go ahead", with the security emails through Resend, the mail service he
-- chose on 30 Nov 2026), which covers the epic's database changes.
-- Every table belongs to one grown-up's account and goes with it (Delete my data deletes the account). Nothing about a child.
--   parent_step2            the second step a grown-up chose: 'app' (an authenticator app, kept by the sign-in service) or
--                           'email' (a code we email; only for a grown-up whose first step was Google).
--   parent_step2_sessions   sign-ins (the sign-in service's session id) that passed the second step, and how. The page and
--                           these functions ask it; the sign-in service's own level (aal2) counts too.
--   parent_backup_codes     10 backup codes, kept as hashes only; each works once.
--   parent_devices          devices that passed the second step: a random mark made on the device (only its hash here), the
--                           kind of device, first and last use, trusted until (30 days when "Trust this device" is ticked).
--   parent_signin_events    each grown-up's own sign-in events (time, kind of device, outcome), kept the owner's
--                           signin_days (90), shown only to that grown-up and to the owner in Sign-in help.
--   parent_signin_codes     the emailed second-step code: its hash, when made, wrong tries (10 minutes, once).
--   parent_signin_rest      wrong codes: after 5, a 15 minute rest.
--   signin_lookups          every Sign-in help look-up and reset by the owner: when, what (never the email).
--   security_mail_queue     security emails waiting to be sent: a sign-in from a new device, a safety control turned off or
--                           a limit raised (made here from the change history), with the kind of device; sent by the server
--                           function parent-signin every 5 minutes, through Resend, and then deleted.
-- The owner's numbers are market_settings rows (signin_trust 30, signin_tries 5, signin_rest 15, signin_code_min 10,
-- signin_backup 10, signin_days 90); a change is logged with who, when and undo like every other.
create table if not exists public.parent_step2 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  method text not null check (method in ('app', 'email')),
  set_at timestamptz not null default now()
);
create table if not exists public.parent_step2_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  how text not null check (how in ('app', 'email', 'backup', 'device')),
  at timestamptz not null default now()
);
create table if not exists public.parent_backup_codes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  made_at timestamptz not null default now(),
  used_at timestamptz
);
create table if not exists public.parent_devices (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  mark_hash text not null unique check (mark_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('phone', 'tablet', 'computer')),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  trusted_until timestamptz,
  session_id uuid
);
create table if not exists public.parent_signin_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  device text check (device in ('phone', 'tablet', 'computer')),
  outcome text not null check (outcome in ('signed in', 'step 1 google', 'step 1 email', 'step 2 app', 'step 2 email', 'step 2 backup',
    'wrong code', 'rested', 'set-up started', 'set-up finished', 'device trusted', 'device forgotten', 'signed out everywhere', 'reset by support'))
);
create index if not exists parent_signin_events_user on public.parent_signin_events (user_id, at desc);
create table if not exists public.parent_signin_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text not null,
  made_at timestamptz not null default now(),
  tries int not null default 0,
  used boolean not null default false
);
create table if not exists public.parent_signin_rest (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wrong int not null default 0,
  until timestamptz
);
create table if not exists public.signin_lookups (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  what text not null check (what in ('look-up', 'reset the second step', 'sign out everywhere')),
  by_who text not null default 'owner' check (by_who = 'owner')
);
create table if not exists public.security_mail_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  what text not null check (what in ('new_device', 'safety_off')),
  detail text check (char_length(detail) <= 120),
  device text check (device in ('phone', 'tablet', 'computer')),
  at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['parent_step2', 'parent_step2_sessions', 'parent_backup_codes', 'parent_devices', 'parent_signin_events',
    'parent_signin_codes', 'parent_signin_rest', 'signin_lookups', 'security_mail_queue'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
-- a grown-up reads only their own events and devices; everything else goes through the functions below
grant select on public.parent_signin_events, public.parent_devices to authenticated;
create policy "own sign-in events" on public.parent_signin_events for select to authenticated using (auth.uid() = user_id);
create policy "own devices" on public.parent_devices for select to authenticated using (auth.uid() = user_id);

-- ---- helpers ----
create or replace function public.signin_num(k text, d int) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select value::int from public.market_settings where key = k), d) $$;
create or replace function public.signin_sha(t text) returns text language sql immutable set search_path = public as $$
  select encode(extensions.digest(coalesce(t, ''), 'sha256'), 'hex') $$;
-- this sign-in passed the second step: the sign-in service's aal2, or a mark made by these functions
create or replace function public.step2_ok() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or exists (select 1 from public.parent_step2_sessions where session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and user_id = auth.uid()) $$;
-- step 1 was an emailed code (or link): then an emailed code may not be step 2 (two codes to one inbox are one step)
create or replace function public.step1_by_email() returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a where a ->> 'method' in ('otp', 'magiclink', 'email/signup', 'email_change')) $$;
create or replace function public.signin_event(u uuid, p_outcome text, p_device text) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.parent_signin_events (user_id, outcome, device) values (u, p_outcome, case when p_device in ('phone', 'tablet', 'computer') then p_device end);
  delete from public.parent_signin_events where user_id = u and at < now() - make_interval(days => public.signin_num('signin_days', 90));
end $$;
-- a wrong code: counts toward the rest; answers when the rest ends (null: no rest)
create or replace function public.signin_wrong(u uuid, p_device text) returns timestamptz language plpgsql security definer set search_path = public as $$
declare r public.parent_signin_rest;
begin
  insert into public.parent_signin_rest (user_id, wrong) values (u, 1) on conflict (user_id) do update set wrong = parent_signin_rest.wrong + 1 returning * into r;
  perform public.signin_event(u, 'wrong code', p_device);
  if r.wrong >= public.signin_num('signin_tries', 5) then
    update public.parent_signin_rest set wrong = 0, until = now() + make_interval(mins => public.signin_num('signin_rest', 15)) where user_id = u returning * into r;
    perform public.signin_event(u, 'rested', p_device);
  end if;
  return r.until;
end $$;
create or replace function public.signin_resting(u uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select until from public.parent_signin_rest where user_id = u and until > now() $$;
-- the second step passed: mark this sign-in, note the device (a new one queues a security email), trust it if asked
create or replace function public.step2_passed(u uuid, p_how text, p_device text, p_trust boolean, p_mark text) returns void language plpgsql security definer set search_path = public as $$
declare h text := public.signin_sha(p_mark); seen boolean; dev text := case when p_device in ('phone', 'tablet', 'computer') then p_device else 'computer' end;
begin
  insert into public.parent_step2_sessions (session_id, user_id, how) values ((auth.jwt() ->> 'session_id')::uuid, u, p_how) on conflict (session_id) do nothing;
  update public.parent_signin_rest set wrong = 0, until = null where user_id = u;
  perform public.signin_event(u, 'step 2 ' || p_how, dev);
  if coalesce(p_mark, '') ~ '^[0-9a-f]{32,64}$' then
    select exists (select 1 from public.parent_devices where mark_hash = h and user_id = u) into seen;
    insert into public.parent_devices (user_id, mark_hash, kind, trusted_until, session_id)
      values (u, h, dev, case when p_trust then now() + make_interval(days => public.signin_num('signin_trust', 30)) end, (auth.jwt() ->> 'session_id')::uuid)
      on conflict (mark_hash) do update set last_at = now(), session_id = excluded.session_id,
        trusted_until = case when p_trust then now() + make_interval(days => public.signin_num('signin_trust', 30)) else parent_devices.trusted_until end
      where parent_devices.user_id = u;
    if p_trust then perform public.signin_event(u, 'device trusted', dev); end if;
    if not seen and exists (select 1 from public.parent_step2 where user_id = u) then
      insert into public.security_mail_queue (user_id, what, device) values (u, 'new_device', dev);
    end if;
  end if;
end $$;
revoke all on function public.signin_event(uuid, text, text), public.signin_wrong(uuid, text), public.signin_resting(uuid), public.step2_passed(uuid, text, text, boolean, text) from public, anon, authenticated;

-- ---- what the page calls (signed-in grown-up) ----
-- where this grown-up stands: the step chosen, whether this sign-in passed it, an app set up, backup codes left, the rest
create or replace function public.step2_status() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'method', (select method from public.parent_step2 where user_id = auth.uid()),
    'done', public.step2_ok(),
    'step1_email', public.step1_by_email(),
    'app', exists (select 1 from auth.mfa_factors where user_id = auth.uid() and factor_type = 'totp' and status = 'verified'),
    'backup_left', (select count(*) from public.parent_backup_codes where user_id = auth.uid() and used_at is null),
    'rest_until', public.signin_resting(auth.uid()),
    'trust_days', public.signin_num('signin_trust', 30)) $$;
-- a sign-in event the page saw (step 1, set-up started)
create or replace function public.signin_note(p_outcome text, p_device text) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_outcome not in ('step 1 google', 'step 1 email', 'set-up started', 'signed in') then return; end if;
  perform public.signin_event(auth.uid(), p_outcome, p_device);
end $$;
-- a wrong app code (the sign-in service checks app codes itself): counts toward the rest
create or replace function public.signin_app_wrong(p_device text) returns timestamptz language sql security definer set search_path = public as $$
  select public.signin_wrong(auth.uid(), p_device) $$;
-- the app code was right (the sign-in service raised this sign-in to aal2): mark it, the step chosen is the app
create or replace function public.step2_app_done(p_device text, p_trust boolean, p_mark text, p_setup boolean) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then return false; end if;
  insert into public.parent_step2 (user_id, method) values (auth.uid(), 'app') on conflict (user_id) do update set method = 'app', set_at = case when p_setup then now() else parent_step2.set_at end;
  if p_setup then perform public.signin_event(auth.uid(), 'set-up finished', p_device); end if;
  perform public.step2_passed(auth.uid(), 'app', p_device, p_trust, p_mark);
  return true;
end $$;
-- the emailed code (made and sent by the server function parent-signin): once, within signin_code_min minutes, never when step 1
-- was an emailed code
create or replace function public.step2_email_check(p_code text, p_device text, p_trust boolean, p_mark text, p_setup boolean) returns text language plpgsql security definer set search_path = public as $$
declare c public.parent_signin_codes; u uuid := auth.uid(); r timestamptz;
begin
  if u is null then return 'no'; end if;
  if public.step1_by_email() then return 'same_inbox'; end if;
  if public.signin_resting(u) is not null then return 'rest'; end if;
  select * into c from public.parent_signin_codes where user_id = u;
  if not found or c.used or c.made_at < now() - make_interval(mins => public.signin_num('signin_code_min', 10)) then return 'old'; end if;
  if c.code_hash <> public.signin_sha(u::text || ':' || coalesce(p_code, '')) then
    update public.parent_signin_codes set tries = tries + 1 where user_id = u;
    r := public.signin_wrong(u, p_device);
    return case when r is not null then 'rest' else 'wrong' end;
  end if;
  update public.parent_signin_codes set used = true where user_id = u;
  insert into public.parent_step2 (user_id, method) values (u, 'email') on conflict (user_id) do nothing;
  if p_setup then perform public.signin_event(u, 'set-up finished', p_device); end if;
  perform public.step2_passed(u, 'email', p_device, p_trust, p_mark);
  return 'ok';
end $$;
-- a backup code in place of the second step: works once
create or replace function public.backup_code_use(p_code text, p_device text, p_trust boolean, p_mark text) returns text language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); b bigint; r timestamptz;
begin
  if u is null then return 'no'; end if;
  if public.signin_resting(u) is not null then return 'rest'; end if;
  select id into b from public.parent_backup_codes where user_id = u and used_at is null and code_hash = public.signin_sha(u::text || ':' || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))) limit 1;
  if b is null then r := public.signin_wrong(u, p_device); return case when r is not null then 'rest' else 'wrong' end; end if;
  update public.parent_backup_codes set used_at = now() where id = b;
  perform public.step2_passed(u, 'backup', p_device, p_trust, p_mark);
  return 'ok';
end $$;
-- a new set of backup codes, shown once: only after the second step in this sign-in
create or replace function public.backup_codes_make() returns text[] language plpgsql security definer set search_path = public as $$
declare abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; u uuid := auth.uid(); out text[] := '{}'; c text; b bytea;
begin
  if u is null or not public.step2_ok() then return null; end if;
  delete from public.parent_backup_codes where user_id = u;
  for n in 1..public.signin_num('signin_backup', 10) loop
    b := extensions.gen_random_bytes(8); c := '';
    for i in 0..7 loop c := c || substr(abc, (get_byte(b, i) % 32) + 1, 1); end loop;
    insert into public.parent_backup_codes (user_id, code_hash) values (u, public.signin_sha(u::text || ':' || c));
    out := out || c;
  end loop;
  return out;
end $$;
-- a trusted device: its mark, within its 30 days, passes the second step for this sign-in
create or replace function public.device_check(p_mark text, p_device text) returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); d public.parent_devices;
begin
  if u is null or coalesce(p_mark, '') !~ '^[0-9a-f]{32,64}$' then return false; end if;
  select * into d from public.parent_devices where user_id = u and mark_hash = public.signin_sha(p_mark) and trusted_until > now();
  if not found then return false; end if;
  insert into public.parent_step2_sessions (session_id, user_id, how) values ((auth.jwt() ->> 'session_id')::uuid, u, 'device') on conflict (session_id) do nothing;
  update public.parent_devices set last_at = now(), session_id = (auth.jwt() ->> 'session_id')::uuid where id = d.id;
  perform public.signin_event(u, 'signed in', p_device);
  return true;
end $$;
-- Forget this device (its 30 days end) or all of them; Sign out a device (its sign-in ends); Sign out everywhere is the
-- sign-in service's own (the page calls it) and is noted here
create or replace function public.device_forget(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.parent_devices set trusted_until = null where user_id = auth.uid() and (p_id is null or id = p_id);
  perform public.signin_event(auth.uid(), 'device forgotten', null);
end $$;
create or replace function public.device_sign_out(p_id bigint) returns boolean language plpgsql security definer set search_path = public, auth as $$
declare s uuid;
begin
  select session_id into s from public.parent_devices where user_id = auth.uid() and id = p_id;
  if s is null then return false; end if;
  delete from auth.sessions where id = s and user_id = auth.uid();
  update public.parent_devices set trusted_until = null, session_id = null where id = p_id;
  delete from public.parent_step2_sessions where session_id = s;
  return true;
end $$;
create or replace function public.signin_everywhere_out() returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.parent_step2_sessions where user_id = auth.uid();
  update public.parent_devices set trusted_until = null, session_id = null where user_id = auth.uid();
  perform public.signin_event(auth.uid(), 'signed out everywhere', null);
end $$;
-- Set up again: asks for the second step first (the page), then the old app and backup codes go
create or replace function public.step2_restart() returns boolean language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.step2_ok() then return false; end if;
  delete from public.parent_backup_codes where user_id = auth.uid();
  perform public.signin_event(auth.uid(), 'set-up started', null);
  return true;
end $$;

-- ---- the owner's Sign-in help ----
create or replace function public.signin_help(p_email text) returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare u uuid;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  insert into public.signin_lookups (what) values ('look-up');
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true,
    'method', (select method from public.parent_step2 where user_id = u),
    'app', exists (select 1 from auth.mfa_factors where user_id = u and factor_type = 'totp' and status = 'verified'),
    'backup_left', (select count(*) from public.parent_backup_codes where user_id = u and used_at is null),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'device', device, 'outcome', outcome) order by at desc) from public.parent_signin_events where user_id = u and at > now() - interval '90 days'), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'first_at', first_at, 'last_at', last_at, 'trusted_until', trusted_until) order by last_at desc) from public.parent_devices where user_id = u), '[]'::jsonb));
end $$;
create or replace function public.signin_help_act(p_email text, p_what text) returns boolean language plpgsql security definer set search_path = public, auth as $$
declare u uuid;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' or p_what not in ('reset the second step', 'sign out everywhere') then return false; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then return false; end if;
  insert into public.signin_lookups (what) values (p_what);
  delete from auth.sessions where user_id = u;
  delete from public.parent_step2_sessions where user_id = u;
  update public.parent_devices set trusted_until = null, session_id = null where user_id = u;
  if p_what = 'reset the second step' then
    delete from auth.mfa_factors where user_id = u;
    delete from public.parent_step2 where user_id = u;
    delete from public.parent_backup_codes where user_id = u;
    perform public.signin_event(u, 'reset by support', null);
  else
    perform public.signin_event(u, 'signed out everywhere', null);
  end if;
  return true;
end $$;
create or replace function public.signin_lookups_recent() returns table (at timestamptz, what text) language sql stable security definer set search_path = public as $$
  select at, what from public.signin_lookups where coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com' order by at desc limit 50 $$;

-- ---- security emails: a safety control turned off or a limit raised (from the change history of migration 0037) ----
create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together') then coalesce(o, 'on') = 'off' and n = 'on'
    when k = 'dragons' then array_position(array['off', 'high', 'on'], n) > array_position(array['off', 'high', 'on'], coalesce(o, 'on'))
    when k in ('trading_on', 'own_names', 'power_ups', 'sky_on', 'sky_gems') then coalesce(o, 'false') = 'false' and n = 'true'
    when k in ('big_trade_on', 'ask_all') then coalesce(o, 'true') = 'true' and n = 'false'
    else false end $$;
create or replace function public.security_mail_from_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.signin_less_safe(new.key, new.old_value, new.new_value) then
    insert into public.security_mail_queue (user_id, what, detail, device) values (new.user_id, 'safety_off', new.key || ':' || coalesce(new.new_value, ''), new.device);
  end if;
  return new;
end $$;
drop trigger if exists security_mail_trigger on public.parent_changes;
create trigger security_mail_trigger after insert on public.parent_changes for each row execute function public.security_mail_from_change();

-- the server function's schedule secret (made inside the database, kept in its vault, seen by nobody)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'parent_signin_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'parent_signin_cron', 'Lets the schedule start the parent-signin function (migration 0038)');
  end if;
end $$;
create or replace function public.parent_signin_cron_ok(p text) returns boolean language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'parent_signin_cron' and decrypted_secret = p) $$;

revoke all on function public.signin_num(text, int), public.step2_ok(), public.step1_by_email(), public.step2_status(), public.signin_note(text, text),
  public.signin_app_wrong(text), public.step2_app_done(text, boolean, text, boolean), public.step2_email_check(text, text, boolean, text, boolean),
  public.backup_code_use(text, text, boolean, text), public.backup_codes_make(), public.device_check(text, text), public.device_forget(bigint),
  public.device_sign_out(bigint), public.signin_everywhere_out(), public.step2_restart(), public.signin_help(text), public.signin_help_act(text, text),
  public.signin_lookups_recent(), public.parent_signin_cron_ok(text), public.security_mail_from_change(), public.signin_less_safe(text, text, text) from public, anon;
grant execute on function public.step2_status(), public.signin_note(text, text), public.signin_app_wrong(text), public.step2_app_done(text, boolean, text, boolean),
  public.step2_email_check(text, text, boolean, text, boolean), public.backup_code_use(text, text, boolean, text), public.backup_codes_make(), public.device_check(text, text),
  public.device_forget(bigint), public.device_sign_out(bigint), public.signin_everywhere_out(), public.step2_restart(), public.signin_help(text), public.signin_help_act(text, text),
  public.signin_lookups_recent() to authenticated;
grant execute on function public.parent_signin_cron_ok(text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'parent-signin';
select cron.schedule('parent-signin', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/parent-signin',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'parent_signin_cron')),
    body := '{"action":"flush"}'::jsonb,
    timeout_milliseconds := 5000);
$job$);
