-- 0077: the official age ratings on the website (SPEC-148, hand-off of 12 Dec 2026; Nick's yes on the decision card,
-- 12 Dec 2026 11:18 AM Toronto). Written 12 Dec 2026. Undo: 0077_age_ratings_rollback.sql.
-- What it does, in plain words:
-- 1. site_settings gets two more owner settings (same owner-only rules, same change log with who, when and Undo):
--      ratings_on   '1' or '0': show the ratings on the website (starts '0'; the owner turns it on after checking)
--      age_ratings  one JSON value: the IARC certificate, the rated and checked dates, and one row per region (region,
--                   board, rating, short words, descriptors, interactive elements, shown on / help / off). Seeded with
--                   the certificate of 11 Dec 2026 as the hand-off copied it. At most 8,000 characters, no < or >.
-- 2. site_public() also gives the ratings, only while ratings_on is '1'. Nothing about any visitor is read or kept.

alter table public.site_settings drop constraint if exists site_settings_key_check;
alter table public.site_settings drop constraint if exists site_settings_value_check;
alter table public.site_settings add constraint site_settings_key_check check (key in ('site_counts_on', 'ga_on',
  'play_listing_live', 'ga_id', 'gsc_codes', 'ph_key', 'ph_region', 'metrics_on', 'metrics_hour', 'metrics_top_n',
  'ratings_on', 'age_ratings'));
alter table public.site_settings add constraint site_settings_value_check check (
  (key in ('site_counts_on', 'ga_on', 'play_listing_live', 'metrics_on', 'ratings_on') and value in ('0', '1'))
  or (key = 'ga_id' and value ~ '^(G-[A-Z0-9]{4,16})?$')
  or (key = 'gsc_codes' and value ~ '^([A-Za-z0-9_-]{10,100}(\n[A-Za-z0-9_-]{10,100}){0,4})?$')
  or (key = 'ph_key' and value ~ '^(phc_[A-Za-z0-9_-]{20,80})?$')
  or (key = 'ph_region' and value in ('eu', 'us'))
  or (key = 'metrics_hour' and value ~ '^([0-9]|1[0-9]|2[0-3])$')
  or (key = 'metrics_top_n' and value ~ '^([3-9]|[1-4][0-9]|50)$')
  or (key = 'age_ratings' and case when key = 'age_ratings' and length(value) <= 8000 and value !~ '[<>]'
      then json_typeof(value::json) = 'object' and json_typeof(value::json -> 'rows') = 'array' else false end)
);
insert into public.site_settings (key, value) values ('ratings_on', '0'), ('age_ratings', $json${"cert":"07cd46c2-3d03-8afa-8250-3fd78c285eb6","rated":"2026-12-11","checked":"2026-12-12","rows":[
{"region":"us_ca","board":"ESRB","rating":"EVERYONE 10+ (E10+)","short":"Everyone 10+","desc":"Fantasy Violence","inter":"In-Game Purchases","shown":"on"},
{"region":"europe","board":"PEGI","rating":"PEGI 7","short":"7","desc":"Mild Violence, Fear","inter":"In-Game Purchases","shown":"on"},
{"region":"germany","board":"USK","rating":"USK ab 6","short":"6","desc":"Comic Violence, Dark Atmosphere","inter":"In-Game Purchases","shown":"on"},
{"region":"australia","board":"ACB","rating":"PG (Parental Guidance)","short":"PG","desc":"Scary Scenes, In-Game Purchases","inter":"In-Game Purchases","shown":"on"},
{"region":"brazil","board":"ClassInd","rating":"14 anos","short":"14","desc":"Fantasy Violence","inter":"In-Game Purchases","shown":"on"},
{"region":"other","board":"IARC","rating":"7+","short":"7+","desc":"","inter":"","shown":"on"},
{"region":"korea","board":"GRAC","rating":"All (전체이용가)","short":"All","desc":"Violence, Fear","inter":"In-Game Purchases","shown":"help"},
{"region":"taiwan","board":"DGSC","rating":"12+ (輔12級)","short":"12+","desc":"Violence, Horror","inter":"In-Game Purchases","shown":"help"},
{"region":"saudi","board":"GMedia","rating":"12","short":"12","desc":"","inter":"In-Game Purchases","shown":"help"},
{"region":"indonesia","board":"IGRS","rating":"15+","short":"15+","desc":"","inter":"In-Game Purchases","shown":"help"},
{"region":"russia","board":"RARS","rating":"12","short":"12","desc":"Violence, Fear","inter":"In-Game Purchases","shown":"help"}]}$json$)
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
        'region', coalesce((select value from s where key = 'ph_region'), 'eu')) end,
    'ratings', case when (select value from s where key = 'ratings_on') = '1'
      then (select value::json from s where key = 'age_ratings') end
  ) $$;
revoke all on function public.site_public() from public;
grant execute on function public.site_public() to anon, authenticated;
