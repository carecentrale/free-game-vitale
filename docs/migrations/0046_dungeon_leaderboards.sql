-- 0046: dungeon leaderboards (EPIC-8, SPEC-089; game 0.6.164). Written 4 Dec 2026. NOT APPLIED: waits for Nick's
-- privacy review (Nick, 4 Dec 2026: "Leaderboards stay off until my privacy review"), the privacy page row "Leaderboards"
-- and the Play Console Data safety update. The game sends nothing to these until the owner's lb_on is 1.
-- What it does, in plain words:
--   1. parent_settings gets leaderboard_on: the grown-up's switch, Off until they turn it on. Only a game whose grown-up is
--      signed in and turned it on ever appears on a list.
--   2. dungeon_runs: one row per finished run that counts: the game (trade_games id, from migration 0027), the dungeon's
--      game word, the time label, the band, shuffles, floors, minutes and the time label's guess. No name, nothing typed.
--      The server works out the points from these (the same rules as the game: base by band and label, lowered by
--      shuffles, the speed bonus, base points once a day per run, replays only add up to the best bonus), so a changed
--      phone cannot fake them. A run faster than the floor the owner sets is not counted and is flagged for the owner.
--   3. dungeon_board: one row per game and period (day, week, month; Toronto time) with its points.
--   4. Functions: dungeon_run_add (the game, with its secret), dungeon_board_top (anyone: the top N of a period, the
--      game-made user name and points only, nothing to tap), dungeon_board_mine (the game: its place), and the nightly
--      clean-up that keeps only the current day, week and month. Turning the switch off removes the game's rows at once.
alter table public.parent_settings add column if not exists leaderboard_on boolean not null default false;

