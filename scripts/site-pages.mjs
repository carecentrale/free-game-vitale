// Builds the website's release notes page ("What is new") from the game's own list of changes (GAME_HISTORY in the game file,
// the same list Settings shows under "What has changed"). One source, two places, so the two cannot differ.
//   www/release-notes.html   written by this script: never edit it by hand
// Run after every new version:   node scripts/site-pages.mjs
// scripts/tests/site-pages.test.mjs fails when the page is out of date, and when the guide (www/how-to-play.html)
// does not carry the current version.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { glanceHtml } from '../www/glance.mjs';
import { SITE_PREVIEW, WN_PICTURES, wnPicFile } from './shots-list.mjs';   // SPEC-136: the link preview picture   // SPEC-084: the parents page's Example card, the same card as the portal's

import { SITE_LANGS_ON, SITE_LANG_FROM, SITE_LINES_FILE, siteLangFile, siteKind, siteLines, siteLinesJson, sitePicker, siteAlternates, SITE_LANG_TAG, translatePage, langPath, langFileOf } from './site-lang.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GAME_FILE = 'build/prototype-3d-v7.html';
export const NOTES_FILE = 'www/release-notes.html';

// ---- What is new, grouped (SPEC-161) ----
// The numbers of the page, together so the owner can ask for a change (not admin settings: the page is built at release time)
export const WN_WEEKS = 4;          // the last 4 weeks are one group each (This week, Last week, then the dates)
export const WN_PER_GROUP = 10;     // an open group shows 10 versions, then "Show 10 more"
export const WN_HIGHLIGHTS = 3;     // "Big new things this month": at most 3 cards
export const WN_PICS_FROM = '2026-11-01';   // every big version from this day on has a picture from the game (part C)
export const WN_PIC = { width: 1280, height: 720, kb: 80, totalKB: 4096 };   // each picture, and all of them together
export const WN_HTML_MAX = Math.round(143760 * 1.2);   // the page may grow 20% at most from the day SPEC-161 was built
export const WN_SCRIPT = 'www/whats-new.js', WN_SCRIPT_KB = 8;
// The kinds (one per version) and the 11 themes (one or two per version). A theme's id is what GAME_HISTORY holds; its slug is
// the address of its own page, /whats-new/<slug>/
export const WN_KINDS = { new: 'New', better: 'Better', fixed: 'Fixed' };
export const WN_KIND_KEY = { new: 'n', better: 'b', fixed: 'f' };   // short marks in the page (k-n, k-b, k-f)
export const WN_THEMES = [
  { id: 'heroes', key: 'H', slug: 'heroes-and-looks', name: 'Heroes and looks', desc: 'Making your hero, outfits, colours, capes, hats and how heroes look and move.' },
  { id: 'world', key: 'W', slug: 'the-world', name: 'The world', desc: 'The land, trees, weather, day and night, castles and roads.' },
  { id: 'creatures', key: 'C', slug: 'creatures-and-companions', name: 'Creatures and companions', desc: 'Monsters, dragons, birds, pets, castle folk, wanderers, Vital and Mirelo.' },
  { id: 'quests', key: 'Q', slug: 'quests-and-dungeons', name: 'Quests and dungeons', desc: 'Quests, missions, the dungeons of the Underhum, puzzle rooms and catapult ranges.' },
  { id: 'learning', key: 'L', slug: 'learning-and-quizzes', name: 'Learning and quizzes', desc: 'Quiz friends, maths and words levels, Teacher Mirelo, French, and facts about trees, birds and the sky.' },
  { id: 'travel', key: 'M', slug: 'moving-and-travel', name: 'Moving and travel', desc: 'Running, jumping, swimming, the map, waystones, waymarks, rafts and airships.' },
  { id: 'gems', key: 'G', slug: 'gems-market-and-trading', name: 'Gems, Market and trading', desc: 'Gems, the Gem Jar, castle stalls, merchants, trading posts and the Blacksmith.' },
  { id: 'together', key: 'P', slug: 'playing-together', name: 'Playing together', desc: 'Shared worlds, friends, team dungeons and playing safely with others.' },
  { id: 'grownups', key: 'A', slug: 'grown-ups-and-safety', name: 'Grown-ups and safety', desc: 'The grown-up PIN, the parent area and portal, limits, purchases and ratings.' },
  { id: 'settings', key: 'S', slug: 'settings-and-controls', name: 'Settings and controls', desc: 'Controls, game controllers, sound, music, languages and the game\'s settings.' },
  { id: 'website', key: 'X', slug: 'website-and-help', name: 'Website and help', desc: 'Changes to dreneric.com and the help centre.' },
];
export const WN_THEME = Object.fromEntries(WN_THEMES.map(t => [t.id, t]));
export const WN_THEME_KEY = Object.fromEntries(WN_THEMES.map(t => [t.key, t]));   // one letter per theme in the page (data-t)
export const wnThemeFile = t => `www/whats-new/${t.slug}/index.html`;
export const wnThemePath = t => `/whats-new/${t.slug}/`;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The list of versions from the game file: [{ v, title, items: [...], web: [...] }], newest first.
// `web` lines are for this page only: the game's Settings never shows them (0.6.130, SPEC-058: rating is for grown-ups).
export function gameHistory(game) {
  const start = game.indexOf('const GAME_HISTORY = [');
  const end = game.indexOf('\n];', start);
  if (start < 0 || end < 0) throw new Error('GAME_HISTORY was not found in the game file');
  const list = new Function('return ' + game.slice(start + 'const GAME_HISTORY = '.length, end + 2))();
  if (!Array.isArray(list) || !list.length) throw new Error('GAME_HISTORY is empty');
  for (const h of list) {
    if (!/^\d+\.\d+\.\d+$/.test(h.v) || !h.title || !Array.isArray(h.items) || !h.items.length) throw new Error('GAME_HISTORY has an entry with a missing version, title or items: ' + JSON.stringify(h).slice(0, 80));
    const p = historyProblem(h);
    if (p) throw new Error('GAME_HISTORY ' + h.v + ': ' + p);
  }
  for (let i = 1; i < list.length; i++) if (list[i].date > list[i - 1].date) throw new Error('GAME_HISTORY ' + list[i].v + ' has a later date than the newer ' + list[i - 1].v);
  return list;
}

// SPEC-161 part A: every version carries its release day (date), one kind (new, better or fixed), one or two themes, and
// big: true when it ships an approved spec that adds something players see
export function historyProblem(h) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date || '') || isNaN(Date.parse(h.date))) return 'date is missing (YYYY-MM-DD, the release day)';
  if (!WN_KINDS[h.kind]) return 'kind is missing (new, better or fixed)';
  if (!Array.isArray(h.themes) || h.themes.length < 1 || h.themes.length > 2 || h.themes.some(t => !WN_THEME[t]) || new Set(h.themes).size !== h.themes.length) return 'themes must be one or two of ' + WN_THEMES.map(t => t.id).join(', ');
  if ('big' in h && h.big !== true) return 'big is true or left out';
  return '';
}

// SPEC-115: the release note Google Play shows for a version (internal, closed testing and production): the version's
// "What has changed" lines for players (never the `web` lines), one a line. The build laptop's play-release.mjs reads
// docs/play/release-note.txt and refuses a note over 500 characters or one that promotes; scripts/tests/play-release.test.mjs
// checks the same before it gets there.
export const PLAY_NOTE_FILE = 'docs/play/release-note.txt';
export function playNote(list) { return list[0].items.join('\n') + '\n'; }

