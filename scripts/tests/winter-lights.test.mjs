// Winter Lights (0.6.189, SPEC-094): the festival's dates, where the lantern of the day stands, the rules of the block.
// The browser test "SPEC-094 Winter Lights" plays it. Run:  node --test scripts/tests/winter-lights.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const game = read('build/prototype-3d-v7.html'), events = read('docs/EVENTS.md'), guide = read('www/how-to-play.html'), help = JSON.parse(read('www/data/help.json'));
const a = game.indexOf('// ---- Winter Lights (0.6.189, SPEC-094) ----'), b = game.indexOf('// ---- end of Winter Lights ----');
const block = game.slice(a, b);
const cut = (from, to) => block.slice(block.indexOf(from), block.indexOf(to, block.indexOf(from)));
// The pure rules, run here: the constants, the festival day and the lantern's place
const rules = new Function(cut('const WL_DAYS', 'const WL_TEXT') + cut('function wlDayOf', '// The festival state') + 'return { wlDayOf, wlSpot, wlScarfId, wlScarfCols, WL_SCARVES, WL_MIN, WL_MAX };')();
const hash = (x, y, z, s) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const world = (over = {}) => ({ seed: 12345, hash, ground: () => 20, inPlay: () => true, water: 9, blocked: () => false, ...over });

test('the marked block is there and goes in before the saved game is read', () => {
  assert.ok(a > 0 && b > a);
  assert.ok(a < game.indexOf('  wlLoad(saved.wl);'), 'the festival state exists before the save is read');
  assert.match(game, /badges: badgeSave\(\), wl: wlSave\(\),/, 'the lanterns lit are kept with the saved game');
});

test('done when 1 and 5: 18 December to 7 January, every year; 17 December and 8 January are not the festival', () => {
  const { wlDayOf } = rules;
  assert.equal(wlDayOf('2026-12-17'), null);
  assert.deepEqual(wlDayOf('2026-12-18'), { year: 2026, n: 1 });
  assert.deepEqual(wlDayOf('2026-12-31'), { year: 2026, n: 14 });
  assert.deepEqual(wlDayOf('2027-01-01'), { year: 2026, n: 15 });
  assert.deepEqual(wlDayOf('2027-01-07'), { year: 2026, n: 21 });
  assert.equal(wlDayOf('2027-01-08'), null);
  assert.deepEqual(wlDayOf('2030-12-18'), { year: 2030, n: 1 }, 'the same dates every year');
  for (const d of ['2026-06-01', '2026-11-30', '', 'nonsense']) assert.equal(wlDayOf(d), null);
});

test('the dates come from the trusted clock in Toronto time only, never the device clock', () => {
  assert.match(block, /const ms = wlNowTest !== null \? wlNowTest : \(timeBase \? trustedNow\(\) : null\);/);
  assert.match(block, /const day = torontoDay\(ms\), f = wlDayOf\(day\);/);
  assert.doesNotMatch(block, /Date\.now\(\)|new Date\(\)/, 'no device clock');
});

test('done when 2: the lantern\'s place comes from the seed, the day and the anchor only; 40 to 120 blocks; dry land', () => {
  const { wlSpot, WL_MIN, WL_MAX } = rules;
  for (let n = 1; n <= 21; n++) {
    const s1 = wlSpot(world(), 2026, n, 200000, 200000), s2 = wlSpot(world(), 2026, n, 200000, 200000);
    assert.deepEqual(s1, s2, 'two devices work out the same place');
    const d = Math.hypot(s1.x + 0.5 - 200000, s1.z + 0.5 - 200000);
    assert.ok(d >= WL_MIN - 2 && d <= WL_MAX + 2, 'between 40 and 120 blocks: ' + d);
  }
  const days = new Set(Array.from({ length: 21 }, (_, i) => JSON.stringify(wlSpot(world(), 2026, i + 1, 200000, 200000))));
  assert.ok(days.size > 15, 'a different place most days');
  assert.notDeepEqual(wlSpot(world({ seed: 99 }), 2026, 3, 200000, 200000), wlSpot(world(), 2026, 3, 200000, 200000), 'another world, another place');
  const wet = world({ ground: (x, z) => (x + z) % 2 ? 5 : 20 });   // every other column under water
  for (let n = 1; n <= 21; n++) { const s = wlSpot(wet, 2026, n, 200000, 200000); assert.ok(s && wet.ground(s.x, s.z) >= 9, 'never in water'); }
  assert.equal(wlSpot(world({ ground: () => 2 }), 2026, 1, 200000, 200000), null, 'all water: no lantern rather than one in water');
  assert.equal(wlSpot(world({ blocked: () => true }), 2026, 1, 200000, 200000), null, 'never in a castle, under a sky island or at a harbour');
  assert.match(block, /blocked: \(x, z\) => castleCovers\(x, z, 4\) \|\| !!skyIslandCol\(x, z\) \|\| skyHarbourClear\(x, z\)/);
  assert.match(block, /if \(wlShared\(\)\) \{ ax = CENTER; az = CENTER; \}/, 'in a shared world: from the world\'s start point, the same on every device');
});

