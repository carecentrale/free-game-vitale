-- 0035: error reports that always arrive (game 0.6.144, Nick's rule of 2 Dec 2026: "the error logs need a fail safe to
-- communicate that the game is not working, even if the db is down for start-up problems").
-- The game's safety net keeps each report on the device until it is delivered, to this table or, when the database cannot
-- be reached, to the website's backup, which moves it in here later. So one report can arrive more than once:
--   report_id  the report's own number, made on the device; unique, so a report is stored once however it arrives
--   seen_at    when the device saw the error (created_at is when it reached the table, which can be later)
--   via        'game' (sent by the game) or 'backup' (moved in by the website's backup)
-- Older games send none of these (null), as before. The game's insert rule keeps its limits and adds these three.
alter table public.game_errors
  add column if not exists report_id text,
  add column if not exists seen_at timestamptz,
  add column if not exists via text;

create unique index if not exists game_errors_report_id on public.game_errors (report_id);

drop policy if exists "game logs errors (limited)" on public.game_errors;
create policy "game logs errors (limited)" on public.game_errors for insert to anon, authenticated with check (
  char_length(coalesce(version, '')) <= 20
  and char_length(coalesce(player_id, '')) <= 40
  and char_length(coalesce(message, '')) <= 500
  and char_length(coalesce(stack, '')) <= 2000
  and char_length(coalesce(where_seen, '')) <= 80
  and (report_id is null or report_id ~ '^[a-z0-9]{8,40}$')
  and (via is null or via in ('game', 'backup'))
  and (seen_at is null or (seen_at > now() - interval '31 days' and seen_at < now() + interval '1 day'))
);
