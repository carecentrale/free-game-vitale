-- Rollback of 0075: removes the owner's pins (the owner tab then keeps pins on the device, as before the migration).
delete from public.owner_text_settings where key = 'owner_pins';
alter table public.owner_text_settings drop constraint if exists owner_text_settings_owner_pins_check;
alter table public.owner_text_settings drop constraint if exists owner_text_settings_key_check;
alter table public.owner_text_settings add constraint owner_text_settings_key_check
  check (key in ('mail_address', 'parent_emails', 'ai_model', 'ai_workspace', 'pricing_check', 'lives_model', 'chat_model', 'tr_model',
    'tr_check_model', 'stripe_portal_config'));
