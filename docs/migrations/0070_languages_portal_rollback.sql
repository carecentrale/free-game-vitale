-- Rollback of 0070 (SPEC-119 part B and C), only if it must be undone. Run in the Supabase SQL Editor.
-- The grown-up's portal and email language and the children's game languages set in the portal are lost with the columns:
-- emails go out in English again, and games keep the language they show (the child's own choice on the device). Games of
-- 0.6.291 and later go back to subjects_get by themselves when kid_prefs_get is missing. Nothing about any player is in them.
drop function if exists public.kid_prefs_get(uuid, text);
alter table public.parent_settings drop constraint if exists parent_settings_game_langs_check;
alter table public.parent_settings drop column if exists game_langs;
drop function if exists public.game_langs_ok(jsonb);
alter table public.parent_settings drop constraint if exists parent_settings_portal_lang_check;
alter table public.parent_settings drop column if exists portal_lang;
