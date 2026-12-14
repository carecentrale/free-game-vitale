// Tap the sky to learn, and the Sky book (SPEC-159, EPIC-20): the facts are the PM's table word for word, the lines the
// Lore Keeper's (SUP-023), the photos NASA's own (credited "Image: NASA", loaded only when a card opens), a tap picks the
// nearest sky thing within 6 degrees and never digs, builds or casts, the fact level follows the child's level, the finds
// go into the Sky book with the saved game, and the Sky watcher badges pay the one gem ladder. The world code runs as in
// sterrow.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const rules = cut('// ---- Tap the sky: the rules (SPEC-159, EPIC-20) ----', '// ---- end of tap the sky rules ----');
const world = cut('// ---- Tap the sky in the world (SPEC-159, EPIC-20) ----', '// ---- end of tap the sky in the world ----');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ SB_THINGS, SKYBOOK, setSkyBookSettings, SB_ANGLE, sbThing, sbByNo, sbFindable, sbInSky, sbFact, sbPick, sbArea, sbFrom, sbBadgeCount })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const D = vm.runInContext(game.slice(start, end) + api, ctx);
const plain = o => JSON.parse(JSON.stringify(o));
const T = plain(D.SB_THINGS);

// the PM's table (a small CSV reader: quoted fields with "" inside)
function csv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...r] = rows; return r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i]])));
}
const FACTS = csv(read('www/data/sky_facts.csv'));
// photos the builder left out (another agency's credit, or too dark), and the four it swapped for a fitting NASA photo
const LEFT_OUT = ['gsfc_20171208_archive_e000732', 'pia16680', 'pia17485', 'pia18913', 'sts054-97-018'];
const SWAPPED = { 'The First Egg': 'pia15653', 'The Skimstone Three': 'pia15653', 'The Open Door': 'pia15653', 'The welcome picture': 'jsc2012e065057',
  // 14 Dec 2026 (hand-off: SPEC-159 photos for four sky cards): NASA-only photos picked by the PM
  'The Star Roads': 'iss074e0521637', 'The Deepfoot': 'pia09959', "The Imp's Hat": 'iss062e081621', 'The Keeping Bell': 'pia23121' };

