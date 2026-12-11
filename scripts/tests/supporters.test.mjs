// Supporter packages (SPEC-083 v2, game 0.6.160, migration 0044), built on the purchase engine (SPEC-082).
// Run:  node --test scripts/tests/supporters.test.mjs   (the offer and the chest on screen: browser.test.mjs, "SPEC-083")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = new URL('../../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('www'), sql = read('docs/migrations/0044_supporters.sql');
const help = JSON.parse(read('www/data/help.json')), guide = read('www/how-to-play.html'), events = read('docs/EVENTS.md');
const between = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const block = between(game, '// ---- Supporter packages (0.6.160, SPEC-083) ----', '// ---- end of supporter packages ----');
const supGives = new Function('SUP_NUM', 'MIRELO_LIVE', between(block, 'function supGives', 'let SUP = null;') + '\nreturn supGives;');

test('builder question 3 and part B: one supporters table on the engine; what each package gives comes from the owner\'s numbers', () => {
  assert.match(sql, /create table if not exists public\.supporters \(/); assert.ok(!/guardian_packages \(/.test(sql));
  assert.ok(!/purchaseProduct|androidpublisher/.test(block + sql), 'no purchase code of its own');
  const g = supGives({ chest: 50, buildup: 1, slots: 10, history: 180 }, false);
  assert.deepEqual(g('supporter_monthly', { prod_supporter_monthly_talks: 1 }), ['A chest of 50 gems a day for each player in your family (unopened days add up)', '10 more cloud saves', '180 days of history in the parent portal']);
  assert.deepEqual(g('supporter_lifetime', { prod_supporter_lifetime_gems: 1000, prod_supporter_lifetime_talks: 365 }), ['1,000 gems once, then a chest of 50 gems a day for each player in your family', '10 more cloud saves', '180 days of history in the parent portal']);
  const live = supGives({ chest: 50, buildup: 1, slots: 10, history: 180 }, true);
  assert.ok(live('supporter_monthly', { prod_supporter_monthly_talks: 1 }).includes('1 tutoring talk a day with Mirelo'), 'talks are listed once live talks exist');
  assert.ok(live('supporter_lifetime', { prod_supporter_lifetime_talks: 365 }).includes('365 tutoring talks with Mirelo'));
  assert.match(block, /const MIRELO_LIVE = true;/, 'live talks exist since 0.6.271; SPEC-138 lists them as tutoring talks');
});

test('done when 2 and 4: one chest a day for each player, by the server\'s days; Monthly builds up, Lifetime and free do not; new players from the next day', () => {
  assert.match(sql, /today date := \(now\(\) at time zone 'America\/Toronto'\)::date/);
  assert.match(sql, /insert into public\.supporter_heroes \(user_id, hero_hash, first_day\) values \(u, h, today\);   -- a new player: from the next day/);
  assert.match(sql, /if r\.first_day >= today or r\.last_day >= today then return jsonb_build_object\('none', true\); end if;/, 'once a day');
  assert.match(sql, /if s ->> 'kind' = 'monthly' and public\.gate_num\('sup_buildup', 1\) = 1 then/);
  assert.match(sql, /n := greatest\(1, today - since \+ 1\);/, 'no limit on build-up');
  assert.match(sql, /else\n    n := 1;/);
  assert.match(sql, /grant_key text not null unique/);
  // the game opens only on a tap, adds the gems with the server's one-time key, and says the gift line
  assert.match(block, /supChestBtn\.addEventListener\('click', e => \{ e\.stopPropagation\(\); supChestOpen\(\); \}\);/);   // opened only by a tap
  assert.match(block, /await grantOnce\(a\.key, a\.gems, 'supporter_chest'\)/);
  assert.match(block, /gift: "A gift from your family's support\."/);
  assert.ok(!/countdown|lose it|hurry|only today/i.test(block), 'no timer, nothing to lose');
  assert.match(game, /supporter_chest: 'Family chest'/, 'My gems says Family chest');
  // Lifetime wins over Monthly, Monthly over free; a purchase ends a free grant
  assert.ok(sql.indexOf("'kind', 'lifetime'") < sql.indexOf("'kind', 'monthly'") && sql.indexOf("'kind', 'monthly'") < sql.indexOf("'kind', 'free'"));
  assert.match(sql, /if k in \('lifetime', 'monthly'\) and r\.free_from is not null and r\.free_ended_at is null then/);
  assert.match(game, /both: 'You already have Lifetime\. You can cancel Monthly in Google Play\.'/);
});

test('done when 3 and 5: 10 extra cloud saves while Supporter; locked after, deleted a year later with notes at 30 and 7 days; 180 days of history', () => {
  assert.match(sql, /if public\.supporter_now\(u\) ->> 'kind' is null then return 'locked'; end if;/);
  assert.match(sql, /p_slot > public\.gate_num\('sup_slots', 10\)/);
  assert.match(sql, /hold_until = now\(\) \+ make_interval\(days => public\.gate_num\('sup_hold', 365\)::int\)/);
  assert.match(sql, /delete from public\.cloud_save_slots c using public\.supporters s/);
  assert.match(sql, /create or replace function public\.supporter_slot_drop/, 'deleting your own saves is always allowed');
  assert.match(admin, /days <= 30 \? `<div class="card" style="border-color:#c0392b"><b>Extra cloud saves<\/b>/, 'the note shows from 30 days before (7 days included)');
  assert.match(game, /heldSoon: 'Your extra cloud saves will be deleted on \{date\} \(\{days\} days\)\./);
  assert.match(game, /function trimLedgerForCloud\(saveText, now = Date\.now\(\), days = typeof supHistoryDays === 'function' \? supHistoryDays\(\) : 90\)/);
  assert.match(block, /const supHistoryDays = \(\) => supIsOn\(\) \? Math\.max\(90, Number\(SUP\.history\) \|\| SUP_NUM\.history\) : 90;/);
  assert.match(admin, /<b>Gem history \(last \$\{histDays\(P\)\} days\)<\/b>/);
});

test('done when 6 to 8: talks from the engine; a refund takes back the period\'s chests, never below zero; free Supporter by the owner with a reason', () => {
  assert.match(game, /\['prod_supporter_monthly_talks', 'products', 1,/); assert.match(game, /\['prod_supporter_lifetime_talks', 'products', 365,/);
  assert.match(game, /\['prod_supporter_lifetime_gems', 'products', 1000,/);
  assert.match(sql, /update public\.supporter_chests set taken_back_at = now\(\)\n      where user_id = p\.user_id and taken_back_at is null and opened_at >= p\.paid_at and opened_at < coalesce\(nxt, now\(\)\);/);
  assert.match(game, /const take = Math\.min\(c\.gems, inv\.gem \|\| 0\);/);
  assert.match(sql, /if p_reason not in \('cost', 'school', 'tester', 'other'\) then return 'reason'; end if;/);
  assert.match(sql, /if coalesce\(auth\.jwt\(\) ->> 'email', ''\) <> 'yammay@gmail\.com' then return 'owner'; end if;/);
  assert.match(admin, /<button id="supGrant">Give free Supporter<\/button>/);
  assert.match(game, /free: "Can't afford it\? Write to us and we'll give your family Supporter for free\."/);
});

test('done when 9 and 10: no child screen shows prices, offers or Supporter status; every number is an owner setting', () => {
  // the offer, the thanks and the state are drawn only in For grown-ups (the purchase engine's on-screen block)
  const screen = between(game, '  // ---- Purchase engine on screen (0.6.159, SPEC-082) ----', '  // ---- end of purchase engine on screen ----');
  for (const k of ['SUP_TEXT.thanks', 'SUP_TEXT.both', 'SUP_TEXT.free', 'supGives(']) assert.equal(game.split(k).length - 1, screen.split(k).length - 1 + (k === 'supGives(' ? 2 : 0), k + ' only in For grown-ups');
  // the chest button says Chest only (no price, no Supporter word) and nothing is sent to other players
  assert.match(block, /chestBtn: 'Chest',/);
  assert.ok(!/channel|presence|ws\.send/.test(block), 'nothing in a shared world');
  for (const k of ['sup_chest', 'sup_buildup', 'sup_slots', 'sup_history', 'sup_hold']) { assert.match(game, new RegExp(`\\['${k}', 'supporter'`)); assert.match(admin, new RegExp(`\\['${k}', 'supporter'`)); }
});

test('done when 11: the help article, the guide\'s Gems part and the records', () => {
  const a = help.articles.find(x => x.id === 'supporter');
  assert.ok(a && a.section === 'grownups' && !a.hidden && a.title === 'Supporter packages');
  for (const q of ['What do we get?', 'Are Supporter gems different?', 'Does my child see that we pay?', 'What happens when we cancel?', 'Can we get it free?']) assert.ok(a.text.some(t => t.includes(q)), q);
  assert.ok(help.articles.find(x => x.id === 'refunds').text.some(t => /takes back the gems from the chests opened in the refunded period/.test(t)));
  assert.match(guide, /Grown-ups can support the game with Supporter Monthly or Supporter Lifetime in the Android app \(Settings, For grown-ups\)\./);
  for (const k of ['supporter_chest_opened', 'supporter_free', 'cloud_slot']) assert.match(events, new RegExp('`' + k + '`'));
  for (const t of ['supporters', 'supporter_heroes', 'supporter_chests', 'cloud_save_slots']) assert.ok(!/hero_name|game_name|child|email/.test(between(sql, `create table if not exists public.${t} (`, '\n);')), t);
});
