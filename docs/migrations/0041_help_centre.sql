-- 0041: the help centre and Get help in the game (SPEC-081 v2, EPIC-6; game 0.6.157).
-- Approved by Nick on 3 Dec 2026 at 22:42 (the hand-off "SPEC-079 to SPEC-083", approved with its database changes).
-- 1. help_popular(): the most opened help pages, from the help_centre page-open records (kind, section and article id only;
--    nothing about a visitor). The owner's help_popular number (5) says how many. Anyone can ask (the help home page).
-- 2. support_messages: one row per message sent from the game's Get help panel, so the server can hold a device to the
--    owner's help_msgs_day a day (3) and the owner can see counts. The row holds the device's random code (hash), the
--    family's grown-up account (when there is one), the kind (a child's problem or a grown-up's message), the topic and
--    the time. Never the grown-up's typed text (that goes only into the email to the support inbox) and nothing about a
--    child. Rows are deleted after the owner's help_keep_days (30). Written only by the server function support-message.
-- 3. The owner's numbers are market_settings rows (who, when, undo): help_popular 5, help_reply_days 3, help_msgs_day 3,
--    help_keep_days 30.
create or replace function public.help_popular() returns table (id text, n bigint)
  language sql stable security definer set search_path = public as $$
  select split_part(detail, ' ', 3) as id, count(*) as n from public.game_events
  where kind = 'help_centre' and detail like 'open grownups %' and created_at > now() - interval '90 days'
    and split_part(detail, ' ', 3) ~ '^[a-z0-9-]{2,40}$' and split_part(detail, ' ', 3) <> 'list'
  group by 1 order by 2 desc, 1 limit greatest(1, least(20, public.gate_num('help_popular', 5)::int)) $$;
revoke all on function public.help_popular() from public;
grant execute on function public.help_popular() to anon, authenticated;

create table if not exists public.support_messages (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('problem', 'grownup')),
  topic text not null check (topic in ('stuck', 'broken', 'lost', 'else', 'playing', 'purchases', 'pin', 'privacy', 'other'))
);
create index if not exists support_messages_device on public.support_messages (device_hash, at desc);
alter table public.support_messages enable row level security;
revoke all on public.support_messages from anon, authenticated;

-- the server function only (service role): 'limit', or the family's grown-up account id ('' when none), after noting it
create or replace function public.support_message_note(p_device text, p_kind text, p_topic text, p_user uuid) returns text
  language plpgsql security definer set search_path = public as $$
declare d text; u uuid := p_user; day_start timestamptz := date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto';
begin
  if coalesce(p_device, '') !~ '^[0-9a-f]{32,64}$' then return 'limit'; end if;
  d := public.gate_sha(p_device);
  if (select count(*) from public.support_messages where device_hash = d and at >= day_start) >= public.gate_num('help_msgs_day', 3) then return 'limit'; end if;
  if u is null then select user_id into u from public.pin_devices where device_hash = d order by linked_at desc limit 1; end if;
  insert into public.support_messages (device_hash, user_id, kind, topic) values (d, u, p_kind, p_topic);
  delete from public.support_messages where at < now() - make_interval(days => public.gate_num('help_keep_days', 30)::int);
  return coalesce(u::text, '');
end $$;
revoke all on function public.support_message_note(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.support_message_note(text, text, text, uuid) to service_role;

-- the owner's counts (Owner admin, Help centre): messages a day by kind and topic, last 30 days (never a device or account)
create or replace function public.support_message_counts() returns table (day date, kind text, topic text, n bigint)
  language sql stable security definer set search_path = public as $$
  select (at at time zone 'America/Toronto')::date, kind, topic, count(*) from public.support_messages
  where coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com' and at > now() - interval '30 days'
  group by 1, 2, 3 order by 1 desc, 2, 3 $$;
revoke all on function public.support_message_counts() from public, anon;
grant execute on function public.support_message_counts() to authenticated;

-- the server function only: the grown-up account linked to a device (0040's pin_devices), or null
create or replace function public.support_message_account(p_device text) returns uuid
  language sql stable security definer set search_path = public as $$
  select user_id from public.pin_devices where coalesce(p_device, '') ~ '^[0-9a-f]{32,64}$' and device_hash = public.gate_sha(p_device)
  order by linked_at desc limit 1 $$;
revoke all on function public.support_message_account(text) from public, anon, authenticated;
grant execute on function public.support_message_account(text) to service_role;
