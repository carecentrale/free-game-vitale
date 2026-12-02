-- 0034: the Sky travel card saved (EPIC-5, game 0.6.140). Written and applied 2 Dec 2026 on Nick's "I approve 1-4"
-- (his privacy review of migration 0033, the Sky travel card, the seven sky records and the privacy page wording).
-- Data only, no change of structure: one row per number of the owner's Sky travel card in market_settings (migration
-- 0025), at the card's starting values, with sky_records set to 1 so the seven sky records are sent from now on.
-- Each row is written to market_settings_log by its trigger (as 'automatic': written by the builder, not from the owner's
-- account). Nick can change any of them in the admin page; Undo there removes a row (the game then uses its starting value).
insert into public.market_settings (key, value) values
  ('sky_harbours', 3),
  ('sky_charts', 5),
  ('sky_ticket', 40),
  ('sky_first', 1),
  ('sky_chore_wood', 10),
  ('sky_chore_stone', 10),
  ('sky_chore_dirt', 10),
  ('sky_chore_tickets', 1),
  ('sky_mission_share', 25),
  ('sky_ships', 4),
  ('sky_kinds', 10),
  ('sky_speed', 16),
  ('sky_size', 60),
  ('sky_lane', 20),
  ('sky_gap', 40),
  ('sky_dock', 20),
  ('sky_linked', 6),
  ('sky_secret', 5),
  ('sky_far', 3),
  ('sky_top', 84),
  ('sky_chest_first', 60),
  ('sky_chest_day', 5),
  ('sky_glider_1', 250),
  ('sky_glider_2', 750),
  ('sky_glider_3', 2000),
  ('sky_glider_4', 5000),
  ('sky_glider_5', 12000),
  ('sky_goggles', 150),
  ('sky_backpack', 400),
  ('sky_umbrella', 10),
  ('sky_glide_fall', 30),
  ('sky_badge_1', 1),
  ('sky_badge_2', 3),
  ('sky_badge_3', 6),
  ('sky_badge_4', 11),
  ('sky_records', 1)
on conflict (key) do update set value = excluded.value, changed_at = now();
