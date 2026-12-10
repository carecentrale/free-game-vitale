-- 0056: Staff lives (SPEC-109, EPIC-10; Nick's "epic 10 approved", 10 Dec 2026, covers the epic's database changes).
-- What it does, in plain words:
-- 1. staff_plans: the castle folk's day plans for a week, written by the server function "staff-lives" with Claude and
--    checked by a second AI request (one row per castle size, style, day of the week and variant; 252 a week by default).
--    A plan holds a story id from the game's list, each person's six activities and their checked lines. Nothing about any
--    child or player is in it. Only the function writes it (the server's own key); only the owner's account reads it whole
--    and can reject a plan. Games ask for one plan at a time with staff_plan_get. Kept 8 weeks (the function removes older).
-- 2. staff_lives_jobs: the steps of each weekly run (which batch of Anthropic's Message Batches API it is waiting for).
--    Owner reads only.
-- 3. staff_plan_get(week, size, style, day, variant): the plan games use, or null (the built-in routine and lines): paused by
--    the owner, rejected, not used after the check, or none. A week with no plans yet (the run not done, or skipped because the
--    month's AI cap was reached) uses the latest earlier week's plan for the same castle and day, so last week repeats.
-- 4. staff_lives_cost: the function records each step's cost in ai_costs (product staff_lives), so it shows in the AI costs
--    card and counts toward the month's AI cap. staff_lives_owner: the owner card's numbers.
-- 5. The schedule: every 20 minutes the database calls the function with a secret made here and kept in the vault
--    (staff_lives_cron_ok checks it). The function starts the next week's run on the owner's run day and hour (Sunday 03:00
--    Toronto by default) and carries every run on.
-- 6. The owner's settings: lives_on, lives_price_in, lives_price_out, lives_variants, lives_max_len, lives_pass,
--    lives_run_day, lives_run_hour (Market prices, part "lives") and the text setting lives_model (claude-haiku-5-5).

create table if not exists public.staff_plans (
  week date not null,
  size text not null check (size in ('tower', 'castle', 'great')),
  style smallint not null check (style between 0 and 2),
  day smallint not null check (day between 0 and 6),
  variant smallint not null check (variant between 0 and 7),
  plan jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'ok', 'unused')),
  lines_total integer not null default 0,
  lines_checked integer not null default 0,
  lines_dropped integer not null default 0,
  tries smallint not null default 1,
  rejected boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (week, size, style, day, variant),
  check (octet_length(plan::text) <= 40000)
);
alter table public.staff_plans enable row level security;
revoke all on public.staff_plans from anon, authenticated;
grant select, update (rejected) on public.staff_plans to authenticated;
drop policy if exists "owner reads staff plans" on public.staff_plans;
create policy "owner reads staff plans" on public.staff_plans for select to authenticated using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');
drop policy if exists "owner rejects staff plans" on public.staff_plans;
create policy "owner rejects staff plans" on public.staff_plans for update to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com') with check ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create table if not exists public.staff_lives_jobs (
  id bigint generated always as identity primary key,
  week date not null,
  phase text not null check (phase in ('write', 'check', 'rewrite', 'recheck', 'done', 'failed', 'skipped')),
  batch_id text not null default '' check (char_length(batch_id) <= 80),
  source text not null check (source in ('weekly', 'owner')),
  model text not null default '' check (char_length(model) <= 60),
  again text[] not null default '{}',
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists staff_lives_jobs_week on public.staff_lives_jobs (week);
alter table public.staff_lives_jobs enable row level security;
revoke all on public.staff_lives_jobs from anon, authenticated;
grant select on public.staff_lives_jobs to authenticated;
drop policy if exists "owner reads staff lives jobs" on public.staff_lives_jobs;
create policy "owner reads staff lives jobs" on public.staff_lives_jobs for select to authenticated using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

-- The plan games use (or null): this week's, else the latest earlier week's for the same castle and day
create or replace function public.staff_plan_get(p_week date, p_size text, p_style integer, p_day integer, p_variant integer) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
declare r public.staff_plans;
begin
  if public.gate_num('lives_on', 1) <> 1 then return null; end if;
  select * into r from public.staff_plans where week = p_week and size = p_size and style = p_style and day = p_day and variant = p_variant;
  if found and r.status <> 'draft' then
    return case when r.status = 'ok' and not r.rejected then r.plan end;
  end if;
  select * into r from public.staff_plans where week < p_week and week >= p_week - 56 and size = p_size and style = p_style and day = p_day and variant = p_variant
    and status = 'ok' and not rejected order by week desc limit 1;
  return case when found then r.plan end;
end $$;
revoke all on function public.staff_plan_get(date, text, integer, integer, integer) from public;
grant execute on function public.staff_plan_get(date, text, integer, integer, integer) to anon, authenticated;

-- A step's cost (US dollars worked out by the function from the owner's prices, batches at half price), in Canadian dollars too
create or replace function public.staff_lives_cost(p_model text, p_in integer, p_out integer, p_usd numeric) returns numeric
  language plpgsql security definer set search_path = public as $$
