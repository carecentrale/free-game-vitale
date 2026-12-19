-- 0084: the database keeps only names the game made (security review SR-01 part B, CF-003). Nick's yes on the card of 19 Dec 2026.
-- trade_register and trade_hello stored any 40 characters a device sent as the game's name, and the Worlds list, trading
-- post shelf and Friends show it to other children. From now on a trigger on trade_games turns any name that is not
-- game-made (a title, a name from the list and 1 to 999, or two word pieces, the game's NAME_RX) into 'A player', and the
-- copies already kept on trading post listings and the trade log are cleaned the same way. Nothing new is collected.
-- The pattern is the game's lists (titles, names, NAME_STARTS, NAME_ENDS): scripts/tests/security-review.test.mjs fails
-- when the game's lists change and this pattern does not (a new list means a new migration with the new pattern).
create or replace function public.game_name_ok(p text) returns boolean
language sql immutable set search_path = public as $$
  select p = 'A player' or coalesce(p, '') ~ '^((Lord|Mistress|Sir|Dame|Lady|Captain|Ranger|Scout|Master|Keeper|Seeker|Warden) (Kestrel|Elowen|Brannoc|Aldric|Rowan|Wren|Juniper|Briar|Linden|Orin|Talia|Quill|Hazel|Corin|Tobin|Isla|Bram|Nova|Lark|Sable|Fennick|Marlo|Pell|Saffi) ([1-9][0-9]{0,2})|(Storm|Moon|Ember|Frost|Oak|Star|River|Sun|Stone|Swift|Thorn|Sky|Fern|Brave|Glim|Mist|Copper|Wild)(wing|paw|heart|blade|song|shield|leaf|fire|brook|claw|spark|hollow|crest|whisper|stride|light|root|bloom))$'
$$;

create or replace function public.game_name_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.game_name_ok(new.name) then new.name := 'A player'; end if;
  return new;
end $$;

drop trigger if exists trade_games_name_guard on public.trade_games;
create trigger trade_games_name_guard before insert or update of name on public.trade_games
  for each row execute function public.game_name_guard();

update public.trade_games set name = 'A player' where not public.game_name_ok(name);
update public.trade_listings set seller_name = 'A player' where seller_name is not null and not public.game_name_ok(seller_name);
update public.trade_log set seller_name = 'A player' where seller_name is not null and not public.game_name_ok(seller_name);

revoke execute on function public.game_name_guard() from public, anon, authenticated;
