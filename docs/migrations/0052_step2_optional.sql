-- 0052: two-step sign-in is optional (Nick, 9 Dec 2026: "Fully optional", game 0.6.215)
-- A grown-up who has not turned on a second step passes step2_ok() with step 1 alone, so the portal's checks that ask for
-- the second step (Reset a game's grown-up PIN, step2_status's done) work for them too. Once a second step is on
-- (a row in parent_step2), it is needed on each sign-in as before.
create or replace function public.step2_ok() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or exists (select 1 from public.parent_step2_sessions where session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and user_id = auth.uid())
    or (auth.uid() is not null and not exists (select 1 from public.parent_step2 where user_id = auth.uid())) $$;
revoke all on function public.step2_ok() from public, anon;
