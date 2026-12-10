-- Rollback of 0060: tr_safety as it was in 0059 (g. lines are then not safety lines)
create or replace function public.tr_safety(p_key text) returns boolean language sql immutable as $$
  select p_key ~ '^(gate|buy|sup|help|report|deleteData|age|dunParent|connect|parent)\.';
$$;
