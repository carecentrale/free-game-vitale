-- 0050: Connect your children (SPEC-100 version 4, part F; game 0.6.208). Approved by Nick on 8 Dec 2026 (the hand-off
-- "Parent portal and Supporter, SPEC-098, SPEC-084, SPEC-100", and "Yes, apply as each part ships").
-- Nothing about a child: a request holds the game's own user name (made by the game), the grown-up's account, the words the
-- child's device shows for the grown-up (first name and last initial) and the state.
-- 1. connect_requests: the grown-up types a game's user name on the website (connect_ask). The game asks connect_waiting
--    each time For grown-ups opens after the grown-up PIN (no asking during play, nothing on a child's screen), and answers
--    with connect_answer. Yes links the game to that grown-up the same way a sign-in in the game does today
--    (trade_games.parent). A request ends after connect_days (7) days.
-- 2. connect_tries: wrong names; after connect_tries (5) wrong names in a row the grown-up rests connect_rest_min (15)
--    minutes. Kept 1 day. A request that has ended is deleted 90 days later.
-- 3. connect_mine and connect_cancel: the grown-up's own requests (Connected, Waiting for your Yes, Expired, No).
-- 4. Part G (step 6) uses the existing gem limits in parent_settings (SPEC-052): no change here.
-- 5. Owner numbers for part J (plan rules), read by the portal: plan_kids_free 1, plan_kids_paid 6, plan_adults_family 3.
-- The owner's numbers are market_settings rows (part "signup"): connect_tries, connect_rest_min, connect_days.

create table if not exists public.connect_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  game uuid not null references public.trade_games(id) on delete cascade,
  tag text not null check (char_length(tag) between 3 and 40),
  who text not null check (char_length(who) between 1 and 44 and who !~ '[<>{}]'),
  state text not null default 'waiting' check (state in ('waiting', 'yes', 'no', 'cancelled', 'expired')),
  made_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answered_at timestamptz
);
create index if not exists connect_requests_game on public.connect_requests (game) where state = 'waiting';
create index if not exists connect_requests_user on public.connect_requests (user_id);
alter table public.connect_requests enable row level security;
revoke all on public.connect_requests from anon, authenticated;

create table if not exists public.connect_tries (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists connect_tries_user on public.connect_tries (user_id, at);
alter table public.connect_tries enable row level security;
revoke all on public.connect_tries from anon, authenticated;

-- the words the child's device shows: first name and last initial ("Sam R."), from the sign-up or the Google account
create or replace function public.connect_who(u uuid) returns text language sql stable security definer set search_path = public as $$
  with m as (select coalesce(nullif(btrim(p.first_name), ''), split_part(btrim(coalesce(a.raw_user_meta_data->>'full_name', a.raw_user_meta_data->>'name', '')), ' ', 1)) f,
                    split_part(btrim(coalesce(a.raw_user_meta_data->>'full_name', a.raw_user_meta_data->>'name', '')), ' ', 2) l
               from auth.users a left join public.parent_profiles p on p.user_id = a.id where a.id = u)
  select left(case when coalesce(f, '') = '' then 'A grown-up' else regexp_replace(f, '[<>{}]', '', 'g') ||
    case when coalesce(l, '') = '' then '' else ' ' || upper(left(regexp_replace(l, '[^[:alpha:]]', '', 'g'), 1)) || '.' end end, 44) from m $$;

-- ends requests past their time
create or replace function public.connect_expire() returns void language sql security definer set search_path = public as $$
  update public.connect_requests set state = 'expired', answered_at = now() where state = 'waiting' and expires_at < now();
  delete from public.connect_requests where state <> 'waiting' and answered_at < now() - interval '90 days';
  delete from public.connect_tries where at < now() - interval '1 day' $$;

-- The grown-up asks: 'ok', 'none' (no such user name), 'rest' (too many wrong names), 'already' (already connected to this
-- grown-up), 'waiting' (a request is already waiting), 'many' (more than 20 waiting)
create or replace function public.connect_ask(p_tag text) returns text language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); g public.trade_games; t text := lower(btrim(coalesce(p_tag, ''))); wrong integer; last_ok timestamptz;
begin
  if u is null or coalesce((select is_anonymous from auth.users where id = u), true) then return 'signin'; end if;
  perform public.connect_expire();
  select max(made_at) into last_ok from public.connect_requests where user_id = u;
  select count(*) into wrong from public.connect_tries where user_id = u and at > greatest(coalesce(last_ok, '-infinity'::timestamptz), now() - (public.gate_num('connect_rest_min', 15) || ' minutes')::interval);
  if wrong >= public.gate_num('connect_tries', 5) then return 'rest'; end if;
  if char_length(t) < 3 or char_length(t) > 40 then insert into public.connect_tries (user_id) values (u); return 'none'; end if;
  select * into g from public.trade_games where lower(tag) = t and not frozen limit 1;
  if g.id is null then insert into public.connect_tries (user_id) values (u); return 'none'; end if;
  if g.parent = u then return 'already'; end if;
  if exists (select 1 from public.connect_requests where user_id = u and game = g.id and state = 'waiting') then return 'waiting'; end if;
  if (select count(*) from public.connect_requests where user_id = u and state = 'waiting') >= 20 then return 'many'; end if;
  insert into public.connect_requests (user_id, game, tag, who, expires_at)
    values (u, g.id, g.tag, public.connect_who(u), now() + (public.gate_num('connect_days', 7) || ' days')::interval);
  return 'ok';