test('done when 1 and 7: 33 sky things with the PM\'s facts word for word, the Lore Keeper\'s lines, and NASA photos credited "Image: NASA"', () => {
  assert.equal(T.length, 33); assert.equal(FACTS.length, 33);
  T.forEach((t, i) => {
    const F = FACTS[i];
    assert.equal(t.no, i + 1, 'row numbers never move'); assert.equal(t.thing, F.sky_thing); assert.equal(t.real, F.real_thing);
    assert.equal(t.short, F.fact_short_under_60, t.id); assert.equal(t.full, F.fact_full_60_and_over, t.id);
    const want = SWAPPED[F.sky_thing] || (LEFT_OUT.includes(F.nasa_photo_id.toLowerCase()) ? undefined : F.nasa_photo_id.toLowerCase());
    assert.equal(t.photo, want, t.id);
    if (t.photo) { const p = path.join(root, 'www/img/sky', t.photo + '.webp'); assert.ok(fs.existsSync(p), p); assert.ok(fs.statSync(p).size <= 60 * 1024, 'at most 60 KB: ' + p); }
    assert.ok(t.line.length < 80 && t.line.length > 10, t.id);
  });
  assert.equal(new Set(T.map(t => t.id)).size, 33);
  // 31 can be found now (the Homecomer comes later)
  assert.deepEqual(T.filter(t => t.find === 0).map(t => t.id), ['homecomer']);
  // the Lore Keeper's lines, word for word (SUP-023 parts 1, 2 and 7)
  const L = Object.fromEntries(T.map(t => [t.id, t.line]));
  assert.equal(L.borda, 'Borda, the amber moon: the low note. Hum low and she hums back.');
  assert.equal(L.sun, "The Sun: Old Hum's Held Note, sung all day without a breath.");
  assert.equal(L.homespark, "A homespark! A crumb from the Homecomer's road. Hum it home!");
  assert.equal(L.door, 'The Open Door: a ring of stars left open, so anyone can rest.');
  assert.equal(L.blue, "This sky is sung in your verse's own key. No other sky is the same.");
  assert.equal(L.honey, 'A honey sky! In a dusky key the day glows warm and sunsets turn blue.');
  assert.equal(L.harmony, 'The Harmony Sun sings above the sun. Look: you have two shadows!');
  assert.equal(L.welcome, 'This star picture was overhead on your very first night here.');
  assert.equal(L.sunset, 'The sun takes the long way home, and paints the sky gold.');
  assert.equal(L.dawn, 'The land turns to the sun. Good morning, Drenerics!');
  // the twelve star pictures are the night sky's own pictures
  const pics = T.filter(t => t.kind === 'pic').map(t => t.key), NS = [...new Set([...game.matchAll(/^(The [^,]+),\d+,/gm)].map(m => m[1]))];
  assert.equal(pics.length, 12); assert.deepEqual([...pics].sort(), [...NS].sort());
  assert.deepEqual(T.filter(t => t.kind === 'ot').map(t => t.key).sort(), ['banded', 'circlet', 'harmony', 'pale', 'twostep']);
  // no star signs, astrology or fortune telling; no NASA logo or endorsement
  const words = JSON.stringify(T) + world;
  for (const w of [/astrolog/i, /horoscope/i, /zodiac/i, /fortune/i, /star sign/i, /endorse/i]) assert.doesNotMatch(words, w);
  assert.match(world, /credit: 'Image: NASA'/);
  assert.doesNotMatch(read('www/img/sky/../../play/index.html').slice(0, 0) + world, /nasa-logo|meatball/i);
  // every line can be translated
  assert.match(game, /langTable\('skyThing', SB_THINGS, \['name', 'line', 'real', 'short', 'full'\]\);/);
  assert.match(game, /langTable\('skyBook', SB_TEXT\);/);
  // every photo is listed in docs/ASSETS.md and the licence note is there
  const assets = read('docs/ASSETS.md');
  for (const f of fs.readdirSync(path.join(root, 'www/img/sky'))) assert.ok(assets.includes('www/img/sky/' + f + ' ('), f);
  assert.ok(fs.existsSync(path.join(root, 'docs/licences/NASA-images.txt')));
  assert.match(read('www/terms.html'), /id="sky-credit">Sky card photos: NASA/);
});

