-- 0076: owner metrics (SPEC-149, approved by Nick 11 Dec 2026; his yes to PostHog in the build chat, 12 Dec 2026).
-- Written 12 Dec 2026. Undo: 0076_owner_metrics_rollback.sql.
-- What it does, in plain words:
-- 1. site_settings gets five more owner settings (same owner-only rules, same change log and Undo):
--      ph_key        '' or PostHog's project key: phc_ then 20 to 80 letters, digits, - or _ (public by design: it is
--                    in every counted page). Empty means no counting.
--      ph_region     'eu' or 'us': which PostHog cloud receives the counts (starts 'eu', Nick's choice)
--      metrics_on    '1' or '0': the nightly owner-metrics job runs (starts '1')
--      metrics_hour  '0' to '23': the Toronto hour the nightly job does its work (starts '4')
--      metrics_top_n '3' to '50': how many top searches, pages and referrers are kept each night (starts '10')
--    site_counts_on now means PostHog counts (no longer Vercel Web Analytics, which is removed from the website).
-- 2. site_public() also gives the PostHog key and region while site_counts_on is '1' and the key is filled. Nothing else.
-- 3. owner_metrics_daily: one row per day, source, number and detail (for example a search phrase or a country), written
--    only by the server function owner-metrics, read only by the owner. Numbers only: never a visit code, world code,
--    name or anything a player typed; game details from fewer than 3 visit codes are never written.
-- 4. owner_metrics_settings(): the three metrics settings for the server function (service role only).

alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings drop constraint if exists site_settings_value_check;
alter table public.site_settings add constraint site_settings_key_check check (key in ('site_counts_on', 'ga_on',
  'play_listing_live', 'ga_id', 'gsc_codes', 'ph_key', 'ph_region', 'metrics_on', 'metrics_hour', 'metrics_top_n'));
alter table public.site_settings add constraint site_settings_value_check check (
  (key in ('site_counts_on', 'ga_on', 'play_listing_live', 'metrics_on') and value in ('0', '1'))
  or (key = 'ga_id' and value ~ '^(G-[A-Z0-9]{4,16})?$')
  or (key = 'gsc_codes' and value ~ '^([A-Za-z0-9_-]{10,100}(\n[A-Za-z0-9_-]{10,100}){0,4})?$')
  or (key = 'ph_key' and value ~ '^(phc_[A-Za-z0-9_-]{20,80})?$')
  or (key = 'ph_region' and value in ('eu', 'us'))
  or (key = 'metrics_hour' and value ~ '^([0-9]|1[0-9]|2[0-3])$')
  or (key = 'metrics_top_n' and value ~ '^([3-9]|[1-4][0-9]|50)$')
);
insert into public.site_settings (key, value) values ('ph_key', ''), ('ph_region', 'eu'), ('metrics_on', '1'),
  ('metrics_hour', '4'), ('metrics_top_n', '10')
  on conflict (key) do nothing;

create or replace function public.site_public() returns json
  language sql stable security definer set search_path = public as $$
  with s as (select key, value from public.site_settings)
  select json_build_object(
    'counts', coalesce((select value = '1' from s where key = 'site_counts_on'), false),
    'ga', case when (select value from s where key = 'ga_on') = '1' then nullif((select value from s where key = 'ga_id'), '') end,
    'play', coalesce((select value = '1' from s where key = 'play_listing_live'), false),
    'gsc', coalesce((select to_json(regexp_split_to_array(value, '\n')) from s where key = 'gsc_codes' and value <> ''), '[]'::json),
    'ph', case when (select value from s where key = 'site_counts_on') = '1' and coalesce((select value from s where key = 'ph_key'), '') <> ''
      then json_build_object('key', (select value from s where key = 'ph_key'),
        'region', coalesce((select value from s where key = 'ph_region'), 'eu')) end
  ) $$;
revoke all on function public.site_public() from public;
grant execute on function public.site_public() to anon, authenticated;

create table if not exists public.owner_metrics_daily (
  day date not null,
  source text not null check (source in ('search', 'play', 'posthog', 'game')),
  metric text not null check (metric ~ '^[a-z0-9_]{1,40}$'),
  dimension text not null default '' check (length(dimension) <= 200),
  value double precision not null,
  saved_at timestamptz not null default now(),
  primary key (day, source, metric, dimension)
);
alter table public.owner_metrics_daily enable row level security;
revoke all on public.owner_metrics_daily from anon, authenticated;
grant select on public.owner_metrics_daily to authenticated;
drop policy if exists "owner reads owner metrics" on public.owner_metrics_daily;
create policy "owner reads owner metrics" on public.owner_metrics_daily for select to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');
create index if not exists owner_metrics_daily_source_day on public.owner_metrics_daily (source, day desc);

create or replace function public.owner_metrics_settings() returns json
  language sql stable security definer set search_path = public as $$
  select json_build_object(
    'on', coalesce((select value = '1' from public.site_settings where key = 'metrics_on'), true),
    'hour', coalesce((select value::int from public.site_settings where key = 'metrics_hour'), 4),
    'top_n', coalesce((select value::int from public.site_settings where key = 'metrics_top_n'), 10)
  ) $$;
revoke all on function public.owner_metrics_settings() from public, anon, authenticated;
grant execute on function public.owner_metrics_settings() to service_role;