export function gameVersion(game) {
  const m = game.match(/const VERSION = '([^']+)'/);
  if (!m) throw new Error('VERSION was not found in the game file');
  return m[1];
}

// ---- One look for the whole website (SPEC-012) and link previews (SPEC-015) ----
// Every website page carries three blocks written by this script, so the top bar, the footer and the preview tags
// live in one place: <!-- site-head --> ... <!-- /site-head -->, <!-- site-header --> ... and <!-- site-footer --> ...
// scripts/tests/site-look.test.mjs fails when a page's blocks are out of date: run node scripts/site-pages.mjs.
// The site's one address (SPEC-055, 0.6.108: dreneric.com). The old Vercel address and
// www.dreneric.com send every visitor here (vercel.json). The game keeps its own copy as SHARE_URL (site-look test checks they match).
export const SITE = 'https://dreneric.com';
// The public contact address shown on the website (SPEC-055). Not the owner's sign-in account.
export const CONTACT_EMAIL = 'support@send.dreneric.com';   // since 6 Dec 2026 (Nick's choice); drenerics@gmail.com only sends the teacher emails
// The home page's Google Play badge shows only once the game is public on Google Play (SPEC-013). Internal testing: false.
export const PLAY_PUBLIC = false;
// address of each page, and which top-bar link it marks (null: none)
export const SITE_PAGES = {
  'www/index.html': { path: '/', current: null },
  'www/how-to-play.html': { path: '/how-to-play.html', current: 'how', redirect: true },   // vercel.json sends it to /help/playing/: never in the sitemap
  'www/release-notes.html': { path: '/release-notes.html', current: 'new' },
  'www/contact.html': { path: '/contact.html', current: 'contact' },
  'www/privacy.html': { path: '/privacy.html', current: null },
  'www/providers.html': { path: '/providers.html', current: null },   // service providers list (30 Nov 2026)
  'www/unsubscribe.html': { path: '/unsubscribe.html', current: null, noPreview: true },   // parent emails' unsubscribe page (30 Nov 2026)
  'www/terms.html': { path: '/terms.html', current: null },
  'www/teachers.html': { path: '/teachers.html', current: null },
  'www/delete-my-data.html': { path: '/delete-my-data.html', current: null, noindex: true },   // SPEC-010 (0.6.92); SPEC-102: noindex
  'www/404.html': { path: '/404.html', current: null, noPreview: true },
  'www/admin.html': { path: '/parents', current: 'parents' },   // SPEC-084: the parents page (and the parent portal once signed in), served at /parents
  'www/store/index.html': { path: '/store/', current: null, noCount: true },   // SPEC-029: the Drenerics Official Store (never linked from the game); SPEC-102: not counted
};
// 0.6.157 (SPEC-081): the How to play guide lives in the help centre (/help/playing/; /how-to-play.html sends visitors there),
// and Help is in the top bar and the footer of every page
export const TOP_LINKS = [['how', '/help/playing/', 'How to play'], ['new', '/release-notes.html', 'What is new'], ['parents', '/parents', 'For parents'], ['help', '/help/', 'Help'], ['contact', '/contact.html', 'Contact']];
// The footer line: "Made for children and families." until SPEC-013, then this (SPEC-013, owner 23 Nov 2026)
// SPEC-125 (EPIC-15, 0.6.230): the game is for ages 6 to 17 and their families
export const FOOTER_LINE = 'For ages 6 to 17 and their families.';
export const FOOTER_LINKS = [['/help/playing/', 'How to play'], ['/release-notes.html', 'What is new'], ['/help/', 'Help'], ['/privacy.html', 'Privacy'], ['/terms.html', 'Terms'], ['/help/refunds/', 'Refunds'], ['/store/', 'Store'], ['/contact.html', 'Contact']];   // 0.6.158 (SPEC-080): Refunds; SPEC-029: Store

// ---- The help centre (0.6.157, SPEC-081) ----
// One list of articles, www/data/help.json: the help home (/help/), Playing (/help/playing/: the How to play guide, copied
// from www/how-to-play.html, which is still the file written by hand), For grown-ups (/help/grown-ups/ and one page per
// article), and Contact (/help/contact/). Search runs in the page over an index written into it: nothing typed leaves the
// page. Popular comes from page-open counts (help_centre records, nothing about the visitor).
export const HELP_FILE = 'www/data/help.json';
export const GUIDE_FILE = 'www/how-to-play.html';
export const HELP_PLAYING = 'www/help/playing/index.html';
export function helpList() { return JSON.parse(fs.readFileSync(path.join(root, HELP_FILE), 'utf8')); }
export const helpShown = H => H.articles.filter(a => !a.hidden);
export const helpFile = p => 'www' + p + 'index.html';
const HELP = helpList();
for (const sec of HELP.sections) SITE_PAGES[helpFile(sec.path)] = { path: sec.path, current: sec.id === 'playing' ? 'how' : 'help' };
for (const a of helpShown(HELP)) SITE_PAGES[helpFile(a.path)] = { path: a.path, current: 'help' };
SITE_PAGES['www/help/index.html'] = { path: '/help/', current: 'help' };
for (const t of WN_THEMES) SITE_PAGES[wnThemeFile(t)] = { path: wnThemePath(t), current: 'new', theme: t.id };   // SPEC-161 part E
const linkify = t => esc(t).replace(/\b(dreneric\.com(\/[a-z0-9\-./#]*[a-z0-9\/])?)/g, (m, _a, p) => `<a href="${p || '/'}">${m}</a>`)
  .replace(/\b(support@send\.dreneric\.com)\b/g, '<a href="mailto:$1">$1</a>');
// SPEC-148: the line [[age-ratings-table]] is the table of every region, filled from the owner's setting by
// www/age-ratings.js; while the ratings are off (or before the setting is read) it says "Ratings coming soon."
export const RATINGS_TABLE = '[[age-ratings-table]]';
export const ratingsTable = () => '<div class="ar-help" data-age-table data-head="Where|Rating board|Rating"><p data-ar-soon>Ratings coming soon.</p><div data-ar-rows></div></div>\n';
export const helpPlain = lines => lines.filter(l => l !== RATINGS_TABLE);
// an article's text: paragraphs, and lines starting "- " as a list
export function helpText(lines) {
  let out = '', list = [];
  const flush = () => { if (list.length) { out += '<ul>' + list.map(l => `<li>${linkify(l)}</li>`).join('') + '</ul>\n'; list = []; } };
  for (const l of lines) { if (l.startsWith('- ')) list.push(l.slice(2)); else if (l === RATINGS_TABLE) { flush(); out += ratingsTable(); } else { flush(); out += `<p>${linkify(l)}</p>\n`; } }
  flush();
  return out;
}
// SPEC-102 part C: every indexed page's title is at most 60 characters and its description at most 155, counted as the
// reader sees them (after &amp; and the like). Long help titles drop the site name, then are cut at a word.
export const TITLE_MAX = 60, DESC_MAX = 155;
export function fitText(t, max) {
  t = String(t).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1), sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.!?-]+$/, '') + '…';
}
export function helpTitle(t) {
  for (const x of [t + ': Adventurers of Drenerics help', t + ' | Drenerics help', t]) if (x.length <= TITLE_MAX) return x;
  return fitText(t, TITLE_MAX);
}
export const helpDesc = t => fitText(String(t).replace(/^- /, ''), DESC_MAX);
const helpShell = (title, desc, body, script = '', fullTitle = '') => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(fullTitle || helpTitle(title))}</title>
<meta name="description" content="${esc(helpDesc(desc))}">
<!-- site-head -->
<!-- /site-head -->
</head>
<body>
<!-- site-header -->
<!-- /site-header -->
<main id="main" class="page help">
${body}
</main>
<!-- site-footer -->
<!-- /site-footer -->
${script}</body>
</html>
`;
const crumbs = (...c) => '<nav class="muted crumbs" aria-label="Where you are"><a href="/help/">Help</a>' + c.map(([u, t]) => u ? ` &rsaquo; <a href="${u}">${esc(t)}</a>` : ` &rsaquo; ${esc(t)}`).join('') + '</nav>';
// A page open, counted for Popular: the section and the article's id only (no visitor, no visit code)
const openScript = (sec, id) => `<script>
// help_centre record (SPEC-081): which help page was opened, nothing about the visitor
try { fetch('${'https://rsrmuruskjtnxqmzvmnl.supabase.co'}/rest/v1/game_events', { method: 'POST', keepalive: true, headers: { apikey: '${'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU'}', 'Content-Type': 'application/json', Prefer: 'return=minimal' },
  body: JSON.stringify({ kind: 'help_centre', version: 'web', detail: 'open ${sec} ${id}' }) }).catch(() => {}); } catch (e) {}
