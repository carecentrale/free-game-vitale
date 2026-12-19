-- 0087: limits on what can be written without signing in (security review SR-04 and SR-05, CF-011 part). Nick's yes on the
-- card of 19 Dec 2026.
-- The free database holds 500 MB; when it is full the game cannot save. Before this, without signing in, a script could
-- add worlds of up to 2 MB each, new games, log rows and reports with no limit (about 250 calls would fill it), and could
-- hide any approved AI fact with 3 made-up reporter codes. Now:
--   worlds           at most 300 new worlds an hour in the whole game, and none once the worlds table passes 250 MB
--   trade_games      at most 40 new games a day from one device code, and 300 an hour in the whole game
--   game_events      at most 1500 rows a minute in the whole game (more are dropped quietly; peak so far 36)
--   game_errors      at most 300 a minute (peak so far 41);  debug_log at most 300 a minute (peak so far 4)
--   reports          at most 300 an hour in the whole game (peak so far 1)
--   AI facts         reports can hide at most 5 facts a day by themselves; more wait for the owner's Reports card
-- Counts are kept per minute, hour or day in write_rate (numbers only, no codes, no device, no address) and older than
-- two days are deleted. Nothing new is collected. The limits are numbers in write_rate_cap: change them with a migration.
create table if not exists public.write_rate (
  bucket text not null,
  at timestamptz not null,
  n integer not null default 0,
  primary key (bucket, at)
);
alter table public.write_rate enable row level security;   -- no rules: only the database's own functions read or write it
revoke all on public.write_rate from anon, authenticated;

create or replace function public.write_rate_cap(p_bucket text) returns integer
language sql immutable set search_path = public as $$
  select case p_bucket
    when 'world_new' then 300 when 'game_new' then 300 when 'game_new_device' then 40
    when 'event' then 1500 when 'error' then 300 when 'debug' then 300
    when 'report' then 300 when 'fact_hold' then 5 else 100 end
$$;

-- one more write in this bucket and period; true while still within the limit
create or replace function public.write_rate_hit(p_bucket text, p_period text, p_key text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare b text := p_bucket || coalesce(':' || left(p_key, 64), ''); t timestamptz := date_trunc(p_period, now()); k integer;
begin
  insert into public.write_rate (bucket, at, n) values (b, t, 1)
    on conflict (bucket, at) do update set n = public.write_rate.n + 1 returning n into k;
  if random() < 0.01 then delete from public.write_rate where at < now() - interval '2 days'; end if;
  return k <= public.write_rate_cap(p_bucket);
end $$;
revoke execute on function public.write_rate_hit(text, text, text) from public, anon, authenticated;
revoke execute on function public.write_rate_cap(text) from public, anon, authenticated;

create or replace function public.write_limit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'worlds' then
    if pg_total_relation_size('public.worlds') > 250 * 1024 * 1024 then raise exception 'worlds_full'; end if;
    if not public.write_rate_hit('world_new', 'hour') then raise exception 'slow_down'; end if;
  elsif tg_table_name = 'trade_games' then
    if not public.write_rate_hit('game_new', 'hour') then raise exception 'slow_down'; end if;
    if new.device_hash is not null and not public.write_rate_hit('game_new_device', 'day', new.device_hash) then raise exception 'slow_down'; end if;
  elsif tg_table_name = 'reports' then
    if not public.write_rate_hit('report', 'hour') then return null; end if;
  elsif tg_table_name = 'game_events' then
    if not public.write_rate_hit('event', 'minute') then return null; end if;
  elsif tg_table_name = 'game_errors' then
    if not public.write_rate_hit('error', 'minute') then return null; end if;
  elsif tg_table_name = 'debug_log' then
    if not public.write_rate_hit('debug', 'minute') then return null; end if;
  end if;
  return new;
end $$;
revoke execute on function public.write_limit_guard() from public, anon, authenticated;

drop trigger if exists worlds_write_limit on public.worlds;
create trigger worlds_write_limit before insert on public.worlds for each row execute function public.write_limit_guard();
drop trigger if exists trade_games_write_limit on public.trade_games;
create trigger trade_games_write_limit before insert on public.trade_games for each row execute function public.write_limit_guard();
drop trigger if exists reports_write_limit on public.reports;
create trigger reports_write_limit before insert on public.reports for each row execute function public.write_limit_guard();
drop trigger if exists game_events_write_limit on public.game_events;
create trigger game_events_write_limit before insert on public.game_events for each row execute function public.write_limit_guard();
drop trigger if exists game_errors_write_limit on public.game_errors;
create trigger game_errors_write_limit before insert on public.game_errors for each row execute function public.write_limit_guard();
drop trigger if exists debug_log_write_limit on public.debug_log;
create trigger debug_log_write_limit before insert on public.debug_log for each row execute function public.write_limit_guard();

-- SR-05: reports hide at most 5 approved facts a day by themselves
create or replace function public.bird_fact_flagged() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'ai' and new.ai_line ~ '^[0-9]{1,12}$' then
    if (select count(distinct reporter) from public.reports where kind = 'ai' and ai_line = new.ai_line) >= 3
       and exists (select 1 from public.bird_facts where id = new.ai_line::bigint and status = 'approved')
       and public.write_rate_hit('fact_hold', 'day') then
      update public.bird_facts set status = 'held', reason = 'flagged by 3 visits' where id = new.ai_line::bigint and status = 'approved';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.bird_fact_flagged() from public, anon, authenticated;
