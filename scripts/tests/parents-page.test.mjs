// The parents page (SPEC-084): dreneric.com/parents for a visitor who is not signed in. Its "done when" lines that can be
// checked without the live site. Run:  node --test scripts/tests/parents-page.test.mjs
// The browser part (a phone 412 wide, nothing cut off, the sign-in card before the portal blocks) needs Chrome:
//   CHROME_PATH=/usr/bin/google-chrome node --test scripts/tests/parents-page.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const page = read('www/admin.html'), code = read('www/parents.mjs'), owner = read('www/owner-admin.html');
const list = JSON.parse(read('www/data/portal.json')), help = JSON.parse(read('www/data/help.json'));
const claims = read('docs/PARENTS_PAGE.md');
const landing = page.slice(page.indexOf('<div id="landing">'), page.indexOf('<!-- ---- end of the parents page ---- -->'));
const G = await import(pathToFileURL(path.join(root, 'www/glance.mjs')).href);
const S = await import(pathToFileURL(path.join(root, 'scripts/site-pages.mjs')).href);
const unesc = s => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = h => unesc(h.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

test('done when 1: the parts come in the spec\'s order, readable without the page\'s code', () => {
  const order = [...landing.matchAll(/data-lpart="(A\d)"/g)].map(m => m[1]);
  assert.deepEqual(order, ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A8', 'A9']);
  // A7 (Plans) is only a place for the page's code, between the Free band and the questions
  assert.ok(landing.indexOf('data-lpart="A6"') < landing.indexOf('id="landingPlans"') && landing.indexOf('id="landingPlans"') < landing.indexOf('data-lpart="A8"'));
  // the headline and the sign-in card first; the page is shown unless the device holds a sign-in (no class in the markup)
  assert.ok(landing.indexOf('<h1') < landing.indexOf('id="signin"') && landing.indexOf('id="signin"') < landing.indexOf('data-lpart="A2"'));
  assert.ok(!/<div id="landing"[^>]*class="[^"]*hide/.test(page));
  assert.match(read('www/parents.css'), /\.signedin #landing\{display:none\}/);
  assert.match(page, /<title>For parents: learning game and tutor, you're in charge<\/title>/);   // SPEC-149 part E (was SPEC-102 part D)
  assert.match(page, /<meta name="description" content="Learning through play in a world built safe, with an AI tutor for kids that parents control\. No open chat, no ads\. See, limit and approve from any device\.">/);
  // the written parts are up to date (node scripts/site-pages.mjs)
  assert.equal(page, S.withParentsBlocks(page));
  assert.equal(read('build/admin.html'), page, 'build/admin.html is the same page');
});

test('done when 2: the Example card says Example and has fixed numbers, the same lines as the portal\'s card', () => {
  const ex = G.glanceHtml(list.glance, list.glance.example, { example: true, id: 'example' });
  assert.ok(landing.includes(ex));
  assert.match(ex, /<span class="tag">Example<\/span>/);
  for (const l of list.glance.lines) assert.ok(ex.includes(`data-gline="${l}"`), l);
  assert.ok(ex.includes('<b>34</b> of 100') || ex.includes('34 of 100 (best 36)'));
  // nothing in the page's code fills the Example card from an account
  assert.ok(!/data-glance="example"/.test(code));
});

test('done when 3: Make a free parent account opens the sign-up steps; Google and the emailed code still sign in', () => {
  assert.match(landing, /<button id="makeAccount" data-ltap="make_account">Sign up<\/button>/);
  // since 0.6.203 (SPEC-100) it opens step 1 of the sign-up steps
  assert.match(code, /getElementById\('makeAccount'\)\.addEventListener\('click', \(\) => \{\n[^\n]*\n  landingRec\('signin', 'make_account'\);\n  funnelOpen\('make_account'\);/);
  assert.match(landing, /<button id="googleIn" class="secondary gbtn">Continue with Google<\/button>/);
  assert.match(landing, /<button id="sendCode" class="secondary">Email me a 6-digit code<\/button>/);
  assert.match(code, /googleSignIn\(sb, /); assert.match(code, /await emailCode\(email, true\)/);
});

test('done when 4: with offers off the page has no plan name, price or Support block', () => {
  assert.ok(!/\b(Guardian|Lifetime|Family plan|Choose Family|Start free)\b/.test(page));
  assert.ok(!/[$€£]\s?\d|\d\s?(CAD|USD|EUR)\b|\/ ?month/i.test(page));
  assert.ok(!/data-lportal="support"/.test(page), 'the Support block is added only by the page\'s code');
  assert.match(code, /if \(!data \|\| !data\[0\] \|\| Number\(data\[0\]\.value\) !== 1\) return;/);
  assert.equal(landing.match(/<div id="landingPlans"><\/div>/).length, 1);
});

test('done when 6: every line is in the claims table, and every control named comes from the portal\'s list', () => {
  const marked = [...landing.matchAll(/<(\w+)[^>]*data-claim="([a-z_]+)"[^>]*>([\s\S]*?)<\/\1>/g)].map(m => [m[2], text(m[3])]);
  assert.ok(marked.length >= 18);
  for (const [k, t] of marked) assert.ok(claims.includes(`| \`${k}\` | ${t} |`), 'claims table row for ' + k + ': ' + t);
  for (const m of claims.matchAll(/^\| `([a-z_]+)` \|/gm)) assert.ok(marked.some(([k]) => k === m[1]), 'claims row not on the page: ' + m[1]);
  // the portal's parts: one block for each part shown in the game and on the website, its line and its rows' landing lines
  for (const li of landing.matchAll(/<li data-row="([a-z_]+)">([^<]*)<\/li>/g)) {
    const r = list.rows.find(x => x.id === li[1]);
    assert.ok(r, 'a control named on the page is missing from the portal\'s list: ' + li[1]);
    assert.equal(unesc(li[2]), r.landing);
    assert.ok(!r.where || r.where.includes('web'));
  }
  for (const p of list.parts.filter(p => !p.when)) assert.ok(landing.includes(`data-lportal="${p.id}"`), p.id);
  // rating is never mentioned to parents (SPEC-058)
  // (SPEC-148's card is about the official age ratings of the app, not rating the game: it is left out of this check)
  assert.ok(!/\brat(e|ing)\b/i.test(text(landing.replace(/<li class="ar-card"[\s\S]*?<\/li>/, ''))));
  // pictures: light and dark for each part, small, never a real family's
  for (const id of S.PARENTS_PICS) for (const f of [id, id + '-dark']) {
    const p = path.join(root, 'www/parents', f + '.webp');
    assert.ok(fs.existsSync(p) && fs.statSync(p).size < 50 * 1024, f);
  }
  assert.match(read('scripts/portal-shots.mjs'), /user: \{ id: 'u1', email: 'parent@example\.com' \}/);
  for (const m of landing.matchAll(/<img [^>]*>/g)) assert.match(m[0], /alt="[^"]+"/);
  // the common questions are the help centre's
  const a = help.articles.find(x => x.id === 'parents-page');
  assert.ok(a && !a.hidden);
  assert.equal([...landing.matchAll(/<details data-q="q\d">/g)].length, a.text.filter(t => /\? /.test(t)).length);
});

test('done when 7: the page a visitor receives holds no owner card and not the owner\'s address', () => {
  // SPEC-154: the titles no longer say "(owner only)": every owner card is found by its id
  const cards = [...owner.matchAll(/<div class="card[^"]*" id="([^"]+)"/g)].map(m => m[1]);
  assert.ok(cards.length > 20);
  for (const c of cards) assert.ok(!page.includes('id="' + c + '"'), c);
  assert.ok(!/owner only/i.test(page.replace(/<!--[\s\S]*?-->/g, '')), 'no owner-only words in the page');
  assert.match(page, /<section id="partOwner" data-part="owner" class="part hide"><\/section>/);
  // the owner's cards come only for the owner's account, which the database's own rule answers
  assert.match(code, /const \{ data \} = await sb\.rpc\('trade_is_owner'\); if \(data === true\)/);
  assert.match(code, /if \(await ownerCheck\(\)\) \{\n    try \{ const t = await \(await fetch\('\/owner-admin\.html'/);
  for (const f of ['www/admin.html', 'www/parents.mjs', 'www/owner-admin.html', 'build/admin.html']) assert.ok(!/@gmail\.com/.test(read(f)), f + ' names a Gmail address');
});

test('done when 9: parent_landing records: what, the site name or direct, a part, a tap, a question, the way in, the device kind', () => {
  const block = code.slice(code.indexOf('// ---- The parents page (SPEC-084) ----'), code.indexOf('// ---- end of the parents page ----'));
  assert.ok(block.length > 1000);
  assert.match(block, /insert\(\{ kind: 'parent_landing', version: 'web', detail: `\$\{what\} \$\{x\} \$\{portalDevice\(\)\}` \}\)/);
  // only the host name of the page before: never its full address
  assert.match(block, /new URL\(document\.referrer\)\.hostname\.replace\(\/\^www\\\.\/, ''\)\.slice\(0, 60\) \|\| 'direct'/);
  assert.ok(!/document\.cookie|localStorage|sessionStorage|location\.href|document\.referrer\)?\s*\+/.test(block));
  for (const w of ["landingRec('seen'", "landingRec('part'", "landingRec('tap'", "landingRec('question'", "landingRec('signin', 'make_account')", "landingRec('signin', 'google')", "landingRec('signin', 'email')"]) assert.ok(block.includes(w), w);
  assert.ok(!/\$\('email'\)\.value[^;]*landingRec\('signin', 'email', /.test(block), 'nothing typed is recorded');
  assert.match(read('docs/EVENTS.md'), /\| `parent_landing` \|[^\n]*\| "Parents page visits" \|/);
  assert.match(read('www/privacy.html'), /<tr><td>Parents page visits \(since 0\.6\.199\)<\/td>/);
});

test('the top bar\'s and the home page\'s For parents lead here; signed in, Account opens this page again', () => {
  assert.ok(S.TOP_LINKS.some(([k, href, label]) => k === 'parents' && href === '/parents' && label === 'For parents'));
  assert.equal(S.SITE_PAGES['www/admin.html'].path, '/parents');
  assert.match(page, /<li><a href="\/parents" aria-current="page">For parents<\/a><\/li>/);
  assert.match(page, /<a class="btn btn-line signin" href="#signin" data-ltap="top_signin">Sign in<\/a>/);
  assert.match(read('www/index.html'), /<a href="\/parents">For parents: safety, controls and your account<\/a>/);
  assert.match(page, /<a href="\/parents\?page=1">What the parent portal can do<\/a>/);
  assert.match(read('www/sitemap.xml'), /<loc>https:\/\/dreneric\.com\/parents<\/loc>/);
  assert.match(read('www/robots.txt'), /Disallow: \/admin\.html/);
});

test('done when 8: on a phone 412 wide nothing scrolls sideways and the sign-in card comes before the portal blocks', { skip: !process.env.CHROME_PATH && 'needs CHROME_PATH' }, async () => {
  const { openPortal } = await import(pathToFileURL(path.join(root, 'scripts/portal-shots.mjs')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    for (const [width, dark] of [[412, false], [360, true], [1366, false]]) {
      const p = await openPortal(browser, { width, dark, signedIn: false });
      await p.waitForFunction(() => document.querySelector('#landing') && getComputedStyle(document.querySelector('#landing')).display !== 'none');
      const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, card: document.getElementById('signin').getBoundingClientRect(),
        a4: document.querySelector('[data-lpart="A4"]').getBoundingClientRect().top, dash: getComputedStyle(document.getElementById('dash')).display }));
      assert.ok(r.sw <= width, `scrolls sideways at ${width}: ${r.sw}`);
      assert.ok(r.card.right <= width && r.card.left >= 0, 'the sign-in card fits');
      assert.ok(r.card.top < r.a4, 'the sign-in card comes first');
      assert.equal(r.dash, 'none');
      await p.close();
    }
    // signed in, the portal opens and the page for visitors is hidden
    const p = await openPortal(browser, { width: 412, signedIn: true });
    await p.waitForFunction(() => !document.getElementById('dash').classList.contains('hide'));
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('landing')).display), 'none');
    await p.close();
  } finally { await browser.close(); }
});
