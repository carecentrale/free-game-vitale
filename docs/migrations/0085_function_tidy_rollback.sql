-- Undo of 0085_function_tidy.sql. Not a step: run only to undo it.
alter function public.server_now() reset search_path;
alter function public.trade_is_owner() reset search_path;
alter function public.trade_today() reset search_path;
alter function public.hero_name_ok(text) reset search_path;
alter function public.sub_benefits(public.subscriptions) reset search_path;
alter function public.engine_month() reset search_path;
alter function public.dungeon_period_start(text, timestamp with time zone) reset search_path;
alter function public.engine_is_plan(text) reset search_path;
alter function public.world_label(public.world_share) reset search_path;
alter function public.friend_h(uuid, uuid) reset search_path;
alter function public.tutor_lot_live(public.tutor_lots) reset search_path;
alter function public.tr_safety(text) reset search_path;
grant execute on function public.bird_fact_flagged() to public, anon, authenticated;
grant execute on function public.market_settings_logged() to public, anon, authenticated;
grant execute on function public.dungeon_board_off() to public, anon, authenticated;
grant execute on function public.reports_purge() to public, anon, authenticated;
