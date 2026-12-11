// Parent sign-up steps (0.6.203, SPEC-100 parts A to D and I). Run:  node --test scripts/tests/signup-steps.test.mjs
// The browser part needs Chrome:  CHROME_PATH=/usr/bin/google-chrome node --test scripts/tests/signup-steps.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const code = read('www/parents.mjs'), page = read('www/admin.html'), sql = read('docs/migrations/0048_parent_signup.sql');
const game = read('build/prototype-3d-v7.html'), list = JSON.parse(read('www/data/portal.json'));
const block = code.slice(code.indexOf('// ---- Parent sign-up steps (0.6.203, SPEC-100 parts A to D and I) ----'), code.indexOf('// ---- end of parent sign-up steps ----'));

test('A: seven steps; 2 and 4 only while offers are on; 5 and 6 are parts F and G (0.6.208); the step is kept on the server', () => {
  assert.ok(block.length > 3000);
  // 0.6.215 (Nick, 9 Dec 2026: "Fully optional"): no second step in the sign-up; a profile left at step 3 goes to 7
  assert.match(block, /const funnelSteps = plan => \[1, \.\.\.\(funnelOffers\(\) \? \[2\] : \[\]\), \.\.\.\(funnelOffers\(\) && plan && plan !== 'free' \? \[4\] : \[\]\), 5, 6, 9, 7\];/);   // 9: What to teach (SPEC-121)
  assert.match(block, /funnelRec\('done', 6\); await funnelGo\(9\);/);   // SPEC-121: then What to teach
  assert.match(block, /funnelRec\('done', 9\); await funnelGo\(7\);/);
  assert.match(block, /if \(step === 9\) \{ await teachStep\(plan\); return true; \}/);
  assert.match(block, /if \(step === 3\) \{ step = 7; await funnelGo\(7\); \}/);
  assert.match(block, /funnelRec\('done', 2, v\); await funnelGo\(4, v\);/);
  assert.match(block, /const funnelOffers = \(\) => PORTAL_CFG\.buyLive === 1;/);
  assert.match(block, /if \(step === 5\) \{ await kidsStep\(plan\); return true; \}/);
  assert.match(block, /if \(step === 6\) \{ await spendStep\(plan\); return true; \}/);
  assert.match(code, /const prof = await funnelProfile\(session\);\n  if \(prof && prof\.step < 8 && await funnelHold\(session, prof\)\) return;\n  if \(!\(await step2Gate\(session\)\)\) return;/);
  // records: counts only, nothing typed
  assert.match(block, /insert\(\{ kind: 'signup_step', version: 'web', detail: `\$\{what\} \$\{step\} \$\{plan \|\| funnelPlan\} \$\{funnelWay\} \$\{portalDevice\(\)\}` \}\)/);
  assert.match(read('docs/EVENTS.md'), /\| `signup_step` \|/);
});

test('B: step 1 has one optional news box (not ticked), the agree line under the button and no other box', () => {
  const s1 = block.slice(block.indexOf('async function funnelOpen'), block.indexOf('function funnelPending'));
  assert.equal((s1.match(/type="checkbox"/g) || []).length, 1);
  assert.match(s1, /<input type="checkbox" id="fNews"> Send me news about the game/);
  assert.match(block, /By continuing, you confirm you are the parent or guardian \(18 or older\) and agree to the <a href="\/terms\.html">terms of use<\/a> and <a href="\/privacy\.html">privacy policy<\/a>\./);
  assert.match(s1, /Free\. No card needed\. The game plays fully without an account\./);
  // the mobile number: kept only (Nick, 8 Dec 2026): no texts, no code check, nothing sends it anywhere else
  assert.match(s1, /We send no texts now, and the number is used for nothing else\./);
  assert.ok(!/twilio|\bsms\b|text_code|mobile_check/i.test(code + sql));
  assert.ok(!/funnelRec\([^)]*mobile/.test(block));
  // the agreement record: the pages' own "Last updated" dates
  const date = f => (read(f).match(/Last updated: (\d+ [A-Z][a-z]+ \d{4})/) || [])[1];
  assert.match(block, new RegExp(`const AGREED = \\{ terms: '${date('www/terms.html')}', privacy: '${date('www/privacy.html')}' \\};`));
  // only new accounts get the steps; the details come off the sign-in service's record once kept
  assert.match(sql, /if made is null or made < now\(\) - interval '2 hours' then return null; end if;/);
  assert.match(block, /sb\.auth\.updateUser\(\{ data: \{ signup: null \} \}\)/);
  assert.match(sql, /user_id uuid primary key references auth\.users\(id\) on delete cascade/);
  assert.match(sql, /revoke all on public\.parent_profiles from anon, authenticated;/);
});

