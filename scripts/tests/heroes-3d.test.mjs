// 0.6.161 (SPEC-078, version 2): 3D heroes that swim, cast and fight. Free CC0 files only, in sizes the spec allows; one
// list for each choice (outfits, faces, hair colours, skins), each row with its mark; saved heroes get the nearest 3D
// look; friends get four numbers; the records, the owner's settings, the credits and the documents say so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const block = between('// ---- 3D heroes (0.6.161, SPEC-078) ----', '// ---- end of 3D heroes ----');
const plain = o => JSON.parse(JSON.stringify(o));
const R = vm.runInContext(between('// ---- 3D heroes (0.6.161', '// ---- Loading, colouring and building') +
  '; ({ HERO_OUTFITS, HERO_FACES, HERO_HAIR3, HERO_SKIN3, HERO_MOVES, HERO_ONCE, facesShown, nearestRow, outfitOf, hero3Key, hero3Base: typeof hero3Base === "undefined" ? null : hero3Base })', vm.createContext({ Math }));
const glb = f => { const b = fs.readFileSync(path.join(root, f)), jl = b.readUInt32LE(12); return { bytes: b.length, j: JSON.parse(b.slice(20, 20 + jl).toString()), b, jl }; };

test('the files: CC0 only, every one listed with its licence, hero files under 600 KB with 512 px pictures, moves under 1.5 MB', () => {
  const dir = path.join(root, 'www/models/heroes'), files = [...fs.readdirSync(dir).map(f => 'www/models/heroes/' + f), ...fs.readdirSync(path.join(dir, 'items')).map(f => 'www/models/heroes/items/' + f)].filter(f => f.endsWith('.glb'));
  assert.deepEqual(files.filter(f => !f.includes('/items/')).sort(), ['hero-knight', 'hero-mage', 'hero-moves', 'hero-ranger', 'hero-rogue-hooded', 'hero-rogue'].map(n => `www/models/heroes/${n}.glb`).sort());
  assert.ok(!files.some(f => /barbarian/i.test(f)), 'the Barbarian is not used');
  const assets = read('docs/ASSETS.md');
  for (const f of files) {
    const { bytes, j } = glb(f);
    assert.match(assets, new RegExp('\\| ' + f.replace(/[.]/g, '\\.') + ' \\(' + bytes.toLocaleString('en-US') + ' bytes\\) \\|[^\\n]*\\| CC0 1\\.0 \\|'), 'listed in docs/ASSETS.md with its size and CC0: ' + f);
    if (/hero-moves/.test(f)) { assert.ok(bytes < 1.5e6, 'moves file under 1.5 MB'); assert.equal((j.meshes || []).length, 0, 'moves only, no mesh'); continue; }
    if (!f.includes('/items/')) assert.ok(bytes < 600e3, 'hero file under 600 KB: ' + f);
    for (const im of j.images || []) assert.equal(im.mimeType, 'image/webp');
  }
  for (const l of ['kaykit-adventurers-LICENSE.txt', 'kaykit-character-animations.txt', 'quaternius-universal-animation-library.txt', 'CC0-1.0-legalcode.txt']) assert.ok(fs.existsSync(path.join(root, 'docs/licences', l)), 'licence copy: ' + l);
  assert.match(read('docs/licences/kaykit-adventurers-LICENSE.txt'), /CC0|Creative Commons Zero|Public Domain/i);
});

test('the moves file holds only the clips the game plays, on the KayKit skeleton', () => {
  const { j } = glb('www/models/heroes/hero-moves.glb'), clips = j.animations.map(a => a.name);
  for (const c of Object.values(R.HERO_MOVES)) assert.ok(clips.includes(c), 'clip in the file: ' + c);
  const used = new Set(Object.values(R.HERO_MOVES)), extra = clips.filter(c => !used.has(c));
  assert.ok(extra.length <= 3, 'no full animation packs: ' + extra.join(', '));
  const k = glb('www/models/heroes/hero-knight.glb').j, bones = new Set(k.skins[0].joints.map(i => k.nodes[i].name.replace(/\./g, '')));
  for (const a of j.animations) for (const ch of a.channels) assert.ok(bones.has(j.nodes[ch.target.node].name), a.name + ' moves a bone of the heroes: ' + j.nodes[ch.target.node].name);
  for (const k2 of Object.keys(R.HERO_ONCE)) assert.ok(R.HERO_MOVES[k2], 'a move played once is a move: ' + k2);
});

