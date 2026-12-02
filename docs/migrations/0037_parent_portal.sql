-- 0037: one parent portal in five parts (SPEC-067 version 4, game 0.6.147). Approved by Nick on 1 Dec 2026 (spec
-- question 4: the record parent_portal; "approved specs") and the EPIC-4 build of 2 Dec 2026 ("go ahead"), which covers
-- the epic's database changes.
-- 1. One store of settings: parent_settings (migration 0026) gets the game's own controls, so a signed-in grown-up's
--    change on the website reaches the game the next time it is online, and the other way round. Each is null until a
--    signed-in grown-up first sets it (the game then keeps its own value, as before):
--      together   'on' or 'off'           Playing together
--      dragons    'on', 'high' or 'off'   Dragons
--      calm       true or false           Calm motion
--      power_ups  true or false           Power-ups
--      learn      the grown-up's Learning level choice: { band, math, words, restart, at } (the game applies it once)
--    and two words about the change, for the change history only: changed_from ('website' or 'game') and changed_device
--    ('phone', 'tablet' or 'computer'). Nothing about the child.
-- 2. parent_changes: every change to a control, made by a trigger on parent_settings: which control, the old and the
--    new value, when, from the website or the game, and the kind of device. Each grown-up reads only their own rows.
--    Kept the owner's portal_days (market_settings, 90 to start), then deleted. Goes with the account (Delete my data).
-- 3. The owner-only functions of 0036 lose the anon grant the database gives new functions by itself (they already
--    answered nothing to anyone but the owner).
alter table public.parent_settings add column if not exists together text check (together in ('on', 'off'));
alter table public.parent_settings add column if not exists dragons text check (dragons in ('on', 'high', 'off'));
alter table public.parent_settings add column if not exists calm boolean;
alter table public.parent_settings add column if not exists power_ups boolean;
alter table public.parent_settings add column if not exists learn jsonb check (learn is null or (jsonb_typeof(learn) = 'object' and pg_column_size(learn) < 400));
alter table public.parent_settings add column if not exists changed_from text check (changed_from in ('website', 'game'));
alter table public.parent_settings add column if not exists changed_device text check (changed_device in ('phone', 'tablet', 'computer'));

create table if not exists public.parent_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (key ~ '^[a-z_]{1,40}$'),
  old_value text check (char_length(old_value) <= 300),
  new_value text check (char_length(new_value) <= 300),
  changed_at timestamptz not null default now(),
  from_where text not null default 'website' check (from_where in ('website', 'game')),
  device text check (device in ('phone', 'tablet', 'computer'))
);
create index if not exists parent_changes_user on public.parent_changes (user_id, changed_at desc);
alter table public.parent_changes enable row level security;
revoke all on public.parent_changes from anon, authenticated;
grant select on public.parent_changes to authenticated;
create policy "own changes read" on public.parent_changes for select to authenticated using (auth.uid() = user_id);

create or replace function public.parent_changes_log() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  -- a first row is compared with the starting values, so only what the grown-up chose is listed
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{"day_limit":0,"month_limit":0,"ask_all":false,"big_trade_on":true,"big_trade_amount":200,"trading_on":true,"email_reports":"off","email_requests":false,"email_limits":false,"own_names":false,"neutral_avatars":false,"sky_on":true,"sky_gems":true}'::jsonb end;
  n jsonb := to_jsonb(new);
  days int := coalesce((select value::int from public.market_settings where key = 'portal_days'), 90);
begin
  foreach k in array array['day_limit', 'month_limit', 'ask_all', 'big_trade_on', 'big_trade_amount', 'trading_on', 'email_reports',
    'email_requests', 'email_limits', 'own_names', 'neutral_avatars', 'sky_on', 'sky_gems', 'together', 'dragons', 'calm', 'power_ups', 'learn'] loop
    if n ? k and coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.parent_changes (user_id, key, old_value, new_value, from_where, device)
        values (new.user_id, k, left(o ->> k, 300), left(n ->> k, 300), coalesce(new.changed_from, 'website'), new.changed_device);
    end if;
  end loop;
  delete from public.parent_changes where user_id = new.user_id and changed_at < now() - make_interval(days => days);
  return new;
end $$;
revoke all on function public.parent_changes_log() from public, anon, authenticated;
drop trigger if exists parent_changes_trigger on public.parent_settings;
create trigger parent_changes_trigger after insert or update on public.parent_settings
  for each row execute function public.parent_changes_log();

revoke execute on function public.pin_unlock_make(text) from anon;
revoke execute on function public.pin_resets_recent() from anon;
