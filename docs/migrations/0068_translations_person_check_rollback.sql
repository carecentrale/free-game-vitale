-- Rollback of 0068: tr_safety as it was in 0060 (k., story., quizTeen. and frQ. lines no longer need a person first)
create or replace function public.tr_safety(p_key text) returns boolean language sql immutable as $$
  select p_key ~ '^(gate|buy|sup|help|report|deleteData|age|dunParent|connect|parent|g)\.';
$$;
