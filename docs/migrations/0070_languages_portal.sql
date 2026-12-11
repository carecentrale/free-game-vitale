-- 0070 (game 0.6.291 or later, SPEC-119 part B and C, EPIC-13): the grown-up's language and each child's game language.
-- Nick approved SPEC-119 on 9 Dec 2026 (answer 3: "the grown-up's language on their account, and a child's game language in
-- the parent settings"); Nick, 10 Dec 2026: run migrations without asking as long as there is a rollback
-- (0070_languages_portal_rollback.sql).
-- What it does, in plain words:
-- 1. parent_settings.portal_lang: the language of the parent portal and of our emails to this grown-up (en, fr or es; empty:
--    the browser's language for the portal, English for emails). Set only by the grown-up, in the portal's Language card.
-- 2. parent_settings.game_langs: for each of the grown-up's games (one child's saved game, keyed by the game's id, as
--    subjects in 0061) the game language the grown-up chose: { "lang": "auto" | "en" | "fr" | "es", "at": ms }. A code, set
--    by the grown-up; nothing about the child. The child can still change it in the game: the later change wins.
-- 3. kid_prefs_get(game, secret): one call for the game with this child's subjects (as subjects_get) and game language, so the
--    game asks once instead of twice.
-- The change history's trigger function is not redefined here: language changes are not listed there (not a safety control).
alter table public.parent_settings add column if not exists portal_lang text;
alter table public.parent_settings drop constraint if exists parent_settings_portal_lang_check;
alter table public.parent_settings add constraint parent_settings_portal_lang_check check (portal_lang is null or portal_lang in ('en', 'fr', 'es'));

create or replace function public.game_langs_ok(s jsonb) returns boolean language sql immutable set search_path = public as $$
  select s is null or (jsonb_typeof(s) = 'object' and pg_column_size(s) < 4000
    and coalesce((select bool_and((k = 'new' or k ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      and jsonb_typeof(s -> k) = 'object'
      and (s -> k ->> 'lang') in ('auto', 'en', 'fr', 'es')
      and jsonb_typeof(s -> k -> 'at') = 'number'
      and (select count(*) from jsonb_object_keys(s -> k)) = 2) from jsonb_object_keys(s) k), true)) $$;
alter table public.parent_settings add column if not exists game_langs jsonb;
alter table public.parent_settings drop constraint if exists parent_settings_game_langs_check;
alter table public.parent_settings add constraint parent_settings_game_langs_check check (public.game_langs_ok(game_langs));

create or replace function public.kid_prefs_get(p_game uuid, p_secret text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games := public.trade_game(p_game, p_secret); s jsonb; l jsonb;
begin
  if g.parent is null then return null; end if;
  select subjects, game_langs into s, l from public.parent_settings where user_id = g.parent;
  return jsonb_build_object('subjects', coalesce(s -> g.id::text, s -> 'new'), 'lang', l -> g.id::text);
end $$;
revoke all on function public.kid_prefs_get(uuid, text) from public;
grant execute on function public.kid_prefs_get(uuid, text) to anon, authenticated;
