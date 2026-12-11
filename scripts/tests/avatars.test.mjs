// 0.6.126 (SPEC-060, Pick your avatar, version 1): no "You are" question; 12 avatars with no labels; neutral avatars only
// behind the signed-in grown-up's switch; heroes made earlier stay exactly as they are; what is recorded.
// 0.6.161 (SPEC-078): the hero maker picks a face (4, the hooded one only behind the same switch), a hair colour and a
// skin instead of an avatar picture. The avatar list stays (its numbers are saved and recorded); these tests follow it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const listOf = name => new Function(game.match(new RegExp('const ' + name + ' = \\[[\\s\\S]*?\\];'))[0] + '\nreturn ' + name + ';')();
const plain = o => JSON.parse(JSON.stringify(o));
const H = vm.runInContext(between('// ---- Heroes and names (0.6.125', '// ---- end of heroes and names') +
  '; ({ heroSvg, heroOf, HERO_AVATARS, HERO_BODIES, HERO_LOOKS, HERO_PEOPLE, HERO_CLASSES, avatarOk, avatarOf, avatarsShown, randomHero })',
  vm.createContext({ txt, Math, titles: listOf('titles'), names: listOf('names'), pick: a => a[0] }));
// The hero maker, with the grown-up's switch as the test sets it
function maker(cfg, signed) {
  const code = between("// The grown-up's switches that open more avatars", 'function heroNameHtml(');
  const rows = between('// ---- 3D heroes (0.6.161', '// ---- Loading, colouring and building');
  const ctx = vm.createContext({ txt, parentCfg: cfg, cloudSignedIn: () => signed, cloudUserId: () => signed ? 'u1' : null, heroSvg: () => '<svg/>', esc: t => t, Math,
    storyText: id => '[' + id + ']', HERO_PEOPLE: H.HERO_PEOPLE, HERO_CLASSES: H.HERO_CLASSES, HERO_AVATARS: H.HERO_AVATARS, HERO_BODIES: H.HERO_BODIES, HERO_LOOKS: H.HERO_LOOKS,
    avatarOk: H.avatarOk, avatarsShown: H.avatarsShown, pick: a => a[0], heroShotTag: (l, what) => `<img data-shot="${what}:${[l.o, l.f, l.h, l.s, l.race].join(':')}">` });
  return vm.runInContext(rows + code + '; ({ heroMakerHtml, neutralAvatarsOn, avatarGates, setAvatar, setFace, makerTap, newMakerLook, makerLook, heroRecord, HERO_FACES })', ctx);
}
const shownText = html => html.replace(/<[^>]*>/g, ' ');
const numbers = html => [...html.matchAll(/data-face="(\d+)"/g)].map(m => +m[1]);
const hero = (race, cls, f = 0) => ({ race, cls, who: null, look: 0, avatar: null, last: 'cls', h3: { f, h: 0, s: 0 } });

test('one list of avatars, each with its mark; a later avatar or switch is a new row, not new code', () => {
  const A = plain(H.HERO_AVATARS);
  assert.equal(A.length, 18); assert.deepEqual(A.map(a => a.n), Array.from({ length: 18 }, (_, i) => i), 'the numbers are the places in the list');
  assert.equal(A.filter(a => a.gate === '').length, 12); assert.equal(A.filter(a => a.gate === 'neutral').length, 6);
  for (const a of A) { assert.equal(a.gate === 'neutral', a.body === 'neither'); assert.ok(a.look >= 0 && a.look < 6); }
  const open = plain(H.avatarsShown({}, null));
  assert.equal(open.length, 12);
  assert.deepEqual(open.map(a => a.body), Array.from({ length: 12 }, (_, i) => i % 2 ? 'girl' : 'boy'), 'mixed: one of each in turn');
  assert.deepEqual(open.map(a => a.look), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5], 'the 6 looks of each');
  assert.equal(H.avatarsShown({ neutral: true }, null).length, 18);
  assert.deepEqual(plain(H.avatarsShown({ neutral: true }, null)).slice(0, 3).map(a => a.body), ['boy', 'girl', 'neither'], 'mixed in the same way');
  assert.match(between('const avatarsShown', '\n'), /!a\.gate \|\| !!\(gates && gates\[a\.gate\]\) \|\| a\.n === own/, 'shown by the mark, not by name');
});

