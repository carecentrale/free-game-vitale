-- 0031: the share reward's starting value becomes 1,000 gems (SPEC-058 version 2, approved by the owner 1 Dec 2026:
--   "Sure for the sharing"). It was 500 (0013). Only the starting value moves: if the owner has already set another
--   number in the admin page, it is kept. No structure or access rule changes. Nothing about any player.
-- The six Rate the game settings (rate_on, rate_card, rate_opens, rate_days, rate_later, rate_year) need no database
--   change: they are rows of market_settings (0025), which takes any key, and every change to them is logged there
--   with who, when and Undo. A missing row means the starting value.
update public.game_settings set value = 1000, updated_at = now() where key = 'share_gems' and value = 500;