test('the land-maker is never changed: no block is written, nothing is saved into the world', () => {
  assert.doesNotMatch(block, /(^|[^.\w])set\(|setBlock|edited\.|touched\.set|worldDirty|encodeWorld/);
  assert.match(block, /function wlTop\(x, z\) \{\n  if \(!chunks\.has/, 'only reads the land');
});

test('done when 3: 10 gems once a day through the gem ledger, shown as "Winter Lights"', () => {
  assert.match(block, /const WL_DAYS = 21, WL_GOAL = 10, WL_GEMS = 10, WL_NEAR = 15,/);
  assert.match(block, /grantOnce\('winter:' \+ badgeState\.hero \+ ':' \+ f\.day, WL_GEMS, 'winter_lights'\)/);
  assert.match(block, /if \(wl\.lit\.includes\(f\.n\)\) \{ say\(WL_TEXT\.already/);
  assert.match(game, /winter_lights: 'Winter Lights' \};/, 'My gems says Winter Lights');
  assert.doesNotMatch(block, /gemChange\(|buy|price/i, 'nothing sold, nothing to skip a day');
});

test('done when 4: ten lanterns earn the Winter Lights badge (paid like every badge) and that year\'s scarf', () => {
  assert.match(game, /\{ id: 'winter', levels: \(\) => \[WL_GOAL\], count: \(\) => wlBadgeCount\(\), open: \(\) => true,/);
  assert.match(game, /winter: \{ name: 'Winter Lights', what: 'lanterns lit in one festival', names: \['Winter Lights'\] \}/);
  assert.match(block, /awardLook\(wlScarfId\(f\.year\), 'winter'\);/);
  assert.match(game, /TAILOR_ITEMS\[wlScarfId\(y\)\] = \{ kind: 'cape', step: 0, c: wlScarfCols\(y\)\[0\], band: wlScarfCols\(y\)\[1\], x: 'scarf', get name\(\) \{ return txt\('Winter scarf \{0\}', \[y\]\); \}, earned: true \};/);
  assert.match(game, /for \(const \[id, , how\] of earnedLookRows\(\)\) \{/, 'My looks lists the scarves');
  assert.match(game, /if \(cape && cape\.x === 'scarf'\) \{/, 'the scarf is drawn in code');
  const { wlScarfCols, WL_SCARVES } = rules;
  assert.deepEqual(wlScarfCols(2026), [0x9b1b30, 0xffffff], '2026: deep red with white stripes');
  const later = new Set(Array.from({ length: 6 }, (_, i) => wlScarfCols(2027 + i)[0]));
  assert.equal(later.size, 6, 'later years: six colours in turn');
  assert.equal(WL_SCARVES.length, 7);
  assert.ok(!later.has(0x9b1b30));
});

test('done when 6: sparkles go through fxAdd, so Calm motion stops them; decorations are drawn, not blocks', () => {
  assert.match(block, /fxAdd\(\{ kind: 'snow',/);
  assert.doesNotMatch(block, /fxList\.push/);
  assert.match(game, /function fxAdd\(p\) \{\n  if \(calmMotion/);
});

test('a winter festival, not a religious one: no Christmas, Santa, religious symbols or stars on trees', () => {
  const words = block + guide.slice(guide.indexOf('id="winterlights"'), guide.indexOf('id="quiz"')) + JSON.stringify(help.articles.find(x => x.id === 'winter-lights'));
  assert.doesNotMatch(words, /christmas|xmas|santa|nativity|angel|church|hanukkah|menorah|holy|star on|reindeer/i);
});

test('the one arrow: Show me the way is the arrow\'s only goal while it is on, and shows as chosen', () => {
  assert.match(game, /const wa = wlArrow\(\); if \(wa\) return \[wa\];/);
  assert.match(block, /wlGoal \? WL_TEXT\.following : WL_TEXT\.way/);
  assert.match(block, /background:#2f6fd0/, 'chosen in blue');
});

test('the card closes like every menu (X, a tap outside, Escape) and never uses a browser pop-up', () => {
  assert.match(block, /aria-label="Close" class="askX"/);
  assert.match(block, /if \(e\.target === wlCard\) return close\(\);/);
  assert.doesNotMatch(block, /\balert\(|\bconfirm\(|\bprompt\(/);
});

test('done when 7: two count-only records, listed in docs/EVENTS.md; the guide, the help centre and the release note', () => {
  const calls = [...block.matchAll(/logEvent\('(\w+)', ([^;]*)\);/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(calls, [['winter_lantern_lit', 'String(f.n)'], ['winter_badge', 'String(f.year)']]);
  assert.doesNotMatch(block, /logOnce\(/);
  assert.match(events, /\| `winter_lantern_lit` \|.*"Gameplay records" \|/);
  assert.match(events, /\| `winter_badge` \|.*"Gameplay records" \|/);
  assert.match(guide, /<h2 id="winterlights">\d+\. Winter Lights<\/h2>/);
  assert.match(guide, /From 18 December to 7 January the castles light up for Winter Lights\. Every day one lantern is hidden near you: tap the lantern at the top to find it, then tap the lantern to light it\. Light 10 to earn the Winter Lights badge and a winter scarf\./);
  assert.match(guide, /Collect and learn: gems, missions, winterlights,/);
  const art = help.articles.find(x => x.id === 'winter-lights');
  assert.ok(art && art.title === 'What is Winter Lights?' && !art.hidden);
  assert.match(game, /'Winter Lights is here! Find one hidden lantern every day and light it\. Light 10 for a badge and a cosy scarf\.'/);
});

test('Mirelo and Vital greet once a festival; the lantern hums within 15 blocks', () => {
  assert.match(block, /greet: 'The Winter Lights are here! Each night one lantern waits for a friend to light it\.'/);
  assert.match(block, /meet\('mirelo', /);
  assert.match(block, /meet\('vital', /);
  assert.match(block, /if \(!litToday && d < WL_NEAR && wlHummed !== f\.day\)/);
});