test('C: four plans in order, Family recommended, prices only from the server (Google Play per country), never guessed', () => {
  assert.deepEqual(list.plans.list.map(p => p.name), ['Free', 'Guardian', 'Family', 'Lifetime']);
  assert.deepEqual(list.plans.list.filter(p => p.recommended).map(p => p.id), ['family']);
  assert.equal(list.plans.list.find(p => p.id === 'guardian').product, 'supporter_monthly');
  assert.ok(!JSON.stringify(list.plans).match(/\$\s?\d|\d+\.\d\d/), 'no prices in the list');
  assert.match(block, /from\('product_prices'\)\.select\('product_id,country,currency,cents'\)/);
  assert.match(block, /esc\(P\.noPrice\)/);
  assert.match(sql, /create policy "prices are public" on public\.product_prices for select to anon, authenticated using \(true\);/);
  assert.match(read('docs/functions/purchase-engine/index.ts'), /await regionPrices\(p\.product_id, \(plan\.regionalConfigs \|\| \[\]\)\.map/);
  // no Skip: Free and Continue does the same
  assert.ok(!/>Skip</.test(block));
});

test('I: Support shows the plan and how it is paid; the app puts the picked plan first as Finish now; children see nothing', () => {
  // SPEC-127: the plan card moved to Membership; Support keeps one line that links there
  const sp = code.slice(code.indexOf('function renderSupportPart'), code.indexOf('// Account, Your details (SPEC-100)'));
  assert.match(sp, /Manage it in Membership/);
  assert.match(sp, /playHow: 'This plan is paid through Google Play, so it is changed in the Android app or in Google Play\./);
  assert.match(sp, /Finish in the Android app: Settings, For grown-ups, Membership, Finish now\./);
  assert.match(game, /\$\{o\.product_id === picked \? txtG\('Finish now'\) : txtG\('Buy'\)\}/);
  // the game never names a plan to a child: the words come only inside For grown-ups' Support the game
  for (const w of ['Guardian', 'Family plan', 'Lifetime plan', 'Recommended']) assert.ok(!game.includes(w), w);
  assert.match(page, /<div class="card hide" id="detailsCard"><\/div>/);
  assert.match(sql, /create or replace function public\.profile_set\(p_first text, p_mobile text, p_news boolean\)/);
  assert.match(read('www/privacy.html'), /<tr><td>Parent account details \(since 0\.6\.203\)<\/td>/);
});

test('in Chrome: step 1 from Make a free parent account; the plan step with Play prices; resume at step 7', { skip: !process.env.CHROME_PATH && 'needs CHROME_PATH' }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    let p = await openPortal(browser, { width: 412, signedIn: false });
    await p.waitForSelector('#makeAccount'); await p.waitForTimeout(500);
    await p.click('#makeAccount');
    await p.waitForFunction(() => !document.getElementById('funnel').classList.contains('hide'));
    const s1 = await p.evaluate(() => ({ bar: document.getElementById('funnelBar').textContent, boxes: document.querySelectorAll('#funnel input[type=checkbox]').length, ticked: document.getElementById('fNews').checked, sw: document.documentElement.scrollWidth }));
    assert.match(s1.bar, /Step 1 of 5: Make your free parent account/);
    assert.equal(s1.boxes, 1); assert.equal(s1.ticked, false); assert.ok(s1.sw <= 412);
    await p.close();
    // offers on, signed in at step 2: four plans, Canada's prices from the server, Family has none yet
    const data = { tables: { market_settings: [{ key: 'buy_live', value: 1 }], product_prices: [{ product_id: 'supporter_monthly', country: 'CA', currency: 'CAD', cents: 499 }, { product_id: 'supporter_lifetime', country: 'CA', currency: 'CAD', cents: 9999 }] },
      rpc: { signup_mine: { user_id: 'u1', step: 2, plan: 'guardian', country: 'CA', first_name: 'Sam' } } };
    p = await openPortal(browser, { width: 1366, signedIn: true, data });
    await p.waitForSelector('.fplan');
    const s2 = await p.evaluate(() => ({ cards: [...document.querySelectorAll('#funnel .fplan b')].map(b => b.textContent), prices: [...document.querySelectorAll('#funnel .fprice')].map(x => x.textContent), rec: document.querySelector('#funnel .fplan.rec b').textContent, picked: document.querySelector('input[name=fPlan]:checked').value, bar: document.getElementById('funnelBar').textContent }));
    assert.deepEqual(s2.cards, ['Free', 'Guardian', 'Family', 'Lifetime']);
    assert.match(s2.prices[1], /4\.99/); assert.match(s2.prices[3], /99\.99/);
    assert.equal(s2.prices[2], 'See the price after you make your free parent account.');
    assert.equal(s2.rec, 'Family'); assert.equal(s2.picked, 'guardian');
    assert.match(s2.bar, /Step 2 of 7: Choose your plan/);
    await p.close();
    // coming back at step 7
    p = await openPortal(browser, { width: 412, signedIn: true, data: { rpc: { signup_mine: { user_id: 'u1', step: 7, plan: 'free', first_name: 'Sam' } } } });
    await p.waitForFunction(() => /You're all set, Sam/.test(document.getElementById('funnelBody').textContent));
    await p.close();
    // an account from before (no row): straight to the portal
    p = await openPortal(browser, { width: 412, signedIn: true });
    await p.waitForFunction(() => !document.getElementById('dash').classList.contains('hide'));
    assert.ok(await p.evaluate(() => document.getElementById('funnel').classList.contains('hide')));
    await p.close();
  } finally { await browser.close(); }
});

test('in Chrome: the pay step by card (part E): price, the grown-up\'s limit, and Pay stays off until the limit covers it', { skip: !process.env.CHROME_PATH && 'needs CHROME_PATH' }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const data = { tables: { market_settings: [{ key: 'buy_live', value: 1 }, { key: 'web_pay', value: 1 }, { key: 'pay_budget_default', value: 20 }],
      product_prices: [{ product_id: 'supporter_lifetime', country: 'CA', currency: 'CAD', cents: 9999 }] },
      rpc: { signup_mine: { user_id: 'u1', step: 4, plan: 'lifetime', country: 'CA', first_name: 'Sam' }, money_status: { budget: 2000, spent: 0, topup: 0, left: 2000, currency: 'CAD', max: 20000 } } };
    const p = await openPortal(browser, { width: 412, signedIn: true, data });
    await p.waitForSelector('#payBox [data-pay="go"]');
    const s = await p.evaluate(() => ({ text: document.getElementById('payBox').textContent, over: document.getElementById('payOver').textContent,
      off: document.querySelector('#payBox [data-pay="go"]').disabled, top: document.getElementById('payTopup').value, sw: document.documentElement.scrollWidth }));
    assert.match(s.text, /Lifetime/); assert.match(s.text, /99\.99/); assert.match(s.text, /Card numbers never reach us/);
    assert.match(s.over, /more than your limit of .*20/); assert.match(s.over, /top-up of .*80/);
    assert.equal(s.off, true); assert.equal(s.top, '0', 'a top-up is never picked for the grown-up'); assert.ok(s.sw <= 412);
    await p.selectOption('#payTopup', '8000');
    const after = await p.evaluate(() => ({ over: document.getElementById('payOver').textContent, off: document.querySelector('#payBox [data-pay="go"]').disabled, left: document.getElementById('payLeft').textContent }));
    assert.equal(after.over, ''); assert.equal(after.off, false); assert.match(after.left, /After this: .*0\.01 left this month/);
    // Bug of 11 Dec 2026: the reason named the grown-up's email, and with a $20 top-up picked it asked for a $60 top-up (not enough)
    await p.selectOption('#payTopup', '2000');
    const bug = await p.evaluate(() => ({ h: document.querySelector('#payBox h2').textContent, over: document.getElementById('payOver').textContent, shown: !document.getElementById('payOver').classList.contains('hide'),
      fix: document.querySelector('#payOver [data-pay="fixtop"]').dataset.cents, nextToGo: document.getElementById('payOver').nextElementSibling.contains(document.querySelector('#payBox [data-pay="go"]')) }));
    assert.equal(bug.h, 'Pay for Lifetime'); assert.ok(bug.shown); assert.ok(bug.nextToGo, 'the reason sits right above Continue to payment');
    assert.match(bug.over, /Continue to payment is off: Lifetime is .*99\.99, more than your limit of .*40/); assert.doesNotMatch(bug.over, /@/);
    assert.equal(bug.fix, '8000', 'the top-up offered covers the price (it replaces the one picked, it does not add to it)');
    await p.click('#payOver [data-pay="fixtop"]');
    const fixed = await p.evaluate(() => ({ top: document.getElementById('payTopup').value, off: document.querySelector('#payBox [data-pay="go"]').disabled, hidden: document.getElementById('payOver').classList.contains('hide') }));
    assert.deepEqual(fixed, { top: '8000', off: false, hidden: true });
    await p.close();
  } finally { await browser.close(); }
});

test('the pay step names the plan, not the grown-up, and offers the top-up that covers the price (bug of 11 Dec 2026)', () => {
  const pc = code.slice(code.indexOf('function payCheck('), code.indexOf("document.addEventListener('change'", code.indexOf('function payCheck(')));
  assert.match(code, /box\.dataset\.name = p\.name;/); assert.match(pc, /name = box\.dataset\.name \|\| 'This plan'/);
  assert.doesNotMatch(pc, /querySelector\('b'\)/, 'the first bold text is the Buying for email');
  assert.match(code, /const payTopNeed = \(price, budget, spent\) => Math\.ceil\(Math\.max\(0, price - budget \+ spent\) \/ 100\) \* 100;/);
  assert.match(code, /<h2>Pay for \$\{esc\(p\.name\)\}<\/h2>/);
  assert.match(code, /<div id="payOver" class="payover hide" role="status"><\/div>\n    <div class="fbtns">/, 'the reason is right above the buttons');
  const fix = code.slice(code.indexOf("if (a === 'fixtop'"), code.indexOf('\n', code.indexOf("if (a === 'fixtop'")));
  assert.doesNotMatch(fix, /rpc|fetch|from\(/, 'the one tap only picks a top-up in the list: nothing is sent or raised');
});
