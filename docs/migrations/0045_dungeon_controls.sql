-- 0045: the grown-ups' Dungeons controls (EPIC-8, SPEC-090; game 0.6.163). Written 4 Dec 2026.
-- What it does, in plain words:
--   1. parent_settings (one row per signed-in grown-up) gets two free controls for the parent portal's Limits and safety,
--      card "Dungeons": dungeon_max (how intense dungeons can be: gentle, bold or daring; Bold until a grown-up chooses)
--      and dungeons_on (the humstones and the Underhum; On to start). Nothing about a child is stored: these are the
--      grown-up's settings. Until this step is applied the game keeps both on the device and treats them as Bold and On.
--   2. The change history (parent_changes, migrations 0037 and 0040) lists the two controls too, with Undo.
--   3. The security email for a safety control turned toward less safe (migration 0038) covers them: a higher ceiling
--      (gentle to bold, bold to daring) and Dungeons Off to On.
-- No tables, no records, no child data.
alter table public.parent_settings add column if not exists dungeons_on boolean not null default true;
alter table public.parent_settings add column if not exists dungeon_max text not null default 'bold';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'parent_settings_dungeon_max_check') then
    alter table public.parent_settings add constraint parent_settings_dungeon_max_check check (dungeon_max in ('gentle', 'bold', 'daring'));
  end if;
end $$;

-- the change history lists the two new controls (the same function as migration 0040, two keys added)
create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true,"money_budget":null,"money_fewer":false,"dungeons_on":true,"dungeon_max":"bold"}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn',
    'money_budget', 'money_fewer', 'dungeons_on', 'dungeon_max'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;

-- less safe: a higher ceiling, or Dungeons turned back on (the same function as migration 0038, two cases added)
create or replace function public.signin_less_safe(k text, o text, n text) returns boolean language sql immutable set search_path = public as $$
  select case
    when k in ('day_limit', 'month_limit') then coalesce(nullif(n, '0')::numeric, 1e12) > coalesce(nullif(o, '0')::numeric, 1e12)
    when k = 'big_trade_amount' then n::numeric > coalesce(o, '200')::numeric
    when k in ('together') then coalesce(o, 'on') = 'off' and n = 'on'
    when k = 'dragons' then array_position(array['off', 'high', 'on'], n) > array_position(array['off', 'high', 'on'], coalesce(o, 'on'))
    when k = 'dungeon_max' then array_position(array['gentle', 'bold', 'daring'], n) > array_position(array['gentle', 'bold', 'daring'], coalesce(o, 'bold'))
    when k in ('trading_on', 'own_names', 'power_ups', 'sky_on', 'sky_gems', 'dungeons_on') then coalesce(o, 'false') = 'false' and n = 'true'
    when k in ('big_trade_on', 'ask_all') then coalesce(o, 'true') = 'true' and n = 'false'
    else false end $$;
revoke all on function public.signin_less_safe(text, text, text) from public, anon;
