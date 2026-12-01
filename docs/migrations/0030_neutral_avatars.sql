-- 0030: The grown-up's Neutral avatars switch (game 0.6.126, SPEC-060 "Pick your avatar"). Written 1 Dec 2026.
-- Nick, 1 Dec 2026 (PM chat): "the You are: Neither, I want to make that behind a parental control" and "Remove the You are
-- and have them select an avatar instead". The spec's open question 4 (the new parent setting and the live database
-- change): yes.
-- What it does, in plain words:
--   parent_settings (one row per signed-in grown-up, migration 0026) gets neutral_avatars: whether avatars with a neutral
--   body are also shown when that grown-up's child makes or changes their hero. Off at first. Set only by the signed-in
--   grown-up (the table's own rule: a grown-up reads and changes their own row only), read by the child's games signed in
--   to the same account. Turning it off never changes a hero a child already has (the game keeps the hero's own avatar).
-- Nothing about a child is stored: it is the grown-up's choice, kept with their other settings. It rides on the existing
-- table (the spec's builder question 5): migration 0029 is already applied, so this is its own small step.
-- The owner's Opening story switch (SPEC-059) needs no database change: it is a row of market_settings (key story_on,
-- 1 or 0), whose changes are already logged with who, when and undo (migration 0025).

alter table public.parent_settings add column if not exists neutral_avatars boolean not null default false;
