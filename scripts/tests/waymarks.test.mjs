// My waymarks, sharing and invites (SPEC-133 v2, EPIC-17). The rules block runs here by itself (no world needed); the rest is
// checked in the game file, the website, the migration and the documents. The browser test "SPEC-133" places, moves and
// shares waymarks in a running game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const web = read('www/parents.mjs');
const sql = read('docs/migrations/0069_waymarks.sql');
const undo = read('docs/migrations/0069_waymarks_rollback.sql');
const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); const j = s.indexOf(b, i); assert.ok(j > i, b); return s.slice(i, j); };
const rules = cut(game, '// ---- Waymarks: the rules (SPEC-133, EPIC-17) ----', '// ---- end of waymark rules ----');
const block = cut(game, '// ---- Waymarks in the world (SPEC-133, EPIC-17) ----', '// ---- end of waymarks in the world ----');
const W = vm.runInContext(rules + ';({ WM, setWmSettings, wmPlanOf, wmLimit, wmWorking, wmSettle, wmKeepFirst, wmDaysLeft, wmPlaceWhy, WM_PLACE_ORDER, wmNearest, wmShareList, wmClean })', vm.createContext({ Math, Number, Array, Object, JSON }));
const DAY = 86400000;
const J = v => JSON.parse(JSON.stringify(v)); // values from the vm's own realm
const mk = (i, at, extra = {}) => ({ i, w: 'own', s: 7, x: i * 10, y: 40, z: 0, n: 0, c: 0, at, sh: 0, r: 0, ...extra });

test('SPEC-133: the rules block has no THREE, no chance and no clock, and sits in the world code', () => {
  assert.ok(!/THREE\.|Math\.random|Date\.now|trustedNow|performance\.now/.test(rules));
  const ws = game.indexOf('// ---- World: 400,000'), we = game.indexOf('// ---- Saving: the character', ws), at = game.indexOf('// ---- Waymarks: the rules');
  assert.ok(at > ws && at < we, 'in the world code');
});

test('done when 1: the number is the plan number plus bought ones, per hero (Free 3, Guardian 5, Family and Lifetime 10)', () => {
  W.setWmSettings({});
  assert.equal(W.wmPlanOf(null), null, 'unknown: the last plan seen stays');
  assert.equal(W.wmPlanOf({ kind: null }), 'free');
  assert.equal(W.wmPlanOf({ kind: 'monthly', product: 'supporter_monthly' }), 'guardian');
  assert.equal(W.wmPlanOf({ kind: 'free' }), 'guardian', 'Supporter as a gift from us counts as Guardian');
  assert.equal(W.wmPlanOf({ kind: 'monthly', product: 'family_monthly' }), 'family');
  assert.equal(W.wmPlanOf({ kind: 'lifetime', product: 'supporter_lifetime' }), 'lifetime');
  assert.deepEqual(['free', 'guardian', 'family', 'lifetime'].map(p => W.wmLimit(p, 0)), [3, 5, 10, 10]);
  assert.equal(W.wmLimit('free', 5), 8, 'bought ones add');
  W.setWmSettings({ wm_free: 4, wm_pack: 6, wm_rest_days: 10, wm_names: 99, wm_colours: 0 });
  assert.equal(W.wmLimit('free', 0), 4); assert.equal(W.WM.pack, 6); assert.equal(W.WM.names, 12); assert.equal(W.WM.colours, 1);
  W.setWmSettings({});
  // every world together: the count is over the whole list, not one world's
  assert.match(block, /const wmFree = \(\) => Math\.max\(0, wmLimitNow\(\) - wmWorking\(wmS\.list\)\.length\);/);
});

