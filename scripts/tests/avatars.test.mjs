// 0.6.126 (SPEC-060, Pick your avatar, version 1): no "You are" question; 12 avatars with no labels; neutral avatars only
// behind the signed-in grown-up's switch; heroes made earlier stay exactly as they are; what is recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('build/admin.html');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const listOf = name => new Function(game.match(new RegExp('const ' + name + ' = \\[[\\s\\S]*?\\];'))[0] + '\nreturn ' + name + ';')();
const plain = o => JSON.parse(JSON.stringify(o));
const H = vm.runInContext(between('// ---- Heroes and names (0.6.125', '// ---- Hero panel (0.6.125)') +
  '; ({ heroSvg, heroOf, HERO_AVATARS, HERO_BODIES, HERO_LOOKS, HERO_PEOPLE, HERO_CLASSES, avatarOk, avatarOf, avatarsShown, randomHero })',
  vm.createContext({ Math, titles: listOf('titles'), names: listOf('names'), pick: a => a[0] }));
// The hero maker, with the grown-up's switch as the test sets it
function maker(cfg, signed) {
  const code = between("// The grown-up's switches that open more avatars", 'function heroNameHtml(');
  const ctx = vm.createContext({ parentCfg: cfg, cloudSignedIn: () => signed, cloudUserId: () => signed ? 'u1' : null, heroSvg: () => '<svg/>', esc: t => t,
    storyText: id => '[' + id + ']', HERO_PEOPLE: H.HERO_PEOPLE, HERO_CLASSES: H.HERO_CLASSES, HERO_AVATARS: H.HERO_AVATARS, avatarOk: H.avatarOk, avatarsShown: H.avatarsShown });
  return vm.runInContext(code + '; ({ heroMakerHtml, neutralAvatarsOn, avatarGates, setAvatar })', ctx);
}
const shownText = html => html.replace(/<[^>]*>/g, ' ');
const numbers = html => [...html.matchAll(/data-avatar="(\d+)"/g)].map(m => +m[1]);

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

test('the hero maker: no "You are" row, Pick your avatar with 12 avatars, and no boy, girl or neither on a child\'s screen', () => {
  const M = maker(null, false), h = { race: 'elf', cls: 'warrior', who: null, look: 2, avatar: null, last: 'cls' };
  const html = M.heroMakerHtml(h);
  assert.equal(numbers(html).length, 12); assert.ok(numbers(html).every(n => n % 3 !== 2), 'no neutral avatar can be picked');
  assert.match(html, /<div class="hrt">Pick your avatar<\/div>/);
  assert.doesNotMatch(shownText(html), /you are|pick a look|\b(boy|girl|neither)\b/i);
  assert.doesNotMatch(html, /data-who|data-look|aria-label="[^"]*(boy|girl|neither)/i);
  assert.match(html, /aria-label="Avatar 1"/); assert.match(html, /aria-label="Avatar 12"/);
  assert.ok(!html.includes('hlook on'), 'nothing is picked for the child');
  // the same hero maker in the start wizard and in Settings > Me
  assert.match(game, /html = '<h2>Make your hero<\/h2>' \+ heroMakerHtml\(wiz, wiz\.own\);\n    ok = avatarOk\(wiz\.avatar\);/);
  assert.match(game, /const body = P\.mode === 'hero' \? heroMakerHtml\(P\.h, P\.own\)/);
  assert.ok(!/HERO_WHO|'You are'|Pick a look/.test(game), 'the old row is gone from the game');
  // the words do not appear in what the game tells players either (What has changed, the story, the hero lines)
  const told = between('const GAME_HISTORY = [', '\n];') + between('const STORY_TEXT = {', '\n};');
  assert.doesNotMatch(told, /\b(Boy|Girl|Neither)\b/);
  // big enough to tap: two rows of 6 on a tablet, three rows of 4 on a narrow phone
  assert.match(game, /\.havs\{display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(game, /@media \(max-width:430px\)\{\.havs\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}\}/);
});

test('a tap keeps the avatar number; changing people or class keeps the same place picked', () => {
  const M = maker(null, false), h = { race: 'human', cls: 'wizard', who: null, look: 0, avatar: null };
  M.setAvatar(h, 6);
  assert.deepEqual([h.avatar, h.who, h.look], [6, 'boy', 2]);
  const a = M.heroMakerHtml(h), i = numbers(a).indexOf(6);
  assert.equal(i, 4, 'the fifth');
  h.race = 'dwarf'; h.cls = 'rogue';
  const b = M.heroMakerHtml(h);
  assert.match(b, /class="hlook on" data-avatar="6" aria-label="Avatar 5"/, 'the fifth stays the fifth');
  M.setAvatar(h, 99); assert.equal(h.avatar, 6, 'a number that is not in the list is ignored');
});

