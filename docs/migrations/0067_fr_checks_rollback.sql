-- Rollback of 0067 (French list check, SPEC-122 version 3), only if it must be undone. Run in the Supabase SQL Editor.
-- Turns French off for players first (it was only allowed on after the check), then removes the guard, the functions and the
-- table. The check's results are lost with the table; nothing about any player is in them.
update public.market_settings set value = 0 where key = 'subj_fr_on';
drop trigger if exists market_settings_fr_offer_guard on public.market_settings;
drop function if exists public.fr_offer_guard(), public.fr_check_ready(), public.fr_check_decide(text, text, text, text);
drop table if exists public.fr_checks;
