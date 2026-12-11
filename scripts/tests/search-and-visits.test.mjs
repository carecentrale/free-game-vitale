// SPEC-102 (v2, approved by Nick 10 Dec 2026): Search Console, visit counts and a search-friendly website.
// What a later change must keep: the counter runs only on website pages on dreneric.com (never /play/, the Android app,
// the signed-in portal, unsubscribe, delete-my-data or 404), sends the page path only, stays off under Global Privacy Control
// or Do Not Track; Google Analytics only after a grown-up's yes; titles and descriptions within Google's limits; a sitemap
// of 200 pages with dates; the owner's settings checked the same way in the page, the server and the database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SITE_PAGES, INDEXED, COUNTED, COUNTER_TAG, TITLE_MAX, DESC_MAX, HOME_LD, helpTitle, fitText } from '../site-pages.mjs';
import { cleanSettings, homeTags, withHomeTags, OFF, GA_ID, GSC_CODE, CACHE_HEADER } from '../../api/_site-logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const require = createRequire(import.meta.url);
const plain = s => String(s).replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const titleOf = h => plain((h.match(/<title>([^<]*)<\/title>/) || [])[1] || '');
const descOf = h => plain((h.match(/<meta name="description" content="([^"]*)">/) || [])[1] || '');
const walk = (d, out = []) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = d + '/' + e.name; if (e.isDirectory()) walk(p, out); else if (p.endsWith('.html')) out.push(p); } return out; };

// ---- Part B and done when 4: where the counter may run ----
test('done when 4: no page loads a counter or Google tag directly; only counted website pages carry the loader', () => {
  for (const f of walk('www')) {
    const h = read(f);
    assert.doesNotMatch(h, /_vercel\/insights|googletagmanager|gtag\(|google-analytics/, f + ' loads a counter itself');
    const page = SITE_PAGES[f];
    assert.equal(h.includes(COUNTER_TAG), !!page && COUNTED(page), f + ': the loader only on counted pages');
  }
  for (const f of ['www/play/index.html', 'www/unsubscribe.html', 'www/delete-my-data.html', 'www/404.html', 'www/store/index.html', 'www/how-to-play.html'])
    assert.ok(!read(f).includes('site-counts.js'), f);
  assert.ok(!read('build/prototype-3d-v7.html').includes('site-counts'), 'the game never loads it');
  for (const f of ['www/index.html', 'www/help/index.html', 'www/release-notes.html', 'www/teachers.html', 'www/contact.html', 'www/terms.html', 'www/help/refunds/index.html', 'www/providers.html', 'www/privacy.html', 'www/admin.html'])
    assert.ok(read(f).includes(COUNTER_TAG), f + ' should be counted (part B)');
  // the Android build: the loader is also taken out of the app's copy (inside capacitor:sync:after: the laptop has no scripts/)
  assert.ok(JSON.parse(read('package.json')).scripts['capacitor:sync:after'].includes("fs.rmSync('android/app/src/main/assets/public/site-counts.js',{force:true})"));
});

// A small page for www/site-counts.js: what it adds to the page, what it asks for, what it keeps
function runLoader({ host = 'dreneric.com', capacitor = false, count = true, settings = { counts: true, ga: null, play: false, gsc: [] }, gpc = false, dnt = null,
  store = {}, signedIn = false, badges = 2 } = {}) {
  const added = [], fetched = [], storeMap = new Map(Object.entries(store));
  if (signedIn) storeMap.set('sb-rsrmuruskjtnxqmzvmnl-auth-token', '{}');
  const el = (tag) => ({ tag, dataset: {}, children: [], hidden: true, style: {}, attrs: {}, listeners: {},
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; }, addEventListener(t, f) { this.listeners[t] = f; },
    remove() { this.removed = true; }, querySelector() { return { href: '' }; } });
  const badgeEls = Array.from({ length: badges }, () => el('span'));
  const gaEls = [el('p')], noGaEls = [el('p')], statsLinks = [el('li')];
  const body = el('body'), head = el('head');
  head.appendChild = c => { added.push(c); return c; };
  const window = {};
  if (capacitor) window.Capacitor = { isNativePlatform: () => true };
  const document = {
    currentScript: { dataset: { count: count ? '1' : '0' } }, readyState: 'complete', head, body, referrer: 'https://www.google.com/search?q=secret',
    createElement: el, getElementById: () => null, addEventListener() {},
    querySelectorAll: q => q === '[data-play-badge]' ? badgeEls : q === '[data-when-ga]' ? gaEls : q === '[data-when-no-ga]' ? noGaEls : q === '[data-site-stats]' ? statsLinks : [],
  };
  const localStorage = { get length() { return storeMap.size; }, key: i => [...storeMap.keys()][i], getItem: k => storeMap.has(k) ? storeMap.get(k) : null, setItem: (k, v) => storeMap.set(k, String(v)) };
  const ctx = { window, document, localStorage, navigator: { globalPrivacyControl: gpc, doNotTrack: dnt }, location: { hostname: host, href: 'https://dreneric.com/help/?token=abc#x', origin: 'https://dreneric.com', pathname: '/help/' },
    URL, JSON, Date, encodeURIComponent,
    fetch: (u) => { fetched.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve(settings) }); } };
  ctx.window = Object.assign(window, { dreSiteTest: null });
  vm.runInNewContext(read('www/site-counts.js'), ctx);
  return { ctx, window, added, fetched, storeMap, badgeEls, gaEls, noGaEls, statsLinks, body, done: new Promise(r => setTimeout(r, 0)) };
}

