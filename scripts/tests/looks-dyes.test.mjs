// SPEC-050 part D (0.6.115): free skin and hair, and dyes for clothes from the Dyer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Free looks and dyes (0.6.115, SPEC-050 part D)'), game.indexOf('// Snapshot of the character, used to build the other players'));
const pure = block.slice(0, block.indexOf('// The look to draw:'));
const api = new Function('catalog', 'catalogPrice', 'catalogSells', pure + '\nreturn { SKIN_TONES, HAIR_COLORS, HAIR_STYLES, DYE_STEPS, DYES, dyeUsual, dyeLocked, dyeStepOf, LOOK_PARTS };')(null, () => NaN, () => true);

test('D1: Me has 8 skin tones, 8 hair colours and 4 hair styles, all free and never sold', () => {
  assert.equal(api.SKIN_TONES.length, 8);
  assert.equal(api.HAIR_COLORS.length, 8);
  assert.deepEqual(api.HAIR_STYLES, ['short', 'curly', 'long', 'tied']);
  const set = block.slice(block.indexOf('function setLook'), block.indexOf('// My looks in the bag'));
  assert.ok(!/gemChange|addItem/.test(set), 'changing skin, hair or a colour already owned costs nothing');
  assert.ok(!Object.keys(api.DYES).some(id => /skin|hair/i.test(id)), 'skin and hair are never in a shop');
});

test('D2: Basic 15, Bright 60, Shiny 250, Glow 800, Rainbow 2,500; a step opens after 3 colours of the step before', () => {
  const by = step => Object.keys(api.DYES).filter(id => api.DYES[id].step === step);
  assert.equal(by('basic').length, 12);
  assert.deepEqual(by('basic').map(id => api.DYES[id].name), ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Brown', 'Black', 'White', 'Grey', 'Teal']);
  assert.equal(by('bright').length, 6);
  assert.deepEqual(by('shiny').map(id => api.DYES[id].name), ['Gold', 'Silver', 'Bronze']);
  assert.equal(by('glow').length, 3);
  assert.equal(by('rainbow').length, 1);
  assert.deepEqual(['dye_red', 'dye_lime', 'dye_gold', 'dye_glow_green', 'dye_rainbow'].map(api.dyeUsual), [15, 60, 250, 800, 2500]);
  assert.equal(api.dyeLocked('dye_red', new Set()), '');
  assert.equal(api.dyeLocked('dye_lime', new Set(['dye_red', 'dye_blue'])), 'Get 3 Basic colours first');
  assert.equal(api.dyeLocked('dye_lime', new Set(['dye_red', 'dye_blue', 'dye_teal'])), '');
  assert.equal(api.dyeLocked('dye_rainbow', new Set(['dye_glow_green', 'dye_glow_blue', 'dye_glow_pink'])), '');
});

test('D3: a bought colour goes on shirt, trousers, shoes and belt, for free, and is kept with the save', () => {
  assert.deepEqual(api.LOOK_PARTS, ['shirt', 'pants', 'shoes', 'belt']);
  assert.match(block, /LOOK_PARTS\.includes\(what\) && \(value === '' \|\| dyesOwned\.has\(value\)\)/);
  assert.ok(game.includes('look: lookSave(),') && game.includes('lookLoad(lateLoad.look);'));   // read at Startup since 0.6.135
  assert.match(block, /gemChange\(-g\.price, 'dyer:' \+ g\.id\)/);
});

test('D4: Try it shows the colour first; Rainbow changes slowly (no flashing), Glow glows more in the dark', () => {
  assert.match(block, /txtG\('Try it: \{0\} on your \{1\}\. Buy for \{2\} gems\?', \[esc\(g\.name\), esc\(LOOK_PART_NAMES\[part\]\.toLowerCase\(\)\), g\.price\]\)/, 'the part tried is named (SPEC-139)');
  assert.match(block, /hue = \(t \/ 40\) % 1/, 'a full turn of colours takes 40 seconds');
  assert.match(block, /emissiveIntensity = 0\.35 \+ 0\.55 \* caveDim/);
});

test('D5: other players see the looks (presence lk), and the look never changes strength, speed or gems', () => {
  assert.match(game, /lk: lookMeta\(\), cl: classMeta\(\)[,}]/);   // 0.6.131 (cl) and 0.6.132 (v, the version) follow it
  assert.match(game, /if \(lk !== o\.lk\) \{ o\.lk = lk; const look = lookFromMeta\(m\.lk\); o\.look = look && look\.wear; paintLook\(o\.g, lookFrom\(m, look\)\); \}/);
  assert.ok(!/pw\.|dmg|speed|invCap/.test(block.slice(0, block.indexOf('function dyerBuy')).replace(/\/\/[^\n]*/g, '')));
  assert.ok(fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8').includes('| `lk` |'));
});

test('the starting look stays as before until the child changes it', () => {
  assert.match(block, /var myLook = null;/);
  assert.match(block, /if \(!L\) return out;/);
});

test('the guide and the release notes tell about looks', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('Choose your face, hair colour and skin for free: open the bag, tap My looks, then Change my hero.'));
  assert.ok(notes.includes('Make it yours: pick your skin and hair for free'));
});
