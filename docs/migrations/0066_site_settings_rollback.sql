-- Undo of 0066_site_settings.sql ("Website and search" owner settings, SPEC-102). Not a step: run only to undo it.
-- The website then reads no settings: /api/site-settings answers "off" for everything (no counter, no Google tag, no badge).
drop function if exists public.site_public();
drop trigger if exists site_settings_log_trigger on public.site_settings;
drop function if exists public.site_settings_logged();
drop table if exists public.site_settings_log;
drop table if exists public.site_settings;