test('part B: inside the Android app, on a preview or a local copy, the loader does nothing at all (builder question 5)', async () => {
  for (const o of [{ capacitor: true }, { host: 'preview.example.test' }, { host: 'localhost' }]) {
    const r = runLoader(o); await r.done;
    assert.deepEqual(r.fetched, [], JSON.stringify(o)); assert.deepEqual(r.added, []);
  }
});

test('part B and done when 3, 6: on dreneric.com the counter loads, sends the path only, and stores nothing', async () => {
  const r = runLoader(); await r.done; await r.done;
  assert.deepEqual(r.fetched, ['/api/site-settings'], 'one settings read, from our own site');
  assert.equal(r.added.length, 1); assert.equal(r.added[0].src, '/_vercel/insights/script.js');
  const q = r.window.vaq; assert.equal(q[0][0], 'beforeSend');
  assert.deepEqual(q[0][1]({ type: 'pageview', url: 'https://dreneric.com/help/budget/?token=abc&e=x#part' }), { type: 'pageview', url: 'https://dreneric.com/help/budget/' });
  assert.equal(r.storeMap.size, 0, 'nothing kept on the device');
  r.window.dreSite.stop();
  assert.equal(q[0][1]({ url: 'https://dreneric.com/parents' }), null, 'after sign-in nothing more is sent');
});

test('part B and done when 5, 11: Global Privacy Control, Do Not Track, the owner switch off, a signed-in grown-up or a page not counted: no counter', async () => {
  for (const o of [{ gpc: true }, { dnt: '1' }, { settings: { ...OFF } }, { signedIn: true }, { count: false }]) {
    const r = runLoader(o); await r.done; await r.done;
    assert.deepEqual(r.added, [], JSON.stringify(o));
  }
});

test('part E and done when 10: the Play badge shows only while play_listing_live is on', async () => {
  let r = runLoader({ settings: { counts: false, ga: null, play: false, gsc: [] } }); await r.done; await r.done;
  assert.ok(r.badgeEls.every(b => b.hidden));
  r = runLoader({ settings: { counts: false, ga: null, play: true, gsc: [] }, count: false }); await r.done; await r.done;
  assert.ok(r.badgeEls.every(b => !b.hidden));
  r = runLoader({ settings: { counts: true, ga: null, play: true, gsc: [] }, capacitor: true }); await r.done; await r.done;
  assert.ok(r.badgeEls.every(b => b.hidden), 'never in the app');
});

