-- Undo of 0086_owner_second_step.sql. Not a step: run only to undo it. Owner checks read the sign-in email directly again.
do $$
declare r record; def text;
begin
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'public' and p.proname <> 'owner_email' and p.prosrc like '%public.owner_email()%' loop
    def := replace(pg_get_functiondef(r.oid), 'public.owner_email()', 'auth.jwt() ->> ''email''');
    execute def;
  end loop;
end $$;
do $$
declare r record; q text; c text;
begin
  for r in select schemaname, tablename, policyname, qual, with_check from pg_policies
           where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') like '%owner_email()%' loop
    q := replace(replace(r.qual, 'public.owner_email()', '(auth.jwt() ->> ''email''::text)'), 'owner_email()', '(auth.jwt() ->> ''email''::text)');
    c := replace(replace(r.with_check, 'public.owner_email()', '(auth.jwt() ->> ''email''::text)'), 'owner_email()', '(auth.jwt() ->> ''email''::text)');
    if q is not null then execute format('alter policy %I on %I.%I using (%s)', r.policyname, r.schemaname, r.tablename, q); end if;
    if c is not null then execute format('alter policy %I on %I.%I with check (%s)', r.policyname, r.schemaname, r.tablename, c); end if;
  end loop;
end $$;
drop function if exists public.owner_email();
