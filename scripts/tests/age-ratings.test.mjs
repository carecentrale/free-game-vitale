// SPEC-148: the official age ratings of the Google Play app on the website (footer, parents page, help) and in the
// game's grown-up area, from one owner setting (migration 0077). What a later change must keep: official icon files only,
// byte for byte (SHA-256 of the hand-off), shown at 68 px with their region above and descriptors under a solid line; no
// outside request for an icon; nothing about the visitor read to choose a rating; nothing shown while ratings_on is off;
// one setting read by every place; the rules for ads in docs/MARKETING.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import './lang-stub.mjs';
import { SITE_PAGES, COUNTED, RATINGS_TAG, RATINGS_REGIONS, RATINGS_TABLE, ageRatingsBlock } from '../site-pages.mjs';
import { cleanSettings, cleanRatings } from '../../api/_site-logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const require = createRequire(import.meta.url);
const AR = require('../../www/age-ratings.js');
const mig = read('docs/migrations/0077_age_ratings.sql');
const SEED = JSON.parse(mig.match(/\$json\$([\s\S]*?)\$json\$/)[1]);

// The hand-off's table (12 Dec 2026): file, bytes, SHA-256
const ICON_FILES = [
  ['esrb-e10.png', 697, '8e14e25c37e15245ac6612fa3faa2a4fde806b69b3e4222343662dd1ea25b73c'],
  ['pegi-7.png', 653, '81538d6546065b661b12fc4b1e1c356996424b973f5b9dd8fa53c54b6ef94977'],
  ['usk-6.png', 1211, '055be769e0390356289a9b7dac1956aa0e44044dca3c452d91092b5671ac0499'],
  ['acb-pg.png', 755, '218165172370b3a58769c8398dd8e3421d1dec74750c7b446339f5c8159e461c'],
  ['classind-14.png', 810, '060428abf499ca63d5c23b6d7bec100ac1cba4bcc6f01092d325bedc582adbe9'],
  ['iarc-7.png', 754, 'b81eab47e28442de96f588e3606d728f31bd4255ad216a73af4c147a04202479'],
];

test('done when 3: each icon is byte for byte the official file, 68 x 68, listed in ASSETS.md with its licence copy', () => {
  const assets = read('docs/ASSETS.md');
  assert.ok(fs.existsSync(path.join(root, 'docs/licences/IARC-rating-icons-terms.txt')));
  for (const [f, bytes, sha] of ICON_FILES) {
    const b = fs.readFileSync(path.join(root, 'www/ratings', f));
    assert.equal(b.length, bytes, f);
    assert.equal(crypto.createHash('sha256').update(b).digest('hex'), sha, f);
    assert.equal(b.readUInt32BE(16), 68, f + ' width'); assert.equal(b.readUInt32BE(20), 68, f + ' height');
    assert.ok(assets.includes(`| www/ratings/${f} (${bytes} bytes, 68 x 68, SHA-256 ${sha})`), f + ' in ASSETS.md');
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'www/ratings')).sort(), ICON_FILES.map(x => x[0]).sort(), 'no other file in www/ratings');
  assert.deepEqual(Object.values(AR.ICONS).sort(), ICON_FILES.map(x => x[0]).sort(), 'every icon the page names exists');
});

