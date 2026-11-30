-- 0029: User names (hero tags) and typed names a grown-up approves (game 0.6.125). Written 30 Nov 2026.
-- Nick, 30 Nov 2026: "we have to give them a user name, unique, generated from the auto generated name, it has to identify
-- the account"; seen by the child and grown-ups only; it never changes. Typed names: "have the parent approve the name",
-- approved on the device or in the parent portal, shown only to friends in worlds joined with a code. Privacy: "Yes, add it".
-- What it does, in plain words:
--   1. trade_games (one row per saved game, migration 0027) gets:
--      tag: the user name, made once from the game's first rolled name and 4 random digits (like lady-talia-4821). Unique.
--      own_name and name_key: a name the child typed, kept only after the child's grown-up said yes; name_key is a random
--      key the game sends to friends in its world instead of the name, so they can ask the server for the approved name.
--   2. parent_requests (migration 0026) also takes kind 'name': the typed name waits there for the grown-up signed in on
--      that device, answered in the parent area or the parent portal like the other requests. `what` is 'name:' and the
--      game's id, so its rule now also allows the '-' of an id.
--   3. Functions (each checks the game's secret): hero_tag makes or returns the user name; hero_name_set keeps a typed name
--      once a grown-up said yes; hero_name_off removes it (the child, or the grown-up's switch); hero_forget removes the tag
--      and the typed name (Delete my data); hero_names returns approved names for the keys friends sent (names only).
--   4. The server checks a typed name again: letters, spaces, ' and - only, 2 to 16 characters, no blocked words.
--   5. parent_settings gets own_names: the grown-up's switch for typed names, off at first.
-- No new kind of information leaves the device for children whose grown-up has not signed in: the tag is made from words
-- the game picked; a typed name is only sent when a grown-up is signed in on that device.

alter table public.trade_games add column if not exists tag text;
alter table public.trade_games add column if not exists own_name text;
alter table public.trade_games add column if not exists name_key text;
alter table public.trade_games drop constraint if exists trade_games_tag_check;
alter table public.trade_games add constraint trade_games_tag_check check (tag is null or tag ~ '^[a-z]{2,20}(-[a-z]{2,20}){0,2}-[0-9]{4}$');
alter table public.trade_games drop constraint if exists trade_games_own_name_check;
alter table public.trade_games add constraint trade_games_own_name_check check (own_name is null or own_name ~ '^[A-Za-z][A-Za-z '' -]{0,14}[A-Za-z]$');
create unique index if not exists trade_games_tag on public.trade_games (tag) where tag is not null;
create unique index if not exists trade_games_name_key on public.trade_games (name_key) where name_key is not null;

-- The grown-up's switch: may their child ask for a typed name at all (off until they turn it on)
alter table public.parent_settings add column if not exists own_names boolean not null default false;

alter table public.parent_requests drop constraint if exists parent_requests_kind_check;
alter table public.parent_requests add constraint parent_requests_kind_check check (kind in ('purchase', 'trade', 'name'));
alter table public.parent_requests drop constraint if exists parent_requests_what_check;
alter table public.parent_requests add constraint parent_requests_what_check check (what ~ '^[a-z0-9_:-]{1,80}$');

-- Words a typed name may not hold (whole words or parts, lower case). The game checks the same list first.
create or replace function public.hero_name_ok(p_name text) returns boolean language sql immutable as $$
  select p_name ~ '^[A-Za-z][A-Za-z '' -]{0,14}[A-Za-z]$'
    and p_name !~ '  '
    and not exists (select 1 from unnest(array['ass','arse','bum','butt','poo','pee','wee','fart','crap','damn','hell','sex','sexy','kill','die','dead','hate','stupid','idiot','dumb','ugly','fat','loser','shut','nazi','gun','drug','beer','wine','naked','nude','kiss','boob','pant','bitch','shit','fuck','dick','cock','piss','slut','whore','porn','penis','vagina','balls','nigg','fag','retard'])
      as w(x) where lower(p_name) like '%' || x || '%')
$$;

create or replace function public.hero_tag(p_game uuid, p_secret text, p_base text) returns text
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; t text; i integer := 0;
begin
  g := public.trade_game(p_game, p_secret);
  if g.tag is not null then return g.tag; end if;
  if p_base is null or p_base !~ '^[a-z]{2,20}(-[a-z]{2,20}){0,2}$' then raise exception 'bad_base'; end if;
  loop
    i := i + 1;
    t := p_base || '-' || lpad(floor(random() * 10000)::int::text, 4, '0');
    begin
      update public.trade_games set tag = t where id = g.id and tag is null;
      return (select tag from public.trade_games where id = g.id);
    exception when unique_violation then
      if i >= 30 then raise exception 'no_tag'; end if;
    end;
  end loop;
end $$;

-- A typed name the child's grown-up said yes to (a 'name' request answered yes for this game) is kept, with a new key
create or replace function public.hero_name_set(p_game uuid, p_secret text) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games; r public.parent_requests; k text;
begin
  g := public.trade_game(p_game, p_secret);
  if g.parent is null then raise exception 'no_parent'; end if;
  select * into r from public.parent_requests where user_id = g.parent and kind = 'name' and what = 'name:' || g.id::text and status = 'yes' order by id desc limit 1;
  if r.id is null then return jsonb_build_object('ok', false); end if;
  if not public.hero_name_ok(r.label) then
    update public.parent_requests set status = 'done' where id = r.id;
    return jsonb_build_object('ok', false, 'blocked', true);
  end if;
  k := encode(extensions.gen_random_bytes(12), 'hex');
  update public.trade_games set own_name = r.label, name_key = k where id = g.id;
  update public.parent_requests set status = 'done' where id = r.id;
  return jsonb_build_object('ok', true, 'name', r.label, 'key', k);
end $$;

create or replace function public.hero_name_off(p_game uuid, p_secret text) returns void
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  update public.trade_games set own_name = null, name_key = null where id = g.id;
end $$;

-- The grown-up's switch in the parent portal: their games' typed names go away
create or replace function public.hero_names_off_for_parent() returns integer
  language sql security definer set search_path = public as $$
  with u as (update public.trade_games set own_name = null, name_key = null where parent = auth.uid() and own_name is not null returning 1)
  select count(*)::int from u $$;

create or replace function public.hero_forget(p_game uuid, p_secret text) returns void
  language plpgsql security definer set search_path = public as $$
declare g public.trade_games;
begin
  g := public.trade_game(p_game, p_secret);
  update public.trade_games set tag = null, own_name = null, name_key = null where id = g.id;
  delete from public.parent_requests where kind = 'name' and what = 'name:' || g.id::text;
end $$;

-- Friends in a world send each other only the key; this turns keys into approved names (at most 20 at a time)
create or replace function public.hero_names(p_keys text[]) returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(name_key, own_name), '{}'::jsonb) from public.trade_games
   where name_key = any (p_keys[1:20]) and own_name is not null and not frozen and public.hero_name_ok(own_name) $$;

-- The parent portal shows the user name of each of the grown-up's games
create or replace function public.hero_tags_for_parent() returns jsonb
  language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'tag', tag, 'own', own_name) order by created_at), '[]'::jsonb)
    from public.trade_games where parent = auth.uid() $$;

revoke all on function public.hero_tag(uuid, text, text), public.hero_name_set(uuid, text), public.hero_name_off(uuid, text),
  public.hero_forget(uuid, text), public.hero_names(text[]) from public;
grant execute on function public.hero_tag(uuid, text, text), public.hero_name_set(uuid, text), public.hero_name_off(uuid, text),
  public.hero_forget(uuid, text), public.hero_names(text[]) to anon, authenticated;
revoke all on function public.hero_names_off_for_parent(), public.hero_tags_for_parent() from public, anon;
grant execute on function public.hero_names_off_for_parent(), public.hero_tags_for_parent() to authenticated;
grant execute on function public.hero_name_ok(text) to anon, authenticated;
