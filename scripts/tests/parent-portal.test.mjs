// One parent portal in five parts, on the website and in the game (0.6.148, SPEC-067).
// Run:  node --test scripts/tests/parent-portal.test.mjs   (the game's tiles are played in browser.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('www'), list = JSON.parse(read('www/data/portal.json'));
const web = admin.slice(admin.indexOf('// ---- The parent portal in five parts (0.6.148, SPEC-067) ----'), admin.indexOf('// ---- end of the parent portal ----'));
const inGame = game.slice(game.indexOf('// ---- The parent portal in the game (0.6.148, SPEC-067) ----'), game.indexOf('// ---- end of the parent portal in the game ----'));
const store = game.slice(game.indexOf('// ---- One store of settings (0.6.148, SPEC-067) ----'), game.indexOf('// ---- end of one store of settings ----'));

test('one list: five parts with the spec\'s names, four groups in Limits and safety (Dungeons since 0.6.163, SPEC-090), every row in a part', () => {
  assert.deepEqual(list.parts.map(p => p.name), ['Home', 'Activity', 'Limits and safety', 'Learning', 'Account', 'Membership', 'Support']);   // Support: SPEC-098 / SPEC-100, website only; Membership: SPEC-127
  assert.deepEqual(list.parts.filter(p => !p.where || p.where.includes('game')).map(p => p.name), ['Home', 'Activity', 'Limits and safety', 'Learning', 'Account', 'Membership'], 'the game keeps five, plus Membership while plans are offered (SPEC-127)');
  assert.deepEqual(list.groups.limits.map(g => g.name), ['Play time', 'Playing with others', 'Gems and spending', 'What the game shows', 'Tutoring with Mirelo (AI)', 'Dungeons']);   // SPEC-137/138: Tutoring with Mirelo (AI)
  assert.deepEqual(list.home, ['together', 'trading', 'day_limit', 'power_ups'], 'the four most used controls on Home');
  const ids = new Set();
  for (const r of list.rows) {
    assert.ok(list.parts.some(p => p.id === r.part), r.id); assert.ok(!ids.has(r.id), 'one row each: ' + r.id); ids.add(r.id);
    assert.ok(r.name && r.line, r.id + ' has a name and one line');
    if (r.part === 'limits') assert.ok(list.groups.limits.some(g => g.id === r.group), r.id + ' has a group');
  }
  for (const id of ['together', 'trading', 'big_trade', 'typed_names', 'day_limit', 'month_limit', 'ask_all', 'power_ups', 'dragons', 'calm', 'neutral_avatars']) assert.ok(ids.has(id), id);
  // both places read the same file
  assert.match(admin, /fetch\('\/data\/portal\.json'/); assert.match(game, /fetch\('\/data\/portal\.json'\)/);
});

test('done when 1 and 2: the website shows five tabs (Owner admin only for the owner); every control at 0.6.127 is two taps from the first screen', () => {
  for (const id of ['partHome', 'partActivity', 'partLimits', 'partLearning', 'partAccount', 'partOwner']) assert.match(admin, new RegExp(`<section id="${id}" data-part="`));
  assert.match(web, /concat\(portalIsOwner \? \[\{ id: 'owner', name: 'Owner admin', short: 'Owner' \}\] : \[\]\)/);
  assert.match(web, /if \(id === 'owner' && !portalIsOwner\) id = 'home';/);
  // the parent's cards of 0.6.127, each in its part (a tab, then the card)
  const part = id => { const i = admin.indexOf(id); const s = admin.lastIndexOf('<section id="part', i); return admin.slice(s, s + 30).match(/part(\w+)/)[1]; };
  assert.equal(part('id="activityCard"'), 'Activity'); assert.equal(part('id="familyTradesCard"'), 'Activity');
  assert.equal(part('<b>Quiz friends report (your cloud save)</b>'), 'Learning');
  assert.equal(part('<b>Cloud save (this account)</b>'), 'Account'); assert.equal(part('id="shareGame"'), 'Account');
  assert.equal(part('id="historyCard"'), 'Account');
  for (const owner of ['id="insightsCard"', 'id="reportsCard"', 'id="marketCard"', 'id="factsCard"', 'id="pinResetCard"', 'id="parentEmailCard"', '<b>Recent errors</b>', '<b>Teacher interest</b>'])
    assert.equal(part(owner), 'Owner', owner + ' is in Owner admin');
  // every limits row has a control on the website, unless the list says it is for the game only
  const ctl = new Function('psSel', 'PORTAL_DEFAULTS', web.slice(web.indexOf('const onOff'), web.indexOf('function portalRows')) + '\nreturn WEB_CTL;')((k, l, c) => `<select data-ps="${k}">${c}</select>`, { together: 'on', dragons: 'on', calm: false, power_ups: true });
  for (const r of list.rows.filter(r => r.part === 'limits' && (!r.where || r.where.includes('web')))) {
    assert.ok(ctl[r.id], 'website control for ' + r.id);
    if (!r.key) continue;   // SPEC-113: a list (Your child's world now), not a setting
    if (r.key && r.key.startsWith('money_')) continue;   // 0.6.156 (SPEC-079): the budget's own controls (scripts/tests/grownup-money.test.mjs)
    assert.match(ctl[r.id]({}), new RegExp(`data-ps="${r.key}"`), r.id + ' writes ' + r.key);
  }
  // the old address goes to /parents, and the owner from it to Owner admin
  assert.match(admin, /const fromOld = \/\\\/admin\\\.html\$\/\.test\(location\.pathname\);/);
  assert.match(admin, /showPart\(fromOld && portalIsOwner \? 'owner' : \(location\.hash \|\| '#home'\)\.slice\(1\)\);/);
  assert.match(web, /history\.replaceState\(null, '', '\/parents#' \+ \(id === 'owner' \? 'owner\/' \+ osec : id\)\)/);   // SPEC-154: #owner/<section>
  assert.deepEqual(JSON.parse(read('vercel.json')).rewrites, [{ source: '/parents', destination: '/admin.html' }]);
});

test('done when 3: in the game, For grown-ups shows five tiles with Back, one screen each, the sign-in card, and closes by itself', () => {
  assert.match(inGame, /pParts\(\)\.map\(p =>/);
  assert.match(inGame, /Controls work on this device\. Sign in with Google to change them from your own phone too\./);
  for (const id of ['home', 'activity', 'limits', 'learning', 'account']) assert.match(game, new RegExp(`'<div data-pscr="${id}" style="display:none">'`));
  assert.match(inGame, /Date\.now\(\) - pTouch > PORTAL_NUM\.idle \* 60e3/);
  assert.match(game, /\['portal_idle', 'portal', 2, 1, 10\], \['portal_lines', 'portal', 4, 2, 20\], \['portal_days', 'portal', 90, 30, 365\]/);
  assert.match(admin, /\['portal_idle', 'portal', 2, 1, 10, false,/);
  assert.match(inGame, /Connect to the internet to see this\./);
});

test('done when 4: one store of settings: the game writes its own controls for a signed-in grown-up, and the newer value wins', () => {
  assert.match(store, /changed_from: 'game', changed_device: portalDeviceKind\(\)/);
  for (const k of ['calm', 'power_ups', 'dragons', 'together']) assert.match(game, new RegExp(`portalPush\\(\\{ ${k}: `), k + ' is pushed when changed in the game');
  assert.match(store, /newer = k => cfg\[k\] !== null && cfg\[k\] !== undefined && rowAt > \(loc\[k\] \|\| 0\)/);
  assert.match(game, /select\('together,dragons,calm,power_ups,learn,email_reports,email_requests,updated_at'\)/);
  assert.match(web, /changed_from: 'website', changed_device: portalDevice\(\)/);
  const sql = read('docs/migrations/0037_parent_portal.sql');
  assert.match(sql, /create trigger parent_changes_trigger after insert or update on public\.parent_settings/);
  assert.match(sql, /create policy "own changes read" on public\.parent_changes for select to authenticated using \(auth\.uid\(\) = user_id\);/);
  assert.match(sql, /references auth\.users\(id\) on delete cascade/, 'goes with Delete my data');
  assert.match(read('docs/migrations/README.md'), /0037_parent_portal\.sql/);
});

test('done when 6: Undo puts the earlier value back; undoing a change that made things safer asks again first', () => {
  const lessSafe = new Function(store.slice(store.indexOf('function portalLessSafe'), store.indexOf('// A grown-up\'s change in the game')) + '\nreturn portalLessSafe;')();
  const row = id => list.rows.find(r => r.id === id);
  assert.equal(lessSafe(row('together'), 'off', 'on'), true); assert.equal(lessSafe(row('together'), 'on', 'off'), false);
  assert.equal(lessSafe(row('day_limit'), 100, 0), true, 'no limit is the least safe'); assert.equal(lessSafe(row('day_limit'), 0, 100), false);
  assert.equal(lessSafe(row('day_limit'), 100, 250), true);
  assert.equal(lessSafe(row('dragons'), 'high', 'on'), true); assert.equal(lessSafe(row('calm'), true, false), false, 'not a safety control');
  assert.match(inGame, /if \(portalLessSafe\(row, parse\(r\.new_value\), back\) && !\(await grownupCheck\('undo'\)\)\) return;/, 'the game asks for the PIN');
  assert.match(web, /if \(!\(await portalSafe\(row, histParse\(r\.key, r\.new_value\), back\)\)\) return;/, 'the website asks again (SPEC-068)');
});

test('done when 5 and the records: owner cards are refused by the database; parent_portal holds what, part, where and device only', () => {
  assert.match(read('docs/migrations/0037_parent_portal.sql'), /revoke execute on function public\.pin_unlock_make\(text\) from anon;/);
  for (const m of [...inGame.matchAll(/const d = `([^`]*)`/g), ...store.matchAll(/const d = `([^`]*)`/g)]) assert.match(m[1], /^\$\{what\} \$\{part\} game \$\{pDevice\(\)\}$|^nosave \$\{part\} game \$\{portalDeviceKind\(\)\}$/, m[1]);
  assert.match(web, /detail: `\$\{what\} \$\{part\} web \$\{portalDevice\(\)\}`/);
  assert.match(read('docs/EVENTS.md'), /\| `parent_portal` \|/);
  assert.match(read('docs/EVENTS.md'), /\| `parent_changes` \|/);
});

test('done when 7: the guide and the release notes', () => {
  const guide = read('www/how-to-play.html');
  assert.ok(guide.includes('The parent portal has five parts. Home: answer your child\'s requests and see today.'));
  assert.ok(guide.includes('Open it in the game from Settings, For grown-ups, or on any device at dreneric.com/parents.'));
  assert.match(game, /'Grown-ups: the parent portal is now five short parts instead of one long page, the same in the game and at dreneric\.com\/parents\.'/);
});
