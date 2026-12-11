-- Rollback of 0074: stops the weekly count and removes the habits (wanderers go back to the built-in mix).
select cron.unschedule(jobid) from cron.job where jobname = 'wanderer-habits-weekly';
drop function if exists public.wanderer_habits_count(date);
drop table if exists public.wanderer_habits;