test('part D: the seed is the hand-off\'s certificate table, eleven regions, and the website and server both keep it whole', () => {
  assert.equal(SEED.cert, '07cd46c2-3d03-8afa-8250-3fd78c285eb6');
  const R = AR.clean(SEED);
  assert.equal(R.rows.length, 11);
  assert.deepEqual(R.rows.filter(r => r.shown === 'on').map(r => r.board + ' ' + r.rating),
    ['ESRB EVERYONE 10+ (E10+)', 'PEGI PEGI 7', 'USK USK ab 6', 'ACB PG (Parental Guidance)', 'ClassInd 14 anos', 'IARC 7+']);
  assert.deepEqual(R.rows.filter(r => r.shown === 'help').map(r => r.board), ['GRAC', 'DGSC', 'GMedia', 'IGRS', 'RARS']);
  const row = id => R.rows.find(r => r.region === id);
  assert.equal(row('us_ca').desc, 'Fantasy Violence'); assert.equal(row('europe').desc, 'Mild Violence, Fear');
  assert.equal(row('germany').desc, 'Comic Violence, Dark Atmosphere'); assert.equal(row('australia').desc, 'Scary Scenes, In-Game Purchases');
  assert.equal(row('korea').rating, 'All (전체이용가)'); assert.equal(row('taiwan').rating, '12+ (輔12級)');
  for (const r of R.rows.filter(r => r.region !== 'other')) assert.equal(r.inter, 'In-Game Purchases', r.region);
  assert.deepEqual(cleanRatings(SEED).rows.length, 11, 'the server passes every row');
  assert.deepEqual(AR.clean(cleanRatings(SEED)), R, 'server then page: the same rows');
  // the region words in the page are the file's, in the same order
  assert.deepEqual(RATINGS_REGIONS, AR.REGIONS);
});

test('the setting is checked: no markup, no unknown region or board, nothing when off', () => {
  assert.equal(AR.clean(null), null); assert.equal(cleanRatings(null), null);
  assert.equal(cleanSettings({}).ratings, null, 'off: the server gives no ratings');
  const bad = { rows: [{ region: 'us_ca', board: 'ESRB', rating: '<img src=x onerror=alert(1)>', shown: 'on' },
    { region: 'mars', board: 'ESRB', rating: 'E', shown: 'on' }, { region: 'europe', board: 'XYZ', rating: 'E', shown: 'on' },
    { region: 'germany', board: 'USK', rating: 'USK ab 6', desc: 'a"b', shown: 'loud' }] };
  const R = AR.clean(bad);
  assert.deepEqual(R.rows.map(r => r.region), ['germany']);
  assert.equal(R.rows[0].desc, ''); assert.equal(R.rows[0].shown, 'off');
  assert.equal(cleanRatings(bad).rows.length, 3, 'the server drops markup (the page then drops unknown regions and boards)');
  assert.ok(!JSON.stringify(cleanRatings(bad)).includes('<'));
  // the database refuses markup and anything that is not an object with rows
  assert.match(mig, /key = 'age_ratings' and case when key = 'age_ratings' and length\(value\) <= 8000 and value !~ '\[<>\]'/);
  assert.match(mig, /'ratings', case when \(select value from s where key = 'ratings_on'\) = '1'/);
  assert.match(mig, /\('ratings_on', '0'\)/, 'ships with the ratings off');
  assert.ok(fs.existsSync(path.join(root, 'docs/migrations/0077_age_ratings_rollback.sql')));
});

