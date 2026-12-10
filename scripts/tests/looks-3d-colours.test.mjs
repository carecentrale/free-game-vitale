// SPEC-139 (0.6.283): bought looks show on the 3D hero. The Dyer's colours paint the outfit's own cloth (palette cells per
// outfit, on the body, arms and legs only), Shiny, Glow and Rainbow work per part, friends see them from the colour names they
// already get (lk), and Try it shows the child's own 3D hero at the Dyer, the Tailor and Ottie's workshop.
// The browser test "SPEC-139" wears every colour kind on every outfit. Run:  node --test scripts/tests/looks-3d-colours.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const heroes = between('// ---- 3D heroes (0.6.161, SPEC-078) ----', '// ---- end of 3D heroes ----');
const looks = between('// ---- Free looks and dyes (0.6.115, SPEC-050 part D) ----', '// ---- The Tailor: capes, hats, pets and sparkle trails');

const R = vm.runInContext(between('// ---- 3D heroes (0.6.161', '// ---- Loading, colouring and building') + '; ({ HERO_OUTFITS })', vm.createContext({ Math }));
const cloth = vm.runInContext(
  'const LOOK_PARTS = ["shirt", "pants", "shoes", "belt"]; const DYES = { dye_red: { c: 0xd93b3b, step: "basic" }, dye_gold: { c: 0xd9b23a, step: "shiny" }, dye_glow_green: { c: 0x7dff8a, step: "glow" }, dye_rainbow: { c: 0xff5a5a, step: "rainbow" } };' +
  heroes.slice(heroes.indexOf('function hero3Cloth('), heroes.indexOf('function hero3Mat(')) + '; hero3Cloth', vm.createContext({ Math }));
const plain = o => JSON.parse(JSON.stringify(o));

test('every outfit has its cloth map: shirt, trousers, shoes and belt, cells inside the 8 by 4 palette (Q2)', () => {
  for (const o of R.HERO_OUTFITS) {
    assert.deepEqual(Object.keys(o.cloth), ['shirt', 'pants', 'shoes', 'belt'], o.name);
    for (const cells of Object.values(o.cloth)) for (const [x, y, only] of cells) {
      assert.ok(x >= 0 && x < 8 && y >= 0 && y < 4, o.name + ' cell ' + x + ',' + y);
      assert.ok(only === undefined || only === 'top' || only === 'legs');
    }
  }
  const ex = R.HERO_OUTFITS.find(o => o.file === 'hero-rogue');
  assert.deepEqual(plain(ex.cloth.shirt), [[0, 1]], 'Explorer tunic: column 1, row 2 (the PM checked it)');
  assert.deepEqual(plain(ex.cloth.pants), [[7, 1]], 'Explorer lower legs: column 8, row 2');
  assert.deepEqual(plain(ex.cloth.shoes), [[3, 2]], 'Explorer boots: column 4, row 3');
  const kn = R.HERO_OUTFITS.find(o => o.file === 'hero-knight');
  assert.deepEqual(plain(kn.cloth.shirt), [[3, 0, 'top']], 'the Warrior\'s armour above: the shirt');
  assert.deepEqual(plain(kn.cloth.shoes), [[3, 0, 'legs']], 'the same armour cell below: the shoes');
});

test('only bodies, arms and legs are painted: a hat, helmet, mask, cape, quiver or face keeps its colours', () => {
  const O = R.HERO_OUTFITS.find(o => o.file === 'hero-mage'), w = ['dye_red', '', 'dye_gold', 'dye_glow_green'];
  assert.deepEqual(plain(cloth(O, 'Body', w)), [[0, 1, 0xd93b3b, 'basic'], [3, 2, 0xd9b23a, 'shiny'], [5, 0, 0x7dff8a, 'glow']]);
  assert.deepEqual(plain(cloth(O, 'ArmLeft', w)), plain(cloth(O, 'Body', w)));
  for (const part of ['Hat', 'Cape', 'Head', 'Mask', 'Helmet', 'HelmetVisor', 'Quiver']) assert.deepEqual(plain(cloth(O, part, w)), [], part);
  assert.deepEqual(plain(cloth(O, 'Body', ['', '', '', ''])), [], 'Usual everywhere: the outfit as it comes');
  assert.deepEqual(plain(cloth(O, 'Body', ['dye_nothing', '', '', ''])), [], 'an unknown colour is not painted');
  const K = R.HERO_OUTFITS.find(o => o.file === 'hero-knight');
  assert.deepEqual(plain(cloth(K, 'Body', ['dye_red', '', 'dye_rainbow', ''])), [[3, 0, 0xd93b3b, 'basic']], 'shoes never paint the Warrior\'s chest');
  assert.deepEqual(plain(cloth(K, 'LegLeft', ['dye_red', '', 'dye_rainbow', ''])), [[3, 0, 0xff5a5a, 'rainbow']], 'nor the shirt its legs');
  assert.ok(!/'wizard'|'warrior'|'ranger'|'explorer'|HERO_OUTFITS\[\d\]/.test(heroes.slice(heroes.indexOf('// ---- Loading, colouring and building'))), 'no outfit picked out in code: a new outfit is a new row');
});

