-- 0039: Bush facts (game 0.6.154, the bushes of the Canadian lands). Written 2 Dec 2026, applied the same day on Nick's
-- "build it" for the bush requirement (it named this change).
-- What it does, in plain words:
--   The facts pool (bird_facts) also takes facts about the bushes of the bush table (www/data/bushes.csv). A bush's kind is
--   bush_<its number in the bush table>, for example bush_2 for the red-osier dogwood. Nothing else changes: the same five
--   reading versions, the same statuses, the same read-only rule for players, the same flag after three reports. No new
--   table, no new column, nothing about any player.
-- The function bird-facts writes bush facts with the tree facts' switch (tree_facts), and every plant fact must pass the
-- check "noeat": it never suggests that people eat or taste any part of a plant.
alter table public.bird_facts drop constraint if exists bird_facts_kind_check;
alter table public.bird_facts add constraint bird_facts_kind_check
  check (kind in ('songbird', 'parrot', 'owl', 'duck', 'penguin', 'gull', 'geese', 'hawk') or kind ~ '^(tree|bush)_[0-9]{1,4}$');
