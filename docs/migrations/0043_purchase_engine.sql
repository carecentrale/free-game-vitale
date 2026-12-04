-- 0043: the purchase engine, AI talk costs and the automatic AI cap (SPEC-082 v3, EPIC-7; game 0.6.159).
-- Approved by Nick on 3 Dec 2026 at 22:42 (the hand-off "SPEC-079 to SPEC-083", approved with its database changes).
-- One engine for every paid thing. Google Play billing only (no outside purchase service). Nothing about a child: grown-up
-- account, product, amounts, dates, states, token counts.
-- 1. products: one row per Google Play product (id, kind, base plan, the name and words grown-ups see, the text price the
--    game expects and Google's price read by the server). On or off, gems and talks are the owner's numbers in
--    market_settings (prod_<id>_on, prod_<id>_gems, prod_<id>_talks): who, when, undo and the economy chart, like every
--    other number. buy_live (0 to start) is the owner's one switch for all offers: nothing is offered before it is 1
--    (lawyer review, Compliance CF-001). Anyone may read a product only while it and buy_live are on.
-- 2. buyers: the random code sent to Google Play with every purchase (obfuscatedAccountId), so the server knows whose it
--    is even when it learns of it from Google's notice (paid offline). play_tokens: Google's purchase tokens, server only.
-- 3. purchase_starts: a Buy that passed the money check and the budget (SPEC-079) before Google's sheet opened.
-- 4. subscriptions: one row per subscription token: active, grace (payment problem: benefits continue), hold, paused,
--    cancelled (benefits continue to the end of the paid month), ended, pending.
-- 5. family_grants: what the server gave, once per grant key (play:<order>); taken_back_at after a refund. The game adds
--    the gems with its one-time keys (claim_grant, 0023) and takes them back the same way (back:<key>).
-- 6. talk_balances: Mirelo talks per family: today's allowance from a subscription (used today) and a bank from one-time
--    products. ai_talk_take spends the oldest first (today's allowance, then the bank).
-- 7. ai_costs: every live talk's tokens and cost (model prices are owner settings). ai_cap: the game's monthly AI cap, worked
--    out every hour (money kept this month from purchases with talks times the share, plus the base), only going up in a
--    month, and the state of the Anthropic spend-limit sync. ai_flags: families already flagged this month (high usage).
--    Each talk's cost is kept 13 months (ai_costs_purge, daily).
-- 8. owner_text_settings gains ai_model ('claude-sonnet-5'), ai_workspace (Anthropic workspace id, empty = organization)
--    and pricing_check (the month the owner answered the pricing check).
-- 9. The hourly schedule (purchase-engine function, action hourly) with its own vault secret.

-- ---- 1. Products ----
create table if not exists public.products (
  product_id text primary key check (product_id ~ '^[a-z0-9_.]{1,100}$'),
  kind text not null check (kind in ('subs', 'inapp', 'consumable')),
  plan_id text check (plan_id is null or plan_id ~ '^[a-z0-9-]{1,63}$'),
  name text not null check (char_length(name) between 1 and 60),
  gives text not null default '' check (char_length(gives) <= 200),
  features text[] not null default '{}',
  sort integer not null default 0,
  display_price text check (display_price is null or char_length(display_price) <= 40),
  play_price text check (play_price is null or char_length(play_price) <= 40),
  play_price_cents integer,
  play_currency text check (play_currency is null or play_currency ~ '^[A-Z]{3}$'),
  play_checked_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.products enable row level security;
revoke all on public.products from anon, authenticated;
grant select on public.products to anon, authenticated;
grant update (name, gives, display_price, sort) on public.products to authenticated;
drop policy if exists "products on are read" on public.products;
create policy "products on are read" on public.products for select to anon, authenticated using (
  (exists (select 1 from public.market_settings m where m.key = 'buy_live' and m.value = 1)
   and exists (select 1 from public.market_settings m where m.key = 'prod_' || products.product_id || '_on' and m.value = 1))
  or coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com');
drop policy if exists "owner words products" on public.products;
create policy "owner words products" on public.products for update to authenticated
  using (coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com') with check (coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com');
-- the two products already in Play Console (docs/SUPPORTER_PACKAGES.md); what they give is SPEC-083's; both off
insert into public.products (product_id, kind, plan_id, name, gives, sort, display_price) values
  ('supporter_monthly', 'subs', 'monthly', 'Supporter Monthly', 'A daily chest of gems and more for your family', 1, 'CA$5.00'),
  ('supporter_lifetime', 'inapp', null, 'Supporter Lifetime', '1,000 gems once, a daily chest of gems and more', 2, 'CA$100.00')
  on conflict (product_id) do nothing;

-- ---- 2. Buyers and tokens ----
create table if not exists public.buyers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  obf text not null unique check (obf ~ '^[0-9a-f]{32}$'),
  made_at timestamptz not null default now()
);
alter table public.buyers enable row level security;
revoke all on public.buyers from anon, authenticated;
create table if not exists public.play_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  token text not null check (char_length(token) <= 400),
  product_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  purchase_id bigint references public.purchases(id) on delete set null,
  seen_at timestamptz not null default now()
);
alter table public.play_tokens enable row level security;
revoke all on public.play_tokens from anon, authenticated;

-- ---- 3. Starts ----
create table if not exists public.purchase_starts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null references public.products(product_id),
  cents integer not null check (cents >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  how text not null check (how in ('signin', 'pin')),
  started_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists purchase_starts_user on public.purchase_starts (user_id, started_at desc);
alter table public.purchase_starts enable row level security;
revoke all on public.purchase_starts from anon, authenticated;

-- ---- 4. Subscriptions ----
create table if not exists public.subscriptions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid references auth.users(id) on delete cascade,
  product_id text not null,
  state text not null check (state in ('pending', 'active', 'grace', 'hold', 'paused', 'cancelled', 'ended')),
  expires_at timestamptz,
  first_order text,
  latest_order text,
  updated_at timestamptz not null default now()
);
create index if not exists subscriptions_user on public.subscriptions (user_id);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
-- grown-ups read their own through engine_mine()
-- benefits continue while active, in the grace period, or cancelled until the end of the paid month
create or replace function public.sub_benefits(s public.subscriptions) returns boolean language sql stable as $$
  select s.state in ('active', 'grace') or (s.state = 'cancelled' and s.expires_at > now()) $$;

-- ---- 5. Grants ----
create table if not exists public.family_grants (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  grant_key text not null unique check (char_length(grant_key) between 3 and 80),
  purchase_id bigint references public.purchases(id) on delete set null,
  product_id text not null,
  gems integer not null default 0 check (gems >= 0),
  talks integer not null default 0 check (talks >= 0),
  features text[] not null default '{}',
  given_at timestamptz not null default now(),
  taken_back_at timestamptz
);
create index if not exists family_grants_user on public.family_grants (user_id);
alter table public.family_grants enable row level security;
revoke all on public.family_grants from anon, authenticated;

-- ---- 6. Talk balances ----
create table if not exists public.talk_balances (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bank integer not null default 0 check (bank >= 0),
  day date,
  day_used integer not null default 0 check (day_used >= 0),
  updated_at timestamptz not null default now()
);
alter table public.talk_balances enable row level security;
revoke all on public.talk_balances from anon, authenticated;

-- ---- 7. AI costs, the cap and flags ----
create table if not exists public.ai_costs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  product_id text not null default 'none',
  source text not null check (source in ('daily', 'bank', 'pass', 'owner')),
  model text not null check (char_length(model) <= 60),
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  cost_usd numeric(12, 6) not null,
  cost_cad numeric(12, 6) not null
);
create index if not exists ai_costs_at on public.ai_costs (at desc);
alter table public.ai_costs enable row level security;
revoke all on public.ai_costs from anon, authenticated;
create table if not exists public.ai_cap (
  month date primary key,
  cap_cad numeric(12, 2) not null,
  kept_cad numeric(12, 2) not null default 0,
  limit_usd_cents integer,
  sync_state text not null default 'not_yet' check (sync_state in ('not_yet', 'ok', 'no_key', 'no_access', 'failed')),
  sync_fails integer not null default 0,
  synced_at timestamptz,
  warned text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.ai_cap enable row level security;
revoke all on public.ai_cap from anon, authenticated;
create table if not exists public.ai_flags (
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null,
  primary key (user_id, month)
);
alter table public.ai_flags enable row level security;
revoke all on public.ai_flags from anon, authenticated;

-- ---- 8. Owner text settings ----
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check'));
insert into public.owner_text_settings (key, value) values ('ai_model', 'claude-sonnet-5'), ('ai_workspace', ''), ('pricing_check', '')
  on conflict (key) do nothing;

-- ---- Functions for the server function (service role) ----
create or replace function public.engine_month() returns date language sql stable as $$
  select (date_trunc('month', now() at time zone 'America/Toronto'))::date $$;

-- this grown-up's code for Google Play (made once)
create or replace function public.engine_buyer(u uuid) returns text language plpgsql security definer set search_path = public as $$
declare o text;
begin
  select obf into o from public.buyers where user_id = u;
  if o is null then
    insert into public.buyers (user_id, obf) values (u, encode(extensions.gen_random_bytes(16), 'hex')) on conflict (user_id) do nothing;
    select obf into o from public.buyers where user_id = u;
  end if;
  return o;
end $$;

-- Buy: the money step (once) and the monthly budget. 'ok:<start id>:<buyer code>', or 'step', 'no_budget', 'over', 'off'
create or replace function public.engine_start(u uuid, p_product text, p_token text, p_cents integer, p_currency text) returns text
  language plpgsql security definer set search_path = public as $$
declare how text; s public.parent_settings; sid uuid;
begin
  if not exists (select 1 from public.products p where p.product_id = p_product)
     or public.gate_num('buy_live', 0) <> 1 or public.gate_num('prod_' || p_product || '_on', 0) <> 1 then return 'off'; end if;
  if p_cents is null or p_cents < 0 or coalesce(p_currency, '') !~ '^[A-Z]{3}$' then return 'off'; end if;
  select * into s from public.parent_settings where user_id = u;
  if s.money_budget is null then return 'no_budget'; end if;
  if upper(coalesce(s.money_currency, 'CAD')) <> p_currency then return 'currency'; end if;
  if public.money_spent_month(u) + p_cents > s.money_budget then return 'over'; end if;
  how := public.money_step_use(u, p_token);
  if how is null then return 'step'; end if;
  insert into public.purchase_starts (user_id, product_id, cents, currency, how) values (u, p_product, p_cents, p_currency, how) returning id into sid;
  return 'ok:' || sid || ':' || public.engine_buyer(u);
end $$;

-- Give once (grant key play:<order>): the purchase is marked paid by the caller. True when new.
create or replace function public.engine_grant(u uuid, p_key text, p_purchase bigint, p_product text, p_gems integer, p_talks integer, p_features text[])
  returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.family_grants (user_id, grant_key, purchase_id, product_id, gems, talks, features)
    values (u, p_key, p_purchase, p_product, greatest(0, coalesce(p_gems, 0)), greatest(0, coalesce(p_talks, 0)), coalesce(p_features, '{}'))
    on conflict (grant_key) do nothing;
  if not found then return false; end if;
  if coalesce(p_talks, 0) > 0 and u is not null then
    insert into public.talk_balances (user_id, bank) values (u, p_talks)
      on conflict (user_id) do update set bank = talk_balances.bank + excluded.bank, updated_at = now();
  end if;
  return true;
end $$;

-- A refund takes back what the purchase gave (talks left in the bank; the game takes the gems back with back:<key>)
create or replace function public.engine_take_back(p_purchase bigint) returns integer language plpgsql security definer set search_path = public as $$
declare g record; n int := 0;
begin
  for g in update public.family_grants set taken_back_at = now() where purchase_id = p_purchase and taken_back_at is null returning * loop
    n := n + 1;
    if g.talks > 0 and g.user_id is not null then
      update public.talk_balances set bank = greatest(0, bank - g.talks), updated_at = now() where user_id = g.user_id;
    end if;
  end loop;
  return n;
end $$;

-- A Mirelo talk: today's allowance first (an active subscription with talks), then the bank. 'daily:<product>',
-- 'bank:<product>', 'none' (nothing left: built-in talks) or 'cap' (the game's monthly AI cap is reached: built-in talks)
create or replace function public.ai_talk_take(u uuid) returns text language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/Toronto')::date; allow int := 0; prod text; b public.talk_balances; cap numeric;
begin
  select cap_cad into cap from public.ai_cap where month = public.engine_month();
  if (select coalesce(sum(cost_cad), 0) from public.ai_costs where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
     >= coalesce(cap, public.gate_num('ai_base', 20)) then return 'cap'; end if;
  select s.product_id, public.gate_num('prod_' || s.product_id || '_talks', 0)::int into prod, allow
    from public.subscriptions s where s.user_id = u and public.sub_benefits(s) order by public.gate_num('prod_' || s.product_id || '_talks', 0) desc limit 1;
  insert into public.talk_balances (user_id) values (u) on conflict (user_id) do nothing;
  select * into b from public.talk_balances where user_id = u for update;
  if b.day is distinct from today then update public.talk_balances set day = today, day_used = 0 where user_id = u; b.day_used := 0; end if;
  if coalesce(allow, 0) > b.day_used then
    update public.talk_balances set day_used = day_used + 1, updated_at = now() where user_id = u;
    return 'daily:' || prod;
  end if;
  if b.bank > 0 then
    update public.talk_balances set bank = bank - 1, updated_at = now() where user_id = u;
    return 'bank:' || coalesce((select product_id from public.family_grants where user_id = u and talks > 0 and taken_back_at is null order by given_at limit 1), 'none');
  end if;
  return 'none';
end $$;

-- The cost of a live talk: tokens times the owner's model prices (US dollars per million), in Canadian dollars too
create or replace function public.ai_talk_cost(u uuid, p_source text, p_product text, p_model text, p_in integer, p_out integer) returns numeric
  language plpgsql security definer set search_path = public as $$
declare usd numeric := (greatest(0, coalesce(p_in, 0)) * public.gate_num('ai_in_usd', 2) + greatest(0, coalesce(p_out, 0)) * public.gate_num('ai_out_usd', 10)) / 1000000.0;
  cad numeric := usd * public.gate_num('ai_usd_cad', 1.40);
begin
  insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
    values (u, coalesce(nullif(p_product, ''), 'none'), case when p_source in ('daily', 'bank', 'pass', 'owner') then p_source else 'owner' end,
      left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad);
  insert into public.game_events (kind, version, detail) values ('ai_talk_cost', 'server', round(cad, 4)::text || ' cad');
  return cad;
end $$;

-- Money kept this month (after Google's fee) from paid purchases of products that give talks, in Canadian dollars
-- (purchases in other currencies are not counted: the cap only grows with money we can count for sure)
create or replace function public.ai_kept_month() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(p.price_cents), 0) / 100.0 * (1 - public.gate_num('buy_fee', 15) / 100.0) from public.purchases p
  where p.state in ('paid', 'refund_asked') and p.currency = 'CAD' and public.gate_num('prod_' || p.product_id || '_talks', 0) > 0
    and p.paid_at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' $$;

-- The game's cap for this month: kept times the share plus the base, never lower than earlier this month
create or replace function public.ai_cap_now() returns public.ai_cap language plpgsql security definer set search_path = public as $$
declare k numeric := public.ai_kept_month(); c numeric := round(k * public.gate_num('ai_share', 100) / 100.0 + public.gate_num('ai_base', 20), 2); r public.ai_cap;
begin
  insert into public.ai_cap (month, cap_cad, kept_cad) values (public.engine_month(), c, round(k, 2))
    on conflict (month) do update set cap_cad = greatest(ai_cap.cap_cad, excluded.cap_cad), kept_cad = excluded.kept_cad, updated_at = now();
  select * into r from public.ai_cap where month = public.engine_month();
  return r;
end $$;
create or replace function public.ai_month_cost() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_cad), 0) from public.ai_costs where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' $$;

-- Money kept per talk for each product (Google's price in CAD after the fee, divided by the talks it gives in a month:
-- a subscription's talks a day times 30, a one-time product's bank)
create or replace function public.ai_product_kept() returns table (product_id text, kind text, name text, price_cents integer, kept_cents numeric, talks integer, per_talk numeric)
  language sql stable security definer set search_path = public as $$
  select p.product_id, p.kind, p.name, p.play_price_cents, p.play_price_cents * (1 - public.gate_num('buy_fee', 15) / 100.0),
    t.n, case when t.n > 0 and p.play_price_cents is not null and p.play_currency = 'CAD' then p.play_price_cents * (1 - public.gate_num('buy_fee', 15) / 100.0) / 100.0 / t.n end
  from public.products p, lateral (select (public.gate_num('prod_' || p.product_id || '_talks', 0) * case when p.kind = 'subs' then 30 else 1 end)::int as n) t $$;

-- The high-usage list: families whose AI cost in the last 30 days is more than the line above what their talks earned
create or replace function public.ai_high_usage() returns table (family text, user_id uuid, talks bigint, cost_cad numeric, earned_cad numeric, over_pct numeric)
  language sql stable security definer set search_path = public as $$
  with c as (select a.user_id, a.product_id, count(*) n, sum(a.cost_cad) cost from public.ai_costs a
             where a.at > now() - interval '30 days' and a.user_id is not null and a.source <> 'owner' group by 1, 2),
  e as (select c.user_id, sum(c.n) n, sum(c.cost) cost, sum(c.n * coalesce(k.per_talk, 0)) earned from c left join public.ai_product_kept() k on k.product_id = c.product_id group by 1)
  select substr(md5(e.user_id::text), 1, 8), e.user_id, e.n, round(e.cost, 2), round(e.earned, 2),
    case when e.earned > 0 then round((e.cost / e.earned - 1) * 100, 0) end
  from e left join auth.users u on u.id = e.user_id
  where coalesce(u.email, '') <> 'yammay@gmail.com' and e.cost > e.earned * (1 + public.gate_num('ai_high', 15) / 100.0)
  order by e.cost - e.earned desc $$;

-- The owner's AI costs card (refused for anyone else)
create or replace function public.ai_costs_owner() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cap public.ai_cap;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  select * into cap from public.ai_cap where month = public.engine_month();
  return jsonb_build_object(
    'models', (select coalesce(jsonb_agg(jsonb_build_object('model', model, 'talks', n, 'per_talk', per)), '[]') from
      (select model, count(*) n, round(avg(cost_cad), 4) per from public.ai_costs where at > now() - interval '30 days' group by model order by 2 desc) m),
    'last_month', (select coalesce(jsonb_agg(jsonb_build_object('model', model, 'talks', n, 'per_talk', per)), '[]') from
      (select model, count(*) n, round(avg(cost_cad), 4) per from public.ai_costs
        where at >= (date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month') at time zone 'America/Toronto'
          and at < date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' group by model) l),
    'products', (select coalesce(jsonb_agg(to_jsonb(k)), '[]') from public.ai_product_kept() k),
    'high', (select coalesce(jsonb_agg(jsonb_build_object('family', family, 'talks', talks, 'cost', cost_cad, 'earned', earned_cad, 'over', over_pct)), '[]') from public.ai_high_usage()),
    'month_cost', round(public.ai_month_cost(), 2),
    'cap', to_jsonb(cap),
    'model', (select value from public.owner_text_settings where key = 'ai_model'),
    'workspace', (select value from public.owner_text_settings where key = 'ai_workspace'),
    'pricing_check', (select value from public.owner_text_settings where key = 'pricing_check'),
    'month', to_char(public.engine_month(), 'YYYY-MM'));
end $$;

-- The owner's Purchases card: products (all, with Google's price) and counts (refused for anyone else)
create or replace function public.engine_owner() returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then null else jsonb_build_object(
    'products', (select coalesce(jsonb_agg(to_jsonb(p) - 'created_at' order by p.sort), '[]') from public.products p),
    'subs', (select coalesce(jsonb_object_agg(state, n), '{}') from (select state, count(*) n from public.subscriptions group by 1) s),
    'paid', (select count(*) from public.purchases where state in ('paid', 'refund_asked')),
    'grants', (select count(*) from public.family_grants)) end $$;

-- The game: what the server gave this grown-up, and what was taken back (the game adds and takes back with one-time keys)
create or replace function public.grants_mine() returns table (grant_key text, product_id text, gems integer, features text[], taken_back boolean)
  language sql stable security definer set search_path = public as $$
  select g.grant_key, g.product_id, g.gems, g.features, g.taken_back_at is not null from public.family_grants g
  where g.user_id = auth.uid() order by g.given_at $$;
-- The game and the website: this grown-up's subscriptions (state and end), and talks left
create or replace function public.engine_mine() returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('product', s.product_id, 'state', s.state, 'until', s.expires_at, 'benefits', public.sub_benefits(s))), '[]')
             from public.subscriptions s where s.user_id = auth.uid()),
    'bank', (select bank from public.talk_balances where user_id = auth.uid()),
    'buyer', (select obf from public.buyers where user_id = auth.uid())) end $$;

