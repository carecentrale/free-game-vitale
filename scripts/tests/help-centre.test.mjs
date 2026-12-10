// The help centre on the website and Get help in the game (0.6.157, SPEC-081 v2, migration 0041).
// Run:  node --test scripts/tests/help-centre.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { helpList, helpShown, helpPages, helpFile, TOP_LINKS, FOOTER_LINKS, siteFooter } from '../site-pages.mjs';
import * as L from '../../docs/functions/support-message/logic.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), H = helpList(), guide = read('www/how-to-play.html');
const block = game.slice(game.indexOf('// ---- Get help (0.6.157, SPEC-081) ----'), game.indexOf('// ---- end of get help ----'));
const sql = read('docs/migrations/0041_help_centre.sql'), fn = read('docs/functions/support-message/index.ts');

test('one list of articles; every page is written from it and is up to date', () => {
  for (const a of H.articles) { assert.ok(a.id && a.title && a.path && a.changed && Array.isArray(a.text), a.id); assert.match(a.path, /^\/help\/[a-z0-9-]+\/$/); }
  const pages = helpPages(H, guide);
  for (const [f, html] of Object.entries(pages)) assert.equal(read(f), html, f + ' is out of date: run node scripts/site-pages.mjs');
});

test('done when 1: dreneric.com/help shows the three cards, Popular and Search help', () => {
  const home = read('www/help/index.html');
  assert.match(home, /<h1>Help<\/h1>/);
  for (const [n, l] of [['Playing', 'How to play, for everyone'], ['For grown-ups', 'Parent portal, PIN, purchases, refunds, your data'], ['Contact', 'Write to us']])
    assert.ok(home.includes(`<b>${n}</b><div class="muted">${l}</div>`), n);
  assert.match(home, /<h2>Popular<\/h2>/); assert.match(home, /<label for="helpQ">Search help<\/label>/);
  assert.match(sql, /limit greatest\(1, least\(20, public\.gate_num\('help_popular', 5\)::int\)\)/);
});

test('done when 2: every part of How to play is under Playing; the old address and each part link go there', () => {
  const playing = read('www/help/playing/index.html');
  for (const m of guide.matchAll(/<h2 id="([a-z-]+)">/g)) assert.ok(playing.includes(`<h2 id="${m[1]}">`), m[1]);
  const grid = playing.slice(playing.indexOf('<div class="guide">'));
  const kids = grid.replace(/<!--[\s\S]*?-->/g, '').match(/<div class="guide">\s*<nav class="side"[\s\S]*?<\/nav>\s*<(\w+)/);
  assert.equal(kids && kids[1], 'main', 'the guide grid holds the side list then the article: nothing between them, or the article falls under the side list (4 Dec 2026)');
  assert.match(read('www/site.css'), /\.guide main \[id\]\{scroll-margin-top:(\d+)px\}/, 'a #part link stops below the sticky top bar (4 Dec 2026)');
  assert.match(playing, /<main id="main">\s*<nav class="muted crumbs page"/, 'the crumbs sit inside the article');
  assert.match(playing, /<link rel="canonical" href="https:\/\/dreneric\.com\/help\/playing\/">/);
  const v = JSON.parse(read('vercel.json'));
  assert.ok(v.redirects.some(r => r.source === '/how-to-play.html' && r.destination === '/help/playing/' && r.permanent), 'the old address sends to Playing (a #part stays with it)');
});

test('done when 3: For grown-ups has the nine articles plus Getting help, each with Last changed; unbuilt ones are hidden', () => {
  const want = ['The parent portal', 'The grown-up PIN', 'Purchases and receipts', 'Refunds', 'Monthly budget for real money', 'Playing together and trading safely', 'Delete my data', 'Privacy in plain words', 'For teachers', 'Getting help'];
  const titles = H.articles.filter(a => a.section === 'grownups').map(a => a.title);
  for (const t of want) assert.ok(titles.includes(t), t);
  const list = read('www/help/grown-ups/index.html');
  for (const a of helpShown(H).filter(a => a.section === 'grownups')) {
    assert.ok(list.includes(`<a href="${a.path}">`), a.id);
    assert.match(read(helpFile(a.path)), new RegExp('<div class="muted">Last changed ' + a.changed + '</div>'));
  }
  for (const a of H.articles.filter(a => a.hidden)) { assert.ok(!list.includes(a.path), a.id + ' is hidden until it is built'); assert.ok(!fs.existsSync(path.join(root, helpFile(a.path))) || !/Coming soon/.test(read(helpFile(a.path))), a.id); }
  const getting = H.articles.find(a => a.id === 'getting-help').text.join(' ');
  for (const q of ['How do I contact you?', 'How fast do you reply?', 'Can my child send you messages?', 'What do you keep?']) assert.ok(getting.includes(q), q);
});