create table if not exists public.dungeon_runs (
  id bigint generated always as identity primary key,
  game uuid not null references public.trade_games(id) on delete cascade,
  dungeon text not null check (dungeon ~ '^[a-z]{3,20}$'),
  label text not null check (label in ('10', '30', '60', 'sp', 'dive')),
  band int not null check (band between 0 and 4),
  shuffles int not null check (shuffles between 0 and 50),
  floors int not null check (floors between 0 and 1000),
  minutes numeric not null check (minutes >= 0 and minutes < 10000),
  est numeric not null check (est > 0 and est < 10000),
  day date not null,
  points int not null default 0,
  flagged boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists dungeon_runs_game_day on public.dungeon_runs (game, day);
alter table public.dungeon_runs enable row level security;
revoke all on public.dungeon_runs from anon, authenticated;

create table if not exists public.dungeon_board (
  game uuid not null references public.trade_games(id) on delete cascade,
  period text not null check (period in ('day', 'week', 'month')),
  starts date not null,
  points int not null default 0,
  primary key (game, period, starts)
);
alter table public.dungeon_board enable row level security;
revoke all on public.dungeon_board from anon, authenticated;

create or replace function public.dungeon_num(k text, d numeric) returns numeric language sql stable set search_path = public as $$
  select coalesce((select value from public.market_settings where key = k), d) $$;
create or replace function public.dungeon_period_start(p text, t timestamptz default now()) returns date language sql stable as $$
  select case p when 'day' then (t at time zone 'America/Toronto')::date
    when 'week' then date_trunc('week', t at time zone 'America/Toronto')::date
    else date_trunc('month', t at time zone 'America/Toronto')::date end $$;

-- A finished run from the game. Returns the points it added (0 when the game is not on the leaderboards).
create or replace function public.dungeon_run_add(p_game uuid, p_secret text, p_dungeon text, p_label text, p_band int, p_shuffles int, p_floors int, p_minutes numeric, p_est numeric)
  returns int language plpgsql security definer set search_path = public as $$
declare
  g public.trade_games; on_ boolean; base numeric; left_ numeric := 100; bonus int := 0; faster numeric; prev record; add_ int; d date := public.dungeon_period_start('day');
  i int;
begin
  if public.dungeon_num('lb_on', 0) <> 1 then return 0; end if;
  g := public.trade_game(p_game, p_secret);
  select coalesce(s.leaderboard_on, false) into on_ from public.parent_settings s where s.user_id = g.parent;
  if g.parent is null or not coalesce(on_, false) then return 0; end if;
  for i in 0 .. least(p_shuffles, 50) - 1 loop
    left_ := greatest(public.dungeon_num('q_floor', 25), round(left_ * (100 - (public.dungeon_num('q_drop1', 15) + public.dungeon_num('q_step', 5) * i)) / 100));
  end loop;
  base := public.dungeon_num('pts_base', 10) * public.dungeon_num('pts_band_' || (p_band + 1), (array[1, 1.5, 2.5, 4, 6])[p_band + 1])
    * case p_label when 'dive' then greatest(1, p_floors / 3.0) else public.dungeon_num('pts_' || p_label, case p_label when '10' then 1 when '30' then 2.5 when '60' then 5 else 8 end) end
    * left_ / 100;
  base := greatest(1, round(base));
  faster := (p_est - p_minutes) / p_est * 100;
  if faster >= public.dungeon_num('pts_speed_3', 50) then bonus := public.dungeon_num('pts_speed_3', 50);
  elsif faster >= public.dungeon_num('pts_speed_2', 25) then bonus := public.dungeon_num('pts_speed_2', 25);
  elsif faster >= public.dungeon_num('pts_speed_1', 10) then bonus := public.dungeon_num('pts_speed_1', 10); end if;
  -- faster than half a minute a floor cannot be played: not counted, flagged for the owner
  if p_minutes < p_floors * 0.5 then
    insert into public.dungeon_runs (game, dungeon, label, band, shuffles, floors, minutes, est, day, points, flagged) values (g.id, p_dungeon, p_label, p_band, p_shuffles, p_floors, p_minutes, p_est, d, 0, true);
    return 0;
  end if;
  select max(points) as pts, count(*) as n into prev from public.dungeon_runs where game = g.id and day = d and dungeon = p_dungeon and label = p_label and not flagged;
  if prev.n = 0 then add_ := round(base * (1 + bonus / 100.0));
  else add_ := greatest(0, round(base * (1 + bonus / 100.0)) - coalesce((select sum(points) from public.dungeon_runs where game = g.id and day = d and dungeon = p_dungeon and label = p_label and not flagged), 0)); end if;
  insert into public.dungeon_runs (game, dungeon, label, band, shuffles, floors, minutes, est, day, points) values (g.id, p_dungeon, p_label, p_band, p_shuffles, p_floors, p_minutes, p_est, d, add_);
  if add_ > 0 then
    insert into public.dungeon_board (game, period, starts, points) select g.id, p, public.dungeon_period_start(p), add_ from unnest(array['day', 'week', 'month']) p
      on conflict (game, period, starts) do update set points = public.dungeon_board.points + excluded.points;
  end if;
  return add_;
end $$;

-- The top of a period: the game-made user name and points only
create or replace function public.dungeon_board_top(p_period text) returns table (place bigint, name text, points int)
  language sql stable security definer set search_path = public as $$
  select row_number() over (order by b.points desc, b.game), g.tag, b.points
  from public.dungeon_board b join public.trade_games g on g.id = b.game join public.parent_settings s on s.user_id = g.parent
  where b.period = p_period and b.starts = public.dungeon_period_start(p_period) and s.leaderboard_on and g.tag is not null
  order by b.points desc, b.game limit (public.dungeon_num('lb_top', 100))::int $$;
create or replace function public.dungeon_board_mine(p_game uuid, p_secret text, p_period text) returns bigint
  language plpgsql stable security definer set search_path = public as $$
declare g public.trade_games; mine int;
begin
  g := public.trade_game(p_game, p_secret);
  select points into mine from public.dungeon_board where game = g.id and period = p_period and starts = public.dungeon_period_start(p_period);
  if mine is null then return null; end if;
  return 1 + (select count(*) from public.dungeon_board b join public.trade_games t on t.id = b.game join public.parent_settings s on s.user_id = t.parent
    where b.period = p_period and b.starts = public.dungeon_period_start(p_period) and s.leaderboard_on and b.points > mine);
end $$;

-- The grown-up turns it off: the game's rows go at once
create or replace function public.dungeon_board_off() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(old.leaderboard_on, false) and not coalesce(new.leaderboard_on, false) then
    delete from public.dungeon_board where game in (select id from public.trade_games where parent = new.user_id);
  end if;
  return new;
end $$;
drop trigger if exists dungeon_board_off on public.parent_settings;
create trigger dungeon_board_off after update on public.parent_settings for each row execute function public.dungeon_board_off();

revoke all on function public.dungeon_run_add(uuid, text, text, text, int, int, int, numeric, numeric), public.dungeon_board_top(text), public.dungeon_board_mine(uuid, text, text),
  public.dungeon_board_off(), public.dungeon_num(text, numeric), public.dungeon_period_start(text, timestamptz) from public;
grant execute on function public.dungeon_run_add(uuid, text, text, text, int, int, int, numeric, numeric), public.dungeon_board_top(text), public.dungeon_board_mine(uuid, text, text) to anon, authenticated;

-- Nightly: only the current day, week and month are kept; runs for 35 days (the server's own check of replays)
select cron.unschedule(jobid) from cron.job where jobname = 'dungeon_board_tidy';
select cron.schedule('dungeon_board_tidy', '17 5 * * *', $job$
  delete from public.dungeon_board where starts < public.dungeon_period_start(period);
  delete from public.dungeon_runs where created_at < now() - interval '35 days';
$job$);