test('part H and done when 15: Google Analytics asks first; nothing goes to Google before "Yes"; GPC counts as No', async () => {
  const ga = { counts: false, ga: 'G-AB12CD34EF', play: false, gsc: [] };
  let r = runLoader({ settings: ga }); await r.done; await r.done;
  assert.deepEqual(r.added, [], 'no Google tag before the answer');
  assert.equal(r.window.dataLayer, undefined);
  const bar = r.body.children.find(c => c.id === 'statsBar');
  assert.ok(bar, 'the bar shows');
  assert.equal(bar.children[0].textContent, 'May we count your visit with Google Analytics? It sets cookies. We never use it for ads.');
  const [yes, no] = bar.children[1].children;
  assert.deepEqual([yes.textContent, no.textContent], ["Yes, that's fine", 'No thanks']);
  assert.equal(yes.className, no.className, 'two buttons of the same look');
  assert.ok(r.gaEls.every(e => !e.hidden) && r.noGaEls.every(e => e.hidden), 'the privacy words switch with it');
  assert.ok(r.statsLinks.every(e => !e.hidden), 'Website statistics in the footer');
  yes.listeners.click();
  assert.equal(r.added.length, 1); assert.match(r.added[0].src, /^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-AB12CD34EF$/);
  const dl = JSON.parse(JSON.stringify(r.window.dataLayer.map(a => [...a])));
  assert.deepEqual(dl[0], ['consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' }]);
  assert.deepEqual(dl.find(a => a[0] === 'consent' && a[1] === 'update')[2], { analytics_storage: 'granted' }, 'only analytics storage, never ads');
  const cfg = dl.find(a => a[0] === 'config')[2];
  assert.equal(cfg.page_location, 'https://dreneric.com/help/'); assert.equal(cfg.page_referrer, 'https://www.google.com/search');
  assert.equal(cfg.allow_google_signals, false); assert.equal(cfg.allow_ad_personalization_signals, false);
  assert.match(r.storeMap.get('dre.siteStats'), /"a":"yes"/, 'the one choice kept');
  // No thanks, and GPC
  r = runLoader({ settings: ga }); await r.done; await r.done;
  r.body.children.find(c => c.id === 'statsBar').children[1].children[1].listeners.click();
  assert.deepEqual(r.added, []); assert.match(r.storeMap.get('dre.siteStats'), /"a":"no"/);
  r = runLoader({ settings: ga, gpc: true }); await r.done; await r.done;
  assert.deepEqual(r.added, []); assert.ok(!r.body.children.length, 'no bar under GPC');
  // a yes kept from before: the tag loads without the bar; a choice older than 12 months asks again
  r = runLoader({ settings: ga, store: { 'dre.siteStats': JSON.stringify({ a: 'yes', t: Date.now() - 1000 }) } }); await r.done; await r.done;
  assert.equal(r.added.length, 1); assert.ok(!r.body.children.length);
  r = runLoader({ settings: ga, store: { 'dre.siteStats': JSON.stringify({ a: 'no', t: Date.now() - 400 * 86400000 }) } }); await r.done; await r.done;
  assert.ok(r.body.children.length, 'asked again after 12 months');
});

// ---- Builder question 6 and part H: the settings, the same checks in page, server and database ----
test('part H: /api/site-settings passes on only clean values, kept 5 minutes by the CDN; off when anything fails', async () => {
  assert.deepEqual(cleanSettings(null), OFF);
  assert.deepEqual(cleanSettings({ counts: 'yes', ga: '<script>', play: 1, gsc: ['ok_code_123', 'bad code"><script>', 5] }), { counts: false, ga: null, play: false, gsc: ['ok_code_123'] });
  assert.deepEqual(cleanSettings({ counts: true, ga: 'G-AB12CD34EF', play: true, gsc: ['a'.repeat(43)] }), { counts: true, ga: 'G-AB12CD34EF', play: true, gsc: ['a'.repeat(43)] });
  assert.match(CACHE_HEADER, /s-maxage=300/);
  const { readSettings } = await import('../../api/_site-logic.mjs');
  assert.deepEqual(await readSettings(() => Promise.reject(new Error('down'))), OFF);
  assert.deepEqual(await readSettings(() => Promise.resolve({ ok: false })), OFF);
  assert.match(read('api/site-settings.mjs'), /readSettings\(fetch\)/);
});

test('part H and done when 14: the Search Console code is written into the home page HTML by the server, never anything else', () => {
  assert.equal(homeTags(OFF), '');
  const tags = homeTags({ counts: true, ga: null, play: false, gsc: ['aB3dE_x9-ExampleCode12345'] });
  assert.equal(tags, '<meta name="google-site-verification" content="aB3dE_x9-ExampleCode12345">');
  const html = withHomeTags('<html><head><title>x</title></head><body></body></html>', { counts: true, gsc: ['aB3dE_x9-ExampleCode12345'], play: true });
  assert.match(html, /<meta name="google-site-verification" content="aB3dE_x9-ExampleCode12345">\n<script type="application\/ld\+json">.*"VideoGame","MobileApplication".*<\/script>\n<\/head>/);
  assert.ok(!homeTags({ gsc: ['"><script>alert(1)</script>'] }).includes('<script'), 'a bad code is dropped');
  const mw = read('middleware.js');
  assert.match(mw, /matcher: '\/'/, 'the home page only, so fetching /index.html does not run it again');
  assert.match(mw, /\/api\/site-settings/, 'reads the CDN copy, not the database');
});

