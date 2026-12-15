// What is new, grouped by date and theme, with pictures and a search in the page (SPEC-161).
// Part A: every version in GAME_HISTORY carries a date, a kind and one or two themes (the site test fails otherwise).
// Parts B, D, E, F: www/release-notes.html (By date / By theme, kinds, search, theme pages, old links), written by
// scripts/site-pages.mjs; the search script www/whats-new.js. Part C: the pictures of the big versions. Part G: Settings,
// What has changed in the game (the block "What has changed in Settings" is cut out and run on its own).
// The browser checks run only with Chromium (CHROME_PATH).
// Run from the repository root:  node --test scripts/tests/whats-new.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as S from '../site-pages.mjs';
import { WN_PICTURES, wnPicFile } from '../shots-list.mjs';
import { siteLines } from '../site-lang.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read(S.GAME_FILE), list = S.gameHistory(game), page = read(S.NOTES_FILE);
const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));

test('part A: every version has a release day, one kind and one or two of the 11 themes, newest first', () => {
  assert.equal(S.WN_THEMES.length, 11);
  assert.deepEqual(S.WN_THEMES.map(t => t.name), ['Heroes and looks', 'The world', 'Creatures and companions', 'Quests and dungeons', 'Learning and quizzes',
    'Moving and travel', 'Gems, Market and trading', 'Playing together', 'Grown-ups and safety', 'Settings and controls', 'Website and help']);
  assert.ok(list.length >= 349);
  for (const h of list) assert.equal(S.historyProblem(h), '', h.v);
  for (let i = 1; i < list.length; i++) assert.ok(list[i].date <= list[i - 1].date, list[i].v);
  assert.equal(list.find(h => h.v === '0.6.356').date, '2026-12-15');   // from the code history (Toronto day of its commit)
  assert.equal(list.find(h => h.v === '0.6.123').date, '2026-11-30');
  const used = new Set(list.flatMap(h => h.themes));
  assert.equal(used.size, 11, 'every theme has versions');
  for (const k of Object.keys(S.WN_KINDS)) assert.ok(list.some(h => h.kind === k), k);
});

test('part A: a new version without its date, kind or themes stops the website from being written', () => {
  const g = d => `const GAME_HISTORY = [\n  ${d}\n];`;
  assert.throws(() => S.gameHistory(g("{ v: '1.0.0', title: 'x', items: ['y'] },")), /date is missing/);
  assert.throws(() => S.gameHistory(g("{ v: '1.0.0', date: '2026-12-16', title: 'x', items: ['y'] },")), /kind is missing/);
  assert.throws(() => S.gameHistory(g("{ v: '1.0.0', date: '2026-12-16', kind: 'new', themes: [], title: 'x', items: ['y'] },")), /themes/);
  assert.throws(() => S.gameHistory(g("{ v: '1.0.0', date: '2026-12-16', kind: 'new', themes: ['world', 'gems', 'heroes'], title: 'x', items: ['y'] },")), /themes/);
  assert.throws(() => S.gameHistory(g("{ v: '1.0.0', date: '2026-12-16', kind: 'big', themes: ['world'], title: 'x', items: ['y'] },")), /kind/);
  assert.ok(S.gameHistory(g("{ v: '1.0.0', date: '2026-12-16', kind: 'new', themes: ['world'], title: 'x', items: ['y'] },")));
});

test('the numbers sit together, named, at the top of site-pages.mjs and in the game', () => {
  assert.equal(S.WN_WEEKS, 4); assert.equal(S.WN_PER_GROUP, 10); assert.equal(S.WN_HIGHLIGHTS, 3);
  const src = read('scripts/site-pages.mjs');
  assert.ok(src.indexOf('export const WN_WEEKS') < src.indexOf('export function gameHistory'), 'the numbers come first');
  assert.match(game, /const WN_GAME_LAST = 10;/);
  assert.match(read(S.WN_SCRIPT), /var PER = 10,/);
});