test('done when 5: a plan goes down: the child picks which keep working (newest ticked first); the rest rest, wake, then go', () => {
  W.setWmSettings({});
  const list = [mk(1, 100), mk(2, 200), mk(3, 300), mk(4, 400), mk(5, 500)];
  assert.deepEqual(J(W.wmSettle(list, 5, 1000)), { gone: [], woke: [], over: 0 });
  assert.equal(W.wmSettle(list, 3, 1000).over, 2, 'Guardian ended: 2 over Free');
  assert.deepEqual(J(W.wmKeepFirst(list, 3)), [5, 4, 3], 'the newest placed are ticked first');
  const now = 10 * DAY;
  for (const m of list) if (![5, 4, 3].includes(m.i)) m.r = now;
  assert.equal(W.wmWorking(list).length, 3);
  assert.equal(W.wmDaysLeft(list[0], now + 6 * DAY), 24, '"24 days left"');
  assert.deepEqual(J(W.wmSettle(list, 5, now + DAY).woke.sort()), [1, 2], 'the plan comes back: they wake');
  assert.deepEqual(J(W.wmSettle(list, 4, now + DAY).woke), [2], 'room for one: the newest placed wakes');
  assert.deepEqual(J(W.wmSettle(list, 3, now + 30 * DAY).gone.sort()), [1, 2], 'after 30 days resting they go away');
  assert.deepEqual(J(W.wmSettle(list, 3, now + 29 * DAY).gone), []);
  assert.deepEqual(J(W.wmSettle(list, 3, now + 30 * DAY).woke), [], 'gone ones never wake');
});

test('done when 4: placing is refused in the Underhum, on a quest, aboard, on a Lanternmast, a sky island, a castle ring, deep water, too near', () => {
  assert.deepEqual(J(W.WM_PLACE_ORDER), ['below', 'quest', 'aboard', 'mast', 'island', 'ring', 'deep', 'ground', 'near', 'full']);
  for (const k of W.WM_PLACE_ORDER) assert.equal(W.wmPlaceWhy({ [k]: true }), k);
  assert.equal(W.wmPlaceWhy({}), '');
  assert.equal(W.wmPlaceWhy({ near: true, below: true }), 'below', 'the first reason');
  const list = [mk(1, 1, { x: 0, z: 0 }), mk(2, 1, { x: 100, z: 0, w: 'ABCD12' })];
  assert.equal(W.wmNearest(list, 'own', 7, 3, 4), 5);
  assert.equal(W.wmNearest(list, 'own', 8, 3, 4), Infinity, 'another seed is another world');
  assert.equal(W.wmNearest(list, 'own', 7, 100, 0), 100, 'only this world\'s');
  for (const k of W.WM_PLACE_ORDER.slice(0, -1)) assert.match(block, new RegExp(`\\b${k}: [\\"']`), 'words for ' + k);
  assert.match(block, /ground: "The ground here won't hold a waymark\."/);
  // the facts come from the world: the same refusals as travel, the castle's footprint and 2 blocks, water 2 deep
  assert.match(block, /x >= c\.fx0 - 2 && x <= c\.fx1 \+ 2 && z >= c\.fz0 - 2 && z <= c\.fz1 \+ 2/);
  assert.match(block, /deep: feet === T\.WATER && under === T\.WATER/);
  assert.match(block, /near: wmNearest\(wmS\.list, mapWorldKey\(\), seed, px, pz\) < WM\.gap/);
});

test('rules: shared waymarks carry numbers only (spot, name number, colour number), and only working, shared ones of this world', () => {
  const list = [mk(1, 1, { sh: 1, x: 10.7, y: 40.2, z: -3.4, n: 11, c: 7 }), mk(2, 1, { sh: 0 }), mk(3, 1, { sh: 1, r: 5 }), mk(4, 1, { sh: 1, w: 'ABCD12' })];
  assert.deepEqual(JSON.parse(JSON.stringify(W.wmShareList(list, 'own', 7))), [{ k: 1, x: 10, y: 40, z: -4, n: 11, c: 7 }]);
  // a saved game's waymarks are cleaned
  const c = W.wmClean({ list: [mk(1, 1), { i: 2, w: 'own', s: 7, x: 'a' }, mk(3, 1, { n: 12 }), mk(4, 1, { c: -1 })], bought: 5, plan: 'lifetime', next: 2 });
  assert.deepEqual(c.list.map(m => m.i), [1]);
  assert.equal(c.bought, 5); assert.equal(c.plan, 'lifetime'); assert.equal(c.next, 2);
  assert.equal(W.wmClean(null).plan, 'free');
  assert.equal(W.wmClean({ list: [mk(9, 1)], next: 1 }).next, 10, 'never reuses a number');
});

