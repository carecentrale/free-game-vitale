-- Undo of 0077_age_ratings.sql (age ratings, SPEC-148). Not a step: run only to undo it.
-- The website then shows no ratings (site_public() gives none) and the two settings are gone (their log rows stay).
delete from public.site_settings where key in ('ratings_on', 'age_ratings');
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
