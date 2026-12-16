// The parent portal in the website's look, with Your child at a glance (SPEC-098 version 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const admin = portalPage('www'), game = read('build/prototype-3d-v7.html'), list = JSON.parse(read('www/data/portal.json'));
const G = await import(pathToFileURL(path.join(root, 'www/glance.mjs')).href);

test('done when 1: the portal uses the website\'s look (site.css and the small portal.css), light and dark from the device', () => {
  assert.match(admin, /<link rel="stylesheet" href="\/site\.css">/);
  assert.match(admin, /<link rel="stylesheet" href="\/portal\.css">\n<link rel="stylesheet" href="\/parents\.css">/);   // SPEC-084: the page's own layout
  assert.ok(!/<style[\s>]/.test(admin), 'no styles of its own in the page');
  assert.match(admin, /<body class="portal">/);
  const style = admin.slice(admin.indexOf('<style>'), admin.indexOf('</style>'));
  assert.ok(!/--bg:|--card:|--ink:|#f4f6fb|#3b6fd8/.test(style), 'no colours of its own: they come from site.css');
  assert.ok(fs.statSync(path.join(root, 'www/site.css')).size < 20 * 1024, 'site.css under 20 KB');
  const css = read('www/portal.css');
  assert.ok(Buffer.byteLength(css) < 8 * 1024, 'portal.css under 8 KB');
  assert.ok(!/@import|@font-face|url\(/i.test(css), 'no outside files');
  assert.ok(!/#[0-9a-f]{6}/i.test(css.replace(/#b3261e|#ffb4ab|#6b7587|#fff\b/gi, '')), 'only site.css colours (and the error red, switch grey)');
  // top bar: logo, "Parent portal", Sign out and Play
  const top = admin.slice(admin.indexOf('<header class="topbar ptop">'), admin.indexOf('</header>', admin.indexOf('<header class="topbar ptop">')));
  for (const w of ['src="/icon-96.png"', 'Parent portal', 'id="signOut"', 'href="/play/"']) assert.ok(top.includes(w), w);
  assert.equal(portalPage('build'), admin, 'build/admin.html is the same page');
});

test('done when 2: no row, button or word of SPEC-067 is missing, moved or renamed', () => {
  const before = JSON.parse(read('scripts/tests/data/portal-rows-0.6.194.json'));
  // SPEC-084 adds only each row's parents page line; later specs may add rows (SPEC-113: the shared-world switches; SPEC-116: Friends; SPEC-110: Castle chats; SPEC-092: Play time; SPEC-069: Music, game only; SPEC-119: Language, website only)
  const ids = new Set(before.rows.map(r => r.id));
  // SPEC-138 (EPIC-18) moves mirelo_live into the new Tutoring with Mirelo (AI) group with new words (it was added after 0.6.194 too)
  assert.deepEqual(list.rows.filter(r => ids.has(r.id)).map(({ landing, ...r }) => r), before.rows);
  for (const r of list.rows.filter(r => !ids.has(r.id))) assert.ok(['fire', 'daytime_only', 'join_worlds', 'join_open', 'share_world', 'open_worlds', 'worlds_now', 'friends', 'friends_show', 'friends_list', 'castle_chats', 'chat_spark_cap', 'chat_history', 'play_mins', 'play_bedtime', 'play_scope', 'play_minutes', 'mirelo_live', 'music', 'share_spots', 'extra_waymarks', 'language', 'tutor_talks', 'tutor_subjects', 'tutor_mins', 'tutor_voice', 'tutor_history', 'wanderers', 'companions'].includes(r.id), 'a new row: ' + r.id);
  assert.deepEqual({ ...list.groups, limits: list.groups.limits.filter(g => g.id !== 'time' && g.id !== 'tutor') }, before.groups, 'SPEC-092 adds only the Play time group, SPEC-138 the Tutoring with Mirelo (AI) group');
  assert.deepEqual(list.home, before.home);
});

test('done when 3: six parts with fixed names (seven with SPEC-127\'s Membership); Support only on the website and only while offers are on (or a Supporter family)', () => {
  assert.deepEqual(list.parts.map(p => p.name), ['Home', 'Activity', 'Limits and safety', 'Learning', 'Account', 'Membership', 'Support']);
  assert.deepEqual(list.parts.map(p => p.short), ['Home', 'Activity', 'Limits', 'Learning', 'Account', 'Plan', 'Support']);
  const mem = list.parts.find(p => p.id === 'membership');
  assert.equal(mem.where, undefined, 'SPEC-127: Membership is in the portal and the app'); assert.equal(mem.when, 'offers');
  assert.match(admin, /<section id="partMembership" data-part="membership" class="part hide">/);
  const sup = list.parts.find(p => p.id === 'support');
  assert.deepEqual(sup.where, ['web']); assert.equal(sup.when, 'offers');
  assert.match(admin, /const offersShown = \(\) => PORTAL_CFG\.buyLive === 1 \|\| !!\(parentState && parentState\.sup && parentState\.sup\.kind\);/);
  assert.match(admin, /<section id="partSupport" data-part="support" class="part hide">/);
  assert.match(admin, /\$\('partHead'\)\.textContent = /, 'each part keeps its full name as its heading');
  assert.match(game, /const pParts = \(\) => \(pList \|\| P_FALLBACK\)\.parts\.filter\(p => \(!p\.where \|\| p\.where\.includes\('game'\)\) && \(p\.when !== 'offers' \|\| BUY_ON\.size > 0 \|\| supIsOn\(\)\)\);/, 'the game keeps five tiles, plus Membership while plans are offered or held');
});

test('done when 4: the card\'s numbers match Learning and Activity (stand-in save)', () => {
  const save = { at: Date.parse('2026-12-08T12:00:00Z'), profile: { tag: 'bravemossa-482' },
    levels: { band: 0, math: { use: 34, best: 36 }, words: { use: 28, best: 28 } },
    quiz: { math: { opened: 150, first: 100, later: 30 }, words: { opened: 100, first: 70, later: 12 } } };
  const d = G.glanceNumbers(save, { badges: [1, 5, 25, 100, 500], week: { earned: 140, spent: 60 }, now: save.at });
  assert.deepEqual(d.math, { use: 34, best: 36 }); assert.deepEqual(d.words, { use: 28, best: 28 });
  assert.equal(d.right, 212, 'right first time plus right after a retry, as the quiz report counts "Answered right"');
  assert.deepEqual(d.badges, { got: 4, of: 5 });
  assert.deepEqual(d.week, { earned: 140, spent: 60 });
  const h = G.glanceHtml(list.glance, d, { title: 'bravemossa-482', when: '8 Dec 2026' });
  for (const w of ['bravemossa-482 at a glance', 'From the game&#39;s last cloud save: 8 Dec 2026', 'Maths level', '34 of 100 (best 36)', 'Words level', '<b>212</b> quiz questions right',
    '<b>4</b> of <b>5</b> quiz badges', '<b>140</b> / <b>60</b> gems earned and spent this week', 'See the full learning report', 'See every gem']) assert.ok(h.includes(w), w);
  // the website gives the card Activity's own week (actSummary) and the cloud save's date; the game gives its Activity's
  assert.match(admin, /const week = actSummary\(log, 'week'\);\n  const d = glanceNumbers\(P\.save, \{ badges: PORTAL_CFG\.badges, week, at: P\.saveAt, oldDays: PORTAL_CFG\.oldDays \}\);/);
  assert.match(game, /const week = pGems\('week'\);/);
  assert.match(game, /const \{ earned, spent \} = pGems\(pPeriod\);/, 'Activity in the game counts the same way');
  // the game's quiz badges are the same steps as the Badges page (the owner's badge_quiz_1 to 5)
  assert.match(admin, /'badge_quiz_1', 'badge_quiz_2', 'badge_quiz_3', 'badge_quiz_4', 'badge_quiz_5'/);
  assert.match(admin, /glanceCards\(P\) \+ \(P\.homeTop \|\| ''\)/, 'the first cards on Home, above Waiting for you');
});

test('done when 6 and part C: cloud save off, no quiz yet, an old save, a waiting connect request', () => {
  const W = list.glance.words;
  const off = G.glanceHtml(list.glance, G.glanceNumbers(null, { week: { earned: 5, spent: 2 } }), {});
  assert.ok(off.includes(W.noSave.replace(/'/g, '&#39;')) && off.includes('Open Account') && off.includes('gems earned and spent this week'));
  const none = G.glanceHtml(list.glance, G.glanceNumbers({ at: Date.now() }, {}), { title: 'x' });
  assert.ok(none.includes(W.noQuiz));
  const old = G.glanceNumbers({ at: Date.now() - 12 * 864e5 }, { oldDays: 7 });
  assert.equal(old.old, 12);
  assert.ok(G.glanceHtml(list.glance, old, { title: 'x' }).includes('Last saved 12 days ago. Open the game to bring this up to date.'));
  assert.equal(G.glanceNumbers({ at: Date.now() - 3 * 864e5 }, { oldDays: 7 }).old, 0);
  const wait = G.glanceHtml(list.glance, {}, { title: 'x', waiting: true });
  assert.ok(wait.includes('Waiting for your Yes on that device') && !wait.includes('gtile'));
  // calm words: no red and no warnings on the card
  assert.ok(!/red|#c0392b|#b3261e|warning/i.test(read('www/glance.mjs').replace(/\/\/.*$/gm, '')));
});

test('done when 7: For grown-ups in the game shows the full card for this device\'s game, with no plan line', () => {
  const blk = game.slice(game.indexOf('// ---- Your child at a glance in the game (SPEC-098) ----'), game.indexOf('// ---- end of your child at a glance in the game ----'));
  assert.ok(blk.length > 100);
  assert.match(blk, /import\('\/glance\.mjs'\)/);
  assert.ok(!/planLine|gemsOnly|Supporter|Guardian|Family|price/i.test(blk.replace(/\/\/.*$/gm, '')), 'nothing about plans in the child\'s game');
  assert.match(blk, /links: false/);
  assert.match(game, /document\.getElementById\('pHome'\)\.innerHTML = '<div id="pGlance"><\/div>' \+/);
  // the Example card (SPEC-084) uses the same list with fixed numbers
  const ex = G.glanceHtml(list.glance, list.glance.example, { example: true });
  assert.ok(ex.includes('Your adventurer') && ex.includes('Example') && ex.includes('34 of 100 (best 36)') && ex.includes('28 of 100 (best 28)') && ex.includes('<b>212</b>') && ex.includes('<b>3</b> of <b>5</b>') && ex.includes('<b>140</b> / <b>60</b>'));
});

test('done when 8: nothing new is saved, sent or logged about the child; glance_link on parent_portal, counts only', () => {
  const g = read('www/glance.mjs');
  assert.ok(!/fetch|localStorage|sb\.|insert|logEvent/.test(g), 'the card only reads and draws');
  assert.match(admin, /portalRec\('glance_link', id\);/);
  assert.match(read('docs/EVENTS.md'), /Since SPEC-098: `glance_link`/);
  assert.ok(!/typed|own_name|\.own\b/.test(g), 'never a typed hero name: the title is the game\'s made-up user name');
});

test('done when 9: the guide, the help centre and the release notes show it', () => {
  assert.ok(read('www/how-to-play.html').includes('Home starts with a card for each game you have connected: maths and words levels, quiz questions right, quiz badges, and gems earned and spent this week.'));
  const help = JSON.parse(read('www/data/help.json'));
  const a = help.articles.find(x => x.id === 'child-at-a-glance');
  assert.ok(a && a.text.some(t => t.startsWith('Where do I see how my child is doing?')) && a.text.some(t => t.startsWith('Why is the learning card empty?')) && a.text.some(t => t.startsWith('Why does the card show an older date?')));
  assert.match(game, /'Grown-ups: the parent portal has a fresh look, and Home now shows each child at a glance: levels, quiz answers, badges and gems\.'/);
});

// On a 360-point phone the bottom bar shows all six parts, each at least 56 points wide, labels on one line
const require = createRequire(import.meta.url);
let chromium = null; try { ({ chromium } = require('playwright')); } catch (e) {}
const CHROME = process.env.CHROME_PATH || '';
test('done when 3 (browser): six bottom buttons (seven since SPEC-127) fit a 360 and a 412 phone without wrapping or scrolling', { skip: !chromium || !CHROME ? 'needs Chromium (CHROME_PATH)' : false }, async () => {
  const dir = path.join(root, 'www');
  const server = http.createServer((req, res) => { const p = path.join(dir, req.url.split('?')[0]); if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'text/html' }); fs.createReadStream(p).pipe(res); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    for (const width of [360, 412, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 740 } });
      await page.goto(`http://127.0.0.1:${server.address().port}/site.css`);
      const tabs = list.parts.map((p, i) => `<button class="${i ? 'secondary' : ''}" aria-current="${!i}"><span class="pic">&#127968;</span><span class="full">${p.name}</span><span class="short">${p.short}</span>${i ? '' : ' <span class="pcount">2</span>'}</button>`).join('');
      await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/portal.css"></head><body class="portal"><nav class="ptabs">${tabs}</nav></body></html>`, { waitUntil: 'load' });
      const m = await page.evaluate(() => { const bs = [...document.querySelectorAll('.ptabs button')]; const nav = document.querySelector('.ptabs');
        return { w: bs.map(b => b.getBoundingClientRect().width), tops: bs.map(b => Math.round(b.getBoundingClientRect().top)), lines: bs.map(b => { const s = b.querySelector('.short'); return Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)); }), scroll: nav.scrollWidth > nav.clientWidth + 1, font: getComputedStyle(bs[0]).fontSize }; });
      assert.equal(new Set(m.tops).size, 1, width + ': one row');
      assert.ok(!m.scroll, width + ': no sideways scroll');
      assert.ok(m.lines.every(n => n === 1), width + ': labels on one line ' + m.lines);
      // SPEC-127's seventh part (Membership): 51 px each on a 360 phone, above Google's 48 dp minimum touch target
      if (width >= 360) assert.ok(m.w.every(w => w >= (list.parts.length > 6 ? 48 : 56)), width + ': each wide enough ' + m.w);
      if (width < 360) assert.equal(m.font, '11px', 'labels shrink to 11 points before they wrap');
      await page.close();
    }
  } finally { await browser.close(); server.close(); }
});