test('painted like skin and hair: the texture\'s shading kept, one copy per look in a cache of 40 (the key holds the colours)', () => {
  assert.match(heroes, /o\.material = hero3Mat\(o\.material, O\.file, l, hero3Cloth\(O, part, l\.w\)\);/);
  assert.match(heroes, /const key = file \+ hair \+ skin \+ cloth\.map\(c => c\.join\(','\)\)\.join\(';'\);/);
  assert.match(heroes, /if \(hero3Tex\.size >= 40\) \{/);
  assert.match(heroes, /const f = c\.luma\(c\.src\[i\], c\.src\[i \+ 1\], c\.src\[i \+ 2\]\) \/ c\.ref;/, 'light and dark shading kept');
  assert.match(heroes, /const hero3Key = l => \[l\.o, l\.f, l\.h, l\.s, l\.race, \.\.\.\(l\.w \|\| \[\]\)\]\.join\(':'\);/, 'a colour change makes a new hero (and a new key)');
});

test('Shiny, Glow and Rainbow per part with one atlas material (Q3)', () => {
  assert.match(heroes, /mr\[1\]\.fillStyle = 'rgb\(0,89,153\)'/, 'Shiny: roughness 0.35 (green) and metalness 0.6 (blue), as the box hero');
  assert.match(heroes, /mm\.roughnessMap = t\.mr; mm\.metalnessMap = t\.mr; mm\.roughness = 1; mm\.metalness = 1;/);
  assert.match(heroes, /mm\.emissiveMap = t\.em; mm\.emissive = new THREE\.Color\(0xffffff\); mm\.emissiveIntensity = 0\.35; mm\.userData\.glow3 = true;/);
  assert.match(looks, /for \(const m of root\.userData\.look3Anim \|\| \[\]\) m\.emissiveIntensity = 0\.35 \+ 0\.55 \* caveDim;/, 'Glow: more in dark places, like the box hero');
  assert.match(heroes, /lookHue\.setHSL\(\(now \/ 1000 \/ 40\) % 1, 0\.75, 0\.6\);/, 'Rainbow: a full turn in 40 seconds (no new number)');
  assert.match(heroes, /if \(!hero3Rainbow\.size \|\| now - hero3RbT < 250\) return;/, 'painted again 4 times a second: a slow turn, never flashing');
  assert.match(heroes, /if \(old\.rb\) hero3Rainbow\.delete\(old\.rb\);/, 'a dropped texture stops being painted');
});

test('friends: the colours come from lk, already sent; nothing new is sent (no new data)', () => {
  assert.match(heroes, /function hero3Wear\(L\) \{ return LOOK_PARTS\.map\(p => \{ const d = L && L\.wear && L\.wear\[p\]; return DYES\[d\] \? d : ''; \}\); \}/);
  assert.match(heroes, /w: hero3Wear\(lookFromMeta\(m\.lk\)\) \};/);
  assert.match(heroes, /function hero3Meta\(\) \{ const h = hero3Of\(profile, myLook\); return \[h\.o, h\.f, h\.h, h\.s\]; \}/, 'h3 stays four numbers');
});

test('Try it: the child\'s own 3D hero, at rest, turning, the box hero only if the 3D one cannot load; it stops when the card closes', () => {
  const p = between('let prevR = null, prevScene = null, prevCam = null, prevModel = null;', 'const lookSave = () =>');
  assert.match(p, /if \(profile\) \{ hero3Want\(model, hero3Of\(profile, L\)\); hero3Show\(model, true\); \}/);
  assert.match(p, /if \(!el\.isConnected \|\| prevModel !== model\) return;/);
  assert.equal((p.match(/new THREE\.WebGLRenderer/g) || []).length, 1, 'one preview renderer, made once');
  assert.match(p, /if \(!prevR\) \{\n      prevR = new THREE\.WebGLRenderer/);
  assert.match(game, /lookPreview\(document\.getElementById\('looksHero'\), myLook \|\| lookStart\(\)\);/);
  assert.match(game, /if \(it\) lookPreview\(document\.getElementById\('lookPrev'\), \{ \.\.\.base, wear: \{ \.\.\.base\.wear, \[it\.kind\]: tradePanel\.ask \} \}\); \}/, 'the Tailor');
  assert.match(game, /lookPreview\(document\.getElementById\('lookPrev'\), \{ \.\.\.base, wear: \{ \.\.\.base\.wear, \[it\.kind\]: id \} \}\);/, 'Ottie\'s workshop');
  assert.match(game, /if \(TAILOR_ITEMS\[id\] && P\.tryOn !== id\) \{ P\.tryOn = id; P\.ask = null; return skyRenderWorkshop\(\); \}/, 'at Ottie\'s, a look is tried before Yes');
});

