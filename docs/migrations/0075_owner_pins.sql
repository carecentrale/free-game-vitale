-- 0075: the owner's pins (SPEC-154, a calmer owner tab). One more key in owner_text_settings, owner_pins: the setting groups
-- and cards the owner pinned to Today ("g:<group>" and "c:<card>", comma-separated, at most 300 letters like every row there).
-- Nothing new is collected from players or grown-ups. The table's rules are unchanged: only the owner's account reads or
-- changes a row (policies of 0014), nobody can add or delete one, so the row is made here.
-- Rollback: 0075_owner_pins_rollback.sql.
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model', 'tr_model',
    'tr_check_model', 'stripe_portal_config', 'owner_pins'));
alter table public.owner_text_settings drop constraint if exists owner_text_settings_owner_pins_check;
alter table public.owner_text_settings add constraint owner_text_settings_owner_pins_check
  check (key <> 'owner_pins' or value ~ '^([gc]:[A-Za-z0-9_]{1,40}(,[gc]:[A-Za-z0-9_]{1,40})*)?$');
insert into public.owner_text_settings (key, value) values ('owner_pins', '') on conflict (key) do nothing;
