// SPEC-056 (store words) and SPEC-057 (store pictures): the Google Play store page.
// The words are kept in docs/STORE_LISTING.md, the pictures in assets/store/listing/ (made by scripts/store-shots.mjs
// from the list in scripts/shots-list.mjs). Google's rules: https://support.google.com/googleplay/android-developer/answer/9866151
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PICTURES, FEATURE, SETS, BAND } from '../shots-list.mjs';
import { SITE } from '../site-pages.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const listing = read('docs/STORE_LISTING.md');
const part = name => {
  const m = listing.match(new RegExp('## ' + name + '\\n\\n```text\\n([\\s\\S]*?)\\n```'));
  assert.ok(m, 'docs/STORE_LISTING.md has a "' + name + '" block');
  return m[1];
};
const title = part('Title'), short = part('Short description'), full = part('Full description');
const all = [title, short, full].join('\n');

// ---- SPEC-056: the words ----
test('SPEC-056 done when 1: the words are the spec\'s, in docs/STORE_LISTING.md; the old draft says it is replaced', () => {
  assert.equal(title, 'Adventurers of Drenerics');
  assert.equal(short, 'Dig, build and explore a block world. Maths and word quizzes. Parents in charge.');
  // SPEC-125 (EPIC-15, 0.6.230) changed the first line: kids and teens, no age numbers (Play stays 9 and over)
  assert.ok(full.startsWith('A block-building adventure for kids, teens and their families. Adventurers of Drenerics is your world of learning and solving.'));
  assert.doesNotMatch(full.split('\n')[0], /\d/, 'no age numbers in the first line');
  assert.ok(full.endsWith('Privacy: https://dreneric.com/privacy.html'));
  assert.equal(full.length, 2404, 'the full description of SPEC-056 version 3 with SPEC-125\'s first line has 2404 characters');
  assert.match(read('docs/PLAY_STORE_PREP.md').split('\n')[0], /Replaced by docs\/STORE_LISTING\.md/);
});

test('SPEC-056 done when 2: within Google\'s limits (title 30, short 80, full 4,000) and none of the words that are not allowed', () => {
  assert.ok(title.length <= 30, 'title ' + title.length);
  assert.ok(short.length <= 80, 'short description ' + short.length);
  assert.ok(full.length <= 4000, 'full description ' + full.length);
  const banned = [/\bbest\b/i, /\btop\b/i, /\bnumber (one|1)\b/i, /#1\b/, /\bno\.? ?1\b/i, /\baward/i, /\bfree\b/i, /\bsale\b/i, /\bdiscount/i, /\bcheap/i, /\bprice/i, /\b\d+ ?% off\b/i,
    /\bdownload now\b/i, /\binstall now\b/i, /\bget it now\b/i, /\bplay now\b/i, /\bbuy now\b/i, /teacher approved/i, /\bminecraft\b/i, /\broblox\b/i, /\bfortnite\b/i,
    /\b(guaranteed|proven) to\b/i, /\bimproves? (grades|scores)\b/i, /"[^"]+" ?[-–—]/];
  for (const b of banned) assert.doesNotMatch(all, b, 'not allowed: ' + b);
  assert.doesNotMatch(all, /\p{Extended_Pictographic}/u, 'no emoji');
  const caps = (all.match(/\b[A-Z]{3,}\b/g) || []).filter(w => !['PIN'].includes(w));   // an abbreviation, not emphasis
  assert.deepEqual(caps, [], 'no words in capitals for emphasis');
});

test('SPEC-056 done when 3 and 5: every claim is marked true for the public build; the privacy address is the privacy page on dreneric.com', () => {
  const rows = listing.split('## Each claim')[1].split('\n').filter(l => /^\| (?!Claim|:-)/.test(l));
  assert.ok(rows.length >= 20, 'the claims table is there: ' + rows.length);
  for (const r of rows) assert.match(r, /\| Yes \|$/, 'claim not true for the public build: ' + r);
  assert.ok(full.includes(`Privacy: ${SITE}/privacy.html`));
  assert.ok(fs.existsSync(path.join(root, 'www/privacy.html')), 'the privacy page exists in the website');
  // "No purchases in this version" stays only while no purchase is switched on
  const admin = portalPage('www');
  assert.match(admin, /SKY_TOPUPS_ON\s*=\s*false/, 'sky ticket top-ups are off, so "No purchases" is true');
  assert.ok(full.includes('No purchases in this version.'));
});

// ---- SPEC-057: the pictures ----
// Reads a PNG's size, colour type and whether it has a transparency chunk, from its header (no image library needed)
function png(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('latin1', 1, 4), 'PNG', file + ' is a PNG');
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20), colour = b[25];
  let p = 8, trns = false;
  while (p < b.length) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8); if (t === 'tRNS') trns = true; if (t === 'IEND') break; p += 12 + n; }
  return { width, height, alpha: colour === 4 || colour === 6 || trns, bytes: b.length, b };
}
// The rows of pixels of a PNG without transparency (colour type 2, 8 bits), to look at the caption band's colour
function pixelRows(b, width, height) {
  let p = 8; const idat = [];
  while (p < b.length) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8); if (t === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + n)); if (t === 'IEND') break; p += 12 + n; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), bpp = 3, stride = width * bpp, rows = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
      line[i] = (line[i] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255;
    }
    rows.push(line); prev = line;
  }
  return rows;
}
const OUT = path.join(root, 'assets/store/listing');
const shots = PICTURES.flatMap(r => r.sets.map(set => ({ ...r, set, file: path.join(OUT, `${set}-${r.id}.png`) })));

