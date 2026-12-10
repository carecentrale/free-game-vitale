-- Undo of 0062_signup_funnel.sql (the sign-up chart). Not a step: run only to undo it.
drop function if exists public.signup_funnel(integer);
