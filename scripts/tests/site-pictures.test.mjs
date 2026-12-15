// SPEC-136: the website's pictures show the game as it is today (the 3D hero). Every page points at the pictures in
// SITE_PICTURES with their real size and words, the link preview is the wand hero, the 10 old pictures are gone, and
// scripts/site-shots.mjs can take every picture again on today's game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_PICTURES, SITE_PREVIEW, SITE_PICTURES_OLD } from '../shots-list.mjs';
import { gameHistory, SITE, GAME_FILE } from '../site-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const www = p => path.join(root, 'www', p);

// Width and height from a WebP (VP8, VP8L or VP8X) or a JPEG file's own header
export function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + len;
    }
  }
  throw new Error('not a WebP or JPEG file: ' + file);
}
const htmlFiles = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? htmlFiles(path.join(dir, e.name)) : e.name.endsWith('.html') ? [path.join(dir, e.name)] : []);

test('SPEC-136: every website picture is there, at the size and under the weight its row gives', () => {
  for (const r of SITE_PICTURES) {
    assert.ok(fs.existsSync(www(r.file)), r.file);
    assert.deepEqual(imageSize(www(r.file)), [r.width, r.height], r.file);
    assert.ok(fs.statSync(www(r.file)).size <= r.kb * 1024, r.file + ' is over ' + r.kb + ' KB');
  }
  assert.deepEqual(imageSize(www(SITE_PREVIEW.file)), [1200, 630], 'the link preview is 1200 by 630');
  assert.equal(SITE_PREVIEW.type, 'image/jpeg');
});

test('SPEC-136: each page shows its pictures with the file\'s width and height and the English words; the top picture loads first', () => {
  for (const r of SITE_PICTURES) for (const page of r.pages) {
    const html = read(page);
    const tag = (html.match(new RegExp(`<img [^>]*src="/${r.file.replace(/[.]/g, '\\.')}"[^>]*>`)) || [])[0];
    assert.ok(tag, page + ' shows ' + r.file);
    assert.ok(tag.includes(`width="${r.width}" height="${r.height}"`), page + ': ' + r.file + ' size');
    assert.ok(tag.includes(`alt="${r.alt.en.replace(/'/g, '\'')}"`), page + ': ' + r.file + ' words');
    if (r.top) assert.ok(tag.includes('fetchpriority="high"') && !tag.includes('loading="lazy"'), 'the top picture loads first');
    else assert.ok(tag.includes('loading="lazy"'), page + ': ' + r.file + ' loads when scrolled to');
  }
  // the home page's words for screen readers are the spec's, word for word
  const home = read('www/index.html');
  for (const w of ['A hero in armour in front of a castle on green block hills', 'The Blacksmith, where gems repair and upgrade the pickaxe and sword',
    'A maths level 48 question in the game, with three big answer buttons']) assert.ok(home.includes(`alt="${w}"`), w);
});

test('SPEC-136: every page\'s link preview is the wand hero, with its type, size and words', () => {
  let n = 0;
  for (const f of htmlFiles(path.join(root, 'www'))) {
    const html = fs.readFileSync(f, 'utf8');
    if (!html.includes('og:image')) continue;
    if (/[\\/]www[\\/]whats-new[\\/]/.test(f)) continue;   // SPEC-161: a theme page's preview is its newest picture (whats-new.test.mjs)
    n++;
    for (const s of [`<meta property="og:image" content="${SITE}/${SITE_PREVIEW.file}">`, `<meta property="og:image:type" content="image/jpeg">`,
      '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
      '<meta property="og:image:alt" content="A hero raising a glowing wand beside the words Adventurers of Drenerics">'])
      assert.ok(html.includes(s), path.relative(root, f) + ': ' + s);
  }
  assert.ok(n > 40, 'the preview tags are on every page (' + n + ')');
});

test('SPEC-136: the 10 old pictures are gone and nothing points at them; every game picture on a page is in the list', () => {
  for (const old of SITE_PICTURES_OLD) assert.ok(!fs.existsSync(www(old)), old + ' is still there');
  const files = [...htmlFiles(path.join(root, 'www')), ...['www/site.css', 'scripts/site-pages.mjs', 'scripts/site-shots.mjs', 'build/admin.html'].map(p => path.join(root, p))];
  const known = new Set(SITE_PICTURES.map(r => '/' + r.file));
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const old of SITE_PICTURES_OLD) assert.ok(!text.includes('/' + old) && !text.includes(`'www/${old}'`), path.relative(root, f) + ' points at ' + old);
    for (const m of text.matchAll(/src="(\/(?:home|guide)\/[^"]+)"/g)) assert.ok(known.has(m[1]), path.relative(root, f) + ': ' + m[1] + ' is not in SITE_PICTURES');
  }
});

test('SPEC-136: the new words for screen readers and the link preview are ready in French and Spanish', () => {
  const rows = [...SITE_PICTURES.filter(r => !r.id.startsWith('controls')), SITE_PREVIEW];
  assert.equal(rows.length, 8, 'the 7 new alt texts and the link preview\'s');
  for (const r of rows) for (const l of ['fr', 'es']) {
    assert.ok(r.alt[l] && r.alt[l].length > 20, (r.id || 'preview') + ' ' + l);
    assert.notEqual(r.alt[l], r.alt.en);
  }
});

test('SPEC-136 part B: site-shots.mjs takes every listed picture on today\'s game, with no card covering the view', () => {
  const src = read('scripts/site-shots.mjs'), shared = read('scripts/shots-game.mjs');
  assert.match(src, /from '\.\/shots-game\.mjs'/, 'site-shots uses the helpers it shares with store-shots');
  assert.match(read('scripts/store-shots.mjs'), /from '\.\/shots-game\.mjs'/, 'store-shots uses the same helpers');
  assert.match(src, /SITE_PICTURES/, 'the files and sizes come from the one list');
  // stale points 1 and 2: the Playing together card is marked seen, Vital's adventure and the First dive are stopped
  assert.match(shared, /'togetherCard'/);
  assert.match(shared, /adv: 'stopped'[^}]*asked: true[^}]*dive: 'stopped'/);
  // stale point 3: the parent picture is the portal's (stand-in data), not the parent area behind the grown-up PIN
  assert.match(src, /openPortal\(/);
  assert.doesNotMatch(src, /five quick taps|parentArea/);
  // a scene for every row (the portal is taken by portal-shots.mjs)
  const scenes = src.slice(src.indexOf('const SCENES = {'), src.indexOf('const server = await serve();'));
  for (const r of SITE_PICTURES) if (r.scene !== 'portal') assert.match(scenes, new RegExp(`\\n  '?${r.scene}'?: \\{`), 'scene ' + r.scene);
  assert.match(scenes, /missions\.vendor\('blacksmith'\)/, 'the Blacksmith scene opens the Blacksmith');
  // the test game only: a name from the game's list, no email address in the game scripts
  assert.match(shared, /name: 'Kestrel'/);
  for (const s of [src, shared]) assert.doesNotMatch(s, /@[a-z0-9-]+\.[a-z]/i);
});

test('SPEC-136: the website\'s What is new says the pictures show the game as it is today', () => {
  const line = 'The website now shows the game as it looks today, with the new 3D heroes, castles and the Blacksmith.';
  assert.ok(gameHistory(read(GAME_FILE)).some(h => (h.web || []).includes(line)), 'a web line in GAME_HISTORY');
  assert.ok(read('www/release-notes.html').includes(line), 'on the What is new page');
});
