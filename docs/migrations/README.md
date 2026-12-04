# Database migrations (Supabase project rsrmuruskjtnxqmzvmnl)

Every change to the database's structure or access rules, in the order it was applied to the live database.
Run them in this order on an empty Supabase project to rebuild the structure. They hold **no player data**:
the data itself (worlds, players, cloud saves, logs) is not backed up here, and must never be put in this public repository.

Checked on 22 Nov 2026: each file below has the same text as the step recorded in the live database
(`supabase_migrations.schema_migrations`), comments and spacing aside.

| Order | File | Name in the live database | Applied |
|---|---|---|---|
| 1 | 0001a_create_shared_world_tables.sql | create_shared_world_tables | 30 Oct 2026 |
| 2 | 0001b_add_stats_and_error_tables.sql | add_stats_and_error_tables | 30 Oct 2026 |
| 3 | 0001c_add_cloud_saves.sql | add_cloud_saves | 30 Oct 2026 |
| 4 | 0002_debug_log.sql | 0002_debug_log | 2 Nov 2026 |
| 5 | 0003_debug_log_revoke_anon.sql | 0003_debug_log_revoke_anon | 2 Nov 2026 |
| 6 | 0004_purge_debug_log_invoker.sql | 0004_purge_debug_log_invoker | 2 Nov 2026 |
| 7 | 0005_signed_in_game_writes.sql | 0005_signed_in_game_writes | 2 Nov 2026 |
| 8 | 0006_cloud_save_delete.sql | cloud_save_delete | 2 Nov 2026 |
| 9 | 0007_lockdown.sql | 0007_lockdown | 11 Nov 2026 |
| 10 | 0009_delete_my_data.sql | delete_my_data | 18 Nov 2026 |
| 11 | 0009_game_settings.sql | 0009_game_settings | 20 Nov 2026 |
| 12 | 0010_quiz_badges.sql | 0010_quiz_badges | 20 Nov 2026 |
| 13 | 0011_force_update_days.sql | 0011_force_update_days | 22 Nov 2026 |
| 14 | 0012_merchant_settings.sql | 0012_merchant_settings | 22 Nov 2026 |
| 15 | 0013_share_reward.sql | 0013_share_reward | 23 Nov 2026 (Nick: "yes") |
| 16 | 0014_teacher_interest.sql | 0014_teacher_interest | 23 Nov 2026 (Nick: "yes") |
| 17 | 0015_reports.sql | 0015_reports | 25 Nov 2026 (Nick: "yes do data base changes") |
| 18 | 0017_mirelo_settings.sql | 0017_mirelo_settings | 25 Nov 2026 (Nick: "Yes apply migrations"). Applied before 0016: the 0016 step timed out waiting for a confirmation in the Supabase connection |
| 19 | 0016_report_keys.sql | 0016_report_keys | 25 Nov 2026 (Nick: "Yes apply migrations") |
| 20 | 0018_dragons.sql | 0018_dragons | 25 Nov 2026 (the same yes) |
| 21 | 0019_bird_facts.sql | 0019_bird_facts | 25 Nov 2026 (the same yes) |
| 22 | 0020_insights.sql | 0020_insights | 25 Nov 2026 (the same yes) |
| 23 | 0021_bird_facts_weekly.sql | 0021_bird_facts_weekly | 25 Nov 2026 (Nick: "weekly push to add more automatically"). The function `bird-facts` was deployed the same day (version 3) |
| 24 | 0022_ai_runs.sql | 0022_ai_runs | 25 Nov 2026 (Nick asked for it in chat: "we have to take note of that and track it properly"; applied after his "push it all") |
| 25 | 0023_market_foundation.sql | 0023_market_foundation | 29 Nov 2026 (Nick, in chat: "Yes ... apply all database changes for these specs", a standing yes for EPIC-1's migrations). Checked after: server_now answers, the catalog is empty, anon cannot claim keys or read them |
| 26 | 0024_catalog_powerups.sql | 0024_catalog_powerups | 29 Nov 2026 (Nick's standing yes for EPIC-1). Rows only: the five power-ups in the catalog |
| 27 | 0025_market_prices.sql | 0025_market_prices | 29 Nov 2026 (Nick: "push everything", and his standing yes for EPIC-1). Checked after: the nightly job is scheduled, the detail parser reads earned and spent, anon can read market_settings but not write it, and cannot read the snapshots |
| 28 | 0026_parent_controls.sql | 0026_parent_controls | 29 Nov 2026 at 19:48 (Nick: "push and approved", then "go"). Checked after: row-level security on both tables, anon can read neither, the daily tidy job is scheduled |
| 29 | 0027_trading.sql | 0027_trading | 29 Nov 2026 at about 19:58 (Nick: "do spec 51 and 54 all push and approvals go ahead"). Checked after: the live list shows 0027_trading; every trade table has row-level security on with no direct access |
| 30 | 0028_parent_emails.sql | 0028_parent_emails | 30 Nov 2026 at about 11:46 (Nick: "yeh sure. and apply the data base change"). Checked after: the live list shows 0028_parent_emails; parent_email_log has row-level security with no access; switch parent_emails is 'on'; 2 vault secrets; 2 schedules. Function parent-email deployed (version 1, verify_jwt off): a scheduled run answered ok with 0 sent, and a fake unsubscribe link was refused |
| 31 | 0029_hero_names.sql | 0029_hero_names | Applied 30 Nov 2026 at 21:13 Toronto time (live version 20261201021335; Nick: "push db changes"). Game 0.6.125; Nick's yes to user names and typed names a grown-up approves, 30 Nov 2026). |
| 32 | 0030_neutral_avatars.sql | 0030_neutral_avatars | Applied 1 Dec 2026 at 12:17 Toronto time (live version 20261201171730; Nick: "Yes apply changes and release and build"). Game 0.6.126, SPEC-060: one new column, neutral_avatars (boolean, off at first), on parent_settings. Checked after: the column is there, and the live list matches this table. |
| 33 | 0031_share_reward_1000.sql | 0031_share_reward_1000 | Applied 1 Dec 2026 at 18:38 Toronto time (live version 20261201233806; Nick: "Push db changes and to main and the build to the playstore"). Game 0.6.130, SPEC-058 version 2: the share reward's stored value went from its old starting value of 500 gems to 1,000 (it was still 500). No structure or access rule change. Checked after: share_gems reads 1000; the live list has 33 entries and matches this table. |
| 34 | 0032_tree_facts.sql | 0032_tree_facts | Applied 1 Dec 2026 at 23:46 Toronto time (live version 20261202044644; Nick: "in by default"). Game 0.6.134 to 0.6.139, SPEC-064: the facts pool (bird_facts) also takes tree kinds (tree_1 to tree_9999). Only the kind check changed. Checked after: the new check is in place; the live list has 34 entries and matches this table. |

| 35 | 0033_sky_travel.sql | 0033_sky_travel | Applied 2 Dec 2026 at 09:45 Toronto time (live version 20261202144527; Nick: "I approve 1-4"). Game 0.6.140, EPIC-5: parent_settings.sky_on and sky_gems (both On at first); the sky goods in the Market catalog (sky ticket, umbrella, glider levels 1 to 5, sky goggles, brass backpack). |
| 36 | 0034_sky_settings.sql | 0034_sky_settings | Applied 2 Dec 2026 at 09:45 Toronto time (live version 20261202144541; same approval). Data only: the Sky travel card's 36 rows in market_settings at their starting values, with sky_records 1 (the seven sky records are sent). |
| 37 | 0035_error_reports.sql | 0035_error_reports | Applied 2 Dec 2026 at 11:08 Toronto time (live version 20261202160831; Nick: "1,2 yes and yes"). Game 0.6.144: `report_id` (unique), `seen_at` and `via` on game_errors; the game's insert rule checks them. Checked after: an insert as the game's role is stored; a second insert with the same report number is refused as a duplicate (the game counts that as delivered); an insert in the old games' shape still works (all in a transaction that was rolled back). "Insert or skip" (on conflict do nothing) is refused for the game's role, so the game and the website's backup use a plain insert. The live list has 37 entries and matches this table. |
| 38 | 0036_grownup_pin.sql | 0036_grownup_pin | Applied 2 Dec 2026 at 12:34 Toronto time (live version 20261202173430; Nick approved it in SPEC-061 question 6 on 1 Dec and said "go ahead" to the EPIC-4 build on 2 Dec). Game 0.6.146: table `pin_resets` (hashes of reset and unlock codes only, no policies) and the functions `pin_unlock_make` (owner only), `pin_unlock_check` (the game) and `pin_resets_recent` (owner only). Checked after, in a transaction that was rolled back: the owner made an unlock code; a wrong code answered no, the right one ok, the same one again used; as the game's role, making a code was refused and the list was empty. The live list has 38 entries and matches this table. |
| 39 | 0037_parent_portal.sql | 0037_parent_portal | Applied 2 Dec 2026 at 13:10 Toronto time on Nick's "do the 037 db change yes" (game 0.6.148, SPEC-067). New parent_settings columns together, dragons, calm, power_ups, learn, changed_from, changed_device; table `parent_changes` with its trigger (own rows only, kept portal_days); anon loses the grant on the two owner-only PIN functions. Checked after, in a transaction that was rolled back, with a stand-in account: a first row and a change from the game were listed (together -> off from the website on a computer; together off -> on and dragons -> high from the game on a tablet); another account saw none of them. The live list has 39 entries and matches this table. |
| 40 | 0038_signin_security.sql | 0038_signin_security | Applied 2 Dec 2026 at 20:42 Toronto time on Nick's "yes apply 0038" (game 0.6.150, SPEC-068). Tables parent_step2, parent_step2_sessions, parent_backup_codes, parent_devices, parent_signin_events, parent_signin_codes, parent_signin_rest, signin_lookups, security_mail_queue; the sign-in functions; Sign-in help (owner only); the security email trigger on parent_changes; the vault secret parent_signin_cron and the 5-minute schedule parent-signin. Checked after, in a transaction that was rolled back, with stand-in accounts: an emailed second step after an emailed first step was refused (same inbox); backup codes before the second step were refused; after the app step 10 were made; 5 wrong backup codes started the rest; the events and the trusted device were listed; turning Playing together on queued a security email, and the new device one too; Sign-in help for a parent account was refused. The live list has 40 entries and matches this table. |
| 41 | 0039_bush_facts.sql | 0039_bush_facts | Applied 2 Dec 2026 at 23:40 Toronto time (live version 20261203044029) on Nick's "build it" for the bush requirement. Game 0.6.154: the facts pool (bird_facts) also takes bush kinds (bush_1 to bush_9999). Only the kind check changed. Checked after: the new check is in place; the live list has 41 entries and matches this table. |
| 42 | 0040_grownup_money.sql | 0040_grownup_money | Applied 3 Dec 2026 at about 23:40 Toronto time under Nick's approval of the hand-off "SPEC-079 to SPEC-083" (3 Dec 2026, 22:42; the epic's yes covers its database changes). Game 0.6.156, SPEC-079 v4: tables pin_devices, pin_reset_codes, pin_email_codes, money_steps; parent_settings columns money_budget, money_currency, money_fewer, money_tz with the trigger money_budget_guard; the change history lists the two; functions gate_num, gate_sha, pin_device_link, pin_reset_note, pin_reset_linked (owner), pin_portal_unlock (second step), pin_email_make (server function only), pin_email_check, pin_unlock_check_by, money_step_begin, money_signin_at, money_step_finish, money_step_take, money_step_pin, money_step_use, money_month_start, money_spent_month (0 until SPEC-080), money_status. The live step carries a shorter header comment. Checked after, in transactions that were rolled back, with the owner's account as a stand-in: a step with a sign-in from before was 'old'; a budget without a step was refused (money_signin); after a new sign-in the budget saved (CAD); lowering saved; over the highest budget was refused; status, the PIN path ('signin' with the switch off, 'over' past the budget) and the change history were right; a device link, a reset code from a linked and an unlinked device (the owner saw yes / no / unknown), the portal refused without the second step; anon could not call pin_email_make. |
| 43 | 0040_grownup_money.sql (money_step_take only) | 0040b_money_step_take_upsert | Applied 3 Dec 2026 right after 0040: an upsert runs the BEFORE INSERT and the BEFORE UPDATE trigger, so the step taken by the first counts for the second in the same transaction. The file holds the corrected function. Checked: the first saved budget after a new sign-in went through an upsert. |

**Not applied:** `0008_guardian_packages.sql` (purchases, waits for the parent's approval). Its tables are not in the live database.

Two files start with 0009: delete_my_data was written on the 0.6.70 branch at the same time as game_settings.
Keep the order of the table, not of the file names.

Rules: a new step gets the next free number, is written here first, and is listed in this table when it is applied.
After applying one, check that the live list (`list_migrations`) and this table still match.
