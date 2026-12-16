-- Undo of 0083_owner_metrics_job.sql (the nightly owner metrics job, SPEC-149 parts B and C). Not a step: run only to undo it.
-- The schedule stops, the Owner metrics tab says "Waiting for numbers", and the run notes are gone. The numbers already
-- saved in owner_metrics_daily (migration 0076) stay.
select cron.unschedule(jobid) from cron.job where jobname = 'owner-metrics-hourly';
drop function if exists public.owner_metrics_cron_ok(text);
delete from vault.secrets where name = 'owner_metrics_cron';
drop function if exists public.owner_metrics_read(date, date);
drop function if exists public.owner_metrics_game(date);
drop table if exists public.owner_metrics_runs;