test('part B: By date: this week open, earlier weeks, months and years folded with their count and Most changed', () => {
  const groups = S.wnDateGroups(list);
  assert.equal(groups[0].label, 'This week');
  assert.ok(groups.length >= 5);
  const date = main.slice(main.indexOf('<div id="wnDate">'), main.indexOf('<div id="wnTheme"'));
  const tags = [...date.matchAll(/<details class="wn-g" id="([a-z0-9-]+)"( open)?><summary><h2>([^<]+)<\/h2> <span class="wn-c">(\d+) versions?<\/span> <span class="wn-mc">Most changed: ([^<]+)<\/span><\/summary>/g)];
  assert.equal(tags.length, groups.length);
  assert.equal(tags[0][2], ' open'); assert.ok(tags.slice(1).every(t => !t[2]), 'every other group is folded');
  tags.forEach((t, i) => { assert.equal(t[3], groups[i].label); assert.equal(Number(t[4]), groups[i].list.length); assert.equal(t[5], S.wnMostChanged(groups[i].list).join(', ')); assert.ok(S.wnMostChanged(groups[i].list).length <= 3); });
  // weeks, then months of this year, then years
  assert.deepEqual(S.wnDateGroups([{ date: '2026-12-15' }, { date: '2026-12-13' }, { date: '2026-12-01' }, { date: '2026-11-25' }, { date: '2026-11-10' }, { date: '2026-03-02' }, { date: '2025-05-05' }].map(h => ({ ...h, themes: ['world'] }))).map(g => g.label),
    ['This week', 'Last week', '30 Nov to 6 Dec 2026', '23 to 29 Nov 2026', 'November 2026', 'March 2026', '2025']);
  assert.equal(S.wnRange(Date.UTC(2025, 11, 29), Date.UTC(2026, 0, 4)), '29 Dec 2025 to 4 Jan 2026');
  assert.deepEqual(S.wnMostChanged([{ themes: ['gems'] }, { themes: ['world', 'gems'] }, { themes: ['quests'] }, { themes: ['heroes'] }]), ['Gems, Market and trading', 'Heroes and looks', 'The world']);
});