declare usd numeric := greatest(0, coalesce(p_usd, 0)); cad numeric := usd * public.gate_num('ai_usd_cad', 1.40);
begin
  if usd = 0 and coalesce(p_in, 0) = 0 and coalesce(p_out, 0) = 0 then return 0; end if;
  insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
    values (null, 'staff_lives', 'owner', left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad);
  return cad;
end $$;
revoke all on function public.staff_lives_cost(text, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.staff_lives_cost(text, integer, integer, numeric) to service_role;

-- The owner card: each week's plans (counts), the last runs, and the cost this week and this month (Canadian dollars)
create or replace function public.staff_lives_owner() returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  return jsonb_build_object(
    'weeks', coalesce((select jsonb_agg(w order by w ->> 'week' desc) from (select jsonb_build_object('week', week, 'ok', count(*) filter (where status = 'ok' and not rejected),
      'unused', count(*) filter (where status = 'unused'), 'draft', count(*) filter (where status = 'draft'), 'rejected', count(*) filter (where rejected),
      'checked', coalesce(sum(lines_checked), 0), 'dropped', coalesce(sum(lines_dropped) filter (where status <> 'draft'), 0)) w
      from public.staff_plans group by week) x), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('week', week, 'phase', phase, 'source', source, 'model', model, 'started_at', started_at, 'updated_at', updated_at) order by id desc)
      from (select * from public.staff_lives_jobs order by id desc limit 12) j), '[]'::jsonb),
    'cost_week', coalesce((select sum(cost_cad) from public.ai_costs where product_id = 'staff_lives' and at >= now() - interval '7 days'), 0),
    'cost_month', coalesce((select sum(cost_cad) from public.ai_costs where product_id = 'staff_lives'
      and at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto'), 0),
    'model', (select value from public.owner_text_settings where key = 'lives_model'));
end $$;
revoke all on function public.staff_lives_owner() from public, anon;
grant execute on function public.staff_lives_owner() to authenticated;

-- The owner's settings
insert into public.market_settings (key, value) values ('lives_on', 1), ('lives_price_in', 0.10), ('lives_price_out', 0.50), ('lives_variants', 4),
  ('lives_max_len', 90), ('lives_pass', 80), ('lives_run_day', 0), ('lives_run_hour', 3) on conflict (key) do nothing;
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model'));
insert into public.owner_text_settings (key, value) values ('lives_model', 'claude-haiku-5-5') on conflict (key) do nothing;

-- The schedule's secret and its check (the bird-facts pattern, migration 0021)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'staff_lives_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'staff_lives_cron',
      'The schedule''s secret for the staff-lives function (SPEC-109)');
  end if;
end $$;
create or replace function public.staff_lives_cron_ok(p text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'staff_lives_cron' and decrypted_secret = p);
$$;
revoke all on function public.staff_lives_cron_ok(text) from public, anon, authenticated;
grant execute on function public.staff_lives_cron_ok(text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'staff-lives-tick';
select cron.schedule('staff-lives-tick', '*/20 * * * *', $job$
  select net.http_post(
    url := 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/staff-lives',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'staff_lives_cron')),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 120000);
$job$);
