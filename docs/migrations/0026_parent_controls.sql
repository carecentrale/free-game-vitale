-- 0026: Parent controls (SPEC-052, game 0.6.120). Written 29 Nov 2026; applied under Nick's standing yes for EPIC-1's
-- migrations ("apply all database changes for these specs"; "go ahead", 29 Nov 2026).
-- What it does, in plain words:
-- 1. parent_settings: one row per signed-in grown-up: the daily and monthly gem spending limits (0 = no limit), Ask me for
--    every purchase, Ask me first for big trades and its amount, Trading on or off, the email choices (all off to start),
--    and whether the Set up card was seen. Each grown-up reads and changes only their own row. Nothing about the child.
-- 2. parent_requests: a child's "Ask a grown-up" for a purchase over the limit (later also big trades, SPEC-051): what (a
--    game id and its name in game words), how many gems, waiting / yes / no / cancelled / done. Made by the game on a device
--    where that grown-up is signed in; read and answered by the same grown-up. At most 5 waiting per grown-up.
-- 3. A daily job: a request not answered in 3 days is quietly cancelled; answered or cancelled requests are deleted 30 days
--    later. Both tables go with the grown-up's account (Delete my data deletes the account).

create table if not exists public.parent_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day_limit integer not null default 0 check (day_limit in (0, 50, 100, 250, 500, 1000)),
  month_limit integer not null default 0 check (month_limit in (0, 500, 1000, 2500, 5000)),
  ask_all boolean not null default false,
  big_trade_on boolean not null default true,
  big_trade_amount integer not null default 200 check (big_trade_amount in (50, 100, 200, 500, 1000)),
  trading_on boolean not null default true,
  email_reports text not null default 'off' check (email_reports in ('off', 'daily', 'weekly', 'monthly')),
  email_requests boolean not null default false,
  email_limits boolean not null default false,
  setup_seen boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.parent_settings enable row level security;
revoke all on public.parent_settings from anon, authenticated;
grant select, insert, update on public.parent_settings to authenticated;
create policy "own parent settings" on public.parent_settings for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.parent_requests (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('purchase', 'trade')),
  what text not null check (what ~ '^[a-z0-9_:]{1,80}$'),
  label text not null check (char_length(label) between 1 and 80),
  gems integer not null check (gems between 0 and 1000000),
  status text not null default 'waiting' check (status in ('waiting', 'yes', 'no', 'cancelled', 'done')),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index if not exists parent_requests_user on public.parent_requests (user_id, status);
alter table public.parent_requests enable row level security;
revoke all on public.parent_requests from anon, authenticated;
grant select, insert, update on public.parent_requests to authenticated;
grant usage on sequence public.parent_requests_id_seq to authenticated;
create policy "own requests read" on public.parent_requests for select to authenticated using (auth.uid() = user_id);
create policy "own requests make" on public.parent_requests for insert to authenticated with check (auth.uid() = user_id and status = 'waiting');
create policy "own requests answer" on public.parent_requests for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- At most 5 waiting requests per grown-up; an answer is stamped with its time
create or replace function public.parent_requests_rules() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.parent_requests where user_id = new.user_id and status = 'waiting') >= 5 then
      raise exception 'too_many_requests';
    end if;
  elsif new.status <> old.status then
    if old.status in ('no', 'cancelled', 'done') then raise exception 'request_closed'; end if;
    if new.status in ('yes', 'no', 'cancelled') then new.answered_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists parent_requests_rules_trigger on public.parent_requests;
create trigger parent_requests_rules_trigger before insert or update on public.parent_requests
  for each row execute function public.parent_requests_rules();

create or replace function public.parent_requests_tidy() returns void
  language sql security definer set search_path = public as $$
  update public.parent_requests set status = 'cancelled', answered_at = now() where status = 'waiting' and created_at < now() - interval '3 days';
  delete from public.parent_requests where status in ('no', 'cancelled', 'done') and coalesce(answered_at, created_at) < now() - interval '30 days';
$$;
revoke all on function public.parent_requests_tidy() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'parent_requests_tidy_daily';
select cron.schedule('parent_requests_tidy_daily', '40 5 * * *', $$select public.parent_requests_tidy()$$);
