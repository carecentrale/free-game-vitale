-- 0024: The Alchemist's power-ups in the Market catalog (SPEC-050 part F, game 0.6.111). Rows only, no structure change.
-- The usual prices (gems) the owner can switch off in the admin page; each castle prices them up to 15 percent up or down.
insert into public.market_catalog (id, part, name_id, currency, base, growth, steps, unlock, is_on) values
  ('spring_berries', 'alchemist', 'spring_berries', 'gem', 15, 1, 1, '', true),
  ('quick_feet', 'alchemist', 'quick_feet', 'gem', 20, 1, 1, '', true),
  ('quick_dig', 'alchemist', 'quick_dig', 'gem', 25, 1, 1, '', true),
  ('glow_drink', 'alchemist', 'glow_drink', 'gem', 10, 1, 1, '', true),
  ('traders_charm', 'alchemist', 'traders_charm', 'gem', 300, 1, 1, '', true)
on conflict (id) do nothing;
