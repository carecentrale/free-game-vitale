-- 0048: The parent sign-up steps (SPEC-100 version 4, parts A to D and I; game 0.6.203). Approved by Nick on 8 Dec 2026
-- (the hand-off "Parent portal and Supporter, SPEC-098, SPEC-084, SPEC-100", and "Yes, apply as each part ships").
-- Nothing about a child: these are a grown-up's own details and the steps of their sign-up.
-- 1. parent_profiles: one row per grown-up who made an account through the sign-up steps: first name, an optional mobile
--    number (Nick, 8 Dec 2026: kept only; no texts, no code check, nothing done with it), the country (for prices), the
--    news choice (not ticked unless the grown-up ticks it), when they agreed to the terms and the privacy policy and which
--    versions, the plan picked, how they came in and the step reached (8: done). Grown-ups who had an account before never
--    get a row from the sign-up steps, so they never see them. Deleted with the account (cascade; Delete my data).
-- 2. signup_begin: makes the row once, only for an account made in the last 2 hours (a new grown-up). signup_mine reads
--    one's own row; signup_set moves the step and the plan; profile_set changes or removes the first name, the mobile
--    number and the news choice (Account). Nobody reads another grown-up's row; the table has no direct access.
-- 3. product_prices: Google Play's price of each product in each country, written by the purchase-engine's hourly job
--    (service role). Prices are public: everyone reads. The website never has prices of its own (SPEC-084, SPEC-100).

create table if not exists public.parent_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_name text check (first_name is null or (char_length(first_name) between 1 and 40 and first_name !~ '[<>{}]')),
  mobile text check (mobile is null or mobile ~ '^\+?[0-9 ().-]{7,20}$'),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  news boolean not null default false,
  agreed_at timestamptz not null default now(),
  agreed_terms text check (agreed_terms is null or char_length(agreed_terms) <= 40),
  agreed_privacy text check (agreed_privacy is null or char_length(agreed_privacy) <= 40),
  plan text not null default 'free' check (plan in ('free', 'guardian', 'family', 'lifetime')),
  way text check (way is null or way in ('make_account', 'start_free', 'choose_guardian', 'choose_family', 'choose_lifetime', 'game')),
  step smallint not null default 1 check (step between 1 and 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.parent_profiles enable row level security;
revoke all on public.parent_profiles from anon, authenticated;

create or replace function public.signup_mine() returns public.parent_profiles
  language sql stable security definer set search_path = public as $$
  select * from public.parent_profiles where user_id = auth.uid() $$;

create or replace function public.signup_begin(p_first text, p_mobile text, p_country text, p_news boolean, p_plan text,
  p_way text, p_terms text, p_privacy text) returns public.parent_profiles
  language plpgsql security definer set search_path = public as $$
declare r public.parent_profiles; made timestamptz;
begin
  if auth.uid() is null then raise exception 'signed_out'; end if;
  select * into r from public.parent_profiles where user_id = auth.uid();
  if r.user_id is not null then return r; end if;
  select created_at into made from auth.users where id = auth.uid();
  if made is null or made < now() - interval '2 hours' then return null; end if;   -- an account from before: no sign-up steps
  insert into public.parent_profiles (user_id, first_name, mobile, country, news, agreed_terms, agreed_privacy, plan, way, step)
  values (auth.uid(), nullif(btrim(p_first), ''), nullif(btrim(p_mobile), ''), nullif(upper(btrim(p_country)), ''), coalesce(p_news, false),
    left(p_terms, 40), left(p_privacy, 40), coalesce(nullif(p_plan, ''), 'free'), nullif(p_way, ''), 2)
  returning * into r;
  return r;
end $$;

create or replace function public.signup_set(p_step smallint, p_plan text) returns public.parent_profiles
  language plpgsql security definer set search_path = public as $$
declare r public.parent_profiles;
begin
  update public.parent_profiles set step = coalesce(p_step, step), plan = coalesce(nullif(p_plan, ''), plan), updated_at = now()
    where user_id = auth.uid() returning * into r;
  return r;
end $$;

-- Account, Your details: change the first name, remove or change the mobile number, news on or off
create or replace function public.profile_set(p_first text, p_mobile text, p_news boolean) returns public.parent_profiles
  language plpgsql security definer set search_path = public as $$
declare r public.parent_profiles;
begin
  update public.parent_profiles set first_name = coalesce(nullif(btrim(p_first), ''), first_name), mobile = nullif(btrim(p_mobile), ''),
    news = coalesce(p_news, news), updated_at = now() where user_id = auth.uid() returning * into r;
  return r;
end $$;

revoke all on function public.signup_mine() from public, anon;
revoke all on function public.signup_begin(text, text, text, boolean, text, text, text, text) from public, anon;
revoke all on function public.signup_set(smallint, text) from public, anon;
revoke all on function public.profile_set(text, text, boolean) from public, anon;
grant execute on function public.signup_mine() to authenticated;
grant execute on function public.signup_begin(text, text, text, boolean, text, text, text, text) to authenticated;
grant execute on function public.signup_set(smallint, text) to authenticated;
grant execute on function public.profile_set(text, text, boolean) to authenticated;

create table if not exists public.product_prices (
  product_id text not null,
  country text not null check (country ~ '^[A-Z]{2}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cents integer not null check (cents >= 0),
  checked_at timestamptz not null default now(),
  primary key (product_id, country)
);
alter table public.product_prices enable row level security;
revoke all on public.product_prices from anon, authenticated;
grant select on public.product_prices to anon, authenticated;
drop policy if exists "prices are public" on public.product_prices;
create policy "prices are public" on public.product_prices for select to anon, authenticated using (true);