test('SPEC-057: one list of pictures with the captions word for word, short words for screen readers, and the sizes Google asks for', () => {
  assert.deepEqual(PICTURES.map(r => r.caption), ['Dig, build and explore', 'Find castles, markets and missions', 'Meet dragons, birds and friendly guides',
    'Learn maths and words as you play', 'Make your own hero', 'Play together in private worlds', 'Parents are in control', 'Your first adventure, step by step']);
  assert.deepEqual(PICTURES.filter(r => r.sets.includes('tablet')).map(r => r.id), ['01-dig', '02-castle', '04-learn', '07-parents'], 'tablet: pictures 1, 2, 4 and 7');
  for (const r of [...PICTURES, FEATURE]) assert.ok(r.alt && r.alt.length <= 140, r.id + ': words for screen readers, 140 characters at most');
  assert.deepEqual([SETS.phone.width, SETS.phone.height, SETS.tablet.width, SETS.tablet.height, FEATURE.width, FEATURE.height], [1920, 1080, 2560, 1440, 1024, 500]);
  assert.ok(BAND.share < 0.2, 'the caption band is less than one fifth of the picture');
});

test('SPEC-057 done when 1 and 3: every picture is there, at its size, with no transparency and under 8 MB', () => {
  for (const s of shots) {
    assert.ok(fs.existsSync(s.file), 'missing ' + path.basename(s.file) + ': run scripts/store-shots.mjs');
    const p = png(s.file);
    assert.deepEqual([p.width, p.height], [SETS[s.set].width, SETS[s.set].height], path.basename(s.file));
    assert.equal(p.alpha, false, path.basename(s.file) + ' has no transparency');
    assert.ok(p.bytes < 8 * 1024 * 1024, path.basename(s.file) + ' is under 8 MB');
  }
  const f = png(path.join(OUT, FEATURE.id + '.png'));
  assert.deepEqual([f.width, f.height, f.alpha], [1024, 500, false], 'the feature graphic');
  assert.ok(f.bytes < 8 * 1024 * 1024);
  const readme = read('assets/store/listing/README.md');
  for (const s of shots) assert.ok(readme.includes(`| ${path.basename(s.file)} | ${s.caption} |`), 'README lists ' + path.basename(s.file));
});

test('SPEC-057 done when 2: each screenshot has its caption band at the bottom, less than one fifth of its height, in the warm menu colour', () => {
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const bg = hex(BAND.bg);
  for (const s of shots) {
    const p = png(s.file), rows = pixelRows(p.b, p.width, p.height);
    const parchment = y => { const r = rows[y]; let n = 0; for (let x = 0; x < p.width; x += 16) if (Math.abs(r[x * 3] - bg[0]) + Math.abs(r[x * 3 + 1] - bg[1]) + Math.abs(r[x * 3 + 2] - bg[2]) < 12) n++; return n / (p.width / 16); };
    assert.ok(parchment(p.height - 3) > 0.6, path.basename(s.file) + ': the band is at the bottom');
    let top = p.height - 1; while (top > 0 && parchment(top - 1) > 0.3) top--;
    assert.ok((p.height - top) / p.height < 0.2, path.basename(s.file) + ': band ' + (p.height - top) + ' of ' + p.height + ' pixels');
  }
});

test('SPEC-057 done when 5: the game\'s name on the feature graphic is fully inside the middle 70% of its width', () => {
  const src = read('scripts/store-shots.mjs');
  assert.match(src, /name\.textContent = 'Adventurers of Drenerics'/);
  assert.match(src, /left:\$\{cut\.x \+ cut\.width \/ 2\}px;[^`]*transform:translateX\(-50%\)/, 'the name is centred on the graphic');
  // its width in the picture: the dark letters' columns, found in the rows where the name is drawn
  const f = png(path.join(OUT, FEATURE.id + '.png')), rows = pixelRows(f.b, f.width, f.height);
  let x0 = f.width, x1 = 0;
  for (let y = 80; y < 170; y++) for (let x = 0; x < f.width; x++) { const r = rows[y], i = x * 3; if (r[i] === 0x1d && r[i + 1] === 0x2a && r[i + 2] === 0x3d) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); } }
  assert.ok(x1 > x0, 'the name is drawn in the logo\'s dark blue');
  assert.ok(x0 >= f.width * 0.15 && x1 <= f.width * 0.85, `the name spans ${x0} to ${x1} of ${f.width}`);
});

test('SPEC-057: never in a picture: a world code, a typed name, an email address or a price (the script hides and never sets them)', () => {
  const src = read('scripts/store-shots.mjs') + read('scripts/shots-game.mjs');   // the shared helpers since SPEC-136
  assert.match(src, /name: 'Kestrel'/, 'the test hero has a name from the game\'s list');
  assert.doesNotMatch(src, /@[a-z0-9-]+\.[a-z]/i, 'no email address anywhere in the script');
  assert.match(src, /async function tidy\(page\)/);
  assert.match(src, /\\b\(World\|Code\)\\b/, 'world code lines are hidden');
  assert.doesNotMatch(src, /\$\d|CAD|USD|\bprice:/, 'no price is set or shown');
});
