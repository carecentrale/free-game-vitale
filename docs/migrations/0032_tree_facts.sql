-- 0032: Tree facts (SPEC-064, game 0.6.134). Written 1 Dec 2026. NOT APPLIED: waits for Nick's review of the facts table
-- and of the Play AI declaration (Nick, 1 Dec 2026: "Tree facts stay off until the facts table is reviewed and the Play AI
-- declaration covers trees").
-- What it does, in plain words:
--   The facts pool (bird_facts) also takes facts about the 100 real trees. A tree's kind is tree_<its number in the tree
--   table> (www/data/trees.csv), for example tree_36 for the red maple. Nothing else changes: the same five reading
--   versions, the same statuses, the same rule that games read approved facts only (read-only for players), the same
--   flag that holds a fact after three reports. No new table, no new column, nothing about any player.
-- The function bird-facts writes tree facts only when the owner's switch tree_facts (market_settings, the Trees card) is 1,
-- and the game shows them only then. Until this step is applied, a tree fact cannot be stored at all.
alter table public.bird_facts drop constraint if exists bird_facts_kind_check;
alter table public.bird_facts add constraint bird_facts_kind_check
  check (kind in ('songbird', 'parrot', 'owl', 'duck', 'penguin', 'gull', 'geese', 'hawk') or kind ~ '^tree_[0-9]{1,4}$');
