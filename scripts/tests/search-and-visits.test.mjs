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
    assert.doesNotMatch(h, /_vercel\/insights|posthog\.com|posthog\.init|googletagmanager|gtag\(|google-analytics/, f + ' loads a counter itself');
    const page = SITE_PAGES[f];
    assert.equal(h.includes(COUNTER_TAG), !!page && COUNTED(page), f + ': the loader only on counted pages');
  }
  for (const f of ['www/play/index.html', 'www/unsubscribe.html', 'www/delete-my-data.html', 'www/404.html', 'www/store/index.html', 'www/how-to-play.html'])
    assert.ok(!read(f).includes('site-counts.js'), f);
  assert.ok(!read('build/prototype-3d-v7.html').includes('site-counts'), 'the game never loads it');
  // SPEC-149: PostHog is website only, never in the game or the app
  for (const f of ['build/prototype-3d-v7.html', 'www/play/index.html']) assert.doesNotMatch(read(f), /posthog\.com|posthog\.init|posthog-js|phc_[A-Za-z0-9]/i, f);
  for (const f of ['www/index.html', 'www/help/index.html', 'www/release-notes.html', 'www/teachers.html', 'www/contact.html', 'www/terms.html', 'www/help/refunds/index.html', 'www/providers.html', 'www/privacy.html', 'www/admin.html'])
    assert.ok(read(f).includes(COUNTER_TAG), f + ' should be counted (part B)');
  // the Android build: the loader is also taken out of the app's copy (inside capacitor:sync:after: the laptop has no scripts/)
  assert.ok(JSON.parse(read('package.json')).scripts['capacitor:sync:after'].includes("fs.rmSync('android/app/src/main/assets/public/site-counts.js',{force:true})"));
});

// A small page for www/site-counts.js: what it adds to the page, what it asks for, what it keeps
const PH = { key: 'phc_' + 'A1b2C3d4E5f6G7h8I9j0K1l2', region: 'eu' };
function runLoader({ host = 'dreneric.com', capacitor = false, count = true, settings = { counts: true, ga: null, play: false, gsc: [], ph: PH }, gpc = false, dnt = null,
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
    createElement: el, getElementById: () => null, docListeners: {}, addEventListener(t, f) { this.docListeners[t] = f; },
    querySelectorAll: q => q === '[data-play-badge]' ? badgeEls : q === '[data-when-ga]' ? gaEls : q === '[data-when-no-ga]' ? noGaEls : q === '[data-site-stats]' ? statsLinks : [],
  };
  const localStorage = { get length() { return storeMap.size; }, key: i => [...storeMap.keys()][i], getItem: k => storeMap.has(k) ? storeMap.get(k) : null, setItem: (k, v) => storeMap.set(k, String(v)) };
  const ctx = { window, document, localStorage, navigator: { globalPrivacyControl: gpc, doNotTrack: dnt }, location: { hostname: host, href: 'https://dreneric.com/help/?token=abc#x', origin: 'https://dreneric.com', pathname: '/help/' },
    URL, JSON, Date, encodeURIComponent,
    fetch: (u) => { fetched.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve(settings) }); } };
  ctx.window = Object.assign(window, { dreSiteTest: null });
  vm.runInNewContext(read('www/site-counts.js'), ctx);
  return { ctx, window, document, added, fetched, storeMap, badgeEls, gaEls, noGaEls, statsLinks, body, done: new Promise(r => setTimeout(r, 0)) };
}

test('part B: inside the Android app, on a preview or a local copy, the loader does nothing at all (builder question 5)', async () => {
  for (const o of [{ capacitor: true }, { host: 'preview.example.test' }, { host: 'localhost' }]) {
    const r = runLoader(o); await r.done;
    assert.deepEqual(r.fetched, [], JSON.stringify(o)); assert.deepEqual(r.added, []);
  }
});

// A stand-in for PostHog's script: what init was given and what was captured
function fakePosthog(r) {
  const P = { calls: [], init(key, cfg) { this.key = key; this.cfg = cfg; }, capture(name) { this.calls.push(name); } };
  r.window.posthog = P; r.added[0].onload(); return P;
}

