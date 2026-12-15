// SPEC-119 part A (EPIC-13): the website in English, French and Spanish (scripts/site-lang.mjs, scripts/site-pages.mjs,
// www/site-lang.js, scripts/lang-pull.mjs, the translation job's sources).
// Run from the repository root:  node --test scripts/tests/site-lang.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as SL from '../site-lang.mjs';
import { SITE_PAGES, langPages, siteHeader, siteHead, sitemapXml, releaseNotesPage, gameHistory, verBefore, SITE } from '../site-pages.mjs';
import { siteLangFile } from '../lang-pull.mjs';
import * as L from '../../docs/functions/translate/logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const ON = ['fr', 'es'];
const files = Object.keys(SITE_PAGES).filter(f => SL.siteKind(f) && fs.existsSync(path.join(root, f)));
const pages = Object.fromEntries(files.map(f => [f, read(f)]));
// The English page as it is once languages are on: picker in the top bar, alternate links in the head
const block = (html, name, body) => { const a = `<!-- ${name} -->`, b = `<!-- /${name} -->`; return html.slice(0, html.indexOf(a) + a.length) + '\n' + body + '\n' + html.slice(html.indexOf(b)); };
const withOn = f => { const p = SITE_PAGES[f]; let h = block(pages[f], 'site-head', siteHead(p, pages[f], ON, true)); return block(h, 'site-header', siteHeader(p.current, p.path, ON, true)); };
// Made-up French: every line in capitals (tags kept)
const fake = en => Object.fromEntries(Object.entries(en).map(([k, v]) => [k, v.replace(/(^|>)([^<]*)/g, (m, a, t) => a + t.toUpperCase())]));

test('SPEC-119: the page is cut into lines: paragraphs, list items, headings, cells, buttons, titles and picture words; never scripts, notes or translate="no"', () => {
  const html = `<html lang="en"><head><title>A title</title><meta name="description" content="Words about it"></head><body>
<main><h1>Big words</h1><p>One <b>bold</b> line<p>An open paragraph
<ul><li>First</li><li>Second<ul><li>Inner</li></ul></li></ul>
<div class="row"><a class="btn" href="/x">A button</a><p>Beside it</p></div>
<img src="a.png" alt="A picture"><button aria-label="Close the box">X</button>
<script>const s = '<p>Not a line</p>';</script><!-- <p>a note</p> --><section translate="no"><p>Old words</p></section>
<p>${'Long sentence here. '.repeat(120)}</p></main></body></html>`;
  const t = SL.segments(html).map(s => s.text);
  for (const w of ['A title', 'Words about it', 'Big words', 'One <b>bold</b> line', 'An open paragraph', 'First', 'Inner', 'A button', 'Beside it', 'A picture', 'Close the box']) assert.ok(t.includes(w), w);
  assert.ok(!t.some(x => /Not a line|a note|Old words/.test(x)), 'scripts, notes and translate="no" stay out');
  assert.ok(!t.some(x => x.startsWith('Second<ul')), 'a list item holding a list is not one line');
  const long = t.filter(x => x.startsWith('Long sentence'));
  assert.ok(long.length >= 2 && long.every(x => x.length <= SL.LONG + 40), 'a very long paragraph is cut at the end of a sentence');
});