test('rule: no text box and no typed text; names from the list of 12, colours from 8; records in game words only', () => {
  assert.doesNotMatch(block, /<input|<textarea|contenteditable/);
  const names = cut(block, 'const WM_NAMES = [', '];');
  assert.equal((names.match(/'/g) || []).length / 2, 12);
  assert.equal((cut(block, 'const WM_COLOUR_WORDS = [', '];').match(/'/g) || []).length / 2, 8);
  const recs = [...block.matchAll(/wmRec\('([a-z_]+)', ([^)]*)\)/g)].map(m => [m[1], m[2]]);
  assert.deepEqual([...new Set(recs.map(r => r[0]))].sort(), ['spot_invite', 'waymark_gone', 'waymark_moved', 'waymark_placed', 'waymark_resting', 'waymark_shared']);
  for (const [, d] of recs) assert.doesNotMatch(d, /name|\.x|\.z|px|pz|\.h\b/, 'never a name, a place or a friend: ' + d);
  for (const k of ['waymark_placed', 'waymark_moved', 'waymark_shared', 'waymark_resting', 'waymark_gone', 'spot_invite']) assert.match(read('docs/EVENTS.md'), new RegExp('\\| `' + k + '` \\|'), k);
  for (const t of ['WM_TEXT', 'WM_NAMES', 'WM_COLOUR_WORDS']) assert.match(game, new RegExp(`langTable\\('[a-zA-Z]+', ${t}\\);`), t + ' is a language table');
});

test('done when 3: picking up costs wm_move_gems through the ledger ("Waymark moved"), with the limits and Ask me', () => {
  assert.match(block, /if \(!gemChange\(-WM\.move, 'waymark'\)\) return txt\(WM_TEXT\.noGems, \[WM\.move\]\);/);
  assert.match(block, /moveAsk: 'Pick up this waymark so you can place it somewhere new\. It costs \{0\} gems\.'/);
  assert.match(block, /noGems: 'You need \{0\} gems to pick this up\.'/);
  assert.match(block, /const gate = gemGate\(WM\.move\);/);
  assert.match(block, /askGrownUp\('waymark:' \+ i, txt\('Waymark moved'\), WM\.move\)/);
  assert.match(game, /waymark: 'Waymark moved'/);
  assert.match(game, /const SPEND_PARTS = new Set\(\[[^\]]*'waymark'/);
  assert.match(game, /if \(job === 'waymark'\) return wmPickUpNow\(\+id\);/);
  assert.match(block, /sfx\('place'\)/); assert.doesNotMatch(cut(block, 'function wmPlace()', '// Move: pick it up'), /gemChange/, 'placing is free');
});

test('the map, the Travel list and waystone cards: My waymarks and Shared tabs, Go with the one travel engine, Move and Share', () => {
  assert.match(block, /mapTabs\.push\(\['mine', \(\) => WM_TEXT\.mine\], \['shared', \(\) => WM_TEXT\.shared, \(\) => wmFriendsMarks\(\)\.length > 0\]\);/);
  assert.match(block, /wsPlaceHooks\.push\(out => \{\n  for \(const m of wmS\.list\.filter\(o => wmHere\(o\) && !o\.r\)\)/, 'resting waymarks are not travel places');
  assert.match(block, /data-wmmove/); assert.match(block, /data-wmshare/);
  assert.match(game, /const mapTopHooks = \[\];/);
  assert.match(block, /if \(travelBegin\(place, 'invite'\)\) wmRec\('spot_invite', 'go'\);/, 'an invite uses the travel engine (shimmer, no rest)');
  assert.match(game, /if \(from === 'anywhere' && travelRestLeft\(\) > 0\)/, 'only travel from anywhere rests');
  assert.match(game, /wm: typeof wmSave === 'function' \? wmSave\(\)/, 'kept in the saved game');
});

test('done when 6 to 8: sharing and invites only with Friends, the grown-up switch, accepted friends in the same world', () => {
  assert.match(block, /const wmShareOk = \(\) => !!\(frOn\(\) && ageLets\('friends'\) === 'yes' && FR\.data && FR\.data\.on && FR\.data\.wm === true && frInShared\(\)\);/);
  assert.match(block, /if \(!FR\.data \|\| FR\.data\.wm === undefined \|\| !frInShared\(\)\) return null;/, 'p_marks only to a server that knows it');
  assert.match(game, /\.\.\.\(marks \? \{ p_marks: marks \} : \{\}\)/);
  assert.match(block, /if \(!f\.online \|\| !f\.same \|\| !wmShareOk\(\)\) return '';/);
  // the server: friends, not blocked, both switches, both here (a fresh seat), and the limits
  const ping = cut(sql, 'create or replace function public.friend_ping(', 'end $$;');
  assert.match(ping, /p_marks jsonb default null/);
  assert.match(ping, /wm := on_ and public\.wm_on\(g\.id\);/);
  assert.match(ping, /if wm and fresh then/);
  assert.match(ping, /public\.friend_pair\(g\.id, s\.game\) and not public\.friend_blocked\(g\.id, s\.game\)\n\s+and public\.wm_on\(s\.game\) and public\.wm_fresh\(s\.game, code\)/);
  assert.match(ping, /'k', s\.k, 'x', s\.x, 'y', s\.y, 'z', s\.z, 'n', s\.n, 'c', s\.c/);
  assert.doesNotMatch(ping, /own_name|name_key|'id', /, 'never a game id or a typed name');
  const inv = cut(sql, 'create or replace function public.spot_invite(', 'end $$;');
  for (const k of ['invite_per_friend_secs', 'invite_per_day']) assert.match(inv, new RegExp(k));
  assert.match(inv, /not public\.wm_on\(g\.id\) or not public\.wm_on\(o\)/);
  assert.match(sql, /coalesce\(\(select p\.share_spots from public\.parent_settings p join public\.trade_games t on t\.parent = p\.user_id where t\.id = g\), 'on'\) <> 'off'/);
  assert.match(sql, /n smallint not null check \(n between 0 and 11\)/); assert.match(sql, /c smallint not null check \(c between 0 and 7\)/);
  assert.match(cut(sql, 'create or replace function public.friend_forget(', 'end $$;'), /delete from public\.shared_waymarks where game = g\.id;/, 'Delete my data');
  for (const t of ['shared_waymarks', 'spot_invites', 'waymark_pack_for', 'waymark_packs']) assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security;`), t);
  assert.match(sql, /revoke all on public\.shared_waymarks, public\.spot_invites, public\.waymark_pack_for, public\.waymark_packs from anon, authenticated;/);
});

test('done when 8 (grown-ups): one row in the Friends group, a safety control (PIN or second step to turn On), in the game and the portal', () => {
  const portal = JSON.parse(read('www/data/portal.json'));
  const r = portal.rows.find(x => x.id === 'share_spots');
  assert.equal(r.group, 'others'); assert.equal(r.key, 'share_spots'); assert.deepEqual(r.safe, ['off', 'on']);
  assert.equal(r.name, 'Share waymarks and travel invites with friends');
  const ids = portal.rows.map(x => x.id); assert.equal(ids.indexOf('share_spots'), ids.indexOf('friends_list') + 1);
  assert.match(game, /share_spots: \['share_spots', \[\['on', 'On'\], \['off', 'Off'\]\]\]/);
  assert.match(game, /'friends', 'friends_show', 'share_spots'\]\);/);
  assert.match(web, /share_spots: S => psSel\('share_spots'/);
  assert.match(sql, /when k in \('together', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'friends', 'share_spots'\) then coalesce\(o, 'on'\) = 'off' and n = 'on'/);
  assert.match(sql, /'subjects', 'mirelo_live', 'share_spots'\] loop/, 'the change history');
});

test('done when 9 and 10: the top-up stays hidden until wm_pack_live is On, the store has a price and buy_live; one hero; refunds take it back', () => {
  assert.match(game, /if \(v\.wm_pack_live !== 1\) BUY_ON\.delete\('waymarks_5'\);/);
  assert.match(block, /if \(WM\.packLive !== 1 \|\| !BUY_ON\.has\('waymarks_5'\)\) return false;/);
  assert.match(block, /return !!wmPackPrice;/, 'and a price from Google Play');
  assert.match(block, /if \(!wmPackOnSale\(\)\) \{ say\(WM_TEXT\.allUp, 3000\); return; \}/, 'not on sale: only "All your waymarks are standing."');
  assert.match(block, /askGrownUp\('wmpack:' \+ \(badgeState\.hero \|\| 'hero'\), txt\('5 extra waymarks'\), 0\)/, 'a request, no price');
  assert.match(game, /if \(id === 'waymarks_5'\) \{[^]*?gateHooks\.rpc\('wm_pack_pick', \{ p_game: tradeGame\.id, p_secret: tradeGame\.secret \}\)/, 'For grown-ups: the hero being played');
  assert.match(web, /wmPackShown = live && !FROM_APP && await payWebOn\(\) && !!\(await funnelPrice\('waymarks_5'/);
  assert.match(web, /\(r\.id !== 'extra_waymarks' \|\| wmPackShown\)/);
  assert.match(sql, /\('waymarks_5', 'consumable', null, '5 extra waymarks'/);
  assert.match(sql, /\('wm_pack_live', 0\)/); assert.match(sql, /\('prod_waymarks_5_on', 0\)/);
  assert.match(sql, /insert into public\.market_settings \(key, value\) values \('prod_waymarks_5_on', case when new\.value = 1 then 1 else 0 end\)/);
  const grant = cut(sql, 'create or replace function public.wm_pack_grant()', 'end $$;');
  assert.match(grant, /update public\.waymark_packs set taken_back_at = new\.taken_back_at where grant_key = new\.grant_key;/, 'a refund takes them back');
  assert.match(cut(sql, 'create or replace function public.wm_packs(', 'end $$;'), /where game = g\.id and taken_back_at is null/, 'only that hero');
  const help = JSON.parse(read('www/data/help.json')).articles;
  for (const id of ['extra-waymarks', 'waymarks-child-buy']) assert.equal(help.find(a => a.id === id).hidden, true, id + ' waits until it is on sale');
});

test('owner settings: every number in the game, the admin page and the database; wm_move_gems and the pack mark the economy chart', () => {
  const keys = ['wm_free', 'wm_guardian', 'wm_family', 'wm_lifetime', 'wm_pack', 'wm_pack_live', 'wm_move_gems', 'wm_rest_days', 'wm_names', 'wm_colours', 'wm_gap', 'invite_secs', 'invite_per_friend_secs', 'invite_per_day'];
  const starts = { wm_free: 3, wm_guardian: 5, wm_family: 10, wm_lifetime: 10, wm_pack: 5, wm_pack_live: 0, wm_move_gems: 10, wm_rest_days: 30, wm_names: 12, wm_colours: 8, wm_gap: 5, invite_secs: 120, invite_per_friend_secs: 120, invite_per_day: 20 };
  for (const k of keys) {
    assert.ok(game.includes(`['${k}', 'map', ${starts[k]},`), 'game ' + k);
    assert.ok(web.includes(`['${k}', 'map', ${starts[k]},`), 'admin ' + k);
    assert.ok(sql.includes(`('${k}', ${starts[k]})`), 'database ' + k);
  }
  assert.match(web, /const CHART_MARK_KEYS = new Set\(\[[^\]]*'wm_move_gems', 'wm_pack'\]\)/);
  assert.match(web, /\['map', 'Map and travel \(owner only\)', \['travel', 'waymark'\]\]/);
});

test('the undo file puts back 0054 and 0064 and removes everything 0069 added', () => {
  for (const f of ['friend_ping(uuid, text, text, text, text, boolean, jsonb)', 'spot_invite(uuid, text, text, text)', 'wm_pack_grant()', 'wm_on(uuid)']) assert.ok(undo.includes(f), f);
  assert.match(undo, /create or replace function public\.friend_ping\(p_game uuid, p_secret text, p_code text, p_doing text, p_quest text, p_show boolean\) returns jsonb/);
  assert.match(undo, /drop table if exists public\.shared_waymarks, public\.spot_invites, public\.waymark_pack_for, public\.waymark_packs;/);
  assert.match(undo, /alter table public\.parent_settings drop column if exists share_spots;/);
  assert.doesNotMatch(undo.slice(undo.indexOf('create or replace function public.signin_less_safe')), /share_spots'\)/);
});

test('policy pages and the guide: the privacy page row, the terms, the guide paragraphs and the parental controls row', () => {
  assert.match(read('www/privacy.html'), /<tr><td>Shared waymarks \(since 0\.6\.289\)<\/td>/);
  assert.match(read('www/privacy.html'), /(Last updated: 10 December 2026|Before, on 10 December 2026:) \(?shared waymarks, version 0\.6\.289/);   // SPEC-119 (0.6.291) added a later date
  assert.match(read('www/terms.html'), /<b>Extra waymarks\.<\/b> A grown-up can buy 5 extra waymarks for one hero/);
  const guide = read('www/how-to-play.html');
  assert.ok(guide.includes('Waymarks are your own spots. Tap <strong>Mark this spot</strong>, pick a name and a colour, and a little banner stands there.'));
  assert.ok(guide.includes('<tr><td>Share waymarks and travel invites with friends</td>'));
  // 0.6.290: docs/play/release-note.txt always carries the newest version's lines, so this one is checked in the game's history
  assert.ok(read('build/prototype-3d-v7.html').includes('Mark your own spots with waymarks and travel back to them! Share them with friends, or invite a friend to come to you.'));
});