test('done when 4: Contact has the address, what to include and the reply time from the owner\'s setting', () => {
  const c = read('www/help/contact/index.html');
  assert.match(c, /support@send\.dreneric\.com/);
  assert.match(c, /which game[\s\S]*the device[\s\S]*the reset code or Google Play order number[\s\S]*Never your child's real name/);
  assert.match(c, /We usually reply within <span id="replyDays">3<\/span> working days\./);
  assert.match(c, /market_settings\?key=eq\.help_reply_days&select=value/);
  assert.match(c, /Ask a grown-up to write to us, or tell us from the game \(Settings, Get help\)\./);
  assert.doesNotMatch(c, /<textarea|<input/i, 'no box anyone types into on the website');
});

test('done when 5, 6 and 7: Get help for everyone; typing only after the PIN; messages carry version, device kind and account only; 3 a day', () => {
  assert.match(game, /id="settingsHelp"/); assert.match(game, /else if \(e\.target\.closest\('#settingsHelp'\)\) \{ toggleSettings\(false\); helpOpen\(\); \}/);
  assert.match(block, /if \(a === 'grown'\) \{\n\s*helpEl\.style\.display = 'none';\n\s*const ok = await grownupCheck\('help'\);/);
  assert.deepEqual(L.PROBLEMS, { stuck: "I'm stuck", broken: 'Something is broken', lost: 'I lost my things', else: 'Something else' });
  assert.match(block, /HELP_PROBLEMS = \[\['stuck', "I'm stuck"\], \['broken', 'Something is broken'\], \['lost', 'I lost my things'\], \['else', 'Something else'\]\]/);
  assert.match(block, /thanks: 'Thanks! A grown-up in your family will hear back from us\.'/);
  assert.match(block, /limit: 'We have your messages\. A grown-up will hear back soon\.'/);
  assert.match(block, /body: JSON\.stringify\(\{ \.\.\.body, device: gateDevice\(\), version: VERSION, deviceKind: helpDeviceKind\(\) \}\)/);
  // the email: the topic in the subject; version, device kind and account; nothing typed by a child
  const r = L.readRequest({ kind: 'problem', topic: 'stuck', text: 'typed by a child', version: '0.6.157', deviceKind: 'tablet' });
  assert.equal(r.text, '', 'a child\'s problem carries no text');
  const m = L.supportEmail({ r, account: 'acc-1', replyTo: null });
  assert.match(m.subject, /I'm stuck$/); assert.match(m.text, /Game version: 0\.6\.157/); assert.match(m.text, /Device: tablet/); assert.match(m.text, /Family account: acc-1/);
  assert.equal(m.to, 'support@send.dreneric.com'); assert.deepEqual(L.checkMail(m), []);
  assert.equal(L.readRequest({ kind: 'grownup', topic: 'pin', text: 'x'.repeat(2000) }).text.length, 1000);
  assert.equal(L.readRequest({ kind: 'problem', topic: 'unkind' }), null, 'unkind goes to Report, not here');
  assert.match(sql, />= public\.gate_num\('help_msgs_day', 3\) then return 'limit'; end if;/);
  const cols = sql.slice(sql.indexOf('(', sql.indexOf('create table if not exists public.support_messages')), sql.indexOf('create index'));
  assert.doesNotMatch(cols, /\btext text\b|message|name|words/, 'the note never holds the words');
  assert.match(fn, /if \(r\.kind === 'grownup' && !replyTo\) return json\(\{ error: 'account' \}, 403\);/);
});

test('done when 8: search finds an article by a word in its text, and nothing typed leaves the page', () => {
  const home = read('www/help/index.html');
  const script = home.slice(home.indexOf('const INDEX ='), home.indexOf('// Popular:'));
  assert.doesNotMatch(script.replace(/^const INDEX = .*$/m, ''), /fetch|XMLHttpRequest|sendBeacon|localStorage|cookie/);   // the code, not the articles' words (SPEC-102's privacy answers say cookies)
  const ctx = {}; vm.runInNewContext(script.replace(/document\.getElementById[\s\S]*$/, '') + '\nthis.helpFind = helpFind;', ctx);
  const found = ctx.helpFind('budget currency');
  assert.ok(found.some(a => a.u === '/help/budget/'), 'a word in the budget article');
  assert.ok(ctx.helpFind('Lanternmast').some(a => a.u.startsWith('/help/playing/#')), 'a word in the guide');
  assert.equal(ctx.helpFind('zzqqxx').length, 0);
  assert.match(home, /Nothing found\. Try another word, or see <a href="\/help\/contact\/">Contact<\/a>\./);
});

test('done when 9 and 10: the panel opens the right help sections; Help is in the top bar and footer', () => {
  assert.match(block, /const HELP_PAGES = \{ playing: '\/help\/playing\/', grownups: '\/help\/grown-ups\/' \};/);
  assert.match(block, /leave: 'This opens the Help pages on our website\.'/);
  assert.ok(TOP_LINKS.some(([k, h, t]) => h === '/help/' && t === 'Help'));
  assert.ok(FOOTER_LINKS.some(([h, t]) => h === '/help/' && t === 'Help')); assert.match(siteFooter(), /<a href="\/help\/">Help<\/a>/);
});

test('done when 11 and 12: help_centre is listed; the release notes and the guide show the feature', () => {
  assert.match(read('docs/EVENTS.md'), /\| `help_centre` \|/); assert.match(read('docs/EVENTS.md'), /\| `support-message` \(server function\) \|/);
  assert.match(game, /'New: a Help centre at dreneric\.com\/help, and Get help in Settings to tell us about a problem\.'/);
  assert.match(guide, /Grown-ups: everything about the parent portal, the PIN, purchases and refunds is in <a href="\/help\/grown-ups\/">Help, For grown-ups<\/a>\./);
  assert.match(read('www/privacy.html'), /<td>Support messages \(since 0\.6\.157\)<\/td>/);
});

test('the owner\'s numbers: popular 5, reply days 3, messages a day 3, keep 30 days, in the game and the admin page', () => {
  assert.match(game, /\['help_popular', 'help', 5, 1, 20\], \['help_reply_days', 'help', 3, 1, 30\], \['help_msgs_day', 'help', 3, 1, 20\], \['help_keep_days', 'help', 30, 7, 365\]/);
  assert.match(portalPage('www'), /\['help', 'Help centre \(owner only\)', \[\]\]/);
});
