-- 0068 (game 0.6.288, SPEC-118 part B, EPIC-13): before French or Spanish is turned on, a person approves, besides the
-- safety lines, the lines a child reads first and most: the start wizard and hero maker (story.), Settings, the first dive
-- and the quiz panel (lines keyed 'k.' + a hash of the English, txtK in the game) and the quiz's own words (quizTeen., frQ.).
-- Rollback: 0068_translations_person_check_rollback.sql (tr_safety as in 0060).
create or replace function public.tr_safety(p_key text) returns boolean language sql immutable as $$
  select p_key ~ '^(gate|buy|sup|help|report|deleteData|age|dunParent|connect|parent|g|k|story|quizTeen|frQ)\.';
$$;
