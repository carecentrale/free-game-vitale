-- 0074: Wanderers learn from how everyone plays (SPEC-142, EPIC-19; Nick's yes to the epic, 11 Dec 2026).
-- What it does, in plain words:
--   1. A small table of weekly habits, wanderer_habits: the week (its Monday, Toronto), the habit's game word, a number,
--      and how many different games it was counted from. No game id, child id, world, place, build, name or look.
--   2. wanderer_habits_count() counts last week's gameplay records that are already kept (no new kinds, no new fields)
--      into it. A habit is written only when at least wan_learn_min (50) different games gave it; otherwise the last
--      week's value stays in use. Habits: the share of play by kind (dungeons, quests and errands, chopping, building,
--      sky travel and catapults), the quest time labels picked, the middle run length and minutes a floor per time
--      label, the share of Gentle, Bold and Daring, the games counted, play by hour of the day (Toronto) and the start
--      of the busiest wan_hours (8) hours in a row.
--   3. A schedule runs it every Monday at 07:05 and 08:05 UTC (03:00 Toronto in summer and in winter; the second run
--      writes the same numbers again).
--   4. Everyone may read the table (the game reads it once a week); only the owner may change used (Learn from this week).
-- Nothing leaves the database; no AI model is used. The rows hold counts only and are kept 12 months, like the gameplay records.

