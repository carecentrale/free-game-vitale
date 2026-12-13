-- 0080: Reviewer accounts (hand-off of 13 Dec 2026, Play reviewer test account, EPIC-11; Nick: "Sure set this up").
-- Google Play's reviewers need a grown-up account to open the grown-up area. That account (and its one made-up test
-- child) must stay out of what real families and the owner see.
-- 1. review_accounts: the grown-up accounts marked as reviewer or test accounts. One row per account, written by the
--    owner only (by hand in the SQL Editor or through review_account_set); nobody reads it directly (row-level
--    security on, no policies). Holds no name and no address: the account's id and the day it was marked.
-- 2. is_review_account(u): true for a marked account. Used by the places below.
-- 3. dungeon_board_top: a reviewer's test child never shows on the dungeon leaderboards (its own place, read by
--    dungeon_board_mine, still works, so the leaderboard can be shown to a reviewer).
-- 4. world_list: a reviewer's test child's Open world is never listed to other players (it still sees its own).
-- 5. review_me(): the signed-in grown-up asks whether their own account is marked. The parents page and the game sign out
--    at once anyone who signed in with a password but is not marked (only reviewer accounts get a password).
-- 6. The parent-email server function skips marked accounts (weekly reports, request notes, limit emails), in its code.
-- Rollback: 0080_review_accounts_rollback.sql.

create table if not exists public.review_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  made_at timestamptz not null default now()
);
alter table public.review_accounts enable row level security;
revoke all on public.review_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.review_accounts to service_role;   -- the server functions parent-signin and parent-email

create or replace function public.is_review_account(u uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select u is not null and exists (select 1 from public.review_accounts r where r.user_id = u) $$;
revoke all on function public.is_review_account(uuid) from public, anon, authenticated;
grant execute on function public.is_review_account(uuid) to service_role;

-- The owner marks or unmarks an account (p_on true or false). Answers true when the account is marked afterwards.
create or replace function public.review_account_set(p_user uuid, p_on boolean) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.trade_is_owner(), false) then raise exception 'owner_only' using errcode = '42501'; end if;
  if p_on then insert into public.review_accounts (user_id) values (p_user) on conflict do nothing;
  else delete from public.review_accounts where user_id = p_user; end if;
  return public.is_review_account(p_user);
end $$;
revoke all on function public.review_account_set(uuid, boolean) from public, anon;
grant execute on function public.review_account_set(uuid, boolean) to authenticated;

create or replace function public.review_me() returns boolean
  language sql stable security definer set search_path = public as $$ select public.is_review_account(auth.uid()) $$;
revoke all on function public.review_me() from public, anon;
grant execute on function public.review_me() to authenticated;

create or replace function public.dungeon_board_top(p_period text)
 returns table(place bigint, name text, points integer)
 language sql stable security definer set search_path = public as $$
  select row_number() over (order by b.points desc, b.game), g.tag, b.points
  from public.dungeon_board b join public.trade_games g on g.id = b.game join public.parent_settings s on s.user_id = g.parent
  where b.period = p_period and b.starts = public.dungeon_period_start(p_period) and s.leaderboard_on and g.tag is not null
    and not public.is_review_account(g.parent)
  order by b.points desc, b.game limit (public.dungeon_num('lb_top', 100))::int $$;

create or replace function public.world_list(p_game uuid, p_secret text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; out jsonb;
begin
  if p_game is not null then   -- the start wizard asks before the game exists: no game, no grown-up yet
    g := public.trade_game(p_game, p_secret);
    if not public.world_switch(g.id, 'join_worlds') then return jsonb_build_object('off', true, 'worlds', '[]'::jsonb); end if;
  end if;
  select coalesce(jsonb_agg(x order by x.ord, x.cnt_has desc, x.opened desc), '[]'::jsonb) into out from (
    select (case when s.dreneric then 0 else 1 end) ord, s.num n, public.world_label(s) name,
      case when s.dreneric then '' else coalesce((select left(t.name, 40) from public.trade_games t where t.id = s.owner_game), '') end hero,
      public.world_count(s.world) cnt, public.world_limit(s) lim, (public.world_count(s.world) > 0) cnt_has, s.opened_at opened,
      s.dreneric dreneric, case when g.id is null then null else public.world_home_until(s.world, g.id) end home_until, coalesce(s.owner_game = g.id, false) mine,
      (s.paused or public.world_set('world_pause', 0) > 0) paused
    from public.world_share s
    where (s.dreneric and s.unlisted_by is null)
       or (not s.dreneric and s.choice = 'open' and s.unlisted_by is null and public.world_switch(s.owner_game, 'open_worlds')
           and (g.id is null or public.world_switch(g.id, 'join_open'))
           -- 0080: a reviewer's test world is listed only to itself
           and (coalesce(s.owner_game = g.id, false) or not public.is_review_account((select t.parent from public.trade_games t where t.id = s.owner_game))))
    order by (case when s.dreneric then 0 else 1 end), (public.world_count(s.world) > 0) desc, s.opened_at desc nulls last
    limit (public.world_set('world_list_max', 20)::int + 2)) x;
  return jsonb_build_object('off', false, 'open_ok', g.id is null or public.world_switch(g.id, 'join_open'), 'worlds',
    (select coalesce(jsonb_agg(jsonb_build_object('n', e -> 'n', 'name', e -> 'name', 'hero', e -> 'hero', 'count', e -> 'cnt', 'limit', e -> 'lim',
      'dreneric', e -> 'dreneric', 'home_until', e -> 'home_until', 'mine', e -> 'mine', 'paused', e -> 'paused')), '[]'::jsonb) from jsonb_array_elements(out) e));
end $$;
