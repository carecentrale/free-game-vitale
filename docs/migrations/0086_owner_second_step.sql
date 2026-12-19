-- 0086: the owner's powers need the second sign-in step on the server too (security review SR-02, CF-014). Nick's yes on the
-- card of 19 Dec 2026.
-- Before: 29 owner functions (and the 17 that ask trade_is_owner) and 38 owner rules checked only that the sign-in email
-- was the owner's. The second step (authenticator app, or the emailed code of SPEC-068) was asked only by the web page, so
-- a stolen sign-in could reach every owner power through the public API.
-- Now: every one of them reads the email through public.owner_email(). For everyone else it is the sign-in email, exactly
-- as before. For the owner's account it is the owner's email only when the account is the confirmed owner account and this
-- sign-in passed the second step (aal2, or a second-step session recorded by step2_passed); otherwise a word that matches
-- no rule. Nothing new is collected. Nick's website sign-in already uses the authenticator (aal2), so nothing changes for him
-- there; an owner sign-in inside the game app (no second step there) no longer has owner powers.
create or replace function public.owner_email() returns text
language sql stable security definer set search_path = public, auth as $$
  select case
    when auth.jwt() ->> 'email' is null then null
    when auth.jwt() ->> 'email' <> 'yammay@gmail.com' then auth.jwt() ->> 'email'
    when exists (select 1 from auth.users u where u.id = auth.uid() and u.email = 'yammay@gmail.com' and u.email_confirmed_at is not null)
     and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
          or exists (select 1 from public.parent_step2_sessions s
                     where s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = auth.uid()))
      then 'yammay@gmail.com'
    else 'owner-without-second-step'
  end
$$;
revoke execute on function public.owner_email() from public;
grant execute on function public.owner_email() to anon, authenticated, service_role;

-- every function that checks the owner's email
do $$
declare r record; def text; n int := 0;
begin
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'public' and p.proname <> 'owner_email' and p.prosrc like '%yammay@gmail.com%'
             and p.prosrc like '%auth.jwt() ->> ''email''%' loop
    def := replace(pg_get_functiondef(r.oid), 'auth.jwt() ->> ''email''', 'public.owner_email()');
    execute def; n := n + 1;
  end loop;
  raise notice 'owner functions changed: %', n;
end $$;

-- every rule that checks the owner's email
do $$
declare r record; q text; c text; n int := 0;
begin
  for r in select schemaname, tablename, policyname, qual, with_check from pg_policies
           where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') like '%yammay@gmail.com%' loop
    q := replace(r.qual, '(auth.jwt() ->> ''email''::text)', 'public.owner_email()');
    c := replace(r.with_check, '(auth.jwt() ->> ''email''::text)', 'public.owner_email()');
    if q is not null then execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, q); end if;
    if c is not null then execute format('alter policy %I on %I.%I with check (%s)', r.policyname, r.schemaname, r.tablename, c); end if;
    n := n + 1;
  end loop;
  raise notice 'owner rules changed: %', n;
end $$;

-- nothing may be left that reads the owner's email straight from the sign-in token
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
             and p.proname <> 'owner_email' and p.prosrc like '%yammay@gmail.com%' and p.prosrc like '%auth.jwt() ->> ''email''%')
     or exists (select 1 from pg_policies where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') like '%yammay@gmail.com%'
             and coalesce(qual, '') || coalesce(with_check, '') like '%auth.jwt()%') then
    raise exception 'an owner check still reads the sign-in token directly';
  end if;
end $$;
