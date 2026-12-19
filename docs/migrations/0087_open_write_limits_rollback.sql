-- Undo of 0087_open_write_limits.sql. Not a step: run only to undo it.
drop trigger if exists worlds_write_limit on public.worlds;
drop trigger if exists trade_games_write_limit on public.trade_games;
drop trigger if exists reports_write_limit on public.reports;
drop trigger if exists game_events_write_limit on public.game_events;
drop trigger if exists game_errors_write_limit on public.game_errors;
drop trigger if exists debug_log_write_limit on public.debug_log;
drop function if exists public.write_limit_guard();
create or replace function public.bird_fact_flagged() returns trigger
language plpgsql security definer as $$
begin
  if new.kind = 'ai' and new.ai_line ~ '^[0-9]{1,12}$' then
    if (select count(distinct reporter) from public.reports where kind = 'ai' and ai_line = new.ai_line) >= 3 then
      update public.bird_facts set status = 'held', reason = 'flagged by 3 visits' where id = new.ai_line::bigint and status = 'approved';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.bird_fact_flagged() from public, anon, authenticated;
drop function if exists public.write_rate_hit(text, text, text);
drop function if exists public.write_rate_cap(text);
drop table if exists public.write_rate;