end $$;

-- The grown-up's requests (newest first, last 60 days) and their games already connected are read with hero_tags_for_parent
create or replace function public.connect_mine() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.connect_expire();
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'tag', c.tag, 'state', c.state, 'made', c.made_at, 'until', c.expires_at,
      'shared', c.state = 'yes' and t.parent is distinct from c.user_id) order by c.made_at desc)
    from public.connect_requests c join public.trade_games t on t.id = c.game where c.user_id = auth.uid() and c.made_at > now() - interval '60 days'), '[]'::jsonb);
end $$;

create or replace function public.connect_cancel(p_id bigint) returns boolean language sql security definer set search_path = public as $$
  with c as (update public.connect_requests set state = 'cancelled', answered_at = now() where id = p_id and user_id = auth.uid() and state = 'waiting' returning 1)
  select exists (select 1 from c) $$;

-- The game, behind the grown-up PIN: the requests waiting for this game ({ id, who })
create or replace function public.connect_waiting(p_game uuid, p_secret text) returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  perform public.connect_expire();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'who', who) order by made_at)
    from public.connect_requests where game = g.id and state = 'waiting'), '[]'::jsonb);
end $$;

-- The game's answer: Yes links the game to that grown-up (as a sign-in in the game does); No ends the request
create or replace function public.connect_answer(p_game uuid, p_secret text, p_id bigint, p_yes boolean) returns text
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.connect_requests;
begin
  g := public.trade_game(p_game, p_secret);
  select * into r from public.connect_requests where id = p_id and game = g.id and state = 'waiting' and expires_at >= now();
  if r.id is null then return 'gone'; end if;
  update public.connect_requests set state = case when p_yes then 'yes' else 'no' end, answered_at = now() where id = r.id;
  -- a game already connected to another grown-up keeps that grown-up's settings (one grown-up per game until SPEC-071,
  -- more grown-ups, is built); the Yes is kept here and the portal shows it as connected with another grown-up
  if p_yes and g.parent is null then update public.trade_games set parent = r.user_id where id = g.id; end if;
  return case when p_yes then 'yes' else 'no' end;
end $$;

revoke all on function public.connect_who(uuid), public.connect_expire() from public, anon, authenticated;
revoke all on function public.connect_ask(text), public.connect_mine(), public.connect_cancel(bigint) from public, anon;
grant execute on function public.connect_ask(text), public.connect_mine(), public.connect_cancel(bigint) to authenticated;
revoke all on function public.connect_waiting(uuid, text), public.connect_answer(uuid, text, bigint, boolean) from public;
grant execute on function public.connect_waiting(uuid, text), public.connect_answer(uuid, text, bigint, boolean) to anon, authenticated;

insert into public.market_settings (key, value) values
  ('connect_tries', 5), ('connect_rest_min', 15), ('connect_days', 7),
  ('plan_kids_free', 1), ('plan_kids_paid', 6), ('plan_adults_family', 3)
on conflict (key) do nothing;
