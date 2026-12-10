-- 0067 French list check (SPEC-122 version 3, EPIC-14). Until a native French reader is found, the French lists
-- (www/quiz/fr/*.tsv) and the quiz friends' French lines are checked by the translate job (SPEC-117): it translates each
-- French entry back into English and Spanish without seeing the list's meaning, then a second request says whether that
-- matches the list's english and spanish columns. An entry that does not match is flagged here for the owner, who fixes it
-- (new French words, applied to the list by scripts/fr-pull.mjs before a release), drops it (left out of the list the same
-- way) or keeps it (the check was wrong). French cannot be offered to players (subj_fr_on 1) while any entry is flagged or
-- before the check has run. Only game text is in this table: nothing about any child or player.
-- Undo: 0067_fr_checks_rollback.sql.

create table if not exists public.fr_checks (
  file text not null check (file in ('words', 'sentences', 'readings', 'questions', 'names', 'lines')),
  french text not null check (length(french) between 1 and 2000),
  english text not null default '' check (length(english) <= 2000),
  spanish text not null default '' check (length(spanish) <= 2000),
  back_en text not null default '' check (length(back_en) <= 2000),
  back_es text not null default '' check (length(back_es) <= 2000),
  state text not null default 'flagged' check (state in ('checked', 'flagged', 'fixed', 'dropped', 'kept')),
  why text not null default '' check (length(why) <= 300),
  fix text check (fix is null or length(fix) between 1 and 2000),
  checked_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (file, french)
);
alter table public.fr_checks enable row level security;
drop policy if exists "owner reads the French list check" on public.fr_checks;
create policy "owner reads the French list check" on public.fr_checks for select to authenticated using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');
-- the website's release script (scripts/fr-pull.mjs) reads the owner's fixes and drops with the public key: only those
drop policy if exists "everyone reads French fixes and drops" on public.fr_checks;
create policy "everyone reads French fixes and drops" on public.fr_checks for select to anon using (state in ('fixed', 'dropped'));

-- The owner's answer to one entry: fixed (with the new French), dropped, kept, or back to flagged (Undo)
create or replace function public.fr_check_decide(p_file text, p_french text, p_state text, p_fix text default null) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return false; end if;
  if p_state not in ('fixed', 'dropped', 'kept', 'flagged') then return false; end if;
  if p_state = 'fixed' and (p_fix is null or length(trim(p_fix)) = 0 or length(p_fix) > 2000) then return false; end if;
  update public.fr_checks set state = p_state, fix = case when p_state = 'fixed' then trim(p_fix) else null end,
    decided_at = case when p_state = 'flagged' then null else now() end
    where file = p_file and french = p_french;
  return found;
end $$;
revoke all on function public.fr_check_decide(text, text, text, text) from public, anon;
grant execute on function public.fr_check_decide(text, text, text, text) to authenticated;

-- French is ready for players when the check has run and nothing is left flagged
create or replace function public.fr_check_ready() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fr_checks where state in ('checked', 'kept', 'fixed'))
    and not exists (select 1 from public.fr_checks where state = 'flagged');
$$;
create or replace function public.fr_offer_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.key = 'subj_fr_on' and new.value = 1 and not public.fr_check_ready() then
    raise exception 'not ready: the French list check has not run, or an entry is still flagged';
  end if;
  return new;
end $$;
drop trigger if exists market_settings_fr_offer_guard on public.market_settings;
create trigger market_settings_fr_offer_guard before insert or update on public.market_settings for each row execute function public.fr_offer_guard();