create table if not exists public.wanderer_habits (
  week date not null,
  habit text not null check (habit ~ '^[a-z0-9_]{1,40}$'),
  value numeric not null check (value >= 0 and value <= 100000),
  games int not null check (games >= 0),
  used boolean not null default true,
  made_at timestamptz not null default now(),
  primary key (week, habit)
);
alter table public.wanderer_habits enable row level security;
revoke all on public.wanderer_habits from anon, authenticated;
grant select on public.wanderer_habits to anon, authenticated;
grant update (used) on public.wanderer_habits to authenticated;
drop policy if exists "everyone reads wanderer habits" on public.wanderer_habits;
create policy "everyone reads wanderer habits" on public.wanderer_habits for select to anon, authenticated using (true);
drop policy if exists "owner keeps wanderer habits in use" on public.wanderer_habits;
create policy "owner keeps wanderer habits in use" on public.wanderer_habits for update to authenticated
  using ((auth.jwt() ->> 'email') = 'yammay@gmail.com') with check ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create or replace function public.wanderer_habits_count(p_week date default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  wk date := coalesce(p_week, (date_trunc('week', now() at time zone 'America/Toronto') - interval '7 days')::date);
  t0 timestamptz := wk::timestamp at time zone 'America/Toronto';
  t1 timestamptz := (wk + 7)::timestamp at time zone 'America/Toronto';
  mn int := greatest(coalesce((select value::int from market_settings where key = 'wan_learn_min'), 50), 2);
  learn boolean := coalesce((select value from market_settings where key = 'wan_learn'), 1) = 1;
  hrs int := least(greatest(coalesce((select value::int from market_settings where key = 'wan_hours'), 8), 1), 24);
  n int;
  wrote int := 0;
  best int := -1;
  best_h int;
  s bigint;
  h int;
begin
  create temp table if not exists wh_rows (habit text, value numeric, games int) on commit drop;
  truncate wh_rows;

  -- 1. the share of play by kind (only kinds already kept)
  insert into wh_rows
  with e as (
    select player_id, case
      when kind = 'dungeon_entered' then 'dive'
      when kind in ('mission_taken', 'castle_chore') then 'quest'
      when kind = 'tree_chopped' then 'chop'
      when kind = 'raft_built' then 'build'
      when kind in ('tour_boarded', 'island_visited', 'catapult') then 'sky' end as g
    from game_events
    where created_at >= t0 and created_at < t1 and player_id is not null
      and kind in ('dungeon_entered', 'mission_taken', 'castle_chore', 'tree_chopped', 'raft_built', 'tour_boarded', 'island_visited', 'catapult')
  ), tot as (select count(*)::numeric as tc from e)
  select 'share_' || g, round(count(*) / nullif((select tc from tot), 0), 4), count(distinct player_id)::int from e group by g;

  -- 2. the quest time labels picked
  insert into wh_rows
  with e as (
    select player_id, split_part(detail, ' ', 2) as l from game_events
    where created_at >= t0 and created_at < t1 and player_id is not null and kind = 'quest_started' and split_part(detail, ' ', 2) in ('10', '30', '60', 'sp')
  ), tot as (select count(*)::numeric as tc from e)
  select 'quest_' || l, round(count(*) / nullif((select tc from tot), 0), 4), count(distinct player_id)::int from e group by l;

  -- 3. the middle run length and minutes a floor, per time label (run_ended: how, floors, minutes, label)
  insert into wh_rows
  with e as (
    select player_id, split_part(detail, ' ', 2)::int as fl, split_part(detail, ' ', 3)::int as mins, split_part(detail, ' ', 4) as l
    from game_events
    where created_at >= t0 and created_at < t1 and player_id is not null and kind = 'run_ended'
      and detail ~ '^[a-z]+ [0-9]{1,3} [0-9]{1,4} (10|30|60|sp|dive|team)$'
  )
  select 'run_min_' || l, percentile_cont(0.5) within group (order by mins)::numeric, count(distinct player_id)::int from e group by l
  union all
  select 'floor_min_' || l, round((percentile_cont(0.5) within group (order by mins::numeric / fl))::numeric, 2), count(distinct player_id)::int from e where fl > 0 group by l;

  -- 4. the share of Gentle, Bold and Daring
  insert into wh_rows
  with e as (
    select player_id, detail as l from game_events
    where created_at >= t0 and created_at < t1 and player_id is not null and kind = 'dungeon_setting_picked' and detail in ('gentle', 'bold', 'daring')
  ), tot as (select count(*)::numeric as tc from e)
  select 'set_' || l, round(count(*) / nullif((select tc from tot), 0), 4), count(distinct player_id)::int from e group by l;

  -- 5. the games counted, play by hour of the day (Toronto, from the time each record arrived) and the busiest hours
  select count(distinct player_id) into n from game_events where created_at >= t0 and created_at < t1 and player_id is not null;
  if n >= mn then
    insert into wh_rows values ('games', n, n);
    insert into wh_rows
    with e as (select extract(hour from created_at at time zone 'America/Toronto')::int as hr, player_id from game_events
               where created_at >= t0 and created_at < t1 and player_id is not null),
         tot as (select count(*)::numeric as tc from e)
    select 'hour_' || lpad(hr::text, 2, '0'), round(count(*) / nullif((select tc from tot), 0), 4), count(distinct player_id)::int from e group by hr;
    for h in 0..23 loop
      select coalesce(sum(value), 0) * 10000 into s from wh_rows
        where habit like 'hour\_%' and ((substr(habit, 6)::int - h + 24) % 24) < hrs;
      if s > best then best := s; best_h := h; end if;
    end loop;
    insert into wh_rows values ('busy_start', best_h, n);
  end if;

  -- only habits from at least mn different games; the rest keep last week's value
  insert into wanderer_habits (week, habit, value, games, used)
  select wk, habit, value, games, learn from wh_rows where games >= mn and value is not null
  on conflict (week, habit) do update set value = excluded.value, games = excluded.games, used = excluded.used, made_at = now();
  get diagnostics wrote = row_count;
  update wanderer_habits set used = learn where week = wk and used is distinct from learn;   -- one week, one answer
  delete from wanderer_habits where week < (wk - interval '12 months')::date;   -- kept as long as gameplay records (12 months)
  return wrote;
end $$;
revoke all on function public.wanderer_habits_count(date) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'wanderer-habits-weekly';
select cron.schedule('wanderer-habits-weekly', '5 7,8 * * 1', $$select public.wanderer_habits_count()$$);
