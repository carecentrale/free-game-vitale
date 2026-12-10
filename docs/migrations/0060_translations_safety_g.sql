-- 0060 (game 0.6.266, SPEC-117 step 2, EPIC-13): lines written in the game's safety parts (the grown-up check, the parent
-- area, purchases, supporters, parent controls, Delete my data) are keyed 'g.' + a hash of the English (txtG). They are
-- safety lines: a person approves each one before a language can be turned on. Rollback: 0060_translations_safety_g_rollback.sql
create or replace function public.tr_safety(p_key text) returns boolean language sql immutable as $$
  select p_key ~ '^(gate|buy|sup|help|report|deleteData|age|dunParent|connect|parent|g)\.';
$$;