test('done when 1 and 3: a tap picks the nearest sky thing within 6 degrees; otherwise the sky itself (dawn, sunset, day stars, blue or honey)', () => {
  const u = a => [Math.sin(a), Math.cos(a), 0];
  const C = [{ id: 'borda', dirs: [u(0.3)] }, { id: 'onda', dirs: [u(0.4)] }, { id: 'firstegg', dirs: [u(1.0), u(1.05)] }];
  assert.equal(D.sbPick(C, u(0.31)).id, 'borda'); assert.equal(D.sbPick(C, u(0.38)).id, 'onda');
  assert.equal(D.sbPick(C, u(1.04)).id, 'firstegg');
  assert.equal(D.sbPick([C[0]], u(0.3 + D.SB_ANGLE * 0.99)).id, 'borda');
  assert.equal(D.sbPick([C[0]], u(0.3 + D.SB_ANGLE * 1.01)), null, 'more than 6 degrees away');
  assert.equal(D.sbPick(C, u(0.7)), null);
  const sun = [Math.cos(0.1), Math.sin(0.1), 0], up = [0, 1, 0];
  assert.equal(D.sbArea({ r: [Math.cos(0.2), Math.sin(0.2), 0], sun, part: 4, light: 0.5, dusky: false, picNear: false }), 'sunset');
  assert.equal(D.sbArea({ r: [Math.cos(0.2), Math.sin(0.2), 0], sun, part: 0, light: 0.5, dusky: false, picNear: false }), 'dawn');
  assert.equal(D.sbArea({ r: up, sun: [0.3, 0.9, 0.3], part: 2, light: 1, dusky: false, picNear: false }), 'blue');
  assert.equal(D.sbArea({ r: up, sun: [0.3, 0.9, 0.3], part: 2, light: 1, dusky: true, picNear: false }), 'honey');
  assert.equal(D.sbArea({ r: up, sun: [0.3, 0.9, 0.3], part: 2, light: 1, dusky: false, picNear: true }), 'daystars');
  assert.equal(D.sbArea({ r: up, sun: [0.3, -0.9, 0.3], part: 5, light: 0, dusky: false, picNear: false }), null, 'nothing at night but the things themselves');
  assert.equal(D.sbArea({ r: [1, -0.2, 0], sun: [0.3, 0.9, 0.3], part: 2, light: 1, dusky: false, picNear: false }), null, 'never below the horizon');
  // the star picture's lines for 6 seconds (thin gold)
  assert.match(world, /function sbShowLines\(pic\) \{\n  sbLinesPic = pic; sbLinesT = 6;/);
  assert.match(world, /color: 0xffd54a/);
});

test('done when 2: tapping the sky never digs, builds or casts, and does nothing under a roof, in the Underhum or for night things by day', () => {
  // the tap on the sky is the pointer's "nothing under the finger" branch, after the spell (which casts first) and every creature, person and tree
  const i = game.indexOf("  if (!a) { sbPend = { id: e.pointerId }; return; }"), spell = game.lastIndexOf("kind === 'spell') { pendingCast", i), dig = game.indexOf('digging = { x: dx', i);
  assert.ok(i > 0 && spell > 0 && spell < i && dig > i);
  assert.match(game, /if \(sbPend && press && press\.id === e\.pointerId && sbPend\.id === e\.pointerId && !press\.moved\) \{ try \{ sbTap\(e\.clientX, e\.clientY\); \}/);
  assert.match(world, /if \(dunP \|\| caveDim > 0\.3 \|\| !dnNow \|\| !SB_THINGS\.some\(sbFindable\)\) return null;/);
  // stars, moons at night, the Bead, the Morelings and sparks are candidates only while they are drawn
  assert.match(world, /if \(nsStars\.visible && nsStarMat\.uniforms\.fade\.value > 0\.25\)/);
  assert.match(world, /if \(rmObj && rmObj\.bead\.visible\)/);
  assert.match(world, /if \(nsMore\.visible\)/); assert.match(world, /if \(nsSpark\.visible\)/);
  // no records, nothing sent
  for (const w of ['logEvent(', 'logOnce(', 'sendWs', 'channel.send', '.rpc(', 'fetch(']) assert.ok(!rules.includes(w) && !world.includes(w), w);
});

test('done when 4 and 6: the fact follows the child\'s level, first finds say so and are kept with the saved game; this world\'s sky only', () => {
  const borda = D.sbThing('borda');
  assert.equal(D.sbFact(borda, 1), borda.short); assert.equal(D.sbFact(borda, 59), borda.short); assert.equal(D.sbFact(borda, 60), borda.full); assert.equal(D.sbFact(borda, 150), borda.full);
  assert.match(world, /isNew: 'New in your Sky book!'/);
  assert.match(world, /if \(isNew\) \{ bookFind\('sky', t\); badgeT = 0; \}/);
  // the Sky book is a side of the Ringbook: kept in the saved game's book with the trees and bushes
  assert.match(game, /var bookFound = \{ trees: new Set\(\), bushes: new Set\(\), sky: new Set\(\) \};/);
  assert.match(game, /  sky: \{ items: \(\) => SB_THINGS\.filter\(t => SKYBOOK\.on\[t\.id\] === 1\)\.concat\(NC_BOOK\.filter\(t => NC\.on\[t\.key\] === 1\)\), id: k => k\.no,/);
  assert.deepEqual(plain(D.sbFrom([1, 2, 2, 33, 34, 0, 'x', 1.5])), [1, 2, 33]);
  assert.match(world, /count: 'You have found \{n\} of \{t\} sky things\.'/);
  assert.match(world, /notHere: 'Not in this sky'/);
  const key = { dusky: false, overtones: [{ kind: 'circlet' }] };
  assert.ok(D.sbInSky(D.sbThing('circlet'), key)); assert.ok(!D.sbInSky(D.sbThing('pale'), key));
  assert.ok(D.sbInSky(D.sbThing('blue'), key)); assert.ok(!D.sbInSky(D.sbThing('honey'), key));
  assert.ok(D.sbInSky(D.sbThing('honey'), { dusky: true, overtones: [] })); assert.ok(!D.sbInSky(D.sbThing('homecomer'), key));
});

test('done when 5: Sky watcher badges at 3, 8, 15, 22 and 31 finds pay the one gem ladder; the Long Glass and Bead Night count', () => {
  assert.deepEqual(plain(D.SKYBOOK.badges), [3, 8, 15, 22, 31]);
  assert.match(game, /\{ id: 'skywatch', levels: \(\) => SKYBOOK\.badges, count: \(\) => sbBadgeCount\(bookFound\.sky, sbGlassKinds\(\), sbBeads\(\)\), open: \(\) => true \}/);
  assert.match(game, /skywatch: \{ name: 'Sky watcher', what: 'sky things found', names: \['Sky Spotter', 'Moon Watcher', 'Star Reader', 'Night Keeper', 'Skyreader'\] \}/);
  assert.equal(D.sbBadgeCount(new Set([1, 2]), 3, true), 6); assert.equal(D.sbBadgeCount(new Set(), 0, false), 0);
  assert.match(game, /let BADGE_LADDER = \[25, 75, 250, 800, 2500\];/);
});

test('done when 7 and part E: the owner\'s Sky book card (each thing, the photo, the level, the five badges); guide, help and release note', () => {
  D.setSkyBookSettings({ sb_on_borda: 0, sb_photo: 0, sb_level: 40, sb_b1: 2, sb_b2: 2, sb_b3: 10, sb_b4: 12, sb_b5: 20 });
  assert.equal(D.SKYBOOK.on.borda, 0); assert.ok(!D.sbFindable(D.sbThing('borda'))); assert.equal(D.SKYBOOK.photo, 0); assert.equal(D.SKYBOOK.level, 40);
  assert.deepEqual(plain(D.SKYBOOK.badges), [2, 3, 10, 12, 20], 'always going up');
  D.setSkyBookSettings({});
  assert.equal(D.SKYBOOK.on.borda, 1); assert.equal(D.SKYBOOK.level, 60);
  const keys = ['sb_photo', 'sb_level', 'sb_b1', 'sb_b2', 'sb_b3', 'sb_b4', 'sb_b5', ...T.map(t => 'sb_on_' + t.id)];
  for (const k of keys) { assert.match(game, new RegExp(`\\['${k}', 'skybook',`), k); assert.match(admin, new RegExp(`\\['${k}', 'skybook',`), k); }
  assert.match(admin, /\['skybook', 'Sky book', \[\]\]/); assert.match(admin, /skybook: 'tuning'/);
  assert.match(game, /setSterrowSettings\(v\); setSkyBookSettings\(v\);/);
  const guide = read('www/how-to-play.html');
  assert.ok(guide.includes('Tap the sun, a moon, a star picture or a shooting star to learn about it. Each card has a line from Drenerics, a true fact and a real photo from NASA. Everything you find goes into your Sky book, next to the Ringbook, and earns Sky watcher badges.'));
  const help = JSON.parse(read('www/data/help.json')).articles;
  assert.ok(help.some(a => a.id === 'sky-photos' && /NASA does not make or endorse the game/.test(a.text.join(' '))));
  assert.ok(help.some(a => a.id === 'sky-facts'));
  assert.match(game, /Tap the sky to learn! Every moon, star picture and far world has a card with a true fact and a real NASA photo\. Fill your Sky book for badges\./);
});
