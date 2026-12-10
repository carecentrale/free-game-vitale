-- 0059: Translations (SPEC-117 v2, EPIC-13; Nick's "build" of the EPIC-13 hand-off, 10 Dec 2026, covers the epic's database changes).
-- What it does, in plain words:
-- 1. translations: one row per game line and language (key, language, the English line it was made from, the translated line,
--    its state: ai = written by the AI only, checked = the second AI check said yes, held = a check said no (a person must
--    look), approved = a person approved it). Game text only, nothing about any player. Everyone may read it (the website's
--    build pulls it; the game reads only the files made from it). Only the server's job and the owner write it; a line a person
--    approved is never changed by the job.
-- 2. tr_changes: every change to a line (who: ai, check, owner, undo), with the line before and after, so the owner can Undo.
--    Owner reads only.
-- 3. tr_jobs: the steps of each translation run (which batch of Anthropic's Message Batches API it waits for). Owner reads only.
-- 4. tr_cost: the job records each step's cost in ai_costs (product translate): it shows in the AI costs card and counts toward
--    the month's AI cap. The job also stops at its own monthly limit tr_cap_month (US dollars, 20 to start).
-- 5. tr_owner, tr_review, tr_set, tr_undo: the owner card "Languages and translations" (counts, the review table, approve,
--    edit, Undo). tr_ready(lang): whether every safety line (grown-up check, PIN, purchases, Report, Delete my data, age) is
--    approved by a person in that language. A trigger refuses lang_fr or lang_es = 1 in market_settings until it is.
-- 6. The owner's settings: lang_fr and lang_es (0 off, 1 on for players; changes are logged with who, when and Undo like every
--    Market prices row), tr_price_in, tr_price_out, tr_check_price_in, tr_check_price_out (US dollars a million tokens),
--    tr_batch (1: Batches at half price), tr_cap_month (US dollars), tr_chunk (lines a request); text settings tr_model
--    (claude-sonnet-5-5) and tr_check_model (claude-haiku-5-5).
-- 7. The schedule: every 30 minutes the database calls the function "translate" with a secret made here and kept in the vault.

create table if not exists public.translations (
  key text not null check (key ~ '^[A-Za-z0-9_.]{1,120}$'),
  lang text not null check (lang ~ '^[a-z]{2}$' and lang <> 'en'),
  en text not null check (char_length(en) <= 4000),
  text text not null check (char_length(text) <= 6000),
  state text not null default 'ai' check (state in ('ai', 'checked', 'held', 'approved')),
  note text not null default '' check (char_length(note) <= 300),
  en_now text check (char_length(en_now) <= 4000),   -- the new English line, when it changed after a person approved this one
  updated_at timestamptz not null default now(),
  primary key (key, lang)
);
create index if not exists translations_lang_state on public.translations (lang, state);
alter table public.translations enable row level security;
revoke all on public.translations from anon, authenticated;
grant select on public.translations to anon, authenticated;
drop policy if exists "everyone reads translations" on public.translations;
create policy "everyone reads translations" on public.translations for select to anon, authenticated using (true);

create table if not exists public.tr_changes (
  id bigint generated always as identity primary key,
  key text not null,
  lang text not null,
  old_text text,
  old_state text,
  new_text text,
  new_state text,
  who text not null check (who in ('ai', 'check', 'owner', 'undo')),
  at timestamptz not null default now()
);
create index if not exists tr_changes_at on public.tr_changes (at desc);
alter table public.tr_changes enable row level security;
revoke all on public.tr_changes from anon, authenticated;
grant select on public.tr_changes to authenticated;
drop policy if exists "owner reads translation changes" on public.tr_changes;
create policy "owner reads translation changes" on public.tr_changes for select to authenticated using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

