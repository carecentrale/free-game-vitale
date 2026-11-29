-- 0025: Market prices section (SPEC-050 part J, game 0.6.118). Written 29 Nov 2026; applied under Nick's standing yes for
-- EPIC-1's migrations ("apply all database changes for these specs", 29 Nov 2026).
-- What it does, in plain words:
-- 1. market_settings: every Market price, step, amount and time the owner can change in the admin page (key and number
--    only). Everyone reads it (each game reads it when it opens and every 5 minutes); only the owner's account changes it.
--    It holds nothing about any player.
-- 2. market_settings_log: every saved change (what, old value, new value, when, who: the owner or automatic), written by
--    the database itself. Only the owner reads it. Undo in the admin page writes the old value back (logged too).
-- 3. economy_snapshots and economy_snapshot(day): each night one game-wide row of counts from the day's economy_session
--    records: gems earned, spent, traded and in fees (traded and fees stay 0 until the Trading post, SPEC-051), gems held per
--    play session (a trimmed average of the bands), and how many sessions. No player data: the records have no visit code
--    and no world code. Kept 2 years. Only the owner reads it.
-- 4. market_part_totals(days): gems earned and spent per part of the Market over the last days, from the same records
--    (counts only), for the admin page. Owner only.

create table if not exists public.market_settings (
  key text primary key check (key ~ '^[a-z0-9_]{1,40}$'),
  value numeric not null check (value >= 0 and value <= 1000000),
  changed_at timestamptz not null default now()
);
alter table public.market_settings enable row level security;
revoke all on public.market_settings from anon, authenticated;
grant select on public.market_settings to anon, authenticated;
grant insert, update, delete on public.market_settings to authenticated;
create policy "everyone reads market settings" on public.market_settings for select to anon, authenticated using (true);
create policy "owner changes market settings" on public.market_settings for all to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com') with check ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create table if not exists public.market_settings_log (
  id bigserial primary key,
  key text not null,
  old_value numeric,
  new_value numeric,
  changed_at timestamptz not null default now(),
  who text not null check (who in ('owner', 'automatic')),
  auto boolean not null default false
);
alter table public.market_settings_log enable row level security;
revoke all on public.market_settings_log from anon, authenticated;
grant select on public.market_settings_log to authenticated;
create policy "owner reads the price log" on public.market_settings_log for select to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create or replace function public.market_settings_logged() returns trigger
  language plpgsql security definer set search_path = public as $$
declare by_owner boolean := coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com';
begin
  if tg_op = 'DELETE' then
    insert into public.market_settings_log (key, old_value, new_value, who, auto) values (old.key, old.value, null, case when by_owner then 'owner' else 'automatic' end, not by_owner);
    return old;
  end if;
  if tg_op = 'UPDATE' and old.value = new.value then return new; end if;
  insert into public.market_settings_log (key, old_value, new_value, who, auto)
    values (new.key, case when tg_op = 'UPDATE' then old.value end, new.value, case when by_owner then 'owner' else 'automatic' end, not by_owner);
  return new;
end $$;
drop trigger if exists market_settings_log_trigger on public.market_settings;
create trigger market_settings_log_trigger after insert or update or delete on public.market_settings
  for each row execute function public.market_settings_logged();

create table if not exists public.economy_snapshots (
  day date primary key,
  earned bigint not null default 0,
  spent bigint not null default 0,
  traded bigint not null default 0,
  fees bigint not null default 0,
  held_avg numeric not null default 0,
  sessions integer not null default 0,
  made_at timestamptz not null default now()
);
alter table public.economy_snapshots enable row level security;
revoke all on public.economy_snapshots from anon, authenticated;
grant select on public.economy_snapshots to authenticated;
create policy "owner reads economy snapshots" on public.economy_snapshots for select to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

-- The numbers of one economy_session detail ("e:quiz=5,monster=3;s:dyer=15;h:0-99;t:<10"): side 'e' (earned) or 's' (spent)
create or replace function public.economy_pairs(p_detail text, p_side text) returns table(part text, n bigint)
  language sql immutable set search_path = public as $$
  select split_part(kv, '=', 1), nullif(regexp_replace(split_part(kv, '=', 2), '[^0-9]', '', 'g'), '')::bigint
  from regexp_split_to_table(coalesce(substring(p_detail from '(?:^|;)' || p_side || ':([^;]*)'), ''), ',') as kv
  where kv like '%=%'
$$;

create or replace function public.economy_snapshot(p_day date) returns void
  language plpgsql security definer set search_path = public as $$
begin
  with ev as (
    select detail from public.game_events
    where kind = 'economy_session' and (created_at at time zone 'America/Toronto')::date = p_day
  ), held as (
    select case substring(detail from 'h:([^;]*)') when '0-99' then 50 when '100-999' then 550 when '1000-9999' then 5500 when '10000+' then 15000 else null end as v from ev
  ), trimmed as (
    select v from (select v, ntile(10) over (order by v) as t from held where v is not null) x where t between 2 and 9 or (select count(*) from held where v is not null) < 10
  )
  insert into public.economy_snapshots (day, earned, spent, traded, fees, held_avg, sessions, made_at)
  values (p_day,
    coalesce((select sum(p.n) from ev, public.economy_pairs(ev.detail, 'e') p), 0),
    coalesce((select sum(p.n) from ev, public.economy_pairs(ev.detail, 's') p), 0),
    0, 0,
    coalesce((select round(avg(v), 1) from trimmed), 0),
    (select count(*) from ev), now())
  on conflict (day) do update set earned = excluded.earned, spent = excluded.spent, traded = excluded.traded, fees = excluded.fees,
    held_avg = excluded.held_avg, sessions = excluded.sessions, made_at = now();
  delete from public.economy_snapshots where day < (now() at time zone 'America/Toronto')::date - interval '2 years';
end $$;
revoke all on function public.economy_snapshot(date) from public, anon, authenticated;

create or replace function public.market_part_totals(p_days integer default 14) returns table(part text, earned bigint, spent bigint)
  language sql stable security definer set search_path = public as $$
  with ev as (
    select detail from public.game_events
    where kind = 'economy_session' and created_at >= now() - make_interval(days => greatest(1, least(p_days, 90)))
      and coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com'
  ), e as (select p.part, sum(p.n) n from ev, public.economy_pairs(ev.detail, 'e') p group by p.part),
     s as (select p.part, sum(p.n) n from ev, public.economy_pairs(ev.detail, 's') p group by p.part)
  select coalesce(e.part, s.part), coalesce(e.n, 0), coalesce(s.n, 0) from e full join s on e.part = s.part
$$;
revoke all on function public.market_part_totals(integer) from public, anon;
grant execute on function public.market_part_totals(integer) to authenticated;

-- Each night at 00:20 Toronto time (05:20 UTC in winter; pg_cron runs in UTC), yesterday's snapshot
select cron.unschedule(jobid) from cron.job where jobname = 'economy_snapshot_nightly';
select cron.schedule('economy_snapshot_nightly', '20 5 * * *', $$select public.economy_snapshot(((now() at time zone 'America/Toronto') - interval '1 day')::date)$$);