test('0.6.296 bug (home page 500 MIDDLEWARE_INVOCATION_FAILED): the middleware imports nothing, and its copy of the rules matches api/_site-logic.mjs', () => {
  const mw = read('middleware.js');
  // Vercel compiles middleware.js to CommonJS: an import of an .mjs file became require() of an ES module and crashed on load
  assert.doesNotMatch(mw, /^\s*import\s/m, 'no import statements');
  const code = mw.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /\brequire\s*\(|\bimport\s*\(/, 'no require() or import()');
  const start = mw.indexOf('// ---- site-logic copy'), end = mw.indexOf('// ---- end site-logic copy');
  assert.ok(start > 0 && end > start, 'the copied rules sit between the marker lines');
  const copy = new Function(mw.slice(start, end) + 'return { cleanSettings, withHomeTags, OFF };')();
  const page = '<html><head><title>x</title></head><body></body></html>';
  const cases = [null, 'x', {}, OFF, { counts: true, gsc: ['aB3dE_x9-ExampleCode12345'], play: true },
    { gsc: ['"><script>alert(1)</script>', 'okCode_12345', 7], play: 1, ga: 'G-AB12CD34EF' }, { play: true }];
  for (const c of cases) {
    assert.deepEqual(copy.cleanSettings(c), cleanSettings(c));
    assert.equal(copy.withHomeTags(page, c), withHomeTags(page, c));
  }
  assert.deepEqual(copy.OFF, OFF);
  // fail open: everything, even reading the URL, is inside the try, and the settings call has a time limit
  const body = mw.slice(mw.indexOf('export default async function middleware'));
  assert.ok(body.indexOf('try {') < body.indexOf('new URL(request.url)'), 'URL read inside the try');
  assert.match(body, /AbortSignal\.timeout\(\d+\)/);
});

test('part H: the admin card and the database refuse anything but an ID or a code; every change logged with Undo', () => {
  const mig = read('docs/migrations/0066_site_settings.sql');
  assert.ok(fs.existsSync(path.join(root, 'docs/migrations/0066_site_settings_rollback.sql')), 'a rollback file');
  assert.ok(mig.includes("value ~ '^(G-[A-Z0-9]{4,16})?$'") && GA_ID.source === '^G-[A-Z0-9]{4,16}$');
  assert.ok(mig.includes("value ~ '^([A-Za-z0-9_-]{10,100}(\\n[A-Za-z0-9_-]{10,100}){0,4})?$'") && GSC_CODE.source === '^[A-Za-z0-9_-]{10,100}$');
  assert.match(mig, /insert into public\.site_settings \(key, value\) values \('site_counts_on', '1'\), \('ga_on', '0'\), \('play_listing_live', '0'\)/, 'counts on, GA and the badge off');
  assert.match(mig, /grant execute on function public\.site_public\(\) to anon, authenticated;/);
  assert.match(mig, /revoke all on public\.site_settings from anon, authenticated;/);
  assert.match(mig, /'ga', case when \(select value from s where key = 'ga_on'\) = '1' then/, 'the ID leaves only while GA is on');
  const pm = read('www/parents.mjs');
  const block = pm.slice(pm.indexOf('// ---- Website and search (SPEC-102 part H)'), pm.indexOf('// ---- Trading (0.6.121'));
  const api = new Function(block.slice(block.indexOf('const SITE_KEYS'), block.indexOf('let siteNow')) + 'return { siteGaOk, siteGscOk, siteGscClean };')();
  assert.ok(api.siteGaOk('G-AB12CD34EF') && api.siteGaOk('') && !api.siteGaOk('<script>') && !api.siteGaOk('UA-12345-1') && !api.siteGaOk('G-ab12'));
  assert.ok(api.siteGscOk(api.siteGscClean('aB3dE_x9-ExampleCode12345\nsecondCode_123456')) && !api.siteGscOk(['<meta name="google-site-verification" content="x">']));
  assert.ok(block.includes('data-siteundo') && block.includes("from('site_settings_log')"), 'the log with Undo');
  const card = read('www/owner-admin.html');
  assert.ok(card.includes('Turning this on adds a cookie bar to the website and changes the privacy page. The game and the app are never affected.'));
  assert.ok(card.includes('id="siteCard"') && pm.includes("$('siteCard').classList.toggle('hide', session.user.email !== OWNER_EMAIL)"));
  // part F: Insights links
  assert.ok(card.includes('>Website visits</a>') && card.includes('>Google search</a>'));
});

// ---- Part C and D: what search engines see ----
test('done when 7 and 17: every indexed page has its own title (60 at most) and description (155 at most); no age range, no tutor, no other game', () => {
  const titles = new Map(), descs = new Map();
  for (const [f, p] of Object.entries(SITE_PAGES).filter(([, p]) => INDEXED(p))) {
    const h = read(f), t = titleOf(h), d = descOf(h);
    assert.ok(t && t.length <= TITLE_MAX, `${f}: title ${t.length}: ${t}`);
    assert.ok(d && d.length <= DESC_MAX, `${f}: description ${d.length}`);
    assert.ok(!titles.has(t), `${f} has the same title as ${titles.get(t)}`); titles.set(t, f);
    assert.ok(!descs.has(d), `${f} has the same description as ${descs.get(d)}`); descs.set(d, f);
    assert.doesNotMatch(t + ' ' + d, /minecraft|roblox|fortnite|tutor/i, f);
    assert.doesNotMatch(t + ' ' + d, /\b6 to 1[0-9]\b|aged \d|ages \d|\d+ and (up|over|older)\b/i, f + ': an age range');
  }
  const home = read('www/index.html');
  assert.equal(titleOf(home), 'Adventurers of Drenerics: learn and build, parents in charge');
  assert.equal(descOf(home), 'A learning adventure for kids, teens and their families: build, explore, maths and word quizzes, with grown-ups in full control.');
  assert.equal(titleOf(read('www/admin.html')), 'For parents: a safe learning game, you stay in charge');
  assert.equal(titleOf(read('www/help/index.html')), 'Help centre: Adventurers of Drenerics');
  assert.equal(titleOf(read('www/teachers.html')), 'For teachers: Adventurers of Drenerics');
  assert.equal(titleOf(read('www/play/index.html')), 'Play Adventurers of Drenerics in your browser');
  assert.ok(helpTitle('x'.repeat(80)).length <= TITLE_MAX && fitText('a b c d e f g', 9).endsWith('…'));
});

test('done when 2 and 7: noindex on unsubscribe, delete-my-data, 404 and admin.html; the sitemap lists only 200 pages, each with a date', () => {
  for (const f of ['www/unsubscribe.html', 'www/delete-my-data.html', 'www/404.html']) assert.ok(read(f).includes('<meta name="robots" content="noindex">'), f);
  const v = JSON.parse(read('vercel.json'));
  assert.deepEqual(v.headers.find(h => h.source === '/admin.html').headers, [{ key: 'X-Robots-Tag', value: 'noindex' }], '/admin.html is noindex by header; /parents (the same file) stays indexed');
  assert.ok(!read('www/admin.html').includes('content="noindex"'));
  assert.match(read('www/robots.txt'), /^User-agent: \*\nDisallow: \/admin\.html\n/);
  const map = read('www/sitemap.xml');
  const entries = [...map.matchAll(/<url><loc>https:\/\/dreneric\.com([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?<\/url>/g)];
  assert.equal(entries.length, (map.match(/<url>/g) || []).length);
  const redirected = v.redirects.filter(r => !r.has).map(r => r.source);
  for (const [, p, d] of entries) {
    assert.match(d || '', /^\d{4}-\d{2}-\d{2}$/, p + ' has no lastmod');
    assert.ok(!redirected.includes(p), p + ' redirects');
    const file = Object.entries(SITE_PAGES).find(([, x]) => x.path === p);
    assert.ok(file && fs.existsSync(path.join(root, file[0])), p + ' has no page');
  }
});

test('part C and done when 8: the home page has Organization and WebSite structured data, no made-up ratings', () => {
  const home = read('www/index.html');
  const lds = [...home.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.deepEqual(lds, HOME_LD);
  assert.deepEqual(lds.map(o => o['@type']), ['Organization', 'WebSite']);
  assert.equal(lds[0].email, 'support@send.dreneric.com');
  assert.doesNotMatch(home + read('api/_site-logic.mjs'), /aggregateRating|ratingValue|"review"/);
  for (const f of Object.keys(SITE_PAGES)) for (const m of read(f).matchAll(/<meta property="og:image" content="https:\/\/dreneric\.com\/([^"]+)">/g)) assert.ok(fs.existsSync(path.join(root, 'www', m[1])), f + ': ' + m[1]);
});

// ---- Part E: App Links ----
test('part E: the Android app declares the App Link for dreneric.com/play/ once, and assetlinks.json is served as JSON', () => {
  // the step runs inside capacitor:sync:after (the build laptop's folder has no scripts/): run that code on a stand-in manifest
  const hook = JSON.parse(read('package.json')).scripts['capacitor:sync:after'];
  const code = hook.match(/^node -e "(.*)"$/s)[1];
  const withAppLink = xml => {
    const files = { 'android/app/src/main/AndroidManifest.xml': xml };
    const fake = { existsSync: f => f in files, readFileSync: f => files[f], writeFileSync: (f, t) => { files[f] = t; }, rmSync: () => {}, cpSync: () => {} };
    new Function('require', 'console', code)(m => (m === 'fs' ? fake : null), { log: () => {} });
    return files['android/app/src/main/AndroidManifest.xml'];
  };
  const xml = '<manifest><application><activity android:name=".MainActivity"><intent-filter><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent-filter></activity></application></manifest>';
  const once = withAppLink(xml);
  assert.match(once, /<intent-filter android:autoVerify="true">[\s\S]*android:scheme="https" android:host="dreneric\.com" android:pathPrefix="\/play\/"[\s\S]*<\/intent-filter><\/activity>/);
  assert.equal(withAppLink(once), once, 'safe to run again');
  const v = JSON.parse(read('vercel.json'));
  assert.deepEqual(v.headers.find(h => h.source === '/.well-known/assetlinks.json').headers, [{ key: 'Content-Type', value: 'application/json' }]);
  const al = JSON.parse(read('www/.well-known/assetlinks.json'));
  assert.equal(al[0].target.package_name, 'com.drenerics.adventurers');
  assert.deepEqual(al[0].relation, ['delegate_permission/common.handle_all_urls']);
  for (const fp of al[0].target.sha256_cert_fingerprints) assert.match(fp, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});

// ---- Part G: the privacy page and providers ----
test('done when 13: the privacy page explains how the website counts visits; no page still says "no third-party analytics"', () => {
  const pv = read('www/privacy.html'), pr = read('www/providers.html');
  assert.ok(pv.includes('<h2 id="website-visits">How the website counts visits</h2>'));
  for (const s of ['It uses no cookies and does not store your IP address.', 'If your browser sends Do Not Track or Global Privacy Control, the website does not count your visit at all.',
    'The website uses a visitor code that changes every day only to count visits (support for internal operations). It is never used to build a profile, advertise or contact anyone.'])
    assert.ok(pv.includes(s), s);
  assert.ok(pv.includes('<tr><td>Website statistics</td>'));
  assert.ok(pr.includes('<tr><td>Vercel Web Analytics</td><td data-label="Kind">Website statistics</td>'));
  assert.ok(pr.includes('<tr data-when-ga hidden><td>Google Analytics (Google)</td>'), 'the Google row only while it is on');
  for (const f of walk('www')) assert.doesNotMatch(read(f), /no third-party analytics/i, f);
  const ev = read('docs/EVENTS.md');
  for (const k of ['vercel_page_view', 'google_analytics_page_view', 'site_settings_log']) assert.ok(ev.includes('| `' + k + '` |'), k);
});

test('0.6.296 bug: the middleware loads as CommonJS (the way Vercel runs it) with no other file, and serves the page when settings fail', async () => {
  const src = read('middleware.js').replace(/^export const config/m, 'exports.config').replace(/^export default async function/m, 'exports.default = async function');
  assert.doesNotMatch(src, /^\s*(import|export)\s/m, 'nothing left that CommonJS cannot load');
  const mod = { exports: {} };
  const calls = [];
  const fakeFetch = async (u) => { calls.push(String(u)); if (String(u).endsWith('/api/site-settings')) throw new Error('down');
    return new Response('<html><head></head><body>home</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }); };
  vm.runInNewContext(src, { exports: mod.exports, module: mod, require: () => { throw new Error('require is not allowed'); },
    fetch: fakeFetch, URL, Headers, Response, AbortSignal, Promise, JSON, Object, Array, String });
  assert.equal(JSON.stringify(mod.exports.config), '{"matcher":"/"}');
  const res = await mod.exports.default({ url: 'https://dreneric.com/' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<html><head></head><body>home</body></html>', 'settings down: the page as it is');
  assert.equal(await mod.exports.default({ url: 'not a url' }), undefined, 'a bad request falls through to the plain page');
});