test('part B: every version shows its number, title, a <time> with its day, its kind, its themes and its lines (website lines too)', () => {
  for (const h of list) {
    const at = main.indexOf(`<section id="v${h.v}"`);
    assert.ok(at > 0, h.v);
    const sec = main.slice(at, main.indexOf('</section>', at));
    assert.ok(sec.includes(`data-t="${h.themes.map(t => S.WN_THEME[t].key).join('')}"`), h.v);
    assert.ok(sec.includes(`<time>${h.date}</time>`), h.v);
    assert.ok(sec.includes(`<b class="k-${S.WN_KIND_KEY[h.kind]}">${S.WN_KINDS[h.kind]}</b>`), h.v);
    for (const l of [...(h.web || []), ...h.items]) assert.ok(sec.includes('<li>' + l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') + '</li>'), h.v + ': ' + l.slice(0, 40));
  }
  assert.equal((main.match(/<section id="v/g) || []).length, list.length, 'each version once (By theme copies are made in the browser)');
});

test('part B: By theme: 11 groups with count and newest day, the newest theme open, each ending with a link to its page', () => {
  const th = main.slice(main.indexOf('<div id="wnTheme" hidden>'), main.length);
  const g = [...th.matchAll(/<details class="wn-g" data-th="([a-z]+)" data-key="([A-Z])" data-u="([^"]+)"( open)?><summary><h2>([^<]+)<\/h2> <span class="wn-c">(\d+) versions?<\/span> <span class="wn-mc">Newest: ([^<]+)<\/span><\/summary><p class="wn-tp"><a href="([^"]+)">Every change in ([^<]+)<\/a><\/p><\/details>/g)];
  assert.equal(g.length, 11);
  assert.equal(g.filter(x => x[4]).length, 1);
  for (const x of g) {
    const t = S.WN_THEME[x[1]], n = list.filter(h => h.themes.includes(t.id));
    assert.equal(x[3], `/whats-new/${t.slug}/`); assert.equal(x[8], x[3]); assert.equal(x[5], t.name); assert.equal(Number(x[6]), n.length); assert.equal(x[7], S.wnDay(n[0].date));
  }
});

test('part D: kinds and search are in the page only: nothing typed is sent, kept, counted or put in the address', () => {
  const js = read(S.WN_SCRIPT);
  assert.ok(Buffer.byteLength(js) < S.WN_SCRIPT_KB * 1024, 'whats-new.js is ' + Buffer.byteLength(js) + ' bytes');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'localStorage', 'sessionStorage', 'pushState', 'replaceState', 'cookie', 'location.search', 'location.hash =', 'phEvent', 'posthog', 'gtag', 'logEvent']) assert.ok(!js.includes(bad), bad);
  assert.ok(!/wnQ/.test(read('www/site-counts.js')), 'the visit counter never looks at the search box');
  assert.match(main, /<input id="wnQ" type="search" placeholder="Find a change, for example: airship" autocomplete="off" spellcheck="false">/);
  assert.ok(!/<form/.test(main), 'no form: nothing is ever submitted');
  for (const w of ['>By date<', '>By theme<', '>All<', '>New<', '>Better<', '>Fixed<', 'Nothing found for that. Try another word.', 'Show 10 more', '>Open<', '>Fold<']) assert.ok(main.includes(w), w);
  assert.match(main, /<div class="wn-bar" id="wnBar" hidden>/);   // shown by the script: with JavaScript off, no buttons that do nothing
});

test('part E: search-engine friendly: every note in the page, a page per theme in the sitemap, light pages', () => {
  assert.ok(page.includes('<script defer src="/whats-new.js"></script>'));
  assert.ok(!/<script>/.test(main), 'no script inside the page itself');
  const size = Buffer.byteLength(page), old = S.oldNotesSize(list);
  assert.ok(size <= old * 1.2, `the page is ${size} bytes, more than 20% over the old page for the same versions (${old})`);
  const map = read('www/sitemap.xml');
  assert.ok(map.includes(`<loc>${S.SITE}/release-notes.html</loc><lastmod>${list[0].date}</lastmod>`));
  for (const t of S.WN_THEMES) {
    const l = list.filter(h => h.themes.includes(t.id)), html = read(S.wnThemeFile(t));
    assert.ok(map.includes(`<loc>${S.SITE}/whats-new/${t.slug}/</loc><lastmod>${l[0].date}</lastmod>`), t.slug);
    assert.equal(html, S.wnThemePage(t, list), t.slug + ' is out of date: run node scripts/site-pages.mjs');
    assert.match(html, new RegExp(`<title>What is new in ${t.name.replace(/[,]/g, '.')}( |:)`));
    assert.ok(html.match(/<title>([^<]+)<\/title>/)[1].length <= S.TITLE_MAX, t.slug);
    assert.match(html, /<meta name="description" content="What has changed in /);
    assert.ok(html.includes(`<link rel="canonical" href="${S.SITE}/whats-new/${t.slug}/">`));
    for (const h of l) assert.ok(html.includes(`<section id="v${h.v}"`), t.slug + ' ' + h.v);
    assert.equal((html.match(/<section id="v/g) || []).length, l.length);
  }
  assert.match(read('www/whats-new/moving-and-travel/index.html'), /<title>What is new in Moving and travel: Adventurers of Drenerics<\/title>/);
});

test('part C: every big version since 1 Nov 2026 has its picture: 1280 by 720 WebP, 80 KB at most, words for screen readers', () => {
  const big = list.filter(h => h.big && h.date >= S.WN_PICS_FROM).map(h => h.v);
  assert.deepEqual(WN_PICTURES.map(r => r.v).sort(), big.slice().sort(), 'one row in WN_PICTURES (scripts/shots-list.mjs) for each big version, and no other');
  let total = 0;
  for (const r of WN_PICTURES) {
    assert.ok(r.alt && r.alt.length <= 140, r.v + ': alt words, 140 characters at most');
    assert.ok(r.scene, r.v);
    const f = path.join(root, 'www', wnPicFile(r.v));
    assert.ok(fs.existsSync(f), 'missing picture ' + wnPicFile(r.v) + ': CHROME_PATH=/usr/bin/google-chrome node scripts/whats-new-shots.mjs ' + r.v);
    const b = fs.readFileSync(f);
    assert.equal(b.toString('ascii', 0, 4) + b.toString('ascii', 8, 12), 'RIFFWEBP', r.v);
    assert.ok(b.length <= S.WN_PIC.kb * 1024, r.v + ' is ' + Math.round(b.length / 1024) + ' KB');
    if (b.toString('ascii', 12, 16) === 'VP8 ') assert.deepEqual([b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff], [1280, 720], r.v);
    total += b.length;
    const at = main.indexOf(`<section id="v${r.v}"`), sec = main.slice(at, main.indexOf('</section>', at));
    assert.ok(sec.includes(`<img src="/${wnPicFile(r.v)}" alt="${r.alt.replace(/"/g, '&quot;').replace(/'/g, '&#39;')}" width="1280" height="720" loading="lazy">`), r.v);
  }
  assert.ok(total < S.WN_PIC.totalKB * 1024, 'all pictures together under 4 MB: ' + Math.round(total / 1024) + ' KB');
});

test('part C: Big new things this month: up to 3 cards of this month\'s big versions; a theme page\'s preview is its newest picture', () => {
  const hi = S.wnHighlights(list);
  assert.ok(hi.length <= 3);
  for (const h of hi) { assert.ok(h.big); assert.equal(h.date.slice(0, 7), list[0].date.slice(0, 7)); assert.ok(main.includes(`<a class="wn-card" href="#v${h.v}">`)); }
  if (hi.length) assert.ok(main.includes('<h2 id="wnHi">Big new things this month</h2>')); else assert.ok(!main.includes('wnHi'));
  for (const t of S.WN_THEMES) {
    const pv = S.wnThemePreview(t, list), html = read(S.wnThemeFile(t));
    if (pv) assert.ok(html.includes(`<meta property="og:image" content="${S.SITE}/${pv.file}">`), t.slug);
  }
});

test('part F: old links keep their place: every version keeps its id, and the script opens, shows and marks it', () => {
  assert.ok(main.includes('<section id="v0.6.123"'));
  const js = read(S.WN_SCRIPT);
  assert.match(js, /hashchange/); assert.match(js, /wn-mark/); assert.match(js, /scrollIntoView/);
});

test('languages: the page\'s words, theme names and help answers go to the translation job; old notes stay English', () => {
  const lines = Object.values(siteLines({ [S.NOTES_FILE]: page, ...Object.fromEntries(S.WN_THEMES.map(t => [S.wnThemeFile(t), read(S.wnThemeFile(t))])) }));
  for (const w of ['By date', 'By theme', 'All', 'New', 'Better', 'Fixed', 'Nothing found for that. Try another word.', 'Show 10 more', 'Open', 'Fold', 'This week', 'Last week', 'Big new things this month',
    'Find a change, for example: airship', ...S.WN_THEMES.map(t => t.name), 'What is new in Moving and travel']) assert.ok(lines.includes(w), w);
  assert.ok(lines.some(l => l.startsWith('Most changed: ')));
  assert.ok(main.includes('<section id="v0.6.87" translate="no"'), 'an old note without a picture: all of it stays English');
  const en = JSON.parse(read('www/lang/en.json')).lines, all = Object.values(en);
  for (const w of ['This week', 'Last week', 'New', 'Better', 'Fixed', 'See every change on the website', '{0} to {1}']) assert.ok(all.includes(w), 'game line ' + w);
});

// ---- Part G: the game's own list ----
const A = '// ---- What has changed in Settings (SPEC-161 part G) ----', Z = '// ---- end of what has changed in settings ----';
const block = game.slice(game.indexOf(A), game.indexOf(Z));
function gameRun(now, hist) {
  const events = [], opened = [];
  const ctx = { Intl, Date, Math, String, Number, langLoaded: 'en', txtK: (s, v) => v ? s.replace(/\{(\d+)\}/g, (m, i) => v[i]) : s, esc: s => String(s).replace(/</g, '&lt;'),
    torontoDay: ms => new Date(ms - 5 * 3600e3).toISOString().slice(0, 10), trustedNow: () => now, GAME_HISTORY: hist, logEvent: (k, d) => events.push(k + ' ' + d),
    appSiteUrl: u => u + '?app=1', location: { assign: u => opened.push('app ' + u) }, window: { open: u => opened.push('web ' + u) } };
  vm.createContext(ctx);
  vm.runInContext(block + '\nthis.out = { groups: wnGameGroups(), html: wnGameHtml(), open: wnOpenSite };', ctx);
  return { ...ctx.out, events, opened, ctx };
}
test('part G: Settings shows the last 10 versions by week, each with its kind, the first group open, and the website button', () => {
  assert.ok(block.length > 500);
  const r = gameRun(Date.UTC(2026, 11, 15, 18), list);
  assert.equal(r.groups.reduce((n, g) => n + g.list.length, 0), 10);
  assert.equal(r.groups[0].label, 'This week');
  assert.equal(JSON.stringify(r.groups.flatMap(g => g.list.map(h => h.v))), JSON.stringify(list.slice(0, 10).map(h => h.v)));
  assert.equal((r.html.match(/<details class="wnWeek"/g) || []).length, r.groups.length);
  assert.equal((r.html.match(/<details class="wnWeek" open/g) || []).length, 1);
  assert.equal((r.html.match(/class="wnKind" data-kind="(new|better|fixed)"/g) || []).length, 10);
  assert.ok(r.html.includes('<button id="settingsWhatsNew"') && r.html.includes('See every change on the website'));
  assert.ok(!/<img/.test(r.html), 'no pictures in the game\'s list');
  // weeks: last week, then dates
  const later = gameRun(Date.UTC(2026, 11, 29, 18), list);
  assert.equal(later.groups[0].label, '14 Dec to 20 Dec');
  const nextWeek = gameRun(Date.UTC(2026, 11, 22, 18), list);
  assert.equal(nextWeek.groups[0].label, 'Last week');
  // website-only lines never show in the game (SPEC-058)
  const web = gameRun(Date.UTC(2026, 11, 15, 18), [{ v: '9.9.9', date: '2026-12-15', kind: 'new', themes: ['world'], title: 't', items: ['for players'], web: ['ONLY ON THE WEBSITE'] }]);
  assert.ok(web.html.includes('for players') && !web.html.includes('ONLY ON THE WEBSITE'));
});
test('part G: the button opens What is new in the browser (the phone\'s browser in the app) and records only that it was used', () => {
  const r = gameRun(Date.UTC(2026, 11, 15, 18), list);
  r.open();
  assert.deepEqual(r.opened, ['web https://dreneric.com/release-notes.html']);
  assert.deepEqual(r.events, ['help_centre open whatsnew game']);
  r.ctx.window.Capacitor = { isNativePlatform: () => true };
  vm.runInContext('wnOpenSite()', Object.assign(r.ctx, { window: r.ctx.window }));
  assert.equal(r.opened[1], 'app https://dreneric.com/release-notes.html?app=1');
  assert.match(game, /else if \(e\.target\.closest\('#settingsWhatsNew'\)\) wnOpenSite\(\);/);
  assert.match(read('docs/EVENTS.md'), /`open whatsnew game`/);
});

test('the guide, the help centre and the release notes show this feature', () => {
  assert.ok(read('www/how-to-play.html').includes('<em>What has changed</em>: the last 10 versions, grouped by week. <em>See every change on the website</em> opens What is new on dreneric.com'));
  const help = JSON.parse(read('www/data/help.json')).articles.find(a => a.id === 'whats-new');
  assert.equal(help.text.length, 6);
  assert.ok(fs.existsSync(path.join(root, 'www/help/whats-new/index.html')));
  assert.ok(list.some(h => h.items.some(i => i.startsWith('What is new on the website is now grouped by week, month and theme'))));
});

// ---- In a browser (Chromium) ----
const CHROME = process.env.CHROME_PATH || '';
let chromium = null;
try { chromium = createRequire(path.join(root, 'package.json'))('playwright').chromium; } catch (e) {}
async function site(fn) {
  const www = path.join(root, 'www');
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(www, p);
    if (!f.startsWith(www) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.webp') ? 'image/webp' : 'text/html' });
    r.end(fs.readFileSync(f));
  }).listen(0);
  await new Promise(r => srv.on('listening', r));
  const browser = await chromium.launch({ executablePath: CHROME });
  try { await fn(browser, 'http://127.0.0.1:' + srv.address().port); } finally { await browser.close(); srv.close(); }
}
const shown = page => page.evaluate(() => [...document.querySelectorAll('#wnDate details[open] section')].filter(s => !s.hidden && !s.classList.contains('wn-no')).map(s => s.id));
test('done when 1 and 3 (browser): By date opens with this week, at most 10 shown; "airship" filters as you type; the address stays', { skip: !chromium || !CHROME ? 'needs Chromium (CHROME_PATH)' : false }, async () => {
  await site(async (browser, base) => {
    for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844, isMobile: true, hasTouch: true }]) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch });
      const asked = [], errors = [];
      page.on('request', r => asked.push(r.url())); page.on('pageerror', e => errors.push(e.message));
      await page.goto(base + '/release-notes.html');
      await page.waitForFunction(() => !document.getElementById('wnBar').hidden);
      const first = await shown(page);
      assert.ok(first.length >= 1 && first.length <= 10);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#wnDate details[open]')].map(g => g.id)), ['wk0']);
      assert.match(await page.evaluate(() => document.querySelector('#wnDate section p').textContent), /^\d+ [A-Z][a-z]{2} 2026 (New|Better|Fixed)( [A-Z][^ ]*.*)$/);
      const before = asked.length;
      await page.click('#wnQ');
      await page.keyboard.type('airship', { delay: 20 });
      await page.waitForTimeout(200);
      const found = await shown(page);
      assert.ok(found.length >= 3, 'airship versions: ' + found.length);
      for (const id of found) assert.match(await page.evaluate(id => document.getElementById(id).textContent.toLowerCase(), id), /airship/);
      assert.ok(await page.evaluate(() => document.querySelectorAll('#wnDate mark').length) >= found.length);
      assert.equal(page.url(), base + '/release-notes.html', 'the address does not change');
      assert.equal(asked.length, before, 'nothing is asked of any server while searching: ' + asked.slice(before).join(' '));
      await page.fill('#wnQ', 'zzqqxx'); await page.waitForTimeout(100);
      assert.equal(await page.isVisible('#wnNone'), true);
      await page.click('#wnX'); await page.waitForTimeout(100);
      assert.deepEqual(await shown(page), first);
      // New / Better / Fixed
      await page.click('[data-k="fixed"]'); await page.waitForTimeout(100);
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('#wnDate section:not(.wn-no)')].every(s => s.dataset.k === 'fixed')));
      await page.click('[data-k=""]');
      // the page fits a phone: nothing wider than the screen
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
});
test('done when 2 and 4 (browser): By theme shows 11 groups; an old #v link opens its group and marks the version', { skip: !chromium || !CHROME ? 'needs Chromium (CHROME_PATH)' : false }, async () => {
  await site(async (browser, base) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(base + '/release-notes.html');
    await page.waitForFunction(() => !document.getElementById('wnBar').hidden);
    await page.click('[data-view="theme"]');
    assert.equal(await page.isVisible('#wnDate'), false);
    const g = await page.evaluate(() => [...document.querySelectorAll('#wnTheme details.wn-g')].map(d => [d.dataset.th, d.querySelectorAll('section').length, d.open]));
    assert.equal(g.length, 11);
    for (const [th, n] of g) assert.equal(n, list.filter(h => h.themes.includes(th)).length, th);
    assert.equal(g.filter(x => x[2]).length, 1);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#wnTheme [id^="v"]').length), 0, 'copies carry no id');
    await page.goto(base + '/whats-new/moving-and-travel/');
    assert.equal(await page.title(), 'What is new in Moving and travel: Adventurers of Drenerics');
    const old = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await old.goto(base + '/release-notes.html#v0.6.123');
    await old.waitForFunction(() => document.getElementById('v0.6.123').classList.contains('wn-mark'));
    assert.ok(await old.evaluate(() => { const m = document.getElementById('v0.6.123'); return !m.hidden && m.closest('details').open; }));
    await old.waitForFunction(() => { const r = document.getElementById('v0.6.123').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }, null, { timeout: 5000 });
  });
});
test('done when 3 (browser): with JavaScript off, every version\'s lines are on the page', { skip: !chromium || !CHROME ? 'needs Chromium (CHROME_PATH)' : false }, async () => {
  await site(async (browser, base) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false }), page = await ctx.newPage();
    await page.goto(base + '/release-notes.html');
    const text = await page.evaluate(() => document.body.textContent);
    for (const h of list.slice(0, 40)) for (const l of h.items) assert.ok(text.includes(l), h.v);
    assert.equal(await page.isVisible('#wnBar'), false, 'no buttons that do nothing');
    await ctx.close();
  });
});
