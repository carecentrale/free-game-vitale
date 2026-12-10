// The rest of SPEC-100 (0.6.268): step 7's fuller summary, "Get the Android app", and the sign-up chart in Owner admin,
// Insights (migration 0062). Run:  node --test scripts/tests/signup-leftovers.test.mjs
// The browser part needs Chrome:  CHROME_PATH=/usr/bin/google-chrome node --test scripts/tests/signup-leftovers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { PLAY_PUBLIC } from '../site-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const code = read('www/parents.mjs'), owner = read('www/owner-admin.html');
const sql = read('docs/migrations/0065_signup_funnel_step9.sql'), plainSql = sql.replace(/--.*$/gm, '');
const cut = (a, b) => { const i = code.indexOf(a); assert.ok(i > 0, a); return code.slice(i, code.indexOf(b, i)); };
const done = cut('// Step 7\'s summary (0.6.268', '// ---- end of parent sign-up steps ----');
const chart = cut('// ---- The sign-up chart (0.6.268, SPEC-100 part A) ----', '// ---- end of the sign-up chart ----');

test('step 7: plan and renewal, the grown-up\'s limit, children and their gems a day, receipt; reads only', () => {
  assert.match(done, /sb\.rpc\('supporter_mine'\)/);
  assert.match(done, /moneyLoad\(\)/);
  assert.match(done, /select\('day_limit,ask_all'\)/);
  assert.match(done, /kidsLoad\(\)/);
  assert.match(done, /Promise\.all\(/, 'the four reads go together');
  assert.ok(!/upsert|\.insert\(|\.update\(|\.delete\(/.test(done.slice(0, done.indexOf("document.addEventListener('click'"))), 'the summary writes nothing');
  for (const w of ['renews', 'Your limit for real money', 'Your children', 'gems a day', 'In Activity, Purchases', 'Skip and go to the portal', 'Get the Android app', 'Start the tour']) assert.ok(done.includes(w), w);
  assert.match(done, /P\.proceeds/, 'the proceeds line');
});

test('Get the Android app: Google Play\'s page only once the game is public there (same switch as the home page badge)', () => {
  assert.match(code, new RegExp(`const APP_PUBLIC = ${PLAY_PUBLIC};`));
  assert.match(code, /const APP_PLAY_URL = 'https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.drenerics\.adventurers';/);
  assert.match(done, /if \(a === 'app'\) \{ funnelRec\('app', 7\); if \(APP_PUBLIC\) \{ open\(APP_PLAY_URL, '_blank', 'noopener'\); return; \}/);
  assert.match(read('docs/EVENTS.md'), /\| `signup_step` \|[^\n]*`app`/, 'the new word of the record is listed');
  // children never see it: nothing in the game
  assert.ok(!read('build/prototype-3d-v7.html').includes('APP_PLAY_URL'));
});

test('migration 0062: owner only, reads only, counts per week and fixed step names, nothing that follows a grown-up', () => {
  assert.match(plainSql, /if coalesce\(auth\.jwt\(\) ->> 'email', ''\) <> 'yammay@gmail\.com' then\s+raise exception 'owner only'/);
  assert.match(plainSql, /revoke all on function public\.signup_funnel\(integer\) from public, anon;/);
  assert.match(plainSql, /\bstable\b/);
  assert.doesNotMatch(plainSql, /\b(insert|update|delete|truncate|drop|alter|create table)\b/i);
  assert.doesNotMatch(plainSql, /player_id|world_id/);
  assert.match(plainSql, /least\(greatest\(coalesce\(p_weeks, 8\), 1\), 26\)/);
  assert.match(plainSql, /'week', s\.week, 'stage', s\.stage, 'n', s\.n/, 'only week, step and count come back');
  assert.match(plainSql, /version = 'web'/, 'website records only (the game sends parent_portal too)');
  assert.match(read('docs/migrations/README.md'), /0065_signup_funnel_step9\.sql/);
  assert.match(plainSql, /'\^shown \[1-79\] '/); assert.match(plainSql, /'\^\(done\|later\) \[1-79\] '/);
});

test('the chart: owner card only, counts from the database, every step of the code is one the database names', () => {
  assert.match(owner, /<div id="insFunnel"><\/div>/);
  assert.ok(!read('www/admin.html').includes('insFunnel'), 'not in the page every visitor gets');
  assert.match(chart, /sb\.rpc\('signup_funnel', \{ p_weeks:/);
  assert.doesNotMatch(chart, /sb\.from\(|player_id|world_id/);
  assert.doesNotMatch(chart.replace(/\/\/.*$/gm, ''), /https?:|import\(|<script|<canvas/i);
  const def = chart.slice(chart.indexOf('const FUN_STAGES'), chart.indexOf('let funData'));
  const stages = [...def.matchAll(/\['([a-z_0-9]+)', '[^']+'\]/g)].map(m => m[1]);
  assert.deepEqual(stages, ['seen', 'signin', 'shown_1', 'done_1', 'done_2', 'done_4', 'done_5', 'done_6', 'done_9', 'done_7', 'tour_done']);
  for (const s of stages) { const [w, n] = s.split('_'); assert.ok(s === 'tour_done' ? /'tour_done'/.test(plainSql) : n ? plainSql.includes(`'${w}_'`) : plainSql.includes(`'${s}'`), s); }
  assert.match(chart, /Download CSV/);
});

test('in Chrome: step 7 shows the summary; Get the Android app says how to play until the game is public; the owner\'s chart draws', { skip: !process.env.CHROME_PATH && 'needs CHROME_PATH' }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const until = new Date(Date.now() + 20 * 86400e3).toISOString();
    let p = await openPortal(browser, { width: 360, signedIn: true, data: {
      tables: { parent_settings: { day_limit: 250, ask_all: true } },
      rpc: { signup_mine: { user_id: 'u1', step: 7, plan: 'family', first_name: 'Sam' }, supporter_mine: { kind: 'monthly', product: 'family_monthly', source: 'stripe', until, state: 'active' },
        money_status: { budget: 2000, currency: 'CAD', spent: 899, left: 1101, max: 1000000, fewer: false },
        connect_mine: [{ id: 2, tag: 'quietfern-210', state: 'waiting' }] } } });
    await p.waitForFunction(() => /You're all set, Sam/.test(document.getElementById('funnelBody').textContent));
    const s = await p.evaluate(() => ({ t: document.getElementById('funnelBody').innerText, sw: document.documentElement.scrollWidth, btns: [...document.querySelectorAll('#funnelBody .fbtns > *')].map(b => b.textContent) }));
    assert.match(s.t, /Family, renews on/);
    assert.match(s.t, /\$20\.00 a month/);
    assert.match(s.t, /bravemossa-482: 250 gems a day, asks you before spending/);
    assert.match(s.t, /quietfern-210: Waiting for your Yes on that device/);
    assert.match(s.t, /In Activity, Purchases/);
    assert.match(s.t, /All proceeds go to running and growing the game\./);
    assert.deepEqual(s.btns, ['Skip and go to the portal', 'Get the Android app', 'Start the tour']);
    assert.ok(s.sw <= 360, 'fits a 360 px phone: ' + s.sw);
    await p.click('[data-fn="app"]');
    assert.ok(await p.evaluate(() => !document.getElementById('fAppMsg').classList.contains('hide') && /any browser at dreneric\.com\/play/.test(document.getElementById('fAppMsg').textContent)));
    await p.close();
    // free family, nobody connected, no limit
    p = await openPortal(browser, { width: 1366, signedIn: true, data: { rpc: { signup_mine: { user_id: 'u1', step: 7, plan: 'free', first_name: 'Sam' }, hero_tags_for_parent: [], money_status: { budget: null, currency: 'CAD', spent: 0, left: 0, max: 1000000 } } } });
    await p.waitForFunction(() => /You're all set/.test(document.getElementById('funnelBody').textContent));
    const f = await p.evaluate(() => document.getElementById('funnelBody').innerText);
    assert.match(f, /Free\. Every safety control is free/); assert.match(f, /No limit set yet/); assert.match(f, /No children connected yet/);
    assert.doesNotMatch(f, /Receipt/);
    await p.close();
    // the owner's chart
    p = await openPortal(browser, { width: 1366, signedIn: true, data: { rpc: { trade_is_owner: true } } });
    await p.waitForFunction(() => window.funnelTest && document.getElementById('insFunnel'));
    const w0 = '2026-11-23', w1 = '2026-11-30';
    await p.evaluate(([w0, w1]) => window.funnelTest.render({ weeks: 2, since: w0, rows: [
      { week: w0, stage: 'seen', n: 100 }, { week: w0, stage: 'signin', n: 20 }, { week: w0, stage: 'shown_1', n: 20 }, { week: w0, stage: 'done_1', n: 10 },
      { week: w0, stage: 'done_5', n: 8 }, { week: w0, stage: 'done_6', n: 8 }, { week: w0, stage: 'done_7', n: 6 }, { week: w0, stage: 'tour_done', n: 3 },
      { week: w1, stage: 'seen', n: 50 }, { week: w1, stage: 'signin', n: 5 }] }), [w0, w1]);
    const c = await p.evaluate(() => ({ t: document.getElementById('insFunnel').innerText, svg: !!document.querySelector('#insFunnel svg'), csv: window.funnelTest.csv() }));
    assert.ok(c.svg);
    assert.match(c.t, /Account made\s*10\s*50%\s*6\.7%/);
    assert.doesNotMatch(c.t, /Plan chosen|Paid/, 'steps 2 and 4 only when they happened');
    assert.match(c.csv.weeks, /^Week of,Parents page seen,/); assert.match(c.csv.weeks, /2026-11-30,50,5,0/);
    await p.close();
  } finally { await browser.close(); }
});