create table if not exists public.tr_jobs (
  id bigint generated always as identity primary key,
  phase text not null check (phase in ('write', 'check', 'done', 'failed', 'skipped')),
  batch_id text not null default '' check (char_length(batch_id) <= 80),
  source text not null check (source in ('schedule', 'owner')),
  model text not null default '' check (char_length(model) <= 60),
  lines integer not null default 0,
  plan jsonb not null default '{}'::jsonb,   -- the lines of each request (keys and their English), so the answers can be matched
  why text not null default '' check (char_length(why) <= 200),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tr_jobs enable row level security;
revoke all on public.tr_jobs from anon, authenticated;
grant select on public.tr_jobs to authenticated;
drop policy if exists "owner reads translation jobs" on public.tr_jobs;
create policy "owner reads translation jobs" on public.tr_jobs for select to authenticated using ((auth.jwt() ->> 'email') = 'yammay@gmail.com');

-- Every change to a line is logged (the job's writes, the check, the owner's approve or edit, Undo)
create or replace function public.tr_log() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.text = new.text and old.state = new.state then return new; end if;
  insert into public.tr_changes (key, lang, old_text, old_state, new_text, new_state, who)
    values (new.key, new.lang, case when tg_op = 'UPDATE' then old.text end, case when tg_op = 'UPDATE' then old.state end, new.text, new.state,
      coalesce(nullif(current_setting('tr.who', true), ''), 'ai'));
  return new;
end $$;
drop trigger if exists translations_log on public.translations;
create trigger translations_log after insert or update on public.translations for each row execute function public.tr_log();

-- The safety lines: the grown-up check and PIN, purchases and Supporter, Get help, Report, Delete my data, the age question
create or replace function public.tr_safety(p_key text) returns boolean language sql immutable as $$
  select p_key ~ '^(gate|buy|sup|help|report|deleteData|age|dunParent|connect|parent)\.';
$$;
-- A language is ready for players when every safety line has a translation a person approved
create or replace function public.tr_ready(p_lang text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.translations where lang = p_lang)
    and not exists (select 1 from public.translations where lang = p_lang and public.tr_safety(key) and state <> 'approved');
$$;
create or replace function public.tr_lang_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.key ~ '^lang_[a-z]{2}$' then
    if new.value not in (0, 1) then raise exception 'a language is 0 (off) or 1 (on)'; end if;
    if new.value = 1 and not public.tr_ready(substr(new.key, 6)) then
      raise exception 'not ready: every safety line must be approved by a person first';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists market_settings_lang_guard on public.market_settings;
create trigger market_settings_lang_guard before insert or update on public.market_settings for each row execute function public.tr_lang_guard();

-- A step's cost (US dollars worked out by the function from the owner's prices), in Canadian dollars too
create or replace function public.tr_cost(p_model text, p_in integer, p_out integer, p_usd numeric) returns numeric
  language plpgsql security definer set search_path = public as $$
declare usd numeric := greatest(0, coalesce(p_usd, 0)); cad numeric := usd * public.gate_num('ai_usd_cad', 1.40);
begin
  if usd = 0 and coalesce(p_in, 0) = 0 and coalesce(p_out, 0) = 0 then return 0; end if;
  insert into public.ai_costs (user_id, product_id, source, model, input_tokens, output_tokens, cost_usd, cost_cad)
    values (null, 'translate', 'owner', left(coalesce(p_model, ''), 60), greatest(0, coalesce(p_in, 0)), greatest(0, coalesce(p_out, 0)), usd, cad);
  return cad;
end $$;
revoke all on function public.tr_cost(text, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.tr_cost(text, integer, integer, numeric) to service_role;
-- This month's translation cost in US dollars (Toronto months, as the AI cap)
create or replace function public.tr_month_usd() returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from public.ai_costs where product_id = 'translate'
    and at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto';
$$;
revoke all on function public.tr_month_usd() from public, anon;
grant execute on function public.tr_month_usd() to authenticated, service_role;

-- The owner card's numbers
create or replace function public.tr_owner() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  return jsonb_build_object(
    'langs', coalesce((select jsonb_object_agg(lang, j) from (select lang, jsonb_build_object(
      'ai', count(*) filter (where state = 'ai'), 'checked', count(*) filter (where state = 'checked'), 'held', count(*) filter (where state = 'held'),
      'approved', count(*) filter (where state = 'approved'), 'safety', count(*) filter (where public.tr_safety(key)),
      'safety_waiting', count(*) filter (where public.tr_safety(key) and state <> 'approved'),
      'stale', count(*) filter (where state = 'approved' and note = 'english changed'), 'ready', public.tr_ready(lang)) j
      from public.translations group by lang) x), '{}'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('phase', phase, 'source', source, 'model', model, 'lines', lines, 'why', why, 'started_at', started_at, 'updated_at', updated_at) order by id desc)
      from (select * from public.tr_jobs order by id desc limit 8) j), '[]'::jsonb),
    'cost_month_usd', public.tr_month_usd(),
    'models', (select jsonb_object_agg(key, value) from public.owner_text_settings where key in ('tr_model', 'tr_check_model')),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'key', key, 'lang', lang, 'old_text', old_text, 'old_state', old_state, 'new_text', new_text, 'new_state', new_state, 'who', who, 'at', at) order by id desc)
      from (select * from public.tr_changes where who in ('owner', 'undo') order by id desc limit 30) c), '[]'::jsonb));
end $$;
revoke all on function public.tr_owner() from public, anon;
grant execute on function public.tr_owner() to authenticated;

-- The owner's review table: lines of a language, waiting ones (held, then ai, then checked) and safety lines first
create or replace function public.tr_review(p_lang text, p_filter text, p_q text, p_offset integer) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', key, 'en', coalesce(en_now, en), 'text', text, 'state', state, 'note', note, 'safety', public.tr_safety(key), 'at', updated_at)) from (
    select * from public.translations where lang = p_lang
      and (coalesce(p_filter, 'waiting') = 'all' or (p_filter = 'waiting' and state <> 'approved') or (p_filter = 'safety' and public.tr_safety(key) and state <> 'approved')
        or (p_filter = 'held' and state = 'held') or (p_filter = 'approved' and state = 'approved') or (p_filter = 'stale' and en_now is not null))
      and (coalesce(p_q, '') = '' or key ilike '%' || p_q || '%' or en ilike '%' || p_q || '%' or text ilike '%' || p_q || '%')
    order by (state = 'held') desc, public.tr_safety(key) desc, (state = 'ai') desc, key
    limit 50 offset greatest(0, coalesce(p_offset, 0))) r), '[]'::jsonb);
