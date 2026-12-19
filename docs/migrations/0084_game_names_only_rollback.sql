-- Undo of 0084_game_names_only.sql. Not a step: run only to undo it. Names already changed to 'A player' stay so (they were
-- not game-made names).
drop trigger if exists trade_games_name_guard on public.trade_games;
drop function if exists public.game_name_guard();
drop function if exists public.game_name_ok(text);
