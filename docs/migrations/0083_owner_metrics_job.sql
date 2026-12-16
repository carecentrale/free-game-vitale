-- 0083: the nightly owner metrics job and the Owner metrics tab (SPEC-149 parts B and C; approved by Nick 11 Dec 2026,
-- "Build this feature: SPEC-149 parts B, C and E", 16 Dec 2026). Builds on 0076 (owner_metrics_daily, the metrics settings).
-- Written 16 Dec 2026. Undo: 0083_owner_metrics_job_rollback.sql.
-- What it does, in plain words:
-- 1. owner_metrics_runs: one row each time the nightly job reads a source (game records, PostHog, Search Console, Play
--    Console) or sends the day's totals to PostHog: the day, whether it worked, how many numbers, and a few words on why
--    not (for example "not connected yet"). Never a key, an address or anything about a player. Owner reads only.
-- 2. owner_metrics_game(day): the day's numbers from our own records, for the server function only (service role):
--    how many times each record kind was used (exactly as Insights counts it; a kind used by 1 or 2 visit codes is left
--    out, as Insights hides details from fewer than 3), active players that day and in the 7 days to it (numbers of
--    visit codes, never the codes), new games started, tutoring talks, and how many families have each plan.
-- 3. owner_metrics_read(from, to): what the Owner metrics tab shows, for the owner's account only: the daily numbers of
--    the period and of the period before it (for the changes), the period's top lists, the last day each source has and
--    its latest run. Nothing that names or identifies a player.
-- 4. The schedule: every hour at :20 the database calls the server function owner-metrics with a secret made here and
--    kept in the vault (owner_metrics_cron_ok checks it). The function does its work only when the Toronto hour equals
--    the owner's metrics_hour (4 by default) and metrics_on is on, so it follows daylight saving time.

create table if not exists public.owner_metrics_runs (
  id bigint generated always as identity primary key,
  day date not null,
  source text not null check (source in ('game', 'posthog', 'search', 'play', 'posthog_send')),
  ok boolean not null,
  numbers integer not null default 0,
  why text check (why is null or char_length(why) <= 120),
  by_owner boolean not null default false,
  ran_at timestamptz not null default now()
);
create index if not exists owner_metrics_runs_source on public.owner_metrics_runs (source, ran_at desc);
alter table public.owner_metrics_runs enable row level security;
revoke all on public.owner_metrics_runs from anon, authenticated;
grant select on public.owner_metrics_runs to authenticated;
drop policy if exists "owner reads owner metrics runs" on public.owner_metrics_runs;
create policy "owner reads owner metrics runs" on public.owner_metrics_runs for select to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create or replace function public.owner_metrics_game(p_day date) returns jsonb
language sql stable security definer set search_path = public as $$
  with ev as (
    select kind, player_id from public.game_events
    where created_at >= (p_day::timestamp at time zone 'utc') and created_at < ((p_day + 1)::timestamp at time zone 'utc')),
  holders as (
    select distinct u from (select user_id as u from public.purchases union select user_id from public.subscriptions
      union select user_id from public.supporters) x where u is not null),
  plans as (select public.supporter_now(u) as s from holders)
  select jsonb_build_object(
    'day', p_day,
    'active_players', (select count(distinct player_id) from ev where coalesce(player_id, '') <> ''),
    'active_players_week', (select count(distinct player_id) from public.game_events
      where created_at >= ((p_day - 6)::timestamp at time zone 'utc') and created_at < ((p_day + 1)::timestamp at time zone 'utc')
        and coalesce(player_id, '') <> ''),
    'new_games', (select count(*) from ev where kind = 'game_started'),
    'kinds', (select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'n', k.n) order by k.n desc), '[]'::jsonb) from (
        select kind, count(*) as n, count(distinct nullif(player_id, '')) as p from ev group by kind) k
      where k.p >= 3 or k.p = 0),   -- a kind seen from 1 or 2 visit codes is left out; website and server records carry no visit code
    'tutor_talks', (select count(*) from public.mirelo_talks
      where started_at >= (p_day::timestamp at time zone 'utc') and started_at < ((p_day + 1)::timestamp at time zone 'utc')),
    'plans', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
        select coalesce(s ->> 'product', s ->> 'kind') as k, count(*) as n from plans where s ->> 'kind' is not null group by 1) p)
  ) $$;
revoke all on function public.owner_metrics_game(date) from public, anon, authenticated;
grant execute on function public.owner_metrics_game(date) to service_role;

create or replace function public.owner_metrics_read(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t date := least(coalesce(p_to, current_date), current_date);
  f date := greatest(least(coalesce(p_from, t - 29), t), t - 399);
  len integer := t - f + 1;
  n integer := coalesce((select value::int from public.site_settings where key = 'metrics_top_n'), 10);
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'from', f, 'to', t, 'top_n', n,
    'series', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'source', d.source, 'metric', d.metric, 'value', d.value) order by d.day), '[]'::jsonb)
      from public.owner_metrics_daily d where d.dimension = '' and d.day between f - len and t),
    'tops', (select coalesce(jsonb_agg(jsonb_build_object('source', x.source, 'metric', x.metric, 'dimension', x.dimension, 'value', x.value) order by x.source, x.metric, x.value desc), '[]'::jsonb)
      from (select source, metric, dimension, sum(value) as value,
                   row_number() over (partition by source, metric order by sum(value) desc, dimension) as r
            from public.owner_metrics_daily where dimension <> '' and day between f and t group by source, metric, dimension) x
      where x.r <= greatest(n, 10)),
    'last_day', (select coalesce(jsonb_object_agg(source, last), '{}'::jsonb) from (
        select source, max(day) as last from public.owner_metrics_daily group by source) l),
    'runs', (select coalesce(jsonb_object_agg(source, jsonb_build_object('ok', ok, 'why', why, 'at', ran_at, 'day', day)), '{}'::jsonb) from (
        select distinct on (source) source, ok, why, ran_at, day from public.owner_metrics_runs order by source, ran_at desc) r)
  );
end $$;
revoke all on function public.owner_metrics_read(date, date) from public, anon;
grant execute on function public.owner_metrics_read(date, date) to authenticated;

-- The schedule's secret and its check (the bird-facts pattern, migration 0021)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'owner_metrics_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'owner_metrics_cron',
      'The schedule''s secret for the owner-metrics function (SPEC-149)');
  end if;
end $$;
create or replace function public.owner_metrics_cron_ok(p text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'owner_metrics_cron' and decrypted_secret = p);
$$;
revoke all on function public.owner_metrics_cron_ok(text) from public, anon, authenticated;
grant execute on function public.owner_metrics_cron_ok(text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'owner-metrics-hourly';
select cron.schedule('owner-metrics-hourly', '20 * * * *', $job$
  select net.http_post(
    url := 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/owner-metrics',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'owner_metrics_cron')),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 150000);
$job$);