test('the grown-up\'s switch: Off to start, only for a signed-in grown-up; On shows 18', () => {
  assert.equal(maker(null, false).neutralAvatarsOn(), false, 'no grown-up signed in: Off');
  assert.equal(maker(null, true).neutralAvatarsOn(), false, 'never set: Off');
  assert.equal(maker({ neutral_avatars: true }, false).neutralAvatarsOn(), false, 'the value alone is not enough: a grown-up must be signed in');
  assert.equal(maker({ neutral_avatars: false }, true).neutralAvatarsOn(), false);
  const M = maker({ neutral_avatars: true }, true), h = { race: 'elf', cls: 'rogue', who: null, look: 0, avatar: null };
  assert.equal(M.neutralAvatarsOn(), true);
  const html = M.heroMakerHtml(h);
  assert.equal(numbers(html).length, 18); assert.doesNotMatch(shownText(html), /\b(boy|girl|neither|neutral)\b/i, 'still no labels');
  M.setAvatar(h, 14); assert.deepEqual([h.who, h.look], ['neither', 4], 'a neutral one can be picked');
  assert.match(game, /profile = \{ sex: wiz\.who, who: wiz\.who, race: wiz\.race, cls: wiz\.cls, look: wiz\.look, avatar: wiz\.avatar, tagBase: tagBaseOf\(wiz\.name\) \};/, 'and is kept');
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
  // Change my hero with the switch Off: the child's own neutral avatar is shown and picked; the other neutral ones are not
  const M = maker(null, false), h = { ...plain(H.heroOf({ who: 'neither', race: 'human', cls: 'rogue', look: 3 })), last: 'cls' };
  assert.equal(h.avatar, 11);
  const html = M.heroMakerHtml(h, h.avatar), ns = numbers(html);
  assert.equal(ns.length, 13); assert.deepEqual(ns.filter(n => n % 3 === 2), [11]);
  assert.match(html, /class="hlook on" data-avatar="11"/);
  assert.match(game, /P\.own = P\.h\.avatar;/);
  // other players see the hero as before: nothing new in the message to them
  const meta = game.match(/return \{ name: playerName, nk: [^\n]+/)[0];
  assert.ok(!/profile\.avatar|avatarOf|\bav:/.test(meta), 'the avatar number is not sent to other players');
});

test('the Neutral avatars row: parent area and signed-in parent portal, with the spec\'s words', () => {
  const area = between('// ---- Names (0.6.125): this game', "document.getElementById('heroCtl').addEventListener");
  assert.match(area, /Your child\\'s hero/); assert.match(area, /<b>Neutral avatars<\/b><br>Also show avatars with a neutral body when your child makes or changes their hero\./);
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

test('records: people, class and avatar number only; parent_avatars when the switch changes; the documents say so', () => {
  assert.match(game, /logEvent\('hero_made', wiz\.race \+ ' ' \+ wiz\.cls \+ ' avatar ' \+ \(wiz\.avatar \+ 1\)\);/);
  assert.match(game, /logEvent\('hero_changed', 'picture ' \+ P\.h\.race \+ ' ' \+ P\.h\.cls \+ ' avatar ' \+ \(P\.h\.avatar \+ 1\)\);/);
  for (const m of game.matchAll(/logEvent\('hero_(?:made|changed)', ([^\n]+)/g)) assert.ok(!/\.who|\.sex|\.look\b/.test(m[1]), 'no boy/girl/neither word and no look number: ' + m[1]);
  assert.match(game, /logEvent\('parent_avatars', 'neutral ' \+ \(on \? 'on' : 'off'\)\);/);
  const ev = read('docs/EVENTS.md'), privacy = read('www/privacy.html'), guide = read('www/how-to-play.html');
  assert.match(ev, /\| `hero_made` \|[^\n]*people, class and avatar number[^\n]*no longer recorded/);
  assert.match(ev, /\| `parent_avatars` \|[^\n]*`neutral on`, `neutral off`/);
  assert.match(ev, /\| `parent_settings` \(`neutral_avatars`\) \|/);
  assert.match(privacy, /Neutral avatars: whether avatars with a neutral body are also shown when your child makes or changes their hero/);
  assert.match(privacy, /Last updated: \d+ December 2026/);   // a later date since 0.6.140 (sky travel)
  assert.match(guide, /Pick your people \(Human, Elf or Dwarf\) and a kind of hero \(Wizard, Warrior or Rogue: for now this changes only how your hero looks\)\. One avatar is already picked to start: tap another one if you like it better, then Next\. Your hero in the world has the same skin, hair and clothes colour as the picture\./);
  assert.match(guide, /<tr><td>Neutral avatars<\/td><td>Your child picks a hero from a set of avatars and is never asked if they are a boy or a girl\./);
  assert.match(game, /'Making a hero is simpler: pick your people, your kind of hero, and the avatar you like\.'/);
  assert.match(game, /'Grown-ups have a new switch for neutral avatars in the parent area\.'/);
});

// 0.6.131 (Nick, 1 Dec 2026): an avatar is picked to start, so the child can press Next at once; and the body in the game
// matches the picture (skin, hair colour, hair style, the class's clothes colour).
test('the start wizard picks an open avatar to start, by chance, never a neutral one', () => {
  const open = between('function openWizard() {', '\n}\n');
  assert.match(open, /if \(wiz\.avatar === null\) setAvatar\(wiz, pick\(avatarsShown\(\{\}, null\)\)\.n\);/);
  assert.ok(open.indexOf('setAvatar(wiz') < open.indexOf('wiz.name = playerName || makeName(wiz.who)'), 'picked before the name is rolled, so the title fits the picture');
  for (const a of plain(H.avatarsShown({}, null))) assert.equal(a.gate, '', 'only open avatars are picked to start');
});

test('the body in the game follows the hero picture', () => {
  const T = { Color: class { constructor(c) { this.c = c; } multiplyScalar() { return this; } getHex() { return this.c; } } };   // skinDark is not checked here
  const looks = game.slice(game.indexOf('// ---- Looks: race sets skin and hair'), game.indexOf('// ---- Free looks and dyes'));
  const parts = between('// The colours and hair of a hero', 'function heroSvg(');
  const ctx = vm.createContext({ THREE: T, heroOf: H.heroOf, HERO_SKIN: null, HERO_HAIR: null, HERO_CLS: null, HERO_LOOKS: H.HERO_LOOKS });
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
  assert.match(game, /playerName = wiz\.name;\n  heroLookToBody\(\); applyLook\(\);/);
  assert.match(game, /avatar: P\.h\.avatar \};\n      heroLookToBody\(\); applyLook\(\);/);
});

test('friends in a shared world see the same clothes colour: cl is the class and its shade only', () => {
  const meta = game.match(/return \{ name: playerName, nk: [^\n]+/)[0];
  assert.match(meta, /cl: classMeta\(\)[,}]/);   // 0.6.132: the version (v) follows it
  assert.match(game, /function classMeta\(\) \{ if \(!profile \|\| !profile\.cls\) return null; const h = heroOf\(profile\); return h\.avatar === null \? null : \[heroParts\(h\)\.cls, heroParts\(h\)\.v % 3\]; \}/);
  assert.match(read('docs/EVENTS.md'), /\| `cl` \| The hero's class/);
  const looks = game.slice(game.indexOf('// ---- Looks: race sets skin and hair'), game.indexOf('// ---- Free looks and dyes'));
  const ctx = vm.createContext({ THREE: { Color: class { constructor(c) { this.c = c; } multiplyScalar() { return this; } getHex() { return this.c; } } }, heroOf: H.heroOf, HERO_LOOKS: H.HERO_LOOKS });
  const L = vm.runInContext(between('const HERO_SKIN = [', 'const hexMul') + between('const hexMul', '\nlet heroUid') + between('// The colours and hair of a hero', 'function heroSvg(') + looks + '; ({ lookOf, heroParts })', ctx);
  const me = { race: 'elf', cls: 'rogue', avatar: 7 }, P = L.heroParts(H.heroOf(me));
  assert.equal(L.lookOf({ race: 'elf', sex: 'girl', cl: ['rogue', P.v % 3] }).shirt, L.lookOf(me).shirt, 'a friend sees my clothes colour');
  assert.equal(L.lookOf({ race: 'elf', sex: 'girl', cl: ['<b>', 9] }).shirt, 0xd54a9c, 'anything else is ignored');
});
