-- 0065: The sign-up chart counts sign-up step 9, What to teach (game 0.6.276; SPEC-121 added the step in 0.6.274, between
-- steps 6 and 7). Only the two step patterns of signup_funnel (migration 0062) change: steps 1 to 7 and 9. Still owner only,
-- reads only, no table, only week, step name and count come back.
-- Undo: 0065_signup_funnel_step9_rollback.sql (puts back 0062's function).
create or replace function public.signup_funnel(p_weeks integer default 8) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  w integer := least(greatest(coalesce(p_weeks, 8), 1), 26);
  since timestamptz := (date_trunc('week', now() at time zone 'America/Toronto') - make_interval(weeks => w - 1)) at time zone 'America/Toronto';
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then
    raise exception 'owner only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'weeks', w,
    'since', (since at time zone 'America/Toronto')::date,
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('week', s.week, 'stage', s.stage, 'n', s.n)), '[]'::jsonb) from (
        select (date_trunc('week', x.created_at at time zone 'America/Toronto'))::date as week, x.stage, count(*) as n
        from (select created_at, case
                when kind = 'parent_landing' and detail ~ '^seen ' then 'seen'
                when kind = 'parent_landing' and detail ~ '^signin ' then 'signin'
                when kind = 'signup_step' and detail ~ '^shown [1-79] ' then 'shown_' || substr(detail, 7, 1)
                when kind = 'signup_step' and detail ~ '^(done|later) [1-79] ' then 'done_' || split_part(detail, ' ', 2)
                when kind = 'parent_portal' and detail ~ '^tour_done ' then 'tour_done'
              end as stage
              from game_events
              where created_at >= since and version = 'web' and kind in ('parent_landing', 'signup_step', 'parent_portal')) x
        where x.stage is not null group by 1, 2) s));
end $$;
revoke all on function public.signup_funnel(integer) from public, anon;
grant execute on function public.signup_funnel(integer) to authenticated;