</script>
`;
// The search index: every shown article and every part of the guide, as plain words
export function helpIndex(H, guide) {
  const plain = h => h.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();
  const items = helpShown(H).map(a => ({ t: a.title, u: a.path, s: 'For grown-ups', x: plain(helpPlain(a.text).join(' ')) }));
  const re = /<h2 id="([a-z-]+)">(?:\d+\. )?([^<]*)<\/h2>([\s\S]*?)(?=<h2 id=|<\/main>)/g;
  for (const m of guide.matchAll(re)) items.push({ t: m[2], u: '/help/playing/#' + m[1], s: 'Playing', x: plain(m[3]).slice(0, 8000) });
  return items;
}
export function helpPages(H, guide) {
  const pages = {};
  const shown = helpShown(H), gu = H.sections.find(s => s.id === 'grownups'), con = H.sections.find(s => s.id === 'contact');
  // Home: three cards, Popular, Search help
  const cards = '<div class="cards help-cards">' + H.sections.map(s => `<a class="card" href="${s.path}"><b>${esc(s.name)}</b><div class="muted">${esc(s.line)}</div></a>`).join('') + '</div>';
  const first = shown.slice(0, 5).map(a => `<li><a href="${a.path}">${esc(a.title)}</a></li>`).join('');
  pages['www/help/index.html'] = helpShell('Help', 'Help for Adventurers of Drenerics: how to play, the parent portal, a one-on-one tutor for kids, the grown-up PIN, purchases, your data and how to reach us.',
    `  <h1>Help</h1>\n  ${cards}\n  <h2>Popular</h2>\n  <ol id="popular">${first}</ol>\n` +
    `  <h2>Search help</h2>\n  <form id="helpSearch" role="search" onsubmit="return false"><label for="helpQ">Search help</label> <input id="helpQ" type="search" autocomplete="off" style="font-size:16px;min-height:44px;max-width:360px;width:100%"></form>\n  <div id="helpFound" role="status"></div>`,
    `<script>
