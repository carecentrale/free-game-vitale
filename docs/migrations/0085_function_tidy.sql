-- 0085: database tidy-up from the security review (SR-08, CF-011, CF-012). Nick's yes on the card of 19 Dec 2026.
-- 1. A fixed search path for the 12 functions Supabase's advisor lists (a function without one can be tricked into using
--    another schema's table or function of the same name).
-- 2. Trigger-only functions cannot be called through the public API any more, and the purge job only by a signed-in account be called through the public API any more (they still run as
--    triggers, and report_add still calls reports_purge as the database owner).
alter function public.server_now() set search_path = public, extensions;
alter function public.trade_is_owner() set search_path = public, extensions;
alter function public.trade_today() set search_path = public, extensions;
alter function public.hero_name_ok(text) set search_path = public, extensions;
alter function public.sub_benefits(public.subscriptions) set search_path = public, extensions;
alter function public.engine_month() set search_path = public, extensions;
alter function public.dungeon_period_start(text, timestamp with time zone) set search_path = public, extensions;
alter function public.engine_is_plan(text) set search_path = public, extensions;
alter function public.world_label(public.world_share) set search_path = public, extensions;
alter function public.friend_h(uuid, uuid) set search_path = public, extensions;
alter function public.tutor_lot_live(public.tutor_lots) set search_path = public, extensions;
alter function public.tr_safety(text) set search_path = public, extensions;

revoke execute on function public.bird_fact_flagged() from public, anon, authenticated;
revoke execute on function public.market_settings_logged() from public, anon, authenticated;
revoke execute on function public.dungeon_board_off() from public, anon, authenticated;
revoke execute on function public.reports_purge() from public, anon;
grant execute on function public.reports_purge() to authenticated;   -- the owner's Reports card runs it (www/parents.mjs); it deletes only reports past the keep period