end $$;
revoke all on function public.tr_review(text, text, text, integer) from public, anon;
grant execute on function public.tr_review(text, text, text, integer) to authenticated;

-- Approve a line (p_text null keeps the line) or save the owner's own words for it (approved at once)
create or replace function public.tr_set(p_key text, p_lang text, p_text text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return false; end if;
  if p_text is not null and (char_length(btrim(p_text)) = 0 or char_length(p_text) > 6000) then return false; end if;
  perform set_config('tr.who', 'owner', true);
  update public.translations set text = coalesce(p_text, text), state = 'approved', note = '', en = coalesce(en_now, en), en_now = null, updated_at = now()
    where key = p_key and lang = p_lang;
  return found;
end $$;
revoke all on function public.tr_set(text, text, text) from public, anon;
grant execute on function public.tr_set(text, text, text) to authenticated;

-- Undo one of the owner's changes: the line and its state go back to what they were before it
create or replace function public.tr_undo(p_id bigint) returns boolean language plpgsql security definer set search_path = public as $$
declare c public.tr_changes;
begin
  if coalesce(auth.jwt() ->> 'email', '') <> 'yammay@gmail.com' then return false; end if;
  select * into c from public.tr_changes where id = p_id and who in ('owner', 'undo');
  if not found or c.old_text is null then return false; end if;
  perform set_config('tr.who', 'undo', true);
  update public.translations set text = c.old_text, state = c.old_state, updated_at = now() where key = c.key and lang = c.lang;
  return found;
end $$;
revoke all on function public.tr_undo(bigint) from public, anon;
grant execute on function public.tr_undo(bigint) to authenticated;

-- The job's writes: rows [{key, lang, en, text, state, note}]. A line a person approved is never changed: when its English line
-- changed, it is only marked (note 'english changed') for the owner to look at again.
create or replace function public.tr_put(p_rows jsonb, p_who text) returns integer language plpgsql security definer set search_path = public as $$
declare r jsonb; n integer := 0; cur public.translations;
begin
  if p_who not in ('ai', 'check') then return 0; end if;
  perform set_config('tr.who', p_who, true);
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    if coalesce(r ->> 'state', '') not in ('ai', 'checked', 'held') then continue; end if;
    select * into cur from public.translations where key = r ->> 'key' and lang = r ->> 'lang';
    if found and cur.state = 'approved' then
      if cur.en <> (r ->> 'en') and cur.en_now is distinct from (r ->> 'en') then
        update public.translations set note = 'english changed', en_now = r ->> 'en' where key = cur.key and lang = cur.lang;
      end if;
      continue;
    end if;
    insert into public.translations (key, lang, en, text, state, note, updated_at)
      values (r ->> 'key', r ->> 'lang', r ->> 'en', r ->> 'text', r ->> 'state', left(coalesce(r ->> 'note', ''), 300), now())
      on conflict (key, lang) do update set en = excluded.en, text = excluded.text, state = excluded.state, note = excluded.note, updated_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.tr_put(jsonb, text) from public, anon, authenticated;
grant execute on function public.tr_put(jsonb, text) to service_role;

-- The owner's settings
insert into public.market_settings (key, value) values ('lang_fr', 0), ('lang_es', 0), ('tr_price_in', 2), ('tr_price_out', 10),
  ('tr_check_price_in', 0.10), ('tr_check_price_out', 0.50), ('tr_batch', 1), ('tr_cap_month', 20), ('tr_chunk', 60) on conflict (key) do nothing;
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model', 'tr_model', 'tr_check_model'));
insert into public.owner_text_settings (key, value) values ('tr_model', 'claude-sonnet-5-5'), ('tr_check_model', 'claude-haiku-5-5') on conflict (key) do nothing;

-- The schedule's secret and its check (the staff-lives pattern, migration 0056)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'tr_cron') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'tr_cron',
      'The schedule''s secret for the translate function (SPEC-117)');
  end if;
end $$;
create or replace function public.tr_cron_ok(p text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'tr_cron' and decrypted_secret = p);
$$;
revoke all on function public.tr_cron_ok(text) from public, anon, authenticated;
grant execute on function public.tr_cron_ok(text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'translate-tick';
select cron.schedule('translate-tick', '*/30 * * * *', $job$
  select net.http_post(
    url := 'https://rsrmuruskjtnxqmzvmnl.supabase.co/functions/v1/translate',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'tr_cron')),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 120000);
$job$);