test('the hero maker: no "You are" row, a Face row with 4 faces, and no boy, girl or neither on a child\'s screen', () => {
  const M = maker(null, false), h = hero('elf', 'warrior');
  const html = M.heroMakerHtml(h);
  assert.deepEqual(numbers(html), [0, 1, 2, 3], 'the hooded face is not shown with the switch Off');
  assert.match(html, /<div class="hrt">Face<\/div>/); assert.match(html, /<div class="hrt">Kind of hero<\/div>/);
  assert.doesNotMatch(shownText(html), /you are|pick a look|\b(boy|girl|neither)\b/i);
  assert.doesNotMatch(html, /data-who|data-look|data-avatar|aria-label="[^"]*(boy|girl|neither)/i);
  assert.match(html, /aria-label="Face 1"/); assert.match(html, /aria-label="Face 4"/);
  // the same hero maker in the start wizard and in Settings > Me
  assert.match(game, /html = txtK?\('<h2>Make your hero<\/h2>'\) \+ heroMakerHtml\(wiz, wiz\.own\);\n    ok = h3in\(HERO_FACES, wiz\.h3\.f\);/);
  assert.match(game, /const body = P\.mode === 'hero' \? heroMakerHtml\(P\.h, P\.own\)/);
  assert.ok(!/HERO_WHO|'You are'|Pick a look|Pick your avatar/.test(game.replace(/const GAME_HISTORY = \[[\s\S]*?\n\];/, '')), 'the old rows are gone from the game');
  // the words do not appear in what the game tells players either (What has changed, the story, the hero lines)
  const told = between('const GAME_HISTORY = [', '\n];') + between('const STORY_TEXT = {', '\n};');
  assert.doesNotMatch(told, /\b(Boy|Girl|Neither)\b/);
});

test('a tap keeps the face number; changing people or kind of hero keeps the same face picked', () => {
  const M = maker(null, false), h = hero('human', 'wizard');
  M.setFace(h, 2);
  assert.equal(h.h3.f, 2); assert.equal(h.avatar % 3, 0, 'the avatar number follows the face (a drawing word, never shown)');
  h.race = 'dwarf'; h.cls = 'rogue';
  assert.match(M.heroMakerHtml(h), /class="hface on" data-face="2" aria-label="Face 3"/, 'the third stays the third');
  M.setFace(h, 99); assert.equal(h.h3.f, 2, 'a number that is not in the list is ignored');
  assert.equal(M.makerTap(h, { hair: '3' }), true); assert.equal(h.h3.h, 3);
  assert.equal(M.makerTap(h, { skin: '9' }), false); assert.equal(h.h3.s, 0, 'a skin that is not in the list is ignored');
});

test('the grown-up\'s switch: Off to start, only for a signed-in grown-up; On shows 18', () => {
  assert.equal(maker(null, false).neutralAvatarsOn(), false, 'no grown-up signed in: Off');
  assert.equal(maker(null, true).neutralAvatarsOn(), false, 'never set: Off');
  assert.equal(maker({ neutral_avatars: true }, false).neutralAvatarsOn(), false, 'the value alone is not enough: a grown-up must be signed in');
  assert.equal(maker({ neutral_avatars: false }, true).neutralAvatarsOn(), false);
  const M = maker({ neutral_avatars: true }, true), h = hero('elf', 'rogue');
  assert.equal(M.neutralAvatarsOn(), true);
  const html = M.heroMakerHtml(h);
  assert.deepEqual(numbers(html), [0, 1, 2, 3, 4], 'the hooded face too'); assert.doesNotMatch(shownText(html), /\b(boy|girl|neither|neutral)\b/i, 'still no labels');
  M.setFace(h, 4); assert.equal(h.who, 'neither', 'the hooded face can be picked');
  assert.match(game, /profile = \{ sex: wiz\.who, who: wiz\.who, race: wiz\.race, cls: wiz\.cls, look: wiz\.look, avatar: wiz\.avatar, h3: \{ \.\.\.wiz\.h3 \}, tagBase: tagBaseOf\(wiz\.name\) \};/, 'and is kept');
  // the last value known on the device is used when the switch cannot be read; if none, Off
  assert.match(game, /if \(parentCfg\) parentCfg\.neutral_avatars = av\.error \? was : !!\(av\.data && av\.data\.neutral_avatars\);/);
  assert.match(game, /sb\.from\('parent_settings'\)\.select\('neutral_avatars'\)\.eq\('user_id', cloudUserId\(\)\)/);
});

