// 0.6.125: Make your hero (people, class and, since 0.6.126, an avatar: see avatars.test.mjs), rolled and word-piece names, user names (hero tags) and
// typed names a grown-up approves (Nick, 30 Nov 2026; migration 0029).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';
import { txt } from './lang-stub.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const admin = portalPage('build');
const mig = fs.readFileSync(path.join(root, 'docs/migrations/0029_hero_names.sql'), 'utf8');
const events = fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'www/privacy.html'), 'utf8');
const between = (a, b) => { const i = game.indexOf(a); assert.ok(i >= 0, 'missing: ' + a); const j = game.indexOf(b, i); assert.ok(j > i, 'missing: ' + b); return game.slice(i, j); };
const listOf = name => new Function(game.match(new RegExp('const ' + name + ' = \\[[\\s\\S]*?\\];'))[0] + '\nreturn ' + name + ';')();

function heroes() {
  const code = between('// ---- Heroes and names (0.6.125', '// ---- end of heroes and names');
  const ctx = vm.createContext({ txt, Math, titles: listOf('titles'), names: listOf('names'), pick: a => a[0] });
  return vm.runInContext(code + '; ({ heroSvg, heroOf, makeName, TITLES_BY_WHO, HERO_LOOKS, HERO_PEOPLE, HERO_CLASSES, HERO_BODIES })', ctx);
}
function nameRules() {
  const code = between('// ---- User names and typed names (0.6.125', 'const ownNamesOn = ');
  return new Function(code + '\nreturn { tagBaseOf, ownNameProblem, NAME_BLOCK };')();
}

