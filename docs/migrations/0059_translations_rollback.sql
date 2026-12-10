-- Rollback of 0059 (SPEC-117 translations), only if it must be undone. Run in the Supabase SQL Editor.
-- It turns French and Spanish off for players first, then removes the schedule, the guard, the functions, the settings
-- and the three tables. Translations already made are lost with the table: export them first if they are wanted
-- (select * from public.translations). Nothing about any player is in them. Games keep working in English.
update public.market_settings set value = 0 where key in ('lang_fr', 'lang_es');
select cron.unschedule(jobid) from cron.job where jobname = 'translate-tick';
drop trigger if exists market_settings_lang_guard on public.market_settings;
drop trigger if exists translations_log on public.translations;
drop function if exists public.tr_lang_guard(), public.tr_log(), public.tr_ready(text), public.tr_safety(text), public.tr_cost(text, integer, integer, numeric),
  public.tr_month_usd(), public.tr_owner(), public.tr_review(text, text, text, integer), public.tr_set(text, text, text), public.tr_undo(bigint),
  public.tr_put(jsonb, text), public.tr_cron_ok(text);
delete from public.market_settings where key in ('lang_fr', 'lang_es', 'tr_price_in', 'tr_price_out', 'tr_check_price_in', 'tr_check_price_out', 'tr_batch', 'tr_cap_month', 'tr_chunk');
delete from public.owner_text_settings where key in ('tr_model', 'tr_check_model');
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model'));
delete from vault.secrets where name = 'tr_cron';
drop table if exists public.tr_jobs, public.tr_changes, public.translations;
