-- 0028: Emails to parents (SPEC-052 reports and request notes), sent through Resend from reports@send.dreneric.com.
-- Nick, 30 Nov 2026: "Ok for resend", the privacy changes for email providers, CAN-SPAM and CASL.
-- What it does, in plain words:
--   1. parent_email_log: one row per email sent (which parent account, which kind, which day or request), so an email is
--      never sent twice. Nothing about a child. Kept 90 days. Nobody reads it but the server.
--   2. Two secrets made inside the database and kept in its vault (in no file, seen by nobody):
--      parent_email_cron lets the schedule start the function; parent_email_token signs the unsubscribe links, so a link
--      works for one parent and one kind of email only. Only the backend may use them.
--   3. The owner's switch for all parent emails: owner_text_settings key 'parent_emails', 'on' or 'paused' (Nick, 30 Nov 2026:
--      "owner setting is important, especially if something goes wrong"). While paused nothing is sent; unsubscribing
--      still works. parent_email_counts gives the owner how many emails went out each day, by kind (no accounts, no addresses).
--   4. Every 15 minutes the database calls the backend function "parent-email" with {"action":"run"}. The function sends
--      request notes for new waiting requests, and the reports that are due (18:00 Toronto time), only to parents who
--      turned them on in the parent portal.
create extension if not exists pg_net with schema extensions;

create table if not exists public.parent_email_log (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('report', 'request')),
  key text not null check (key ~ '^[a-z0-9:-]{1,40}$'),
  sent_at timestamptz not null default now(),
  unique (user_id, kind, key)
);
alter table public.parent_email_log enable row level security;
revoke all on public.parent_email_log from anon, authenticated;

alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check check (key in ('mail_address', 'parent_emails'));
alter table public.owner_text_settings drop constraint if exists owner_text_settings_parent_emails_check;
alter table public.owner_text_settings add constraint owner_text_settings_parent_emails_check check (key <> 'parent_emails' or value in ('on', 'paused'));
insert into public.owner_text_settings (key, value) values ('parent_emails', 'on') on conflict (key) do nothing;

create or replace function public.parent_email_counts(p_days integer default 14) returns table (day date, kind text, sent bigint)
language sql stable security definer set search_path = public as $$
  select (sent_at at time zone 'America/Toronto')::date, kind, count(*) from public.parent_email_log
  where (auth.jwt() ->> 'email') = 'yammay@gmail.com' and sent_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  group by 1, 2 order by 1 desc, 2;
$$;
revoke all on function public.parent_email_counts(integer) from public, anon;
grant execute on function public.parent_email_counts(integer) to authenticated;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'parent_email_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'parent_email_cron',
      'Lets the schedule start the parent-email function (migration 0028)');
  end if;
  if not exists (select 1 from vault.secrets where name = 'parent_email_token') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'parent_email_token',
      'Signs the unsubscribe links in parent emails (migration 0028)');
  end if;
end $$;

create or replace function public.parent_email_cron_ok(p text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'parent_email_cron' and decrypted_secret = p);
$$;
create or replace function public.parent_email_token_key() returns text
language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'parent_email_token';
$$;
revoke all on function public.parent_email_cron_ok(text) from public, anon, authenticated;
revoke all on function public.parent_email_token_key() from public, anon, authenticated;
grant execute on function public.parent_email_cron_ok(text) to service_role;
grant execute on function public.parent_email_token_key() to service_role;

select cron.unschedule(jobid) from cron.job where jobname in ('parent-email', 'parent-email-log-trim');
select cron.schedule('parent-email', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/parent-email',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'parent_email_cron')),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 5000);
$job$);
select cron.schedule('parent-email-log-trim', '40 3 * * *', $job$
  delete from public.parent_email_log where sent_at < now() - interval '90 days';
$job$);