test('SPEC-119: www/lang/site-en.json holds every line of the translated pages (run node scripts/site-pages.mjs)', () => {
  const j = JSON.parse(read(SL.SITE_LINES_FILE));
  assert.deepEqual(j.lines, SL.siteLines(pages));
  const keys = Object.keys(j.lines);
  assert.ok(keys.length > 1000 && keys.every(k => /^(w|wg|wp|ps)\.[a-z0-9]+$/.test(k)));
  assert.ok(Object.values(j.lines).every(v => v.length <= 4000), 'the job takes lines of 4,000 characters at most');
  // kinds: children read the home page and the guide (tu / tú); policy and money pages are approved by a person
  assert.equal(SL.siteKind('www/help/playing/index.html'), 'w');
  assert.equal(SL.siteKind('www/privacy.html'), 'wp');
  assert.equal(SL.siteKind('www/help/purchases/index.html'), 'wp');
  assert.equal(SL.siteKind('www/help/parent-sign-up/index.html'), 'wp');
  assert.equal(SL.siteKind('www/help/budget/index.html'), 'wp');
  assert.equal(SL.siteKind('www/contact.html'), 'wg');
  for (const f of ['www/admin.html', 'www/store/index.html', 'www/unsubscribe.html', 'www/delete-my-data.html', 'www/404.html', 'www/how-to-play.html']) assert.equal(SL.siteKind(f), null, f);
  // every word of the main English pages is in a line (nothing left in English on a French page but names and numbers)
  for (const f of ['www/privacy.html', 'www/terms.html', 'www/help/index.html', 'www/contact.html']) {
    let left = '', at = 0, h = pages[f];
    for (const s of SL.segments(h)) { left += h.slice(at, s.start); at = s.end; }
    left = (left + h.slice(at)).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]*>/g, ' ');
    assert.doesNotMatch(left, /[A-Za-z]{3}/, f);
  }
});