test('done when 1 and 4: the footer block lists the six icons in order, 68 px, region above, descriptors under a line', () => {
  const R = AR.clean(SEED), html = AR.footerItems(R, {});
  const regions = [...html.matchAll(/data-ar-region="([a-z_]+)"/g)].map(m => m[1]);
  assert.deepEqual(regions, ['us_ca', 'europe', 'germany', 'australia', 'brazil', 'other']);
  for (const m of html.matchAll(/<img [^>]*>/g)) {
    assert.match(m[0], /src="\/ratings\/[a-z0-9-]+\.png"/, 'our own file, no outside request');
    assert.match(m[0], /width="68" height="68"/); assert.match(m[0], /alt="[A-Za-z]+ [^"]+"/);
  }
  assert.equal([...html.matchAll(/<img /g)].length, 6);
  assert.ok(html.indexOf('US and Canada') < html.indexOf('esrb-e10.png'), 'region above the icon');
  assert.match(html, /esrb-e10\.png"[^>]*><span class="ar-desc" translate="no">Fantasy Violence<br>In-Game Purchases<\/span>/);
  assert.match(html, /pegi-7\.png"[^>]*><span class="ar-desc" translate="no">Mild Violence, Fear<br>In-Game Purchases<\/span>/);
  assert.equal([...html.matchAll(/ar-desc/g)].length, 5, 'every board with descriptors shows them (IARC 7+ has none)');
  // a rating with no official file shows as words, never another icon
  const T = AR.clean({ rows: [{ region: 'us_ca', board: 'ESRB', rating: 'TEEN', shown: 'on' }] });
  assert.ok(!AR.footerItems(T, {}).includes('<img') && AR.footerItems(T, {}).includes('ESRB TEEN'));
  // the style: never smaller than 68 px, a solid line above the descriptors, two to a row on a phone
  const css = read('www/site.css');
  assert.match(css, /img\.ar-icon\{width:68px;height:68px;min-width:68px;min-height:68px;max-width:none/);
  assert.match(css, /\.ar-desc\{[^}]*border-top:2px solid/);
  assert.match(css, /@media \(max-width:480px\)\{\.foot \.age-ratings ul\.ar-list\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
});

test('done when 1 and 2: every counted page has the hidden block and the script; others have none', () => {
  let n = 0;
  for (const [f, page] of Object.entries(SITE_PAGES)) {
    if (!fs.existsSync(path.join(root, f))) continue;
    const h = read(f), on = COUNTED(page);
    assert.equal(h.includes(ageRatingsBlock()), on, f + ': the footer block');
    assert.equal(h.includes(RATINGS_TAG), on, f + ': the ratings script');
    if (on) { n++; assert.ok(h.indexOf(RATINGS_TAG) < h.indexOf('/site-counts.js'), f + ': the ratings script runs first'); }
  }
  assert.ok(n > 80);
  assert.match(ageRatingsBlock(), /^<div class="age-ratings" data-age-ratings hidden><p class="ar-title">Age ratings for the Google Play app<\/p>/);
  assert.ok(ageRatingsBlock().includes('<a href="/help/age-ratings/">What do these ratings mean? · All countries</a>'));
  for (const f of ['www/play/index.html', 'www/unsubscribe.html', 'www/delete-my-data.html', 'www/404.html'])
    assert.ok(!read(f).includes('data-age-ratings') && !read(f).includes('age-ratings.js'), f);
  // the block is shown only by the setting: site-counts hands over s.ratings (null while off) and reads nothing else
  const sc = read('www/site-counts.js');
  assert.match(sc, /window\.dreRatings\.show\(s\.ratings \|\| null\)/);
  const js = read('www/age-ratings.js');
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|navigator\.language|localStorage|geolocation|timezone|Intl\./, 'nothing about the visitor, no request');
});

test('show(): fills and hides the footer, the parents card and the help table from the setting', () => {
  // a very small stand-in for the page
  const el = (attrs = {}) => ({ attrs, hidden: true, innerHTML: '', textContent: '', kids: {}, getAttribute(k) { return this.attrs[k] ?? null; }, querySelector(s) { return this.kids[s] || null; } });
  const block = el(); block.kids['[data-ar-list]'] = el();
  const card = el(); card.kids['[data-ar-icons]'] = el(); card.kids['[data-ar-line]'] = el();
  const table = el({ 'data-head': 'Where|Rating board|Rating' }); table.kids['[data-ar-rows]'] = el(); const soon = el(); soon.hidden = false; table.kids['[data-ar-soon]'] = soon;
  const words = RATINGS_REGIONS.map(([id, t]) => { const w = el({ 'data-r': id }); w.textContent = t; return w; });
  const doc = { querySelectorAll: s => ({ '[data-ar-words] [data-r]': words, '[data-age-ratings]': [block], '[data-age-card]': [card], '[data-age-table]': [table] }[s] || []) };
  AR.show(SEED, doc);
  assert.equal(block.hidden, false); assert.equal([...block.kids['[data-ar-list]'].innerHTML.matchAll(/<li /g)].length, 6);
  assert.equal(card.hidden, false);
  assert.equal(card.kids['[data-ar-line]'].textContent, 'Everyone 10+ in the US and Canada, 7 in Europe, 6 in Germany.');
  assert.deepEqual([...card.kids['[data-ar-icons]'].innerHTML.matchAll(/src="([^"]+)"/g)].map(m => m[1]), ['/ratings/esrb-e10.png', '/ratings/pegi-7.png']);
  const t = table.kids['[data-ar-rows]'].innerHTML;
  assert.equal([...t.matchAll(/<tr data-ar-region=/g)].length, 11, 'every region in the help table');
  assert.ok(t.includes('<th>Where</th><th>Rating board</th><th>Rating</th>') && t.includes('Russia') && t.includes('RARS'));
  assert.equal(soon.hidden, true);
  // done when 7: one change in the setting changes every place
  const changed = JSON.parse(JSON.stringify(SEED)); changed.rows[1].short = '12'; changed.rows[1].rating = 'PEGI 12';
  AR.show(changed, doc);
  assert.match(card.kids['[data-ar-line]'].textContent, /12 in Europe/);
  assert.ok(table.kids['[data-ar-rows]'].innerHTML.includes('PEGI 12') && block.kids['[data-ar-list]'].innerHTML.includes('PEGI 12'));
  // done when 2: off (null) hides it all and the help says Ratings coming soon
  AR.show(null, doc);
  assert.equal(block.hidden, true); assert.equal(card.hidden, true); assert.equal(soon.hidden, false);
  assert.equal(table.kids['[data-ar-rows]'].innerHTML, '');
});

test('part B and C: the parents page card, the help answer and the guide', () => {
  const admin = read('www/admin.html');
  assert.match(admin, /<li data-claim="tile_grownups">[^\n]*\n\s*<li class="ar-card" data-claim="tile_ratings" data-age-card hidden><span class="ar-icons" data-ar-icons><\/span><b>Rated by the official age rating boards<\/b> <span data-ar-line><\/span> In your browser the game is free for ages 6 and up\. <a href="\/help\/age-ratings\/">See every country and what the ratings mean<\/a><\/li>/);
  assert.match(read('www/parents.css'), /\.ltiles li\.ar-card\{background:var\(--sun-soft\);border-color:var\(--sun\)\}/);
  const help = JSON.parse(read('www/data/help.json'));
  const a = help.articles.find(x => x.id === 'age-ratings');
  assert.ok(a && !a.hidden && a.section === 'grownups' && a.title === 'What is the game rated?' && a.path === '/help/age-ratings/');
  assert.ok(a.text.includes(RATINGS_TABLE));
  assert.equal(a.text.filter(t => /\? /.test(t)).length, 4, 'the link to "Why does Google Play say 9 and over?" and the three questions');
  for (const id of ['who-is-it-for', 'play-nine-and-over']) assert.match(help.articles.find(x => x.id === id).text.at(-1), /dreneric\.com\/help\/age-ratings\/$/, id);
  const page = read('www/help/age-ratings/index.html');
  assert.ok(page.includes('<div class="ar-help" data-age-table data-head="Where|Rating board|Rating"><p data-ar-soon>Ratings coming soon.</p><div data-ar-rows></div></div>'));
  assert.ok(!page.includes(RATINGS_TABLE), 'the marker never shows');
  assert.ok(page.includes('<a href="/help/play-nine-and-over/">'));
  assert.match(read('www/how-to-play.html'), /<p>Age ratings: the Google Play app is rated by the official boards, for example Everyone 10\+ \(ESRB\) in the US and Canada and PEGI 7 in Europe\./);
});

test('part D: the owner card writes only the two keys, logged with Undo like the other Website and search keys', () => {
  const owner = read('www/owner-admin.html'), pm = read('www/parents.mjs');
  const site = owner.slice(owner.indexOf('data-osec="site"'));
  assert.ok(site.indexOf('id="ageCard"') > 0 && site.indexOf('id="ageCard"') < site.indexOf('data-osec=', 10));
  for (const id of ['arOn', 'arCert', 'arRated', 'arChecked', 'arRows', 'arSave', 'arUndo', 'arMsg']) assert.ok(owner.includes(`id="${id}"`), id);
  assert.match(owner, /<select id="arOn"><option value="0">Off<\/option><option value="1">On<\/option><\/select>/);
  assert.match(pm, /ratings_on: 'Age ratings on the website', age_ratings: 'Age ratings'/);
  assert.match(pm, /\$\('ageCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/);
  const block = pm.slice(pm.indexOf('// ---- Age ratings (SPEC-148 part D)'), pm.indexOf('// ---- end of age ratings ----'));
  assert.deepEqual([...new Set([...block.matchAll(/changed\.push\(\['([a-z_]+)'/g)].map(m => m[1]))], ['age_ratings', 'ratings_on']);
  assert.match(block, /sb\.from\('site_settings'\)\.update\(\{ value: v, changed_at/);
  assert.match(block, /x\.key === 'age_ratings' \|\| x\.key === 'ratings_on'/, 'Undo last change');
  assert.ok(read('www/admin.html').includes(RATINGS_TAG), 'the card uses the website\'s own lists');
});

test('part E and done when 8: the grown-up area line, words only, from the same setting', () => {
  const game = read('build/prototype-3d-v7.html');
  const a = game.indexOf('// ---- Age rating line (SPEC-148 part E) ----'), b = game.indexOf('// ---- end of age rating line ----');
  assert.ok(a > 0 && b > a);
  const ctx = vm.createContext({ txtG: globalThis.txtG, navigator: { onLine: true }, fetch: () => Promise.reject(new Error('no')), SB_URL: 'x', SB_KEY: 'y', Date });
  vm.runInContext(game.slice(a, b) + '\nthis.ageLineOf = ageLineOf;', ctx);
  assert.equal(ctx.ageLineOf(AR.clean(SEED)), 'Age rating of the Google Play app: Everyone 10+ (ESRB) in the US and Canada, PEGI 7 in Europe. All countries: dreneric.com/help/age-ratings');
  assert.equal(ctx.ageLineOf(null), '', 'nothing while the ratings are off');
  assert.equal(ctx.ageLineOf({ rows: [{ region: 'us_ca', board: '<b>', short: 'x', shown: 'on' }] }), '');
  // only on the parent area's first screen (behind the PIN), as text, never an icon or a link
  const tiles = game.slice(game.indexOf('function renderTiles()'), game.indexOf('function showTiles()'));
  assert.ok(tiles.includes('<div id="pAgeLine"') && tiles.includes('${esc(ageLine)}') && tiles.includes('el.textContent = ageLine'));
  assert.equal(game.split('pAgeLine').length - 1, 2, 'nowhere else');
  assert.doesNotMatch(game.slice(a, b), /<img|<a |openOutside/);
  assert.match(game.slice(a, b), /Date\.now\(\) - ageReadAt < 3600e3/, 'at most once an hour');
  assert.match(read('docs/EVENTS.md'), /\| `site_public` \| Read only \(0\.6\.323, SPEC-148 part E/);
});

test('part F and G and done when 9: docs/MARKETING.md holds the ad rules', () => {
  const m = read('docs/MARKETING.md');
  for (const s of ['kids, teens and their families', '65%', '175,000 pixels', 'ESRB: E10+', 'one board only', 'at least half the video', '15% of the video', '2 seconds', '4 seconds', 'no rating icon', 'same day a new Live Rating Notice'])
    assert.ok(m.includes(s), s);
});