revoke all on function public.engine_month(), public.engine_buyer(uuid), public.engine_start(uuid, text, text, integer, text),
  public.engine_grant(uuid, text, bigint, text, integer, integer, text[]), public.engine_take_back(bigint), public.ai_talk_take(uuid),
  public.ai_talk_cost(uuid, text, text, text, integer, integer), public.ai_kept_month(), public.ai_cap_now(), public.ai_month_cost(),
  public.ai_product_kept(), public.ai_high_usage(), public.ai_costs_owner(), public.engine_owner(), public.grants_mine(), public.engine_mine(),
  public.sub_benefits(public.subscriptions) from public, anon, authenticated;
grant execute on function public.ai_costs_owner(), public.engine_owner(), public.grants_mine(), public.engine_mine() to authenticated;
grant execute on function public.sub_benefits(public.subscriptions) to authenticated, service_role;
grant execute on function public.engine_month(), public.engine_buyer(uuid), public.engine_start(uuid, text, text, integer, text),
  public.engine_grant(uuid, text, bigint, text, integer, integer, text[]), public.engine_take_back(bigint), public.ai_talk_take(uuid),
  public.ai_talk_cost(uuid, text, text, text, integer, integer), public.ai_kept_month(), public.ai_cap_now(), public.ai_month_cost(),
  public.ai_product_kept(), public.ai_high_usage() to service_role;