test('SPEC-119: while no other language is on, the website is unchanged: no picker, no /fr/ or /es/ pages, no alternates', () => {
  assert.deepEqual(SL.SITE_LANGS_ON, [], 'the owner turns languages on for the website');
  for (const f of files) { assert.doesNotMatch(pages[f], /class="langs"|hreflang=|site-lang\.js/, f); }
  assert.ok(!fs.existsSync(path.join(root, 'www/fr')) && !fs.existsSync(path.join(root, 'www/es')));
  assert.doesNotMatch(read('www/sitemap.xml'), /dreneric\.com\/(fr|es)\//);
});

test('SPEC-119 done when 2 and 3: with French and Spanish on, every page has the picker, lang, its own address, alternates and links in its language', () => {
  const english = Object.fromEntries(files.map(f => [f, withOn(f)]));
  const fr = fake(SL.siteLines(english));
  const out = langPages(english, ON, l => l === 'fr' ? fr : {});
  assert.equal(Object.keys(out).length, files.length * 2);
  const h = out['www/fr/index.html'];
  assert.match(h, /<html lang="fr">/);
  assert.match(h, /<link rel="canonical" href="https:\/\/dreneric\.com\/fr\/">/);
  assert.match(h, /<link rel="alternate" hreflang="es" href="https:\/\/dreneric\.com\/es\/">/);
  assert.match(h, /<link rel="alternate" hreflang="x-default" href="https:\/\/dreneric\.com\/">/);
  assert.match(h, /<a href="\/fr\/help\/playing\/">HOW TO PLAY<\/a>/, 'top bar in French, linking to the French guide');
  assert.match(h, /<a href="\/parents">FOR PARENTS<\/a>/, 'pages not translated yet keep their address');
  assert.match(h, /href="\/fr\/help\/playing\/#grownups"|href="\/fr\/how-to-play\.html#grownups"/);
  assert.match(h, /<nav class="langs" aria-label="Language" translate="no">.*<a href="\/" hreflang="en" lang="en" data-lang="en">English<\/a><a href="\/fr\/" hreflang="fr" lang="fr" data-lang="fr" aria-current="true">Français<\/a><a href="\/es\/"/);
  assert.match(h, /<script defer src="\/site-lang\.js" data-langs="fr es"><\/script>/);
  // English fallback, line by line: Spanish has no lines yet
  assert.match(out['www/es/index.html'], /<html lang="es">[\s\S]*>How to play</);
  // the English page has the picker too, and each page's picker goes to the same page in the other language
  assert.match(english['www/privacy.html'], /<a href="\/fr\/privacy\.html" hreflang="fr"/);
  assert.match(out['www/fr/help/budget/index.html'], /<a href="\/help\/budget\/" hreflang="en"/);
  // the sitemap lists every language version
  const map = sitemapXml({}, ON);
  for (const p of ['/', '/fr/', '/es/', '/fr/help/playing/', '/es/privacy.html']) assert.ok(map.includes(`<loc>${SITE}${p}</loc>`), p);
  assert.ok(!map.includes('/fr/parents'));
  assert.deepEqual(JSON.parse(read('vercel.json')).redirects.find(r => r.source.startsWith('/:lang')), { source: '/:lang(fr|es)/how-to-play.html', destination: '/:lang/help/playing/', permanent: true });
  assert.match(read('www/site.css'), /\.langs\{/);
});

test('SPEC-119 part D: a policy page shows another language only when a person approved every line, and then says English is official', () => {
  const f = 'www/terms.html', english = { [f]: withOn(f) };
  const all = fake(SL.siteLines(english));
  const done = langPages(english, ['fr'], () => all)['www/fr/terms.html'];
  assert.match(done, /<p class="lang-note">THIS IS A CAREFUL TRANSLATION\. THE ENGLISH VERSION OF THIS PAGE IS THE OFFICIAL ONE\.<\/p>/);
  assert.match(done, /<h1>TERMS OF USE<\/h1>|<h1>TERMS/);
  // one policy line missing: the page stays English, with the line saying why (the top bar is still French)
  const some = { ...all }; delete some[Object.keys(all).find(k => k.startsWith('wp.') && /TERMS/.test(all[k]) && k !== SL.siteKey(...SL.SITE_EXTRA.official))];
  const held = langPages(english, ['fr'], () => some)['www/fr/terms.html'];
  assert.match(held, /<p class="lang-note">THIS PAGE IS IN ENGLISH UNTIL A PERSON HAS CHECKED ITS TRANSLATION\.<\/p>/);
  assert.doesNotMatch(held, /<h1>TERMS/);
  assert.match(held, />HOW TO PLAY</);
  // lang-pull keeps policy lines only with a person's approval; other lines when the AI check passed
  const en = { lines: { 'wp.a': 'Our rules.', 'wg.b': 'Help words.', 'wp.c': 'More rules.' } };
  const rows = [{ key: 'wp.a', en: 'Our rules.', text: 'Nos règles.', state: 'approved' }, { key: 'wg.b', en: 'Help words.', text: 'Mots d\'aide.', state: 'checked' }, { key: 'wp.c', en: 'More rules.', text: 'Plus de règles.', state: 'checked' }];
  assert.deepEqual(JSON.parse(siteLangFile('fr', en, rows)).lines, { 'wg.b': 'Mots d\'aide.', 'wp.a': 'Nos règles.' });
});

test('SPEC-119: release notes from before the website spoke French and Spanish stay English, with a line saying so', () => {
  assert.ok(verBefore('0.6.87', SL.SITE_LANG_FROM) && verBefore('0.6.288', '0.6.289') && !verBefore('0.6.289', '0.6.289') && verBefore('0.6.289', SL.SITE_LANG_FROM) && !verBefore('0.7.1', '0.6.300'));
  const list = [{ v: '0.9.1', date: '2026-12-15', kind: 'new', themes: ['world'], title: 'New', items: ['A new thing'] }, { v: '0.6.200', date: '2026-12-08', kind: 'fixed', themes: ['quests'], title: 'Old', items: ['An old thing'] }];
  const h = releaseNotesPage(list);
  assert.match(h, /<section id="v0\.9\.1" data-t="W">/);   // SPEC-161: notes are grouped; the class went (page weight)
  assert.match(h, /<section id="v0\.6\.200" translate="no" data-t="Q">/);
  const t = SL.segments(h).map(s => s.text);
  assert.ok(t.includes('A new thing') && !t.includes('An old thing'));
  const out = langPages({ 'www/release-notes.html': h }, ['fr'], () => fake(SL.siteLines({ 'www/release-notes.html': h })))['www/fr/release-notes.html'];
  assert.match(out, /<p class="lang-note">CHANGES MADE BEFORE THE GAME SPOKE FRENCH AND SPANISH ARE LISTED IN ENGLISH\.<\/p>/);
  assert.match(out, /A NEW THING/);
  assert.match(out, /An old thing/);
  assert.ok(gameHistory(read('build/prototype-3d-v7.html')).length > 100);
});

// www/site-lang.js in a made-up browser
function visit(pathname, langs, store = {}, on = 'fr es') {
  let went = null;
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const clicks = [];
  const ctx = { document: { currentScript: { getAttribute: () => on }, addEventListener: (k, f) => clicks.push(f) }, localStorage: ls,
    navigator: { languages: langs, language: langs[0] }, location: { pathname, replace: u => { went = u; } } };
  vm.runInNewContext(read('www/site-lang.js'), ctx);
  return { went, store, click: lang => clicks[0]({ target: { closest: () => ({ getAttribute: () => lang }) } }) };
}
test('SPEC-119 done when 1 and 2: the browser\'s language chooses on the first visit to the home page only, and a choice in the picker is kept', () => {
  assert.equal(visit('/', ['fr-CA', 'en']).went, '/fr/', 'French browser: French home page');
  assert.equal(visit('/', ['es-419']).went, '/es/');
  assert.equal(visit('/', ['de-DE', 'en-US']).went, null, 'German browser: English');
  assert.equal(visit('/', ['de-DE', 'fr']).went, '/fr/', 'the first language the site has');
  assert.equal(visit('/', ['en-GB', 'fr']).went, null, 'English first: English');
  assert.equal(visit('/es/help/playing/', ['fr']).went, null, 'an address that names a language is never moved');
  assert.equal(visit('/privacy.html', ['fr']).went, null, 'only the home page');
  assert.equal(visit('/', ['fr'], { 'site.lang.seen': '1' }).went, null, 'not on a later visit');
  assert.equal(visit('/', ['fr'], {}, '').went, null, 'not while French is off');
  // the picker's choice is kept and used on the next visit to the home page
  const v = visit('/fr/', ['fr']); v.click('es');
  assert.equal(v.store['site.lang'], 'es');
  assert.equal(visit('/', ['fr'], v.store).went, '/es/');
  const e = visit('/fr/', ['fr']); e.click('en');
  assert.equal(visit('/', ['fr'], e.store).went, null, 'English chosen: English');
});

test('SPEC-119: no IP address, no location, no location headers and nothing sent, ever, for the language', () => {
  const js = read('www/site-lang.js').replace(/\/\/.*$/gm, '');   // the code, without its notes
  assert.doesNotMatch(js, /fetch|XMLHttpRequest|sendBeacon|cookie|geo|timezone|Intl\b|ip\b/i);
  for (const f of ['middleware.js', 'scripts/site-lang.mjs', 'www/site-counts.js']) if (fs.existsSync(path.join(root, f))) assert.doesNotMatch(read(f), /x-vercel-ip|geolocation|request\.geo|cf-ipcountry/i, f);
});

test('SPEC-119: the translation job reads the website\'s lines; grown-up pages in vous / usted; policy lines are not game safety lines', () => {
  const ts = read('docs/functions/translate/index.ts');
  assert.match(ts, /'\/lang\/site-en\.json'/);
  for (const k of ['wg.x', 'wp.x']) assert.ok(L.GROWN_KEYS.test(k), k);
  assert.ok(!L.GROWN_KEYS.test('w.x'), 'the guide and home page are for children');
  assert.ok(!L.SAFETY_KEYS.test('wp.x'), 'the game\'s language switch does not wait for the paid check of the policy pages');
  assert.match(L.writerSystem('fr', ''), /Keys starting with w\., wg\. or wp\. are paragraphs of the game's website/);
  assert.match(read('scripts/lang-pull.mjs'), /site-' \+ lang \+ '\.json'/);
});