test('the Dyer: Shirt, Trousers, Shoes and Belt (and a worn cape or hat) move the colour; Yes puts it on the part tried (Q1); gems as before', () => {
  assert.match(looks, /function dyerParts\(\) \{ const L = myLook \|\| lookStart\(\); return \[\.\.\.LOOK_PARTS, \.\.\.\['cape', 'hat'\]\.filter\(k => L\.wear && looksOwned\.has\(L\.wear\[k\]\)\)\]; \}/);
  assert.match(looks, /const parts = dyerParts\(\), part = parts\.includes\(tradePanel\.part\) \? tradePanel\.part : 'shirt';/, 'Shirt is chosen first');
  assert.match(looks, /background:#2e6fb5/, 'the chosen part shows in blue');
  assert.match(looks, /if \(dyerParts\(\)\.includes\(part\)\) setLook\(LOOK_PARTS\.includes\(part\) \? part : part \+ 'C', g\.id\);/);
  assert.match(looks, /if \(\(inv\.gem \|\| 0\) < g\.price \|\| !gemChange\(-g\.price, 'dyer:' \+ g\.id\)\) return txt\('Not enough gems yet\.'\);/, 'the price and the ledger as before');
  assert.match(game, /tradePanel\.ask = b\.dataset\.vbuy; tradePanel\.part = 'shirt'; sfx\('tap'\); dyerTry\(\);/);
});

test('My looks: the turning hero beside the choices, under "How friends see you too", above them on a narrow phone', () => {
  assert.match(game, /<div id="looksWrap" style="display:flex;flex-wrap:wrap;[^"]*"><div style="flex:0 0 160px;[^"]*"><div id="looksHero"[^>]*><\/div><div[^>]*>\$\{txt\('How friends see you too'\)\}<\/div><\/div>/);
  assert.match(game, /<div id="myLooks" style="flex:1 1 260px;min-width:0">/);
});

test('words: the game\'s new lines are in the tables (English made, French and Spanish by the translation job); the purchase line needs a person\'s approval', () => {
  const en = JSON.parse(read('www/lang/en.json')).lines;
  for (const l of ['How friends see you too', 'Try it: {0} on your {1}. Buy for {2} gems?']) assert.ok(Object.values(en).includes(l), 'in en.json: ' + l);
  assert.ok(Object.keys(en).some(k => k.startsWith('g.') && en[k] === 'Try it: {0} on your {1}. Buy for {2} gems?'), 'a g. line: approved by a person in French and Spanish');
});

test('the guide, the help centre and What is new; no how-to line about looks out of date', () => {
  const guide = read('www/how-to-play.html');
  for (const l of ['In My looks, under Clothes, put your colours on your shirt, trousers, shoes and belt. Usual puts your outfit\'s own colour back. Your hero turns beside the choices so you can see it.',
    'Before you buy, Try it shows the colour on your own hero, turning slowly. Tap Shirt, Trousers, Shoes or Belt to try it somewhere else.',
    'Every outfit takes colours. On the Warrior, the shirt colour paints the armour.',
    'Shiny colours shine like metal. Glow colours glow softly, more in dark places. Rainbow changes colour slowly.',
    'Looks never make you stronger or faster. Friends in a shared world see your colours, capes and hats.',
    'Before you buy, Try it shows it on your own hero.']) assert.ok(guide.includes(l), l);
  assert.ok(!guide.includes('Clothes colours do not show on the new 3D heroes yet'));
  assert.ok(!guide.includes('small turning picture'));
  assert.ok(!/Me has \d+ skin|on your character/.test(guide));
  const help = JSON.parse(read('www/data/help.json')).articles.find(a => a.id === 'your-hero');
  assert.ok(help.text.includes('My child bought a colour at the Dyer. Why didn\'t the hero change? For a while, clothes colours did not show on the new 3D heroes. They do now. The colours were kept, so nothing was lost.'));
  assert.ok(help.text.some(l => l.startsWith('Can my child see a look before spending gems? Yes.')));
  assert.ok(help.text.includes('Do looks make a hero stronger? No. Looks are only for fun.'));
  assert.ok(read('www/release-notes.html').includes('Your Dyer colours now show on your hero: shirt, trousers, shoes and belt, on every outfit. Try it shows a colour or look on your own hero first.'));
});
