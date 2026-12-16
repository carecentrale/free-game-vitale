// A calmer nature book (SPEC-171): one shared layout for the Ringbook's Trees and Bushes and the Sky book: the short title
// and a round close, the side switch, one count with a bar and the Next star button, the hint only below the owner's
// book_hint finds, four page tabs with an icon and their counts, and the cards. No All tab, no Found / Still to find switch,
// no badge stars in the book. On the Sky side a thing counts when it is findable and in this world's sky or already found,
// the rest of other skies fold into one "+N in other skies" card per page. Browser tests: "SPEC-171" in browser.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const book = cut('// ---- Collection books (0.6.135, SPEC-065) ----', '// ---- end of collection books ----');

test('SPEC-171: one layout for every side (a BOOKS row is all a new book needs), no All tab and no Found / Still to find switch', () => {
  assert.doesNotMatch(book, /data-bshow/, 'the switch is gone');
  assert.doesNotMatch(book, /\['All', \.\.\.B\.places\(\)\]/, 'the All tab is gone');
  const html = book.slice(book.indexOf('function bookHtml'), book.indexOf('function bookSkyShape'));
  assert.doesNotMatch(html, /badgeName\(/, 'no badge stars and names in the book');
  assert.match(book, /const bookView = \{ b: 'trees', tab: null, top: 0 \};/);
  assert.match(book, /grid-template-columns:repeat\(\$\{Math\.max\(1, Math\.min\(pages\.length, 5\)\)\},minmax\(0,1fr\)\)/, 'tabs never scroll sideways; past 5 they wrap');
  assert.match(book, /data-bclose="1" aria-label=[^>]*width:56px;height:56px;border-radius:50%/, 'a round close button with only the X, 56 px');
  assert.match(book, /min-height:56px;min-width:0/, 'tabs at least 56 px');
});

test('SPEC-171: the words: short titles, one count, Next star, all earned, other skies (old keys kept for the translation job)', () => {
  for (const s of ["title: 'Ringbook'", "title: 'Sky book'", "progress: '{n} of {t} found'", "nextStar: 'Next star: {n} more'", "nextShort: '{n} more'", "allStars: 'All stars earned!'", "otherSkies: '+{n} in other skies'"]) assert.ok(book.includes(s), s);
  assert.ok(book.includes("still: 'Still to find'"), 'old keys stay until the translation job drops them');
  const en = read('www/lang/en.json');
  for (const w of ['Next star: {n} more', '+{n} in other skies', 'All stars earned!', '{n} of {t} found']) assert.ok(en.includes(JSON.stringify(w)), 'en.json: ' + w);
});

test('SPEC-171: the Sky side counts a findable thing in this sky or found elsewhere; the others fold into one card; unfound cards show a shape only', () => {
  assert.match(book, /shows: k => sbFindable\(k\) && \(sbInSky\(k, wsKey\) \|\| bookFound\.sky\.has\(k\.no\)\), other: k => sbFindable\(k\) && !sbInSky\(k, wsKey\) && !bookFound\.sky\.has\(k\.no\)/);
  assert.match(book, /if \(B\.sky\) return sbBookCount\(\);/, 'the total is the same rule as sbBookCount');
  assert.match(book, /\$\{got \? C\.body : bookSkyShape\(k\)\}/, 'an unfound sky card is a shape (no "?", no name)');
  assert.doesNotMatch(book.slice(book.indexOf('function bookDraw')), /C\.sub/, 'no "Image: NASA", "Not in this sky" or "Comes later" on the grid');
});

test('SPEC-171: Next star opens the Badges page at the side\'s set; the book opens on a thing\'s page from its card', () => {
  assert.match(book, /function bookToBadges\(\) \{\n  const id = BOOKS\[bookView\.b\]\.set;\n  setBookOpen\(false\); togglePowers\(true\); powersView = 'badges';/);
  assert.match(game, /data-treebook="\$\{t\.bush \? 'bushes' : 'trees'\}" data-treeno="\$\{t\.kind\.no\}"/);
  assert.match(game, /openTreeBook\('sky', th \? th\.no : undefined\)/);
});

test('SPEC-171: the owner\'s book_hint (Collection books card, Game tuning) in the game and the admin page', () => {
  assert.match(game, /\['book_hint', 'books', 3, 0, 99\]/);
  assert.match(admin, /\['book_hint', 'books', 3, 0, 99, false, /);
  assert.match(admin, /\['books', 'Collection books', \[\]\]/);
  assert.match(admin, /books: 'tuning'/);
  assert.match(book, /T\.intro && bookFinds\(b\) < BOOKSET\.hint/, 'the hint only below book_hint finds on that side');
  assert.match(game, /setBookSettings\(v\);/);
});

test('SPEC-171: the guide, the help centre and the release note', () => {
  const guide = read('www/how-to-play.html'), help = JSON.parse(read('www/data/help.json'));
  assert.ok(guide.includes('Each place has its own page: tap Forest, Taiga, Grassland or Cold edge. Trees you have not found yet are pale. The star button shows how many more you need for your next badge.'));
  assert.ok(!guide.includes('the switch to see only the ones you still need to find'));
  assert.ok(guide.includes('Your Sky book has four pages: Sun and moons, Star pictures, Far sky and Night creatures.'));
  for (const id of ['sky-other-skies', 'book-found-buttons', 'book-badge-stars']) assert.ok(help.articles.some(a => a.id === id), id);
  assert.ok(read('www/release-notes.html').includes('The Ringbook and Sky book are tidier: one count, four big pages, and a star button that shows how close your next badge is.'));
});
