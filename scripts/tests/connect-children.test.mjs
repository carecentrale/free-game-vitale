// Connect your children and a child's spending (0.6.208, SPEC-100 parts F, G and J). Run:  node --test scripts/tests/connect-children.test.mjs
// The browser part needs Chrome:  CHROME_PATH=/usr/bin/google-chrome node --test scripts/tests/connect-children.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const code = read('www/parents.mjs'), page = read('www/admin.html'), game = read('build/prototype-3d-v7.html');
const sql = read('docs/migrations/0050_connect_children.sql');
const web = code.slice(code.indexOf('// ---- Connect your children (0.6.208, SPEC-100 parts F and G) ----'), code.indexOf('// ---- end of connect your children ----'));
const gblock = game.slice(game.indexOf('// ---- Connect children (0.6.208, SPEC-100 F) ----'), game.indexOf('// ---- end of connect children ----'));

test('F: a request connects a game only after Yes behind the grown-up PIN on that device', () => {
  assert.ok(web.length > 2000 && gblock.length > 1500);
  // the game asks only when For grown-ups opens (after the PIN), never during play
  assert.equal((game.match(/connectHooks\.check\(\)/g) || []).length, 2, 'once in openParentArea and once in the test hook');
  const open = game.slice(game.indexOf('function openParentArea()'), game.indexOf("document.getElementById('parentClose').addEventListener"));
  assert.match(open, /connectHooks\.check\(\);/);
  assert.match(game, /async function openParentGated\(\) \{ if \(await grownupCheck\('parent'\)\) parentHooks\.open\(\); \}/);
  assert.equal((game.match(/'connect_waiting'|'connect_answer'/g) || []).length, 2, 'only the connect block talks to the server');
  assert.ok(gblock.includes("rpc('connect_waiting', tg())") && gblock.includes("|| tradeRpc)('connect_answer'"));
  // no timer in the block: nothing moves or asks by itself
  assert.ok(!/setTimeout|setInterval/.test(gblock));
  // the words of the spec, and nothing typed on the child's device
  assert.match(gblock, /title\(\) \{ return txtG\('Connect this game to a grown-up\?'\)/);
  assert.match(gblock, /only\(\) \{ return txtG\('Only say Yes if you made this request\.'\)/);
  assert.match(gblock, /yes\(\) \{ return txtG\('Yes, connect'\); \}, get no\(\) \{ return txtG\('No'\); \}/);
  assert.ok(!/<input|<textarea/.test(gblock));
  assert.match(gblock, /\$\{esc\(r\.who\)\}|esc\(who\)/, 'the grown-up\'s name is escaped');
  // the server: the game's own code and secret; Yes sets the grown-up only for a game with none (SPEC-071 later)
  assert.match(sql, /g := public\.trade_game\(p_game, p_secret\);\n  perform public\.connect_expire\(\);/);
  assert.match(sql, /if p_yes and g\.parent is null then update public\.trade_games set parent = r\.user_id where id = g\.id; end if;/);
  assert.match(sql, /state = 'waiting' and expires_at >= now\(\)/);
});

test('F: wrong names rest; requests expire; only the grown-up sees their own; nothing about a child is kept', () => {
  assert.match(sql, /if wrong >= public\.gate_num\('connect_tries', 5\) then return 'rest'; end if;/);
  assert.match(sql, /now\(\) - \(public\.gate_num\('connect_rest_min', 15\) \|\| ' minutes'\)::interval/);
  assert.match(sql, /now\(\) \+ \(public\.gate_num\('connect_days', 7\) \|\| ' days'\)::interval/);
  assert.match(sql, /revoke all on public\.connect_requests from anon, authenticated;/);
  assert.match(sql, /revoke all on public\.connect_tries from anon, authenticated;/);
  assert.match(sql, /where id = p_id and user_id = auth\.uid\(\) and state = 'waiting' returning 1/);
  assert.match(sql, /if u is null or coalesce\(\(select is_anonymous from auth\.users where id = u\), true\) then return 'signin'; end if;/);
  assert.match(sql, /grant execute on function public\.connect_ask\(text\), public\.connect_mine\(\), public\.connect_cancel\(bigint\) to authenticated;/);
  assert.match(sql, /delete from public\.connect_requests where state <> 'waiting' and answered_at < now\(\) - interval '90 days';/);
  // the columns: the game's user name, the grown-up, their first name and last initial, state, times
  const cols = sql.slice(sql.indexOf('create table if not exists public.connect_requests'), sql.indexOf(');', sql.indexOf('create table if not exists public.connect_requests')));
  assert.deepEqual([...cols.matchAll(/^  ([a-z_]+) /gm)].map(m => m[1]), ['id', 'user_id', 'game', 'tag', 'who', 'state', 'made_at', 'expires_at', 'answered_at']);
  // the website's words; the record holds the answer only, never the name typed
  assert.match(web, /none: "We couldn't find that name\. Check Settings, Me in the game\."/);
  assert.match(web, /detail: `ask \$\{\[/);
  assert.ok(!/detail: `[^`]*tag/.test(web), 'the typed name is never in a record');
  assert.match(read('docs/EVENTS.md'), /\| `connect_child` \|/);
  assert.match(read('www/privacy.html'), /<tr><td>Connecting a child's game \(since 0\.6\.208\)<\/td>/);
});

test('G: step 6 sets the family\'s daily gem limit (SPEC-052 values) and the ask; J: the plan numbers are owner settings', () => {
  assert.match(web, /const SPEND_DAY = \[\[100, '100'\], \[250, '250'\], \[500, '500'\], \[0, 'No limit'\]\];/);
  const allowed = read('docs/migrations/0026_parent_controls.sql').match(/day_limit in \(([^)]+)\)/)[1].split(',').map(Number);
  for (const v of [100, 250, 500, 0]) assert.ok(allowed.includes(v), String(v));
  assert.match(web, /upsert\(\{ user_id: session\.user\.id, day_limit: v, ask_all: ask, changed_from: 'website'/);
  assert.match(page, /<div class="card" id="kidsCard"><b>Your children<\/b><div id="kidsBody"><\/div><\/div>/);
  for (const [k, v] of [['connect_tries', 5], ['connect_rest_min', 15], ['connect_days', 7], ['plan_kids_free', 1], ['plan_kids_paid', 6], ['plan_adults_family', 3]]) {
    assert.ok(code.includes(`['${k}', 'signup', ${v},`), k);
    assert.ok(game.includes(`['${k}', 'signup', ${v},`), k);
    assert.ok(sql.includes(`('${k}', ${v})`), k);
  }
  // children never see the plans, the spending step or a request outside the PIN
  for (const w of ['Connect your children', "Your child's spending", 'Guardian']) assert.ok(!game.includes(w), w);
});

test('in Chrome: step 5 lists the requests and answers a wrong name; step 6 saves the limit and goes to step 7', { skip: !process.env.CHROME_PATH && 'needs CHROME_PATH' }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const data = { rpc: { signup_mine: { user_id: 'u1', step: 5, plan: 'free', first_name: 'Sam' }, hero_tags_for_parent: [], connect_mine: [{ id: 3, tag: 'calm-river-1234', state: 'waiting' }], connect_ask: 'none' } };
    let p = await openPortal(browser, { width: 412, signedIn: true, data });
    await p.waitForFunction(() => /calm-river-1234/.test((document.getElementById('kidList') || {}).textContent || ''));
    const s5 = await p.evaluate(() => ({ bar: document.getElementById('funnelBar').textContent, list: document.getElementById('kidList').textContent, cancel: !!document.querySelector('[data-kid="cancel:3"]'), sw: document.documentElement.scrollWidth }));
    assert.match(s5.bar, /Step 2 of 4: Connect your children/);
    assert.match(s5.list, /Waiting for your Yes on that device/); assert.ok(s5.cancel); assert.ok(s5.sw <= 412);
    await p.fill('#kidTag', 'nobody-here-0000'); await p.click('[data-kid="ask"]');
    await p.waitForFunction(() => /couldn't find that name/.test(document.getElementById('kidMsg').textContent));
    await p.close();
    data.rpc.signup_mine = { user_id: 'u1', step: 6, plan: 'free', first_name: 'Sam' };
    p = await openPortal(browser, { width: 412, signedIn: true, data });
    await p.waitForSelector('input[name="fDay"]');
    const s6 = await p.evaluate(() => ({ bar: document.getElementById('funnelBar').textContent, picked: document.querySelector('input[name="fDay"]:checked').value, text: document.getElementById('funnelBody').textContent }));
    assert.match(s6.bar, /Step 3 of 4: Your child's spending/); assert.equal(s6.picked, '250');
    assert.match(s6.text, /calm-river-1234: you can set this once it is connected/);
  } finally { await browser.close(); }
});