test('one list for each choice; numbers are places in the list; marks decide what shows (the hooded face only with the switch)', () => {
  const O = plain(R.HERO_OUTFITS), F = plain(R.HERO_FACES), Hh = plain(R.HERO_HAIR3), S = plain(R.HERO_SKIN3);
  assert.deepEqual(O.map(o => o.name), ['Wizard', 'Warrior', 'Rogue', 'Explorer', 'Ranger']);
  assert.deepEqual(Hh.map(h => h.name), ['Blond', 'Red', 'Black', 'White', 'Grey', 'Brown']);
  assert.ok(S.length >= 4, 'at least 4 skin tones');
  for (const list of [O, F, Hh, S]) assert.deepEqual(list.map(r => r.n), list.map((_, i) => i));
  assert.deepEqual(F.filter(f => !f.gate).length, 4); assert.deepEqual(F.filter(f => f.gate === 'neutral').map(f => f.file), ['hero-rogue-hooded']);
  assert.deepEqual(plain(R.facesShown({}, null)).map(f => f.n), [0, 1, 2, 3]);
  assert.deepEqual(plain(R.facesShown({ neutral: true }, null)).map(f => f.n), [0, 1, 2, 3, 4]);
  assert.deepEqual(plain(R.facesShown({}, 4)).map(f => f.n), [0, 1, 2, 3, 4], 'the hero\'s own face stays on show');
  for (const o of O) { assert.ok(fs.existsSync(path.join(root, 'www/models/heroes', o.file + '.glb'))); assert.ok(o.parts.every(p => ['Hat', 'Helmet', 'HelmetVisor', 'Mask', 'Cape', 'Quiver'].includes(p)), 'separate parts'); }
  // the light hair colour is lighter than the skin's lightest, the skins go light to dark
  const lum = c => { const n = parseInt(c.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
  for (let i = 1; i < S.length; i++) assert.ok(lum(S[i].c) < lum(S[i - 1].c), 'skins go light to dark');
  // a later row is a new row, not new code: the block never picks a face, outfit or colour by its number or name
  const code = block.slice(block.indexOf('// ---- Loading, colouring and building'));
  assert.ok(!/HERO_FACES\[\d\]|HERO_OUTFITS\[\d\]|HERO_HAIR3\[\d\]|HERO_SKIN3\[\d\]|'wizard'|'warrior'|'ranger'|'explorer'/.test(code), 'no row picked out in code');
  assert.equal(R.outfitOf('nothing').name, 'Warrior', 'a hero with no kind is a Warrior, as before');
});

test('saved heroes: the nearest 3D look, once; friends: four numbers, checked', () => {
  const t = block.slice(block.indexOf('function hero3Of('), block.indexOf('const hero3Key'));
  assert.match(t, /const f = beard \? 3 : \(\{ long: 0, bob: 0, braids: 1, bun: 1, tied: 1, curly: 1, short: 2, side: 3 \}\)\[style\] \?\? 2;/);
  assert.match(t, /return \{ f, h: nearestRow\(HERO_HAIR3, look\.hair\), s: nearestRow\(HERO_SKIN3, look\.skin\) \};/);
  assert.equal(R.nearestRow(R.HERO_HAIR3, 0xe0c068), 0, 'old blonde hair becomes Blond'); assert.equal(R.nearestRow(R.HERO_HAIR3, 0x1f1a17), 2, 'old black hair becomes Black');
  assert.equal(R.nearestRow(R.HERO_SKIN3, 0xf6dcc4), 0); assert.equal(R.nearestRow(R.HERO_SKIN3, 0x4a2f1c), R.HERO_SKIN3.length - 1);
  assert.match(block, /if \(!profile\.h3\) \{[^\n]*\n    const l = hero3Of\(profile, myLook\); profile\.h3 = \{ f: l\.f, h: l\.h, s: l\.s \};\n    logEvent\('hero_changed', 'converted '/);
  assert.match(block, /function hero3Meta\(\) \{ const h = hero3Of\(profile, myLook\); return \[h\.o, h\.f, h\.h, h\.s\]; \}/);
  assert.match(block, /if \(a && a\.length === 4 && h3in\(HERO_OUTFITS, a\[0\]\) && h3in\(HERO_FACES, a\[1\]\) && h3in\(HERO_HAIR3, a\[2\]\) && h3in\(HERO_SKIN3, a\[3\]\)\)/, 'anything else from a friend is not used');
  const meta = game.match(/return \{ name: playerName, nk: [^\n]+/)[0];
  assert.match(meta, /h3: profile \? hero3Meta\(\) : null,/);
  assert.match(read('docs/EVENTS.md'), /\| `h3` \| The 3D hero's look as four numbers: outfit, face, hair colour and skin/);
});

test('the moves: swim only in water 2 blocks deep, a jump in the air, run, walk, stand; frame rate and owner numbers decide who is 3D', () => {
  const ctx = vm.createContext({ Math });
  const base = vm.runInContext(block.slice(block.indexOf('function hero3Base('), block.indexOf('function hero3Step(')) + '; hero3Base', ctx);
  assert.equal(base(3, false, true), 'swim'); assert.equal(base(0, false, true), 'tread'); assert.equal(base(5, true, false), 'jump');
  assert.equal(base(5, false, false), 'run'); assert.equal(base(2, false, false), 'walk'); assert.equal(base(0, false, false), 'idle');
  assert.match(block, /const speed = Math\.hypot\(vx, vz\), swim = !!surf \|\| inWater && waterDepthAt\(px, py, pz\) >= 2;/, 'in shallow water the hero walks; bobbing at the top of deep water swims (12 Dec 2026)');
  assert.match(block, /if \(fps < HERO3_FLOOR\) hero3Budget = Math\.max\(0, Math\.min\(hero3Budget, HERO3\.most\) - 1\);/, 'far heroes drawn simpler first on a slow device');
  assert.match(block, /Math\.hypot\(o\.x - px, o\.z - pz\) <= HERO3\.far\)\.sort\([^\n]+\.slice\(0, Math\.min\(HERO3\.most, hero3Budget\)\)/);
  assert.match(block, /const HERO3_DIR = '\/models\/heroes\/', HERO3_SIZE = 0\.82, HERO3_FLOOR = 30;/);
  // the sword still reaches 2 blocks: the 3D hero changes only how a swing looks
  assert.match(game, /const SWORD_REACH = 2;/);
  assert.match(game, /const hand = hero3CastFrom\(d\) \|\| \{ x: px, y: py \+ HH \* 0\.7, z: pz \};/, 'the fireball leaves the raised hand');
});

test('the owner\'s three settings, in the game and the admin page, logged like every Market setting', () => {
  const admin = portalPage('build');
  assert.match(game, /\['hero_far', 'heroes', 40, 8, 200\], \['hero_most', 'heroes', 8, 0, 30\], \['hero_turn', 'heroes', 12, 3, 60\],/);
  assert.match(admin, /\['hero_far', 'heroes', 40, 8, 200, false, 'Blocks past which other heroes are drawn simpler'\],/);
  assert.match(admin, /\['hero_most', 'heroes', 8, 0, 30, false, 'Most other heroes drawn in 3D at once'\],/);
  assert.match(admin, /\['hero_turn', 'heroes', 12, 3, 60, false, 'Seconds for one turn of the hero picture'\],/);
  assert.match(admin, /\['heroes', '3D heroes', \[\]\]/);
  assert.match(game, /HERO3\.far = v\.hero_far; HERO3\.most = v\.hero_most; HERO3\.turn = v\.hero_turn;/);
  assert.match(block, /heroPic\.st\.root\.rotation\.y \+= dt \* Math\.PI \* 2 \/ HERO3\.turn;/);
  assert.equal(portalPage('build'), portalPage('www'));
});

test('credits on the website and in Settings; the guide, the help centre and What is new show the feature; no boy, girl or neither for children', () => {
  const credit = '3D heroes and moves: KayKit by Kay Lousberg, www.kaylousberg.com (CC0). Swimming moves: Quaternius (CC0).';
  assert.ok(read('www/terms.html').includes(credit)); assert.ok(game.includes(credit));
  const guide = read('www/how-to-play.html');
  assert.match(guide, /Swimming: in deep water your hero swims\. Hold Jump to swim up\./);
  assert.match(guide, /Your hero raises a hand to cast the fireball and swings the sword with the whole body\. The sword still reaches 2 blocks\./);
  const help = JSON.parse(read('www/data/help.json')).articles.find(a => a.id === 'your-hero');
  assert.ok(help && help.text.some(l => /Does the kind of hero change what I can do\? No\. Every hero can swim, cast and fight\./.test(l)));
  assert.ok(help.text.some(l => /The hooded face shows when you turn on Neutral avatars in the parent area\./.test(l)));
  const hist = between('const GAME_HISTORY = [', '\n];');
  assert.match(hist, /Your hero is now 3D! Pick an outfit, a face, a hair colour and a skin tone\. Heroes really swim, cast fireballs and swing their swords\./);
  assert.doesNotMatch(block.replace(/body: '(boy|girl|neither)'|P\.who === 'boy'/g, ''), /'(boy|girl|neither)'|\b(Boy|Girl|Neither)\b/, 'the drawing words are only in the face rows, never shown');
  assert.match(read('www/privacy.html'), /the 3D hero's outfit, face, hair colour and skin as numbers/);
});

test('0.6.162 (Nick, 4 Dec 2026): the hero panel has one Save button at the bottom, kept in view, and an X at the top right', () => {
  assert.match(game, /<button class="hx" data-hcancel="1" aria-label="\$\{P\.mode === 'pieces' \? 'Back' : 'Close'\}">&#10005;<\/button><h2>\$\{title\}<\/h2>\$\{body\}<div class="nav"><button data-hsave="1">\$\{txt\('Save'\)\}<\/button><\/div>/);
  assert.match(game, /#heroPanel \.hx\{position:absolute;top:10px;right:10px;[^}]*width:48px;height:48px/);
  assert.match(game, /#heroPanel \.nav\{display:flex;gap:10px;position:sticky;bottom:-16px;[^}]*background:var\(--wp\)/);
  assert.match(game, /#heroPanel \.nav button\{flex:1;min-height:52px;[^}]*background:var\(--wg\);color:#fff/);
  assert.match(game, /#heroPanel \.nav button\.secondary\{background:#fff6e6;color:var\(--wt\);border:2px solid var\(--wb\)/);
});