// Search runs here, in the page, over the index below: nothing typed is sent anywhere or kept (SPEC-081)
const INDEX = ${JSON.stringify(helpIndex(H, guide))};
function helpFind(q) {
  const words = String(q || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
  if (!words.length) return [];
  return INDEX.map(a => ({ a, n: words.filter(w => (a.t + ' ' + a.x).toLowerCase().includes(w)).length + words.filter(w => a.t.toLowerCase().includes(w)).length }))
    .filter(r => r.n >= words.length).sort((p, q2) => q2.n - p.n).slice(0, 12).map(r => r.a);
}
// one line of a list: a link and, after it, a grey word
function helpLi(u, t, s) {
  const li = document.createElement('li'), a = document.createElement('a');
  a.setAttribute('href', u); a.textContent = t; li.append(a);
  if (s) { const m = document.createElement('span'); m.className = 'muted'; m.textContent = ' ' + s; li.append(m); }
  return li;
}
document.getElementById('helpQ').addEventListener('input', e => {
  const q = e.target.value, found = helpFind(q), el = document.getElementById('helpFound');
  el.textContent = '';
  if (!q.trim()) return;
  if (!found.length) { el.innerHTML = '<p>Nothing found. Try another word, or see <a href="/help/contact/">Contact</a>.</p>'; return; }
  const ul = document.createElement('ul'); for (const a of found) ul.append(helpLi(a.u, a.t, a.s)); el.append(ul);
});
// Popular: the most opened help pages, counted without anything about the visitor (the owner's help_popular number)
const SHOWN = ${JSON.stringify(Object.fromEntries(shown.map(a => [a.id, [a.title, a.path]])))};
fetch('https://rsrmuruskjtnxqmzvmnl.supabase.co/rest/v1/rpc/help_popular', { method: 'POST', headers: { apikey: 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU', 'Content-Type': 'application/json' }, body: '{}' })
  .then(r => r.ok ? r.json() : null).then(rows => {
    const list = (rows || []).filter(r => SHOWN[r.id]);
    if (list.length) document.getElementById('popular').replaceChildren(...list.map(r => helpLi(SHOWN[r.id][1], SHOWN[r.id][0], '')));
  }).catch(() => {});
</script>
` + openScript('home', 'home'), 'Help centre: Adventurers of Drenerics');   // SPEC-102 part D
  // Playing: the How to play guide as it is
  pages[HELP_PLAYING] = guide.replace(/<title>[^<]*<\/title>/, '<title>How to play: Adventurers of Drenerics help</title>')
    // The crumbs go inside <main>: .guide is a two-column grid (side list, article), so a third child pushed the article under the side list (fixed 4 Dec 2026)
    .replace(/<main id="main"([^>]*)>/, '<main id="main"$1>\n<nav class="muted crumbs page" aria-label="Where you are"><a href="/help/">Help</a> &rsaquo; Playing</nav>')
    .replace('</body>', openScript('playing', 'guide') + '</body>');
  // For grown-ups: the list, and one page per article
  pages[helpFile(gu.path)] = helpShell(gu.name, 'Help for parents, guardians and teachers: the parent portal, the grown-up PIN, purchases, refunds and your data.',
    crumbs([null, gu.name]) + `\n  <h1>${esc(gu.name)}</h1>\n  <p>Short answers for parents, guardians and teachers. Can't find it? See <a href="/help/contact/">Contact</a>.</p>\n  <ul class="help-list">` +
    shown.filter(a => a.section === 'grownups').map(a => `<li><a href="${a.path}">${esc(a.title)}</a> <span class="muted">Last changed ${esc(a.changed)}</span></li>`).join('') + '</ul>', openScript('grownups', 'list'));
  for (const a of shown.filter(x => x.section === 'grownups'))
    // SPEC-102: an article may give its own search title (seoTitle) and description (desc), e.g. where its first line names ages
    pages[helpFile(a.path)] = helpShell(a.seoTitle || a.title, a.desc || a.text[0], crumbs([gu.path, gu.name], [null, a.title]) +
      `\n  <h1>${esc(a.title)}</h1>\n  <div class="muted">Last changed ${esc(a.changed)}</div>\n${helpText(a.text)}  <p class="muted">More help: <a href="${gu.path}">${esc(gu.name)}</a> · <a href="/help/contact/">Contact</a></p>`, openScript('grownups', a.id));
  // Contact
  pages[helpFile(con.path)] = helpShell(con.name, 'How to reach the Adventurers of Drenerics team, and what to include.',
    crumbs([null, con.name]) + `\n  <h1>${esc(con.name)}</h1>
  <p>Read the <a href="${gu.path}">For grown-ups</a> articles first; most answers are there.</p>
  <div class="card"><p style="margin:0"><b>Email:</b> <a href="mailto:support@send.dreneric.com">support@send.dreneric.com</a></p>
  <p style="margin:8px 0 0">Please include which game (the hero's name from the game), the device (phone, tablet or computer), and the reset code or Google Play order number if you have one. Never your child's real name.</p>
  <p style="margin:8px 0 0">Grown-ups can also send us a message from the game: Settings, Get help, Help for grown-ups.</p>
  <p class="muted" style="margin:8px 0 0">We usually reply within <span id="replyDays">3</span> working days.</p></div>
  <div class="card"><b>Children</b><p style="margin:6px 0 0">Ask a grown-up to write to us, or tell us from the game (Settings, Get help).</p></div>
  <p class="muted">Ideas and suggestions are welcome on the <a href="/contact.html">Contact page</a>.</p>`,
    `<script>
// The reply time is the owner's setting help_reply_days (Market prices, Help centre)
fetch('https://rsrmuruskjtnxqmzvmnl.supabase.co/rest/v1/market_settings?key=eq.help_reply_days&select=value', { headers: { apikey: 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU' } })
  .then(r => r.ok ? r.json() : []).then(rows => { const n = rows && rows[0] && Number(rows[0].value); if (n >= 1 && n <= 30) document.getElementById('replyDays').textContent = String(n); }).catch(() => {});
</script>
` + openScript('contact', 'contact'));
  for (const f of Object.keys(pages)) pages[f] = withSiteBlocks(f, pages[f]);
  return pages;
}

export function siteHeader(current, pagePath = '/', on = SITE_LANGS_ON, translated = false) {
  const picker = sitePicker(pagePath, 'en', on, translated);
  const links = TOP_LINKS.map(([k, href, label]) => `<li><a href="${href}"${k === current ? ' aria-current="page"' : ''}>${label}</a></li>`).join('');
  return `<a class="skip" href="#main">Skip to the page</a>
<header class="topbar"><div class="in">
  <a class="brand" href="/"><img src="/icon-96.png" alt="" width="44" height="44"><span>Adventurers of Drenerics</span></a>
  <nav class="desk" aria-label="Site"><ul class="links">${links}</ul></nav>
  <details class="menu"><summary>Menu</summary><nav aria-label="Site"><ul class="links">${links}</ul></nav></details>
  ${picker ? picker + '\n  ' : ''}${current === 'parents' ? '<a class="btn btn-line signin" href="#signin" data-ltap="top_signin">Sign in</a>\n  ' : ''}<a class="btn btn-play" href="/play/">Play</a>
</div></header>`;
}

// SPEC-029: the footer's Store link is on every website page except the home page (SPEC-029: "the home page and the game
// show no ads and no store") and the pages the game opens (the help centre and the parents page, from the Android app
// too): nothing the app opens links to the website store (Google Play's payments rule)
export const STORE_LINK = '/store/';
export const footerHasStore = p => !!p && p !== '/' && !p.startsWith('/help/') && p !== '/parents';
// SPEC-102: on counted pages the footer also holds the Google Play badge and "Website statistics" (both hidden until
// www/site-counts.js shows them: the badge while play_listing_live is on, the link while Google Analytics is on).
export function siteFooter(pagePath, page) {
  const links = FOOTER_LINKS.filter(([href]) => href !== STORE_LINK || footerHasStore(pagePath));
  const counted = COUNTED(page);
  return `<footer class="foot"><div class="in">
  <ul>${links.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}${counted ? '<li data-site-stats hidden><a href="#website-statistics">Website statistics</a></li>' : ''}</ul>
  <p>${FOOTER_LINE}</p>${counted ? '\n  ' + playBadge('footer') + '\n  ' + ageRatingsBlock() : ''}
</div></footer>`;
}

// ---- SPEC-148: the official age ratings of the Google Play app ----
// In the footer of every counted page, hidden until www/site-counts.js reads the owner's setting (only while ratings_on is
// on) and www/age-ratings.js fills the icons. The words around the icons are here, in the page, so the website's
// translations cover them; ratings and descriptors come from the setting in the board's own words. Pages without the
// counter (the game, unsubscribe, delete-my-data, 404, the store) show no ratings.
export const RATINGS_TAG = '<script defer src="/age-ratings.js"></script>';
export const RATINGS_TITLE = 'Age ratings for the Google Play app';
export const RATINGS_LINK = ['/help/age-ratings/', 'What do these ratings mean? · All countries'];
export const RATINGS_REGIONS = [['us_ca', 'US and Canada'], ['europe', 'Europe'], ['germany', 'Germany'], ['australia', 'Australia'],
  ['brazil', 'Brazil'], ['other', 'Other countries'], ['korea', 'South Korea'], ['taiwan', 'Taiwan'], ['saudi', 'Saudi Arabia'],
  ['indonesia', 'Indonesia'], ['russia', 'Russia']];
export const ratingsWords = () => `<ul class="ar-words" hidden data-ar-words>${RATINGS_REGIONS.map(([id, t]) => `<li data-r="${id}">${t}</li>`).join('')}</ul>`;
export const ageRatingsBlock = () => `<div class="age-ratings" data-age-ratings hidden><p class="ar-title">${RATINGS_TITLE}</p><ul class="ar-list" data-ar-list></ul><p class="ar-more"><a href="${RATINGS_LINK[0]}">${esc(RATINGS_LINK[1])}</a></p>${ratingsWords()}</div>`;

// ---- SPEC-102: search-friendly pages, visit counts and the Google Play badge ----
// A page is counted (PostHog since SPEC-149, and Google Analytics only while the owner turned it on and after a grown-up's
// yes) only if it is an indexed website page and not the store: never unsubscribe, delete-my-data, 404, the redirected
// /how-to-play.html, /play/ or the app. www/site-counts.js decides at run time (dreneric.com only, never in the app).
export const COUNTED = page => !!page && !page.noPreview && !page.noindex && !page.redirect && !page.noCount;
export const INDEXED = page => !!page && !page.noPreview && !page.noindex && !page.redirect;
export const COUNTER_TAG = '<script defer src="/site-counts.js" data-count="1"></script>';
export const PLAY_BADGE_IMG = '/badges/google-play-en.png';   // Google's official badge artwork (docs/ASSETS.md)
export const playBadge = where => `<span class="play-badge" data-play-badge hidden><a href="https://play.google.com/store/apps/details?id=com.drenerics.adventurers&amp;referrer=utm_source%3Ddreneric_site" data-where="${where}"><img src="${PLAY_BADGE_IMG}" alt="Get it on Google Play" width="646" height="250"></a></span>`;
// Organization and WebSite (part C). The app's VideoGame and MobileApplication are added when Vercel builds the site (scripts/site-tags.mjs)
// only while play_listing_live is on. No ratings or reviews made up by us.
export const HOME_LD = [
  { '@context': 'https://schema.org', '@type': 'Organization', name: 'Adventurers of Drenerics', url: 'https://dreneric.com/',
    logo: 'https://dreneric.com/logo.png', email: 'support@send.dreneric.com',
    contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: 'support@send.dreneric.com' } },
  { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Adventurers of Drenerics', url: 'https://dreneric.com/' },
];

// Tab icon and link preview tags. They only describe the page: they load nothing and name only the site's own address.
// SPEC-102: noindex where the page must not be found by search, the home page's structured data, and the counter's loader.
export function siteHead(page, html, on = SITE_LANGS_ON, translated = false) {
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || 'Adventurers of Drenerics';
  const desc = (html.match(/<meta name="description" content="([^"]*)">/) || [])[1] || '';
  const icons = `<link rel="stylesheet" href="/site.css">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" type="image/png" href="/icon-96.png" sizes="96x96">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
  if (page.noPreview) return icons + '\n<meta name="robots" content="noindex">';
  // SPEC-161: a theme page's preview is its newest picture from the game (read from the game's history when not set yet)
  if (page.theme && !page.preview) page.preview = wnThemePreview(WN_THEME[page.theme], gameHistory(fs.readFileSync(path.join(root, GAME_FILE), 'utf8')));
  const pv = page.preview || SITE_PREVIEW;
  const extra = (page.noindex ? '\n<meta name="robots" content="noindex">' : '') +
    (page.path === '/' ? '\n' + HOME_LD.map(o => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n') : '') +
    (COUNTED(page) ? '\n' + RATINGS_TAG + '\n' + COUNTER_TAG : '') +
    // SPEC-119: the page in the other languages that are on, and the picker's helper
    (translated && on.length ? '\n' + siteAlternates(SITE, page.path, on) : '') + (on.length ? '\n' + SITE_LANG_TAG(on) : '');
  return icons + `
<link rel="canonical" href="${SITE}${page.path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Adventurers of Drenerics">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${SITE}${page.path}">
<meta property="og:image" content="${SITE}/${pv.file}">
<meta property="og:image:type" content="${pv.type}">
<meta property="og:image:width" content="${pv.width}">
<meta property="og:image:height" content="${pv.height}">
<meta property="og:image:alt" content="${esc(pv.alt.en)}">
<meta name="twitter:card" content="summary_large_image">` + extra;
}

const block = (html, name, body) => {
  const a = `<!-- ${name} -->`, b = `<!-- /${name} -->`;
  const i = html.indexOf(a), j = html.indexOf(b);
  if (i < 0 || j < i) throw new Error('missing ' + a);
  return html.slice(0, i + a.length) + '\n' + body + '\n' + html.slice(j);
};
// A page with its three blocks brought up to date
export function withSiteBlocks(file, html) {
  const page = SITE_PAGES[file];
  if (!page) throw new Error('not a website page: ' + file);
  const tr = !!siteKind(file);
  html = block(html, 'site-head', siteHead(page, html, SITE_LANGS_ON, tr));
  html = block(html, 'site-header', siteHeader(page.current, page.path, SITE_LANGS_ON, tr));
  return block(html, 'site-footer', siteFooter(page.path, page));
}

// ---- The parents page (SPEC-084): www/admin.html at /parents ----
// Three blocks written from the lists, so the page is readable without its code and cannot differ from the portal:
// the Example card (www/glance.mjs, with portal.json's made-up numbers), the portal's parts with their pictures
// (portal.json's parts and each row's "landing" line; Support is added by the page only while offers are on) and the
// common questions (help.json's article parents-page). The page is copied to build/admin.html.
export const PARENTS_FILE = 'www/admin.html';
export const PARENTS_PICS = ['home', 'activity', 'limits', 'learning', 'account'];
export function parentsExample(list) {
  return glanceHtml(list.glance, list.glance.example, { example: true, id: 'example' });
}
export function parentsPortal(list) {
  const parts = list.parts.filter(p => !p.when);
  const alt = { home: 'The parent portal\'s Home: the at-a-glance card and the first set-up, with made-up numbers',
    activity: 'Activity: gems earned and spent, with made-up numbers', limits: 'Limits and safety: switches for playing together, trading and gem limits',
    learning: 'Learning: maths and words levels and the quiz report, with made-up numbers', account: 'Account: sign-in, cloud save and change history' };
  return `<p class="muted" id="lpartsLine" data-six="${esc(list.landing.six)}">${esc(list.landing.five)}</p>\n<div class="lparts">\n` + parts.map(p => {
    const rows = list.rows.filter(r => r.part === p.id && r.landing && (!r.where || r.where.includes('web')));
    const pic = PARENTS_PICS.includes(p.id) ? `<picture><source srcset="/parents/${p.id}-dark.webp" media="(prefers-color-scheme: dark)"><img src="/parents/${p.id}.webp" alt="${esc(alt[p.id] || p.name)}" width="640" height="400" loading="lazy"></picture>` : '';
    return `<div class="lpart" data-lportal="${p.id}"><h3>${esc(p.name)}</h3><p>${esc(p.line)}</p>${pic}` +
      (rows.length ? `<ul>${rows.map(r => `<li data-row="${r.id}">${esc(r.landing)}</li>`).join('')}</ul>` : '') + '</div>';
  }).join('\n') + '\n</div>';
}
export function parentsQuestions(help) {
  const a = help.articles.find(x => x.id === 'parents-page');
  return '<div class="lqs">\n' + a.text.filter(t => /\? /.test(t)).map((t, i) => {
    const k = t.indexOf('? ');
    return `<details data-q="q${i + 1}"><summary>${esc(t.slice(0, k + 1))}</summary><p>${esc(t.slice(k + 2))}</p></details>`;
  }).join('\n') + '\n</div>';
}
export function withParentsBlocks(html) {
  const list = JSON.parse(fs.readFileSync(path.join(root, 'www/data/portal.json'), 'utf8'));
  html = block(html, 'parents-example', parentsExample(list));
  html = block(html, 'parents-portal', parentsPortal(list));
  return block(html, 'parents-questions', parentsQuestions(helpList()));
}

// The three newest versions, for the home page's "What is new" (SPEC-013). Written between
// <!-- whats-new --> and <!-- /whats-new --> from the same list as the release notes, so the two cannot differ.
export function whatsNewList(list) {
  return '<ul class="news">' + list.slice(0, 3).map(h =>
    `<li><a href="/release-notes.html#v${esc(h.v)}"><span class="ver">${esc(h.v)}</span> <b>${esc(h.title)}</b></a></li>`).join('') + '</ul>';
}
export function withWhatsNew(html, list) { return block(html, 'whats-new', whatsNewList(list)); }

// ---- The guide's groups (SPEC-014) ----
// The groups live in one place in www/how-to-play.html, in the comment <!-- guide-groups ... -->, one line each:
// "Group name: id, id, id". This script makes the list on the left and the phone's "Jump to a part" box from it.
export function guideGroups(guide) {
  const m = guide.match(/<!-- guide-groups\n([\s\S]*?)-->/);
  if (!m) throw new Error('the guide has no <!-- guide-groups --> block');
  return m[1].split('\n').filter(l => /^[A-Z][^:]*: /.test(l)).map(l => {
    const [name, ids] = l.split(': ');
    return { name: name.trim(), ids: ids.split(',').map(x => x.trim()).filter(Boolean) };
  });
}
// Every part of the guide: [{ id, title }] in page order, title without its number
export function guideParts(guide) {
  return [...guide.matchAll(/<h2 id="([a-z-]+)">(?:\d+\. )?([^<]*)<\/h2>/g)].map(m => ({ id: m[1], title: m[2] }));
}
// Problems with the groups: a part in no group or in two, a group that is empty, an id with no part
export function guideGroupProblems(guide) {
  const groups = guideGroups(guide), parts = guideParts(guide), problems = [];
  const seen = new Map();
  for (const g of groups) {
    if (!g.ids.length) problems.push('the group "' + g.name + '" is empty');
    for (const id of g.ids) {
      if (seen.has(id)) problems.push('the part "' + id + '" is in two groups: ' + seen.get(id) + ' and ' + g.name);
      seen.set(id, g.name);
      if (!parts.some(p => p.id === id)) problems.push('the group "' + g.name + '" names a part that is not on the page: ' + id);
    }
  }
  for (const p of parts) if (!seen.has(p.id)) problems.push('the part "' + p.id + '" (' + p.title + ') is in no group');
  return problems;
}
function guideListHtml(guide) {
  const titles = Object.fromEntries(guideParts(guide).map(p => [p.id, p.title]));
  return guideGroups(guide).map(g => `<h2>${esc(g.name)}</h2><ol>` +
    g.ids.map(id => `<li><a href="#${id}">${esc(titles[id] || id)}</a></li>`).join('') + '</ol>').join('\n');
}
// The guide with its numbers, side list and phone box brought up to date
export function withGuideLists(guide) {
  const problems = guideGroupProblems(guide);
  if (problems.length) throw new Error('guide groups: ' + problems.join('; '));
  let n = 0;
  guide = guide.replace(/<h2 id="([a-z-]+)">(?:\d+\. )?/g, (_, id) => `<h2 id="${id}">${++n}. `);
  const list = guideListHtml(guide);
  guide = block(guide, 'guide-list', `<nav class="side" aria-label="Parts of the guide">\n${list}\n</nav>`);
  return block(guide, 'guide-jump', `<details class="jump"><summary>Jump to a part</summary><div>\n${list}\n</div></details>`);
}

// The whole release notes page ("What is new" everywhere, owner 23 Nov 2026; the address stays /release-notes.html)
// SPEC-119: release notes from before the website spoke French and Spanish stay English
export const verBefore = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false; };
// ---- SPEC-161: the page grouped by date and by theme, with pictures, kinds and a search in the page ----
// Every note is in the page as written here (folds are <details>, so the words are there with JavaScript off); /whats-new.js
// only shows, hides and moves what is already on the page. Nothing typed in its search leaves the browser.
const DAY = 864e5;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayT = s => Date.parse(s + 'T00:00:00Z');
const ymd = t => new Date(t).toISOString().slice(0, 10);
const mondayOf = t => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
export const wnDay = s => { const d = new Date(dayT(s)); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export function wnRange(a, b) {
  const x = new Date(a), y = new Date(b);
  if (x.getUTCFullYear() !== y.getUTCFullYear()) return `${wnDay(ymd(a))} to ${wnDay(ymd(b))}`;
  if (x.getUTCMonth() !== y.getUTCMonth()) return `${x.getUTCDate()} ${MON[x.getUTCMonth()]} to ${y.getUTCDate()} ${MON[y.getUTCMonth()]} ${y.getUTCFullYear()}`;
  return `${x.getUTCDate()} to ${y.getUTCDate()} ${MON[y.getUTCMonth()]} ${y.getUTCFullYear()}`;
}
const versions = n => n === 1 ? '1 version' : n + ' versions';
// The groups of By date, newest first: the last WN_WEEKS weeks (Monday to Sunday) counted from the newest version's day (the
// day the page is built), then each earlier month of that year, then one group per earlier year
export function wnDateGroups(list) {
  const ref = dayT(list[0].date), w0 = mondayOf(ref), year = new Date(ref).getUTCFullYear(), out = [];
  for (const h of list) {
    const t = dayT(h.date), d = new Date(t), k = Math.round((w0 - mondayOf(t)) / (7 * DAY));
    let id, label;
    if (k < WN_WEEKS) { id = 'wk' + k; label = k === 0 ? 'This week' : k === 1 ? 'Last week' : wnRange(mondayOf(t), mondayOf(t) + 6 * DAY); }
    else if (d.getUTCFullYear() === year) { id = 'm' + h.date.slice(0, 7); label = MONTH[d.getUTCMonth()] + ' ' + year; }
    else { id = 'y' + d.getUTCFullYear(); label = String(d.getUTCFullYear()); }
    const g = out[out.length - 1];
    if (g && g.id === id) g.list.push(h); else out.push({ id, label, list: [h] });
  }
  return out;
}
// "Most changed": the group's three biggest themes (ties in the order of WN_THEMES)
export function wnMostChanged(list) {
  const n = {};
  for (const h of list) for (const t of h.themes) n[t] = (n[t] || 0) + 1;
  return WN_THEMES.filter(t => n[t.id]).sort((a, b) => n[b.id] - n[a.id]).slice(0, 3).map(t => t.name);
}
export const wnPicOf = v => WN_PICTURES.find(r => r.v === v);
const wnImg = (r, alt) => `<img src="/${wnPicFile(r.v)}" alt="${esc(alt)}" width="${WN_PIC.width}" height="${WN_PIC.height}" loading="lazy">`;
// One version, as light as it can be (part E: the page grows 20% at most): the date is a <time> with the day (/whats-new.js
// writes it in words, in the page's language), the kind one short mark, the themes one letter each in data-t (the script
// adds the theme links from them; theme pages have them written in). Older notes stay English (SPEC-119): translate="no" on
// the whole note, or, when it has a picture, on its title and lines only, so the picture's words are translated.
// tags: the theme links written into the page (theme pages)
export function wnEntry(h, tags = false) {
  const old = verBefore(h.v, SITE_LANG_FROM), pic = wnPicOf(h.v), no = ' translate="no"';
  const t = tags ? h.themes.map(x => ` <a href="${wnThemePath(WN_THEME[x])}">${esc(WN_THEME[x].name)}</a>`).join('') : '';
  return `<section id="v${esc(h.v)}"${old && !pic ? no : ''} data-t="${h.themes.map(x => WN_THEME[x].key).join('')}"><h3${old && pic ? no : ''}><span>${esc(h.v)}</span> ${esc(h.title)}</h3>` +
    `<p><time>${h.date}</time> <b class="k-${WN_KIND_KEY[h.kind]}">${WN_KINDS[h.kind]}</b>${t}</p>${pic ? wnImg(pic, pic.alt) : ''}` +
    `<ul${old && pic ? no : ''}>${[...(Array.isArray(h.web) ? h.web : []), ...h.items].map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>\n`;
}
// The page as it was before SPEC-161 (every version open, one after another), for the size rule of part E: the new page may
// be at most 20% bigger than the old page would be for the same versions
export function oldNotesSize(list) {
  return Buffer.byteLength(list.map(h => `  <section class="note" id="v${esc(h.v)}"${verBefore(h.v, SITE_LANG_FROM) ? ' translate="no"' : ''}>\n    <h2><span class="ver">${esc(h.v)}</span> ${esc(h.title)}</h2>\n    <ul>\n` +
    [...(Array.isArray(h.web) ? h.web : []), ...h.items].map(i => `      <li>${esc(i)}</li>\n`).join('') + '    </ul>\n  </section>\n').join('')) + 4400;   // 4400: the old page's head, top bar, title and footer
}
// Big new things this month: the newest big versions of the newest version's month that have their picture
export function wnHighlights(list) {
  const m = list[0].date.slice(0, 7);
  return list.filter(h => h.big && h.date.slice(0, 7) === m && wnPicOf(h.v)).slice(0, WN_HIGHLIGHTS);
}
export function wnThemeCounts(list) {
  return WN_THEMES.map(t => { const l = list.filter(h => h.themes.includes(t.id)); return { t, n: l.length, newest: l[0] ? l[0].date : null }; });
}

export function releaseNotesPage(list) {
  const groups = wnDateGroups(list), hi = wnHighlights(list);
  const date = groups.map((g, i) => `<details class="wn-g" id="${g.id}"${i === 0 ? ' open' : ''}><summary><h2>${esc(g.label)}</h2> <span class="wn-c">${versions(g.list.length)}</span> <span class="wn-mc">Most changed: ${esc(wnMostChanged(g.list).join(', '))}</span></summary>\n` +
    g.list.map(h => wnEntry(h)).join('') + '</details>\n').join('');
  const counts = wnThemeCounts(list).filter(c => c.n), first = counts.slice().sort((a, b) => (b.newest > a.newest) - (b.newest < a.newest))[0];
  const theme = counts.map(c => `<details class="wn-g" data-th="${c.t.id}" data-key="${c.t.key}" data-u="${wnThemePath(c.t)}"${c === first ? ' open' : ''}><summary><h2>${esc(c.t.name)}</h2> <span class="wn-c">${versions(c.n)}</span> <span class="wn-mc">Newest: ${wnDay(c.newest)}</span></summary>` +
    `<p class="wn-tp"><a href="${wnThemePath(c.t)}">Every change in ${esc(c.t.name)}</a></p></details>\n`).join('');
  const cards = hi.length ? `<section class="wn-hi" aria-labelledby="wnHi"><h2 id="wnHi">Big new things this month</h2><div class="wn-cards">` +
    hi.map(h => `<a class="wn-card" href="#v${esc(h.v)}">${wnImg(wnPicOf(h.v), '')}<b>${esc(h.title)}</b> <span class="muted">${esc(h.v)}, ${wnDay(h.date)}</span></a>`).join('') + '</div></section>\n' : '';
  const sw = (label, key, items) => `<div class="wn-sw" role="group" aria-label="${label}">` + items.map(([v, t], i) => `<button type="button" data-${key}="${v}" aria-pressed="${i === 0}">${t}</button>`).join('') + '</div>';
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>What is new: Adventurers of Drenerics</title>
<meta name="description" content="What has changed in each version of Adventurers of Drenerics, by date or by theme, with a picture for each big update.">
<!-- site-head -->
<!-- /site-head -->
</head>
<body>
<!-- site-header -->
<!-- /site-header -->
<main id="main" class="page wn">
  <h1>What is new</h1>
  <div class="muted">Adventurers of Drenerics. What has changed in each version. The newest version is ${esc(list[0].v)}, from ${wnDay(list[0].date)}.</div>
  <p>New to the game, or looking for how something works? Read <a href="/how-to-play.html">How to play</a>.</p>
${cards}<div class="wn-bar" id="wnBar" hidden>${sw('Show the changes', 'view', [['date', 'By date'], ['theme', 'By theme']])}${sw('Kind of change', 'k', [['', 'All'], ...Object.entries(WN_KINDS)])}
<div class="wn-find" role="search"><label for="wnQ">Find a change</label><input id="wnQ" type="search" placeholder="Find a change, for example: airship" autocomplete="off" spellcheck="false"><button type="button" id="wnX" aria-label="Clear the search" hidden>&times;</button></div>
<div role="status"><p id="wnNone" hidden>Nothing found for that. Try another word.</p></div></div>
<ul id="wnWords" hidden><li data-w="more">Show 10 more</li><li data-w="open">Open</li><li data-w="fold">Fold</li></ul>
<div id="wnDate">
${date}</div>
<div id="wnTheme" hidden>
${theme}</div>
</main>
<!-- site-footer -->
<!-- /site-footer -->
<script defer src="/whats-new.js"></script>
</body>
</html>
`;
  return withSiteBlocks(NOTES_FILE, page);
}

// One theme's own page (part E): every version of the theme, newest first, grouped by month, with its own title and
// description; its link preview picture is the theme's newest picture from the game
export function wnThemeTitle(t) {
  for (const x of [`What is new in ${t.name}: Adventurers of Drenerics`, `What is new in ${t.name} | Drenerics`]) if (x.length <= TITLE_MAX) return x;
  return fitText(`What is new in ${t.name}`, TITLE_MAX);
}
export function wnThemePreview(t, list) {
  const h = list.find(x => x.themes.includes(t.id) && wnPicOf(x.v));
  return h ? { file: wnPicFile(h.v), width: WN_PIC.width, height: WN_PIC.height, type: 'image/webp', alt: { en: wnPicOf(h.v).alt } } : null;
}
export function wnThemePage(t, list) {
  const l = list.filter(h => h.themes.includes(t.id));
  const months = [];
  for (const h of l) { const m = h.date.slice(0, 7), g = months[months.length - 1]; if (g && g.m === m) g.list.push(h); else months.push({ m, list: [h] }); }
  const body = months.map(g => `<h2>${MONTH[Number(g.m.slice(5)) - 1]} ${g.m.slice(0, 4)}</h2>\n` + g.list.map(h => wnEntry(h, true)).join('')).join('');
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(wnThemeTitle(t))}</title>
<meta name="description" content="${esc(fitText(`What has changed in ${t.name} in Adventurers of Drenerics, newest first. ${t.desc}`, DESC_MAX))}">
<!-- site-head -->
<!-- /site-head -->
</head>
<body>
<!-- site-header -->
<!-- /site-header -->
<main id="main" class="page wn">
  <nav class="muted crumbs" aria-label="Where you are"><a href="/release-notes.html">What is new</a> &rsaquo; ${esc(t.name)}</nav>
  <h1>What is new in ${esc(t.name)}</h1>
  <p>${esc(t.desc)}</p>
  <p class="muted">${versions(l.length)}, the newest from ${l.length ? wnDay(l[0].date) : ''}. <a href="/release-notes.html">See every change, by date or by theme</a></p>
${body}</main>
<!-- site-footer -->
<!-- /site-footer -->
</body>
</html>
`;
  SITE_PAGES[wnThemeFile(t)].preview = wnThemePreview(t, list);
  return withSiteBlocks(wnThemeFile(t), page);
}
export function wnThemePages(list) { return Object.fromEntries(WN_THEMES.map(t => [wnThemeFile(t), wnThemePage(t, list)])); }
// sitemap.xml: the main page's lastmod is the newest version's day, each theme page's the newest day of its theme
export function wnSitemapDates(list) {
  const out = { '/release-notes.html': list[0].date };
  for (const c of wnThemeCounts(list)) if (c.newest) out[wnThemePath(c.t)] = c.newest;
  return out;
}

// ---- robots.txt and sitemap.xml (SPEC-055): every website page with a preview, never /admin.html ----
// SPEC-102 part C: only pages that answer 200 with no redirect and are not noindex, each with <lastmod>: the day of the
// page file's last change in git (today for a file changed but not yet committed). Where git cannot tell (a shallow
// copy, as in CI), the date already in www/sitemap.xml is kept, so the file never changes by itself.
export function robotsTxt() {
  return `User-agent: *\nDisallow: /admin.html\n\nSitemap: ${SITE}/sitemap.xml\n`;
}
export const sitemapPages = () => Object.entries(SITE_PAGES).filter(([, p]) => INDEXED(p));
export function sitemapDatesNow() {
  const out = {};
  try { const m = fs.readFileSync(path.join(root, 'www/sitemap.xml'), 'utf8'); for (const x of m.matchAll(/<loc>([^<]+)<\/loc><lastmod>([0-9-]{10})<\/lastmod>/g)) out[x[1].slice(SITE.length)] = x[2]; } catch (e) {}
  return out;
}
export function sitemapDatesGit(files) {
  const out = {};
  let shallow = true;
  try { shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: root, encoding: 'utf8' }).trim() !== 'false'; } catch (e) {}
  if (shallow) return out;
  const today = new Date().toISOString().slice(0, 10);
  for (const [file, p] of files) {
    try {
      const dirty = execFileSync('git', ['status', '--porcelain', '--', file], { cwd: root, encoding: 'utf8' }).trim();
      const d = dirty ? today : execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: root, encoding: 'utf8' }).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out[p.path] = d;
    } catch (e) {}
  }
  return out;
}
// A help article's own "Last changed" day, for a new page git cannot date yet (a shallow copy, SPEC-161: /help/whats-new/)
export function helpSitemapDates(H = HELP) {
  const out = {};
  for (const a of helpShown(H)) { const t = Date.parse(a.changed + ' UTC'); if (!isNaN(t)) out[a.path] = new Date(t).toISOString().slice(0, 10); }
  return out;
}
export function sitemapXml(dates = sitemapDatesNow(), on = SITE_LANGS_ON) {
  const urls = sitemapPages().flatMap(([f, p]) => ['en', ...(siteKind(f) ? on : [])].map(l => `  <url><loc>${SITE}${langPath(l, p.path)}</loc>${dates[p.path] ? `<lastmod>${dates[p.path]}</lastmod>` : ''}</url>`));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

// ---- SPEC-119: the website in other languages ----
// pages: { file: English html } of every website page; linesOf(lang): that language's lines ({ key: text }).
// Returns { file: html } for /fr/ and /es/ copies of the pages that are translated, for every language in `on`.
export function langPages(pages, on = SITE_LANGS_ON, linesOf = () => ({})) {
  const files = Object.keys(pages).filter(f => siteKind(f) && SITE_PAGES[f]);
  const paths = new Set([...files.map(f => SITE_PAGES[f].path), '/how-to-play.html']);   // vercel.json sends /fr/how-to-play.html to /fr/help/playing/
  const out = {};
  for (const lang of on) {
    const lines = linesOf(lang) || {};
    for (const f of files) out[langFileOf(lang, f)] = translatePage({ file: f, html: pages[f], lang, lines, site: SITE, paths, pagePath: SITE_PAGES[f].path, on }).html;
  }
  return out;
}
export const readLangLines = lang => { try { return JSON.parse(fs.readFileSync(path.join(root, siteLangFile(lang)), 'utf8')).lines || {}; } catch (_e) { return {}; } };

// ---- Run from the command line ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const game = fs.readFileSync(path.join(root, GAME_FILE), 'utf8');
  const list = gameHistory(game);
  fs.writeFileSync(path.join(root, NOTES_FILE), releaseNotesPage(list));
  console.log(`${NOTES_FILE}: ${list.length} versions, newest ${list[0].v}`);
  for (const [file, html] of Object.entries(wnThemePages(list))) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), html); }   // SPEC-161
  console.log('whats-new: ' + WN_THEMES.length + ' theme pages written');
  fs.writeFileSync(path.join(root, PLAY_NOTE_FILE), playNote(list));   // SPEC-115
  fs.writeFileSync(path.join(root, 'www/robots.txt'), robotsTxt());
  console.log('www/robots.txt written');
  for (const file of Object.keys(SITE_PAGES)) {
    if (file === NOTES_FILE || file.startsWith('www/whats-new/')) continue;
    const p = path.join(root, file);
    if (!fs.existsSync(p)) { console.log(file + ': missing'); continue; }
    let html = withSiteBlocks(file, fs.readFileSync(p, 'utf8'));
    if (file === 'www/index.html') html = withWhatsNew(html, list);
    if (file === 'www/how-to-play.html') html = withGuideLists(html);
    if (file === PARENTS_FILE) { html = withParentsBlocks(html); fs.writeFileSync(path.join(root, 'build/admin.html'), html); }   // SPEC-084
    fs.writeFileSync(p, html);
    console.log(file + ': top bar, footer and preview tags written');
  }
  // the help centre (SPEC-081), from www/data/help.json and the guide just written
  const pages = helpPages(helpList(), fs.readFileSync(path.join(root, GUIDE_FILE), 'utf8'));
  for (const [file, html] of Object.entries(pages)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), html); }
  console.log('help centre: ' + Object.keys(pages).length + ' pages written');
  // SPEC-119: the website's English lines for the translation job, then the pages in every language turned on
  const all = {};
  for (const f of Object.keys(SITE_PAGES)) if (siteKind(f) && fs.existsSync(path.join(root, f))) all[f] = fs.readFileSync(path.join(root, f), 'utf8');
  fs.writeFileSync(path.join(root, SITE_LINES_FILE), siteLinesJson(siteLines(all)));
  console.log(`${SITE_LINES_FILE}: ${Object.keys(siteLines(all)).length} lines`);
  const tr = langPages(all, SITE_LANGS_ON, readLangLines);
  for (const [file, html] of Object.entries(tr)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), html); }
  if (SITE_LANGS_ON.length) console.log(`pages in ${SITE_LANGS_ON.join(', ')}: ${Object.keys(tr).length}`);
  // last, so the dates see every page written above (SPEC-102)
  fs.writeFileSync(path.join(root, 'www/sitemap.xml'), sitemapXml({ ...helpSitemapDates(), ...sitemapDatesNow(), ...sitemapDatesGit(sitemapPages()), ...wnSitemapDates(list) }));
  console.log('www/sitemap.xml written');
}
