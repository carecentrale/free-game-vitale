-- 0051: wrong second-step codes count only within the rest window (Nick's report of 9 Dec 2026, game 0.6.210)
-- Before, wrong codes were counted for ever until a right one: 3 wrong codes one day and 2 the next rested the
-- grown-up after their 2nd try. Now a wrong code older than signin_rest minutes (15) starts the count again.
alter table public.parent_signin_rest add column if not exists last_wrong timestamptz;

create or replace function public.signin_wrong(u uuid, p_device text) returns timestamptz language plpgsql security definer set search_path = public as $$
declare r public.parent_signin_rest; win interval := make_interval(mins => public.signin_num('signin_rest', 15));
begin
  insert into public.parent_signin_rest (user_id, wrong, last_wrong) values (u, 1, now())
    on conflict (user_id) do update set
      wrong = case when parent_signin_rest.last_wrong is null or parent_signin_rest.last_wrong < now() - win then 1 else parent_signin_rest.wrong + 1 end,
      last_wrong = now()
    returning * into r;
  perform public.signin_event(u, 'wrong code', p_device);
  if r.wrong >= public.signin_num('signin_tries', 5) then
    update public.parent_signin_rest set wrong = 0, until = now() + win where user_id = u returning * into r;
    perform public.signin_event(u, 'rested', p_device);
  end if;
  return r.until;
end $$;
revoke all on function public.signin_wrong(uuid, text) from public, anon, authenticated;