test('Make your hero: 3 people x 3 classes x 3 bodies, each in 6 looks, all drawn (no outside art)', () => {
  const H = heroes();
  assert.deepEqual(JSON.parse(JSON.stringify(H.HERO_PEOPLE.map(p => p[0]))), ['human', 'elf', 'dwarf']);
  assert.deepEqual(JSON.parse(JSON.stringify(H.HERO_CLASSES.map(p => p[0]))), ['wizard', 'warrior', 'rogue', 'explorer', 'ranger']);   // Explorer and Ranger: 0.6.161 (SPEC-078)
  assert.deepEqual(JSON.parse(JSON.stringify(H.HERO_BODIES)), ['boy', 'girl', 'neither']);   // drawing words only, never shown (0.6.126)
  assert.equal(H.HERO_LOOKS, 6);
  const seen = new Set();
  for (const race of ['human', 'elf', 'dwarf']) for (const cls of ['wizard', 'warrior', 'rogue']) for (const who of ['boy', 'girl', 'neither']) for (let look = 0; look < 6; look++) {
    const s = H.heroSvg({ race, cls, who, look }, 64);
    assert.match(s, /^<svg width="64" height="64" viewBox="0 0 100 100" role="img"/);
    assert.ok(!/<image|href=|url\((?!#)/.test(s), 'no outside pictures');
    seen.add(s.replace(/hs\d+/g, ''));
  }
  assert.equal(seen.size, 162, 'every hero and look is drawn differently');
  // a game saved before 0.6.125 (boy or girl, no class, no look) still gets a picture
  assert.match(H.heroSvg(H.heroOf({ sex: 'girl', race: 'elf' })), /aria-label="elf warrior"/);
  assert.match(H.heroSvg({}), /aria-label="human warrior"/);
});

test('rolled names: titles fit boy, girl or neither, and every rolled name is one other players can be shown', () => {
  const H = heroes(), titles = listOf('titles'), names = listOf('names');
  assert.ok(names.length >= 20 && titles.length >= 10, 'more names to roll than before (4 x 4)');
  for (const who of ['boy', 'girl', 'neither']) for (const t of H.TITLES_BY_WHO[who]) assert.ok(titles.includes(t), t + ' is in the shared list');
  assert.ok(!H.TITLES_BY_WHO.neither.some(t => ['Sir', 'Lord', 'Dame', 'Lady', 'Mistress', 'Master'].includes(t)), 'Neither gets no boy or girl titles');
  assert.ok(!H.TITLES_BY_WHO.boy.some(t => ['Dame', 'Lady', 'Mistress'].includes(t)));
  assert.match(H.makeName('neither'), /^Captain /);
  const code = between('// Word pieces for "Make my own name"', 'const safeName');
  const NAME_RX = new Function('titles', 'names', code + '\nreturn NAME_RX;')(titles, names);
  for (let i = 0; i < 200; i++) for (const who of ['boy', 'girl', 'neither']) assert.match(H.makeName(who).replace(/\d+$/, String(1 + i % 999)), NAME_RX);
});

test('user names: made from the first rolled name plus 4 digits, once; only the child and grown-ups see them', () => {
  const { tagBaseOf } = nameRules();
  assert.equal(tagBaseOf('Lady Talia 68'), 'lady-talia');
  assert.equal(tagBaseOf('Stormwing'), 'stormwing');
  assert.equal(tagBaseOf('Captain O\'Rin 5'), 'captain-rin');
  assert.equal(tagBaseOf(''), 'hero');
  assert.match(game, /if \(!profile \|\| profile\.tag \|\| !tradeGame\) return;/, 'made once, kept with the save');
  assert.match(game, /profile = \{ sex: wiz\.who, who: wiz\.who, race: wiz\.race, cls: wiz\.cls, look: wiz\.look, avatar: wiz\.avatar, h3: \{ \.\.\.wiz\.h3 \}, tagBase: tagBaseOf\(wiz\.name\) \};/);
  assert.match(mig, /create unique index if not exists trade_games_tag on public\.trade_games \(tag\)/, 'unique');
  assert.match(mig, /tag ~ '\^\[a-z\]\{2,20\}\(-\[a-z\]\{2,20\}\)\{0,2\}-\[0-9\]\{4\}\$'/);
  assert.match(mig, /if g\.tag is not null then return g\.tag; end if;/, 'it never changes');
  // never sent to other players: not in the presence message
  const meta = game.match(/return \{ name: playerName, nk: [^\n]+/)[0];
  assert.ok(!/tag/.test(meta), 'the user name is not in the presence message');
});

test('typed names: the game checks them, the server checks them again with the same words, and a grown-up decides', () => {
  const { ownNameProblem, NAME_BLOCK } = nameRules();
  for (const ok of ['Captain Leo', 'Mira', "O'Malley", 'Sky-Rider']) assert.equal(ownNameProblem(ok), '', ok);
  for (const bad of ['', 'A', 'Leo 2010', '5551234567', 'leo@mail.com', 'www.leo.ca', 'Captain  Leo', 'Leo!', 'Stupid Leo', 'ABCDEFGHIJKLMNOPQ'])
    assert.notEqual(ownNameProblem(bad), '', bad);
  const server = mig.match(/unnest\(array\[([^\]]+)\]\)/)[1].split(',').map(w => w.trim().replace(/'/g, ''));
  assert.deepEqual(server, NAME_BLOCK, 'the server blocks the same words');
  assert.match(mig, /hero_name_ok\(r\.label\)/, 'the server checks the name again before keeping it');
  assert.match(mig, /kind = 'name' and what = 'name:' \|\| g\.id::text and status = 'yes'/, 'kept only after the grown-up said yes');
  assert.match(mig, /own_names boolean not null default false/, 'off until the grown-up turns it on');
  assert.match(game, /const ownNamesOn = \(\) => !!\(parentCfg && parentCfg\.own_names && cloudSignedIn\(\) && cloudUserId\(\)\);/);
  assert.match(game, /kind: 'name', what: 'name:' \+ tradeGame\.id, label: name, gems: 0/);
  // shown only to friends in shared worlds (presence key), never at trading posts (they keep the rolled name)
  assert.match(game, /nk: profile && profile\.own && !wtPublic\(\) \? profile\.own\.key : undefined/);
  assert.match(game, /const shownName = \(name, key\) => \(key && ownNameCache\.get\(key\)\) \|\| nameIn\(safeName\(name\)\);/);
  assert.match(game, /tradeRpc\('trade_hello', \{ \.\.\.tg\(\), p_name: playerName,/, 'trading posts get the rolled name');
  // Delete my data removes user names and typed names of every saved game
  assert.match(game, /sb\.rpc\('hero_forget', \{ p_game: g\.id, p_secret: g\.secret \}\)/);
  assert.match(mig, /update public\.trade_games set tag = null, own_name = null, name_key = null where id = g\.id;/);
});

test('the grown-up decides in the parent area and in the parent portal, and can turn typed names off', () => {
  assert.match(game, /Let my child ask for a typed hero name \(you approve each one\)/);
  assert.match(game, /data-nameans="yes"/);
  assert.match(admin, /psSel\('own_names', \[\['false', 'Off'\], \['true', 'On'\]\], S\.own_names, 'Let my child ask for a typed hero name \(I approve each one\)'\)/);
  assert.match(admin, /would like to be called <b>\$\{esc\(r\.label\)\}<\/b>/);
  assert.match(admin, /sb\.rpc\('hero_names_off_for_parent'\)/, 'turning it off takes typed names back');
  assert.match(admin, /sb\.rpc\('hero_tags_for_parent'\)/, 'the portal shows each game\'s user name');
});

test('what leaves the device is listed, and the privacy page explains it', () => {
  for (const k of ['hero_made', 'hero_changed', 'hero_tag', 'parent_names', 'hero_name_set', 'hero_names', 'hero_forget', '`nk`'])
    assert.ok(events.includes(k), k + ' in docs/EVENTS.md');
  assert.match(privacy, /<td>User names and typed hero names \(since 0\.6\.125\)<\/td>/);
});