-- each talk's cost is kept 13 months (the privacy page), then only the monthly totals remain (ai_cap)
create or replace function public.ai_costs_purge() returns integer language sql security definer set search_path = public as $$
  with d as (delete from public.ai_costs where at < now() - interval '13 months' returning 1) select count(*)::int from d $$;
revoke all on function public.ai_costs_purge() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'ai_costs_purge_daily';
select cron.schedule('ai_costs_purge_daily', '50 5 * * *', $job$ select public.ai_costs_purge(); $job$);

-- ---- 9. The hourly schedule ----
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'purchase_engine_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'purchase_engine_cron', 'Lets the schedule start the purchase-engine function (migration 0043)');
  end if;
end $$;
create or replace function public.purchase_engine_cron_ok(p text) returns boolean language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'purchase_engine_cron' and decrypted_secret = p) $$;
revoke all on function public.purchase_engine_cron_ok(text) from public, anon, authenticated;
grant execute on function public.purchase_engine_cron_ok(text) to service_role;
select cron.unschedule(jobid) from cron.job where jobname = 'purchase-engine';
select cron.schedule('purchase-engine', '7 * * * *', $job$
  select net.http_post(
    url := 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/purchase-engine',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'purchase_engine_cron')),
    body := '{"action":"hourly"}'::jsonb,
    timeout_milliseconds := 30000);
$job$);