test('SPEC-149 (15 Dec 2026, Nick chose PostHog US): region us loads the US hosts, and the privacy pages say the United States', async () => {
  const r = runLoader({ settings: { counts: true, ga: null, play: false, gsc: [], ph: { key: PH.key, region: 'us' } } }); await r.done; await r.done;
  assert.equal(r.added[0].src, 'https://us-assets.i.posthog.com/static/array.js');
  const P = fakePosthog(r); assert.equal(P.cfg.api_host, 'https://us.i.posthog.com'); assert.equal(P.cfg.cookieless_mode, 'always');
  const pv = fs.readFileSync(new URL('../../www/privacy.html', import.meta.url), 'utf8');
  assert.ok(pv.includes('counts visits with PostHog, kept in the United States'));
});

test('SPEC-149 part A: on dreneric.com PostHog (EU) loads cookieless, with no autocapture, recordings, surveys or profiles', async () => {
  const r = runLoader(); await r.done; await r.done;
  assert.deepEqual(r.fetched, ['/api/site-settings'], 'one settings read, from our own site');
  assert.equal(r.added.length, 1); assert.equal(r.added[0].src, 'https://eu-assets.i.posthog.com/static/array.js');
  const P = fakePosthog(r);
  assert.equal(P.key, PH.key);
  const c = P.cfg;
  assert.equal(c.api_host, 'https://eu.i.posthog.com');
  assert.equal(c.cookieless_mode, 'always'); assert.equal(c.persistence, 'memory'); assert.equal(c.person_profiles, 'never');
  for (const k of ['autocapture', 'capture_pageview', 'enable_heatmaps', 'capture_dead_clicks', 'capture_exceptions']) assert.equal(c[k], false, k);
  for (const k of ['disable_session_recording', 'disable_surveys', 'mask_all_text', 'mask_all_element_attributes', 'disable_external_dependency_loading', 'advanced_disable_feature_flags']) assert.equal(c[k], true, k);
  assert.deepEqual(P.calls, ['$pageview']);
  assert.equal(r.storeMap.size, 0, 'nothing kept on the device');
  assert.doesNotMatch(read('www/site-counts.js'), /\.identify\(|\.register\(|\.people\./, 'never names anyone');
});

test('SPEC-149 part A: every event is cleaned last: bare addresses, known events and harmless properties only', async () => {
  const r = runLoader(); await r.done; await r.done;
  const clean = r.window.dreSite.phClean;
  const ev = clean({ event: '$pageview', $set: { email: 'x' }, properties: { $current_url: 'https://dreneric.com/help/?token=abc#x',
    $referrer: 'https://www.google.com/search?q=secret', $browser: 'Chrome', email: 'a@b.c', $el_text: 'Hello', $elements: [1], token: 'phc_x' } });
  assert.equal(ev.properties.$current_url, 'https://dreneric.com/help/');
  assert.equal(ev.properties.$pathname, '/help/');
  assert.equal(ev.properties.$referrer, 'https://www.google.com/search');
  assert.equal(ev.properties.$browser, 'Chrome');
  for (const k of ['email', '$el_text', '$elements']) assert.ok(!(k in ev.properties), k);
  assert.ok(!('$set' in ev));
  assert.equal(clean({ event: '$autocapture', properties: {} }), null);
  assert.equal(clean({ event: 'anything_else', properties: {} }), null);
  assert.equal(clean({ event: '$identify', properties: {} }), null);
  for (const e of r.window.dreSite.events) assert.ok(clean({ event: e, properties: {} }), e);
  assert.deepEqual([...r.window.dreSite.events], ['play_now_clicked', 'get_app_clicked', 'parents_signin_started', 'help_search_used']);
  r.window.dreSite.stop();
  assert.equal(clean({ event: '$pageview', properties: {} }), null, 'after stop nothing more is sent');
});

test('SPEC-149 part A: in the signed-in portal only a fixed part name is sent; the four website events, nothing typed', async () => {
  const r = runLoader({ signedIn: true }); await r.done; await r.done;
  assert.equal(r.added.length, 1, 'PostHog runs in the portal too');
  const P = fakePosthog(r), d = r.window.dreSite, clean = d.phClean;
  assert.equal(d.portal('limits'), 'limits');
  assert.deepEqual(P.calls, ['$pageview', '$pageview']);
  const ev = clean({ event: '$pageview', properties: { $current_url: 'https://dreneric.com/parents?code=123#limits/x', $referrer: 'https://mail.example.com/inbox/1' } });
  assert.equal(ev.properties.$current_url, 'https://dreneric.com/parents#limits');
  assert.equal(ev.properties.$referrer, '$direct');
  assert.equal(d.portal('a child name'), null, 'any other part name sends nothing');
  assert.deepEqual(P.calls.length, 2);
  assert.deepEqual([...d.portalParts], ['home', 'limits', 'activity', 'learning', 'account', 'support']);
  d.signedOut();
  assert.equal(clean({ event: '$pageview', properties: {} }).properties.$current_url, 'https://dreneric.com/help/');
  // clicks and the help search: named events only, the words never read
  const L = r.document.docListeners;
  const target = (o) => ({ target: { closest: (q) => q === 'a,button' ? o : (q === '[data-play-badge]' ? o.badge || null : null) } });
  L.click(target({ getAttribute: () => '/play/', closest: () => null }));
  L.click(target({ getAttribute: () => '', id: 'googleIn', closest: () => null }));
  const badge = {}; L.click(target({ getAttribute: () => 'https://play.google.com/x', closest: q => q === '[data-play-badge]' ? badge : null }));
  L.input({ target: { id: 'helpQ', value: 'secret words' } }); L.input({ target: { id: 'helpQ', value: 'more' } });
  assert.deepEqual(P.calls.slice(2), ['play_now_clicked', 'parents_signin_started', 'get_app_clicked', 'help_search_used']);
  // the portal tells the counter its part, and no longer stops it at sign-in
  const pm = read('www/parents.mjs');
  assert.match(pm, /window\.dreSite\.portal\(id\)/);
  assert.match(pm, /window\.dreSite\.signedOut\(\)/);
});

test('part B and done when 5, 11: Global Privacy Control, Do Not Track, the owner switch off, a signed-in grown-up or a page not counted: no counter', async () => {
  for (const o of [{ gpc: true }, { dnt: '1' }, { settings: { ...OFF } }, { settings: { counts: true, ga: null, play: false, gsc: [], ph: null } }, { count: false }]) {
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
  assert.deepEqual(cleanSettings({ counts: 'yes', ga: '<script>', play: 1, gsc: ['ok_code_123', 'bad code"><script>', 5], ph: PH }), { counts: false, ga: null, play: false, gsc: ['ok_code_123'], ph: null, ratings: null });
  assert.deepEqual(cleanSettings({ counts: true, ga: 'G-AB12CD34EF', play: true, gsc: ['a'.repeat(43)] }), { counts: true, ga: 'G-AB12CD34EF', play: true, gsc: ['a'.repeat(43)], ph: null, ratings: null });
  // SPEC-149: the PostHog key passes only while counting is on and it looks like a key; the region is eu unless us
  assert.deepEqual(cleanSettings({ counts: true, ph: { key: PH.key, region: 'xx' } }).ph, { key: PH.key, region: 'eu' });
  assert.deepEqual(cleanSettings({ counts: true, ph: { key: PH.key, region: 'us' } }).ph, { key: PH.key, region: 'us' });
  for (const k of ['<script>', 'phc_short', 'phx_' + 'a'.repeat(30), 5]) assert.equal(cleanSettings({ counts: true, ph: { key: k } }).ph, null, String(k));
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
  // 0.6.297: written when Vercel builds the site (scripts/site-tags.mjs), not by a middleware
  assert.equal(JSON.parse(read('vercel.json')).buildCommand, 'node scripts/site-tags.mjs');
});

test('0.6.296 bug (home page 500 MIDDLEWARE_INVOCATION_FAILED), 0.6.297: no middleware runs before any page; a middleware added later imports nothing', () => {
  for (const f of ['middleware.js', 'middleware.mjs', 'middleware.ts', 'api/middleware.js']) assert.ok(!fs.existsSync(path.join(root, f)), f + ': nothing may run before the home page');
  // If one is ever needed again: Vercel compiles it to CommonJS, where an import of an .mjs file crashes it on load (LESSONS.md)
  assert.match(read('docs/LESSONS.md'), /`middleware\.js` imports nothing/);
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
    assert.doesNotMatch(t + ' ' + d, /minecraft|roblox|fortnite/i, f);
    // SPEC-149 part E: the tutor phrases only on the parents page and the help home, while tutoring is on sale (checked 16 Dec 2026)
    if (!['www/admin.html', 'www/help/index.html'].includes(f)) assert.doesNotMatch(t + ' ' + d, /tutor/i, f);
    assert.doesNotMatch(t + ' ' + d, /\b6 to 1[0-9]\b|aged \d|ages \d|\d+ and (up|over|older)\b/i, f + ': an age range');
  }
  const home = read('www/index.html');
  assert.equal(titleOf(home), 'Adventurers of Drenerics: learn and build, parents in charge');
  assert.equal(descOf(home), 'A learning adventure for kids, teens and their families: build, explore, maths and word quizzes, with grown-ups in full control.');
  assert.equal(titleOf(read('www/admin.html')), "For parents: learning game and tutor, you're in charge");
  assert.match(descOf(read('www/admin.html')), /AI tutor for kids that parents control/);
  assert.match(descOf(read('www/help/index.html')), /one-on-one tutor for kids/);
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
  for (const s of ['It uses no cookies and stores nothing in your browser, and it does not store your IP address.', 'If your browser sends Do Not Track or Global Privacy Control, the website does not count your visit at all.',
    'The website uses a visitor code that changes every day only to count visits (support for internal operations). It is never used to build a profile, advertise or contact anyone.'])
    assert.ok(pv.includes(s), s);
  assert.ok(pv.includes('<tr><td>Website statistics</td>'));
  assert.ok(pr.includes('<tr><td>PostHog (US)</td><td data-label="Kind">Website statistics</td>')); assert.ok(!pr.includes('<tr><td>Vercel Web Analytics</td>'), 'SPEC-149: Vercel Web Analytics is gone');
  assert.ok(pr.includes('<tr data-when-ga hidden><td>Google Analytics (Google)</td>'), 'the Google row only while it is on');
  for (const f of walk('www')) assert.doesNotMatch(read(f), /no third-party analytics/i, f);
  const ev = read('docs/EVENTS.md');
  for (const k of ['posthog_page_view', 'posthog_portal_part', 'play_now_clicked', 'get_app_clicked', 'parents_signin_started', 'help_search_used', 'game_daily_total', 'google_analytics_page_view', 'site_settings_log']) assert.ok(ev.includes('| `' + k + '` |'), k);
});

test('0.6.297: the build writes the Search Console tags into the home page once, and never fails the build', async () => {
  const { writeHomeTags, withoutHomeTags } = await import('../../scripts/site-tags.mjs');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-tags-'));
  const file = path.join(dir, 'index.html');
  const page = '<html><head><title>x</title></head><body>home</body></html>';
  fs.writeFileSync(file, page);
  const answer = body => async () => ({ ok: true, json: async () => body });
  const good = { counts: true, ga: null, play: true, gsc: ['aB3dE_x9-ExampleCode12345'] };
  assert.deepEqual(await writeHomeTags(file, answer(good)), { codes: 1, play: true });
  const once = fs.readFileSync(file, 'utf8');
  assert.equal(once, withHomeTags(page, good));
  await writeHomeTags(file, answer(good));
  assert.equal(fs.readFileSync(file, 'utf8'), once, 'running it twice gives the same page');
  assert.equal(withoutHomeTags(once), page);
  await writeHomeTags(file, () => Promise.reject(new Error('down')));
  assert.equal(fs.readFileSync(file, 'utf8'), page, 'database down: the page as it is, old tags taken out');
  await writeHomeTags(file, answer({ gsc: ['"><script>alert(1)</script>'], play: 'yes' }));
  assert.equal(fs.readFileSync(file, 'utf8'), page, 'bad settings: nothing written');
  const src = read('scripts/site-tags.mjs');
  assert.match(src, /process\.exit\(0\)/, 'never fails the build');
  assert.ok(!read('www/index.html').includes('site-server-tags'), 'the committed page has no tags: only the build writes them');
  fs.rmSync(dir, { recursive: true, force: true });
});
