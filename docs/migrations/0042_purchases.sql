-- 0042: purchase history, receipts and refunds for grown-ups (SPEC-080 v3, EPIC-6; game 0.6.158).
-- Approved by Nick on 3 Dec 2026 at 22:42 (the hand-off "SPEC-079 to SPEC-083", approved with its database changes).
-- One purchase record for every paid thing in the game. It is written only on the server, from Google Play's verified
-- purchase and refund information (the purchase engine, SPEC-082, migration 0043), never from a device. Nothing about a
-- child: the grown-up account, the game's preset hero name, the product, Google's order number and amounts, dates, states.
-- 1. purchases: one row per order. The signed-in grown-up reads their own rows (and, later, their family's: SPEC-071).
--    state: pending (not paid yet: nothing given, not counted), paid, refund_asked, refunded, refused (stopped by the
--    monthly budget before paying). Amounts in the smallest unit of the currency (cents). kept_until: six years from the end
--    of the tax year the purchase relates to (Canada Revenue Agency, RC188); purchases_purge deletes rows after it, daily.
--    Delete my data deletes the grown-up's account: user_id becomes null, and a trigger clears the hero's name, who
--    approved and their address, keeping only the order number and amounts the law asks for.
-- 2. refund_requests: a grown-up's request after Google Play's 48 hours (a reason from a list, no typing). The owner
--    approves (and refunds in Play Console) or refuses with a reason from a list (owner's card "Refund requests").
-- 3. money_spent_month (0040) now reads the purchase record: paid or refund-asked purchases this calendar month in the
--    grown-up's time zone, in the budget's currency. Pending and refunded ones do not count.
-- 4. seller_info(): the seller's mailing address for receipts and the Refunds article (the owner's mail_address text setting).
-- 5. The owner's numbers (market_settings, who, when, undo): refund_window_hours 48, purchase_lines 4.

create table if not exists public.purchases (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  order_id text not null unique check (char_length(order_id) between 3 and 80),
  purchase_token text check (purchase_token is null or char_length(purchase_token) <= 400),
  source text not null default 'play' check (source in ('play')),
  product_id text not null check (product_id ~ '^[a-z0-9_.]{1,100}$'),
  product_name text not null check (char_length(product_name) <= 80),
  gives text check (gives is null or char_length(gives) <= 200),
  game_name text check (game_name is null or char_length(game_name) <= 40),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  price_cents integer not null default 0 check (price_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  state text not null default 'pending' check (state in ('pending', 'paid', 'refund_asked', 'refunded', 'refused')),
  approved_how text check (approved_how in ('signin', 'pin')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_mask text check (approved_mask is null or char_length(approved_mask) <= 80),
  refund_route text check (refund_route in ('play', 'us', 'chargeback')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  refunded_at timestamptz,
  kept_until date not null default (make_date(extract(year from now())::int + 6, 12, 31))
);
create index if not exists purchases_user on public.purchases (user_id, created_at desc);
alter table public.purchases enable row level security;
revoke all on public.purchases from anon, authenticated;
grant select on public.purchases to authenticated;
drop policy if exists "own purchases read" on public.purchases;
create policy "own purchases read" on public.purchases for select to authenticated using (auth.uid() = user_id);

-- Delete my data: the link to the family goes; the order number and amounts stay for the tax records
create or replace function public.purchases_unlink() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is null and old.user_id is not null then new.game_name := null; new.approved_by := null; new.approved_mask := null; new.purchase_token := null; end if;
  return new;
end $$;
revoke all on function public.purchases_unlink() from public, anon, authenticated;
drop trigger if exists purchases_unlink on public.purchases;
create trigger purchases_unlink before update on public.purchases for each row execute function public.purchases_unlink();

create table if not exists public.refund_requests (
  id bigint generated always as identity primary key,
  purchase_id bigint not null references public.purchases(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('mistake', 'child', 'not_arrived', 'not_working', 'other')),
  at timestamptz not null default now(),
  decision text not null default 'waiting' check (decision in ('waiting', 'approved', 'refused')),
  refuse_reason text check (refuse_reason in ('outside_policy', 'already_refunded_this_year', 'used_or_received', 'not_found', 'other')),
  decided_at timestamptz
);
alter table public.refund_requests enable row level security;
revoke all on public.refund_requests from anon, authenticated;
grant select on public.refund_requests to authenticated;
drop policy if exists "own refund requests read" on public.refund_requests;
create policy "own refund requests read" on public.refund_requests for select to authenticated using (auth.uid() = user_id);

-- A grown-up asks us for a refund (after Google Play's window): 'ok', 'play' (still inside Google's window), 'no'
create or replace function public.refund_ask(p_purchase bigint, p_reason text) returns text
  language plpgsql security definer set search_path = public as $$
declare p public.purchases; hrs int := public.gate_num('refund_window_hours', 48)::int;
begin
  if auth.uid() is null or p_reason not in ('mistake', 'child', 'not_arrived', 'not_working', 'other') then return 'no'; end if;
  select * into p from public.purchases where id = p_purchase and user_id = auth.uid();
  if not found or p.state <> 'paid' then return 'no'; end if;
  if coalesce(p.paid_at, p.created_at) > now() - make_interval(hours => hrs) then return 'play'; end if;
  insert into public.refund_requests (purchase_id, user_id, reason) values (p.id, auth.uid(), p_reason);
  update public.purchases set state = 'refund_asked' where id = p.id;
  return 'ok';
end $$;

-- The owner's card: every request waiting (and the last 30 days of answers), with its receipt and the policy hint:
-- a child's or a mistaken purchase asked within 14 days, and no such refund for this family in the last year
create or replace function public.refund_requests_owner() returns table (id bigint, at timestamptz, reason text, decision text, refuse_reason text,
  order_id text, product_name text, currency text, total_cents integer, paid_at timestamptz, state text, in_policy boolean)
  language sql stable security definer set search_path = public as $$
  select r.id, r.at, r.reason, r.decision, r.refuse_reason, p.order_id, p.product_name, p.currency, p.total_cents, p.paid_at, p.state,
    case when r.reason in ('not_arrived', 'not_working') then true
      when r.reason in ('mistake', 'child') then r.at <= coalesce(p.paid_at, p.created_at) + interval '14 days'
        and not exists (select 1 from public.refund_requests r2 join public.purchases p2 on p2.id = r2.purchase_id
          where r2.user_id = r.user_id and r2.id <> r.id and r2.decision = 'approved' and r2.reason in ('mistake', 'child') and r2.decided_at > now() - interval '365 days')
      else null end
  from public.refund_requests r join public.purchases p on p.id = r.purchase_id
  where coalesce(auth.jwt() ->> 'email', '') = 'yammay@gmail.com' and (r.decision = 'waiting' or r.decided_at > now() - interval '30 days')
  order by (r.decision = 'waiting') desc, r.at desc limit 200 $$;

-- The owner decides. Approve: the owner refunds the order in Play Console; Google's notice then marks it refunded and
-- takes back what was given (the purchase engine). Refuse: the purchase goes back to paid.
create or replace function public.refund_decide(p_request bigint, p_decision text, p_reason text) returns boolean
  language plpgsql security definer set search_path = public as $$
declare r public.refund_requests;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' or p_decision not in ('approved', 'refused') then return false; end if;
  if p_decision = 'refused' and coalesce(p_reason, '') not in ('outside_policy', 'already_refunded_this_year', 'used_or_received', 'not_found', 'other') then return false; end if;
  select * into r from public.refund_requests where id = p_request and decision = 'waiting';
  if not found then return false; end if;
  update public.refund_requests set decision = p_decision, refuse_reason = case when p_decision = 'refused' then p_reason end, decided_at = now() where id = r.id;
  if p_decision = 'refused' then update public.purchases set state = 'paid' where id = r.purchase_id and state = 'refund_asked'; end if;
  return true;
end $$;

-- A refund from Google (either route, or a chargeback): for the purchase engine's server function only
create or replace function public.purchase_refunded(p_order text, p_route text) returns bigint
  language plpgsql security definer set search_path = public as $$
declare pid bigint;
begin
  update public.purchases set state = 'refunded', refunded_at = coalesce(refunded_at, now()),
    refund_route = case when p_route in ('play', 'us', 'chargeback') then p_route
      when exists (select 1 from public.refund_requests where purchase_id = purchases.id and decision = 'approved') then 'us' else 'play' end
    where order_id = p_order and state <> 'refunded' returning id into pid;
  return pid;
end $$;

-- Spent this month: the purchase record, in the budget's currency, in the grown-up's time zone (replaces 0040's stand-in)
create or replace function public.money_spent_month(u uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(p.total_cents), 0)::int from public.purchases p
  left join public.parent_settings s on s.user_id = u
  where p.user_id = u and p.state in ('paid', 'refund_asked')
    and coalesce(p.paid_at, p.created_at) >= public.money_month_start(s.money_tz)
    and p.currency = coalesce(s.money_currency, 'CAD') $$;

create or replace function public.seller_info() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', 'Adventurers of Drenerics', 'address', (select value from public.owner_text_settings where key = 'mail_address'),
    'email', 'support@send.dreneric.com') $$;

create or replace function public.purchases_purge() returns integer language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.purchases where kept_until < current_date;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.refund_ask(bigint, text), public.refund_requests_owner(), public.refund_decide(bigint, text, text), public.purchase_refunded(text, text),
  public.seller_info(), public.purchases_purge() from public, anon, authenticated;
grant execute on function public.refund_ask(bigint, text), public.refund_requests_owner(), public.refund_decide(bigint, text, text), public.seller_info() to authenticated;
grant execute on function public.purchase_refunded(text, text), public.purchases_purge() to service_role;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'purchases_purge_daily') then perform cron.unschedule('purchases_purge_daily'); end if;
end $$;
select cron.schedule('purchases_purge_daily', '55 5 * * *', $job$ select public.purchases_purge(); $job$);
