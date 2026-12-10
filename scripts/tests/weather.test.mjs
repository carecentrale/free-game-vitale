// Gentle weather (0.6.245, SPEC-096): showers from the seed and the trusted clock, snow in the cold lands, none in the
// desert, a rainbow after rain, Mirelo's 12 lines. The browser test "SPEC-096 Gentle weather" plays it.
// Run:  node --test scripts/tests/weather.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const game = read('build/prototype-3d-v7.html'), events = read('docs/EVENTS.md'), guide = read('www/how-to-play.html'), help = JSON.parse(read('www/data/help.json'));
const a = game.indexOf('// ---- Gentle weather (0.6.245, SPEC-096) ----'), b = game.indexOf('// ---- end of gentle weather ----');
const block = game.slice(a, b);
const hashSrc = game.slice(game.indexOf('function hash3('), game.indexOf('function noise3('));
const rules = new Function(hashSrc + block.slice(block.indexOf('const WX_SLOT'), block.indexOf('// ---- Gentle weather on screen')) +
  'return { wxAt, wxShower, wxLandKind, WX_LINES, WX_SLOT, WX_SLOT_WET, WX_MIN, WX_MAX };')();
const LANDS = ['desert', 'savanna', 'rainforest', 'grassland', 'forest', 'taiga', 'tundra'];

test('the marked block is there and drawn every frame; quiet below in the Underhum', () => {
  assert.ok(a > 0 && b > a);
  assert.match(game, /updateCaveLight\(dt\);\n  try \{ updateWeather\(dt\); \}/, 'after the cave light, so the softer light is not undone');
  assert.match(game, /if \(dunInside\(\)\) \{ try \{ wxQuiet\(\); \}/);
});

test('done when 1: a shower about every 20 minutes, 2 to 4 minutes long; never in the desert', () => {
  const { wxShower, WX_SLOT, WX_MIN, WX_MAX } = rules;
  let n = 0;
  for (let i = 0; i < 2000; i++) {
    const s = wxShower(4242, 1500000 + i, WX_SLOT);
    if (!s) continue;
    n++;
    assert.ok(s.b - s.a >= WX_MIN && s.b - s.a <= WX_MAX, 'length ' + (s.b - s.a));
    assert.ok(s.a >= (1500000 + i) * WX_SLOT && s.b + 180 <= (1500001 + i) * WX_SLOT, 'inside its slot, with time to dry');
  }
  assert.ok(n > 1400 && n < 1800, 'most 20-minute slots have a shower: ' + n);
  for (let s = 1.8e9; s < 1.8e9 + 86400; s += 30) assert.equal(rules.wxAt(4242, s, 'desert').kind, null);
});

test('done when 2: snow in the taiga and tundra, rain in the other green lands, a rainbow only after rain; the rainforest rains a little more often', () => {
  const { wxAt, wxLandKind } = rules;
  assert.deepEqual(LANDS.map(wxLandKind), [null, 'rain', 'rain', 'rain', 'rain', 'snow', 'snow']);
  const day = land => { let wetS = 0, bowS = 0; for (let s = 1.8e9; s < 1.8e9 + 86400 * 3; s += 5) { const w = wxAt(7, s, land); if (w.f > 0) wetS += 5; if (w.bow > 0) bowS += 5; } return { wetS, bowS }; };
  const g = day('grassland'), r = day('rainforest'), t = day('tundra');
  assert.ok(g.bowS > 0, 'rainbows after rain'); assert.equal(t.bowS, 0, 'no rainbow after snow');
  assert.ok(r.wetS > g.wetS, 'the rainforest gets a little more: ' + r.wetS + ' > ' + g.wetS);
  // a rainbow comes after the rain has stopped and lasts about a minute
  for (let s = 1.8e9; s < 1.8e9 + 86400; s += 5) { const w = wxAt(7, s, 'forest'); if (w.bow > 0) { assert.equal(w.f, 0, 'the rain has stopped'); assert.ok(s > w.b && s < w.b + 60); } }
});

test('done when 4: the weather comes from the seed and the trusted clock only, the same on every device; nothing is sent or saved', () => {
  const { wxAt } = rules;
  for (let s = 1.8e9; s < 1.8e9 + 7200; s += 37) assert.deepEqual(wxAt(99, s, 'forest'), wxAt(99, s, 'forest'));
  let differ = 0; for (let s = 1.8e9; s < 1.8e9 + 86400; s += 60) if (wxAt(99, s, 'forest').f !== wxAt(100, s, 'forest').f) differ++;
  assert.ok(differ > 50, 'another world, another sky');
  assert.match(block, /const s = \(wxNowTest !== null \? wxNowTest : trustedNow\(\)\) \/ 1000;/);
  assert.doesNotMatch(block, /Date\.now\(\)|sendSync|\.send\(|sb\.rpc|saveGame\(/, 'no device clock, no message, nothing saved');
});

test('the land is never changed; rain never hurts, slows or blocks; no thunder or lightning', () => {
  assert.doesNotMatch(block, /setBlock|shareBlock|\bhurt\(|SPEED|vx \*=|thunder\(|lightning\(/i);
  assert.match(block, /if \(get\(x, y, z\) !== T\.AIR\) \{ t = y; break; \}/, 'drops stop on the first block above them: none under roofs or in caves');
  assert.match(block, /wxState = dunP \|\| py > WX_TOP \|\| \(skyRide && skyRide\.j !== undefined\)/, 'none below, up at the airships, or aboard');
});

test('done when 6: Calm motion means fewer, slower drops and no drifting snow; a low frame rate halves the drops', () => {
  assert.match(block, /\(calmMotion \? 0\.35 : 1\) \* \(perfStats\.fps && perfStats\.fps < 24 \? 0\.5 : 1\)/);
  assert.match(block, /const fall = rain \? \(calmMotion \? 9 : 16\) : \(calmMotion \? 0\.9 : 1\.5\);/);
  assert.match(block, /const sway = rain \|\| calmMotion \? 0 :/);
});

test('done when 5: Mirelo has 12 weather lines (4 rain, 4 snow, 4 rainbow), each at most once a day; no facts, no AI', () => {
  const L = rules.WX_LINES;
  assert.deepEqual(Object.keys(L), ['rain', 'snow', 'bow']);
  for (const k of Object.keys(L)) assert.equal(L[k].length, 4);
  assert.deepEqual(Object.values(L).flat().map(r => r[0]).sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.match(block, /left = WX_LINES\[what\]\.filter\(\(\[n\]\) => !m\.said\.includes\(n\)\)/);
  assert.doesNotMatch(block, /aiFlagHtml|ai_talk|fetch\(/);
  assert.match(game, /if \(!mireloNeedsLesson\(\) && wxMireloSay\(\)\) return;/, 'a tap on Mirelo during the weather');
});

test('records, the guide, the help centre and the release notes', () => {
  assert.match(block, /logEvent\('weather_seen', kind\)/); assert.match(block, /logEvent\('mirelo_weather', String\(n\)\)/);
  assert.match(events, /\| `weather_seen` \|/); assert.match(events, /\| `mirelo_weather` \|/);
  assert.match(guide, /Sometimes a gentle shower passes: rain over the green lands and snow in the cold north/);
  assert.ok(help.articles.some(x => x.title === 'Does the weather change anything?' && !x.hidden));
  assert.match(game, /Gentle weather: rain showers, falling snow and rainbows\. Ask Mirelo what he thinks of it!/);
});
