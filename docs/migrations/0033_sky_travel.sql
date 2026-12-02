-- 0033: Sky travel (EPIC-5: SPEC-073, SPEC-074, SPEC-077, SPEC-076; game 0.6.140). Written 2 Dec 2026. NOT APPLIED:
-- waits for Nick's privacy review (Nick, 1 Dec 2026: "New admin settings and records wait for my privacy review before the
-- live database changes").
-- What it does, in plain words:
--   1. parent_settings (one row per signed-in grown-up, migration 0026) gets two free switches for the parent portal's
--      Sky travel part: sky_on (the airships and harbours; On to start) and sky_gems (buy sky tickets with gems; On to
--      start). Nothing about a child. Until this step is applied the game treats both as On, and the portal saves the
--      other settings and says Sky travel is not ready yet.
--   2. The Market catalog (market_catalog, migration 0023) gets the sky goods, all in gems, at the starting prices of the
--      owner's Sky travel card: the sky ticket, the spare umbrella, the Driftwing and its four upgrades, the sky goggles
--      and the brass backpack. With a row the owner can switch a thing off or change its price in the catalog; with no
--      row the game sells it at the Sky travel card's price (as before this step).
--   The Sky travel card's own numbers are rows of market_settings (migration 0025), written only when the owner saves the
--   card in the admin page: no change of structure is needed for them, and none is made here.
--   Real-money ticket packs and gem top-ups are NOT here: they wait for the purchase flow (backlog X2) and the parent
--   purchase consent rules.
alter table public.parent_settings add column if not exists sky_on boolean not null default true;
alter table public.parent_settings add column if not exists sky_gems boolean not null default true;

insert into public.market_catalog (id, part, name_id, currency, base, growth, steps, unlock, is_on) values
  ('sky_ticket',    'sky',      'sky_ticket',    'gem', 40,    1, 1, '', true),
  ('umbrella',      'workshop', 'umbrella',      'gem', 10,    1, 1, '', true),
  ('glider_1',      'workshop', 'glider_1',      'gem', 250,   1, 1, '', true),
  ('glider_2',      'workshop', 'glider_2',      'gem', 750,   1, 1, 'glider_1', true),
  ('glider_3',      'workshop', 'glider_3',      'gem', 2000,  1, 1, 'glider_2', true),
  ('glider_4',      'workshop', 'glider_4',      'gem', 5000,  1, 1, 'glider_3', true),
  ('glider_5',      'workshop', 'glider_5',      'gem', 12000, 1, 1, 'glider_4', true),
  ('hat_goggles',   'workshop', 'hat_goggles',   'gem', 150,   1, 1, '', true),
  ('cape_backpack', 'workshop', 'cape_backpack', 'gem', 400,   1, 1, '', true)
on conflict (id) do nothing;
