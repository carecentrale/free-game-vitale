-- 0066: "Website and search" owner settings (SPEC-102 part H, v2 approved by Nick 10 Dec 2026). Written 10 Dec 2026.
-- Nick (10 Dec 2026): database changes may be applied without asking as long as a rollback file exists:
-- 0066_site_settings_rollback.sql undoes this file.
-- What it does, in plain words:
-- 1. site_settings: five owner settings for the website (never the game or the app):
--      site_counts_on     '1' or '0': Vercel Web Analytics page counts on website pages (starts '1')
--      ga_on              '1' or '0': Google Analytics 4 on website pages, after a grown-up's yes (starts '0')
--      play_listing_live  '1' or '0': the "Get it on Google Play" badge on the website (starts '0')
--      ga_id              '' or a Google Analytics 4 measurement ID: G- then 4 to 16 capital letters or digits
--      gsc_codes          '' or 1 to 5 Search Console verification codes, one per line (letters, digits, - and _)
--    Nothing typed here can run as code on the website: the checks below refuse anything else. Only the owner's
--    account reads and changes the table itself.
-- 2. site_settings_log: every change (what, old value, new value, when, who), written by the database itself, read only
--    by the owner. Undo in the admin card writes the old value back (logged too).
-- 3. site_public(): the only thing anyone else can read: the three switches, the GA4 ID only while ga_on is '1', and the
--    Search Console codes. These are public by design (they appear in every page's source). Nothing about any player.
--    The website reads it through dreneric.com/api/site-settings, kept 5 minutes by Vercel's CDN.

create table if not exists public.site_settings (
  key text primary key check (key in ('site_counts_on', 'ga_on', 'play_listing_live', 'ga_id', 'gsc_codes')),
  value text not null default '',
  changed_at timestamptz not null default now(),
  constraint site_settings_value_check check (
    (key in ('site_counts_on', 'ga_on', 'play_listing_live') and value in ('0', '1'))
    or (key = 'ga_id' and value ~ '^(G-[A-Z0-9]{4,16})?$')
    or (key = 'gsc_codes' and value ~ '^([A-Za-z0-9_-]{10,100}(\n[A-Za-z0-9_-]{10,100}){0,4})?$')
  )
);
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon, authenticated;
grant select, update on public.site_settings to authenticated;
drop policy if exists "owner reads and changes site settings" on public.site_settings;
create policy "owner reads and changes site settings" on public.site_settings for all to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com') with check ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

insert into public.site_settings (key, value) values ('site_counts_on', '1'), ('ga_on', '0'), ('play_listing_live', '0'),
  ('ga_id', ''), ('gsc_codes', '')
  on conflict (key) do nothing;

create table if not exists public.site_settings_log (
  id bigserial primary key,
  key text not null,
  old_value text,
  new_value text,
  changed_at timestamptz not null default now(),
  who text not null check (who in ('owner', 'automatic'))
);
alter table public.site_settings_log enable row level security;
revoke all on public.site_settings_log from anon, authenticated;
grant select on public.site_settings_log to authenticated;
drop policy if exists "owner reads the site settings log" on public.site_settings_log;
create policy "owner reads the site settings log" on public.site_settings_log for select to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create or replace function public.site_settings_logged() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.value = new.value then return new; end if;
  insert into public.site_settings_log (key, old_value, new_value, who)
    values (new.key, case when tg_op = 'UPDATE' then old.value end, new.value,
      case when coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com' then 'owner' else 'automatic' end);
  return new;
end $$;
revoke all on function public.site_settings_logged() from public, anon, authenticated;
drop trigger if exists site_settings_log_trigger on public.site_settings;
create trigger site_settings_log_trigger after update on public.site_settings
  for each row execute function public.site_settings_logged();

create or replace function public.site_public() returns json
  language sql stable security definer set search_path = public as $$
  with s as (select key, value from public.site_settings)
  select json_build_object(
    'counts', coalesce((select value = '1' from s where key = 'site_counts_on'), false),
    'ga', case when (select value from s where key = 'ga_on') = '1' then nullif((select value from s where key = 'ga_id'), '') end,
    'play', coalesce((select value = '1' from s where key = 'play_listing_live'), false),
    'gsc', coalesce((select to_json(regexp_split_to_array(value, '\n')) from s where key = 'gsc_codes' and value <> ''), '[]'::json)
  ) $$;
revoke all on function public.site_public() from public;
grant execute on function public.site_public() to anon, authenticated;