test('heroes that exist already stay exactly as they are, including ones made with Neither', () => {
  const same = (a, b) => assert.equal(H.heroSvg(a).replace(/hs\d+/g, ''), H.heroSvg(b).replace(/hs\d+/g, ''));
  for (const who of ['boy', 'girl', 'neither']) for (let look = 0; look < 6; look++) {
    const old = { sex: who, who, race: 'dwarf', cls: 'wizard', look }, h = H.heroOf(old);   // a game saved by 0.6.125
    assert.equal(h.avatar, look * 3 + ['boy', 'girl', 'neither'].indexOf(who));
    same(h, { race: 'dwarf', cls: 'wizard', who, look });
    same(H.heroOf({ race: 'dwarf', cls: 'wizard', avatar: h.avatar }), { race: 'dwarf', cls: 'wizard', who, look });   // and once it is saved by number
  }
  assert.equal(H.heroOf({ sex: 'girl', race: 'elf' }).avatar, 1, 'a game saved before 0.6.125 (no look)');
  assert.equal(H.heroOf({ race: 'elf' }).avatar, null); assert.equal(H.randomHero().avatar, null);
  assert.match(game, /if \(profile && !avatarOk\(profile\.avatar\)\) \{ const n = heroOf\(profile\)\.avatar; if \(n !== null\) profile\.avatar = n; \}/, 'turned into the avatar number when the game is opened');
  // Change my hero with the switch Off: the child's own hooded face is shown and picked (SPEC-060 part C, SPEC-078)
  const M = maker(null, false), h = hero('human', 'rogue', 4);
  const html = M.heroMakerHtml(h, 4);
  assert.deepEqual(numbers(html), [0, 1, 2, 3, 4]);
  assert.match(html, /class="hface on" data-face="4"/);
  assert.match(game, /P\.own = l3\.f;/);
  // other players: the 3D look's numbers only (SPEC-078), never the avatar number
  const meta = game.match(/return \{ name: playerName, nk: [^\n]+/)[0];
  assert.ok(!/profile\.avatar|avatarOf|\bav:/.test(meta), 'the avatar number is not sent to other players');
});

test('the Neutral avatars row: parent area and signed-in parent portal, with the spec\'s words', () => {
  const area = between('// ---- Names (0.6.125): this game', "document.getElementById('heroCtl').addEventListener");
  assert.match(area, /Your child(\\'|')s hero/); assert.match(area, /<b>Neutral avatars<\/b><br>Also show avatars with a neutral body when your child makes or changes their hero\./);
  assert.match(area, /Turning it off later never changes a hero your child already has\./);
  assert.match(area, /\(signed \? `<div[^`]*<b>Neutral avatars<\/b>[\s\S]*?<button id="neutralSw"/, 'the switch is only drawn for a signed-in grown-up');
  assert.match(game, /else if \(b\.id === 'neutralSw'\) \{[^\n]*\n      if \(!cloudSignedIn\(\) \|\| !cloudUserId\(\)\) return;/);
  assert.match(admin, /<b>Your child\\'s hero<\/b>/);
  assert.match(admin, /psSel\('neutral_avatars', \[\['false', 'Off'\], \['true', 'On'\]\], S\.neutral_avatars, 'Neutral avatars: also show avatars with a neutral body when your child makes or changes their hero\.'\)/);
  assert.match(admin, /Turning it off later never changes a hero your child already has\./);
  assert.match(admin, /neutral_avatars: false[,}]/, 'Off to start');   // sky_on and sky_gems follow it since 0.6.140
  const mig = read('docs/migrations/0030_neutral_avatars.sql');
  assert.match(mig, /alter table public\.parent_settings add column if not exists neutral_avatars boolean not null default false;/);
  assert.equal(mig.replace(/^--.*$/gm, '').trim().split(';').filter(x => x.trim()).length, 1, 'one small step, on the existing table');
  assert.match(read('docs/migrations/0026_parent_controls.sql'), /create policy "own parent settings" on public\.parent_settings for all to authenticated/, 'a grown-up changes their own row only');
});

test('records: people, kind of hero, avatar, face, hair colour and skin numbers only; parent_avatars when the switch changes; the documents say so', () => {
  assert.match(game, /logEvent\('hero_made', heroRecord\(wiz\)\);/);
  assert.match(game, /logEvent\('hero_changed', 'picture ' \+ heroRecord\(P\.h\)\);/);
  assert.equal(maker(null, false).heroRecord({ race: 'elf', cls: 'ranger', avatar: 4, h3: { f: 1, h: 2, s: 3 } }), 'elf ranger avatar 5 face 2 hair 3 skin 4');
  assert.match(between('const heroRecord', '\n'), /^const heroRecord = h => h\.race \+ ' ' \+ h\.cls \+ ' avatar ' \+ \(h\.avatar \+ 1\) \+ ' face ' \+ \(h\.h3\.f \+ 1\) \+ ' hair ' \+ \(h\.h3\.h \+ 1\) \+ ' skin ' \+ \(h\.h3\.s \+ 1\);$/);
  for (const m of game.matchAll(/logEvent\('hero_(?:made|changed)', ([^\n]+)/g)) assert.ok(!/\.who|\.sex|\.look\b/.test(m[1]), 'no boy/girl/neither word and no look number: ' + m[1]);
  assert.match(game, /logEvent\('parent_avatars', 'neutral ' \+ \(on \? 'on' : 'off'\)\);/);
  const ev = read('docs/EVENTS.md'), privacy = read('www/privacy.html'), guide = read('www/how-to-play.html');
  assert.match(ev, /\| `hero_made` \|[^\n]*people, kind of hero, avatar number, face, hair colour and skin numbers[^\n]*no longer recorded/);
  assert.match(ev, /\| `parent_avatars` \|[^\n]*`neutral on`, `neutral off`/);
  assert.match(ev, /\| `parent_settings` \(`neutral_avatars`\) \|/);
  assert.match(privacy, /Neutral avatars: whether avatars with a neutral body are also shown when your child makes or changes their hero/);
  assert.match(privacy, /Last updated: \d+ December 2026/);   // a later date since 0.6.140 (sky travel)
  assert.match(guide, /Make your hero\.<\/strong> Pick your people, your kind of hero \(Wizard, Warrior, Rogue, Explorer or Ranger: this changes only how your hero looks\), a face, a hair colour and a skin tone\. Your hero turns around so you can see it\. You can change it any time in Settings, Me\./);
  assert.match(guide, /<tr><td>Neutral avatars<\/td><td>Your child picks a hero's face and is never asked if they are a boy or a girl\./);
  assert.match(game, /'Making a hero is simpler: pick your people, your kind of hero, and the avatar you like\.'/);
  assert.match(game, /'Grown-ups have a new switch for neutral avatars in the parent area\.'/);
});

// 0.6.131 (Nick, 1 Dec 2026): an avatar is picked to start, so the child can press Next at once; and the body in the game
// matches the picture (skin, hair colour, hair style, the class's clothes colour).
test('the start wizard picks an open face to start, by chance, never the hooded one', () => {
  const open = between('function openWizard() {', '\n}\n');
  assert.match(open, /else \{ newMakerLook\(wiz\); wiz\.own = null; \}/);
  assert.match(game, /function newMakerLook\(h\) \{ const f = pick\(facesShown\(\{\}, null\)\);/);
  assert.ok(open.indexOf('newMakerLook(wiz)') < open.indexOf('wiz.name = playerName || makeName(wiz.who)'), 'picked before the name is rolled, so the title fits the face');
  const M = maker(null, false), h = hero('human', 'wizard'); M.newMakerLook(h);
  assert.equal(M.HERO_FACES[h.h3.f].gate, '', 'only open faces are picked to start');
});

test('the body in the game follows the hero picture', () => {
  const T = { Color: class { constructor(c) { this.c = c; } multiplyScalar() { return this; } getHex() { return this.c; } } };   // skinDark is not checked here
  const looks = game.slice(game.indexOf('// ---- Looks: race sets skin and hair'), game.indexOf('// ---- Free looks and dyes'));
  const parts = between('// The colours and hair of a hero', 'function heroSvg(');
  const ctx = vm.createContext({ txt, THREE: T, heroOf: H.heroOf, HERO_SKIN: null, HERO_HAIR: null, HERO_CLS: null, HERO_LOOKS: H.HERO_LOOKS });
  const lists = between('const HERO_SKIN = [', 'const hexMul') + between('const hexMul', '\nlet heroUid');
  const L = vm.runInContext(lists + parts + looks + '; ({ lookOf, heroParts })', ctx);
  const hex = c => parseInt(c.slice(1), 16);
  for (const cls of ['wizard', 'warrior', 'rogue']) for (const race of ['human', 'elf', 'dwarf']) for (const n of [0, 1, 6, 11]) {
    const p = { race, cls, avatar: n }, P = L.heroParts(H.heroOf(p)), b = L.lookOf(p);
    assert.equal(b.skin, hex(P.skin)); assert.equal(b.hair, hex(P.hc)); assert.equal(b.shirt, hex(P.c1));
    assert.ok(['short', 'curly', 'long', 'tied'].includes(b.style));
  }
  assert.equal(L.lookOf({ race: 'elf', sex: 'girl' }).shirt, 0xd54a9c, 'a game made before classes keeps its old look');
  // the picture uses the same parts, and a made or changed hero copies them into the child's look (sent to friends)
  assert.match(game, /function heroSvg\(h, size = 72\) \{\n  const \{ race, cls, who, v, skin, hc, c1 \} = heroParts\(h\);/);
  assert.match(game, /playerName = wiz\.name;\n  hero3ToBox\(hero3Of\(profile\)\); applyLook\(\);/);   // the box hero (while the 3D one loads) follows the 3D look (SPEC-078)
  assert.match(game, /h3: \{ \.\.\.P\.h\.h3 \} \};\n      hero3ToBox\(hero3Of\(profile\)\); applyLook\(\);/);
});

test('friends in a shared world see the same clothes colour: cl is the class and its shade only', () => {
  const meta = game.match(/return \{ name: playerName, nk: [^\n]+/)[0];
  assert.match(meta, /cl: classMeta\(\)[,}]/);   // 0.6.132: the version (v) follows it
  assert.match(game, /function classMeta\(\) \{ if \(!profile \|\| !profile\.cls\) return null; const h = heroOf\(profile\); return h\.avatar === null \? null : \[heroParts\(h\)\.cls, heroParts\(h\)\.v % 3\]; \}/);
  assert.match(read('docs/EVENTS.md'), /\| `cl` \| The hero's class/);
  const looks = game.slice(game.indexOf('// ---- Looks: race sets skin and hair'), game.indexOf('// ---- Free looks and dyes'));
  const ctx = vm.createContext({ txt, THREE: { Color: class { constructor(c) { this.c = c; } multiplyScalar() { return this; } getHex() { return this.c; } } }, heroOf: H.heroOf, HERO_LOOKS: H.HERO_LOOKS });
  const L = vm.runInContext(between('const HERO_SKIN = [', 'const hexMul') + between('const hexMul', '\nlet heroUid') + between('// The colours and hair of a hero', 'function heroSvg(') + looks + '; ({ lookOf, heroParts })', ctx);
  const me = { race: 'elf', cls: 'rogue', avatar: 7 }, P = L.heroParts(H.heroOf(me));
  assert.equal(L.lookOf({ race: 'elf', sex: 'girl', cl: ['rogue', P.v % 3] }).shirt, L.lookOf(me).shirt, 'a friend sees my clothes colour');
  assert.equal(L.lookOf({ race: 'elf', sex: 'girl', cl: ['<b>', 9] }).shirt, 0xd54a9c, 'anything else is ignored');
});
