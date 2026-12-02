// Sky travel (0.6.140, EPIC-5: SPEC-073 harbours and tickets, SPEC-074 the Skyround, SPEC-077 gliders and Ottie's
// workshop, SPEC-076 sky islands). The world code is copied out of the game file, as in caves-castles.test.mjs, and the
// rules run for real on a real world: harbours, islands, the airships over ten minutes, tickets, charts, chests and gliders.
// The browser tests "Sky travel" board, ride, get off and jump off in the game itself.
// Run from the repository root:  node --test scripts/tests/sky-travel.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('build/admin.html'), guide = read('www/how-to-play.html'), events = read('docs/EVENTS.md');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ CENTER, H, T, CS, initWorld, get, groundY, makeChunk, castlesIn, castleMid, encodeWorld, applyWorld, chunks, edited, setBlock,
  SKY, SKY_LANE0, SKY_TEXT, SKY_SHIPS, SKY_ISLANDS, GLIDER_LEVELS, UMBRELLA_FALL, skyPlan, skyPlanMake, skyShipAt, skyKindAt, skyDeckFor, skyIslandBlock, skyGears,
  skyHeroFrom, skyHeroNew, skyBoardWhy, skyChestPay, skySecretStops, gliderNext, skyIslandCol, setSky: o => setSkySettings(o) })`;
// One device: its own copy of the world code (two devices in a shared world each run their own)
function device() {
  const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object,
    atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
  return vm.runInContext(game.slice(start, end) + api, ctx);
}
const A = device(), B = device();
const SEED = 4242;
A.initWorld(SEED); B.initWorld(SEED);
const PA = A.skyPlan(), PB = B.skyPlan();
const plain = o => JSON.parse(JSON.stringify(o));
const sky = (P, kind) => P.islands.filter(I => I.kind === kind);

// ---- SPEC-073: harbours and tickets ----
test('SPEC-073 done when 1: a new world has at least 3 sky harbours at castles, the same on two devices', () => {
  assert.ok(PA.harbours.length >= 3, 'harbours: ' + PA.harbours.length);
  for (const h of PA.harbours) {
    assert.match(h.name, /^the Lanternmast of [A-Z]/);
    const near = A.castlesIn(h.x - 120, h.z - 120, h.x + 120, h.z + 120);
    assert.ok(near.length > 0, h.id + ' stands beside a castle');
    assert.ok(A.groundY(h.x, h.z) > 9, h.id + ' stands on dry land');
  }
  assert.deepEqual(plain(PA.harbours), plain(PB.harbours), 'two devices: the same harbours');
  assert.deepEqual(plain(PA.stops.map(s => [s.id, s.dock, s.deck])), plain(PB.stops.map(s => [s.id, s.dock, s.deck])));
});

test('SPEC-073 done when 2: boarding needs a ticket; with none, the ways to earn one show instead; Sky travel Off rests the airships', () => {
  assert.equal(A.skyBoardWhy(true, 1), '');
  assert.equal(A.skyBoardWhy(true, 0), 'ticket');
  assert.equal(A.skyBoardWhy(false, 5), 'resting');
  const panel = game.slice(game.indexOf('function skyRenderHarbour'), game.indexOf('// ---- Riding the Skyround'));
  assert.match(panel, /else if \(skyTickets\(\) > 0\) body \+=/, 'the Board button only with a ticket');
  assert.match(panel, /if \(!skyParentOn\(\)\) body = `<div class="qmsg">\$\{esc\(SKY_TEXT\.resting\)\}/);
  assert.equal(A.SKY_TEXT.resting, 'The airships are resting today. The sky is having a quiet day.');
  // exactly one ticket is used, when the hero steps aboard
  const wait = game.slice(game.indexOf('function skyWaitTick'), game.indexOf('// Aboard: the hero walks the deck'));
  assert.equal((wait.match(/inv\.sky_ticket = skyTickets\(\) - 1/g) || []).length, 1);
});

test('SPEC-073 done when 3: the first ticket is free once, and stays taken in the same saved game on a second device', () => {
  const h = A.skyHeroNew();
  assert.equal(h.first, false);
  h.first = true;
  const other = B.skyHeroFrom(JSON.parse(JSON.stringify(h)));   // the saved game opened on another device
  assert.equal(other.first, true);
  const fn = game.slice(game.indexOf('function skyFirstTicket'), game.indexOf('function skyChore()'));
  assert.match(fn, /if \(skyHero\.first \|\| !SKY\.first\) return '';/);
  assert.equal(A.SKY_TEXT.first, 'Your first flight is on me! Hesper would want it so.');
});

test("SPEC-073 done when 4: Vital's What to do next card has the Lanternmast goal, ticked once the free ticket is taken", () => {
  assert.match(game, /\['sky', 'Visit Captain Gusterby at a Lanternmast for your free first sky ticket\.'\]\]/);
  assert.match(game, /done: kind === 'next' \? \{ sky: skyHero\.first \} : null/);
  assert.match(game, /\$\{o\.done && o\.done\[pic\] \? '&#10004; ' : ''\}/);
});

test('SPEC-073 done when 5: a harbour chore gives a ticket and the next chore; tickets are never traded, sold or dropped', () => {
  const fn = game.slice(game.indexOf('function skyChoreGive'), game.indexOf('// Buy a ticket with gems'));
  assert.match(fn, /skyHero\.chore = \(skyHero\.chore \+ 1\) % 3;/);
  assert.match(fn, /skyGiveTicket\(SKY\.choreTickets, 'chore'\)/);
  assert.match(game, /const tradable = id => [^\n]*ITEMS\[id\]\.kind !== 'sky'/, 'not on a trading post shelf');
  assert.match(game, /const choosable = id => [^\n]*ITEMS\[id\]\.kind !== 'sky'/, 'not sold or thrown away');
  assert.match(game, /sky_ticket: +\{ name: 'Sky ticket', +kind: 'sky'/);
});

test('SPEC-073 done when 6: a sky chart adds its secret island to this hero\'s tour only', () => {
  const secret = A.SKY_ISLANDS.filter(I => I.kind === 'secret').map(I => I.id);
  assert.deepEqual(plain(A.skySecretStops(PA, []).map(I => I.id)), []);
  const first = PA.secret[0], k = secret.indexOf(first.id);
  assert.deepEqual(plain(A.skySecretStops(PA, [k]).map(I => I.id)), [first.id], 'one chart, one secret stop');
  assert.equal(A.SKY_TEXT.charts.replace('{n}', 2).replace('{t}', 5), "Hesper's sky charts: 2 of 5 found");
  assert.equal(A.SKY_TEXT.chart, 'A sky chart! Hesper drew it long ago. A secret island joins your tour!');
});

test('SPEC-073 done when 7: the grown-up\'s switches: Sky travel Off rests the airships; Buy tickets with gems Off hides the price', () => {
  assert.match(game, /const skyParentOn = \(\) => !\(parentCfg && parentCfg\.sky_on === false\);/);
  assert.match(game, /const skyGemsOn = \(\) => !\(parentCfg && parentCfg\.sky_gems === false\);/);
  assert.match(game, /if \(skyGemsOn\(\) && skySells\('sky_ticket'\)\) \{/);
  assert.match(game, /if \(id === 'sky_ticket' && !skyGemsOn\(\)\) return '';/);
  assert.match(admin, /psSel\('sky_on', \[\['true', 'On'\], \['false', 'Off'\]\]/);
  assert.match(admin, /psSel\('sky_gems', \[\['true', 'On'\], \['false', 'Off'\]\]/);
  assert.match(read('www/privacy.html'), /<tr><td>Sky travel \(since 0\.6\.140\)<\/td>/, 'the saved-game sky things are on the privacy page');
  assert.match(admin, /const SKY_TOPUPS_ON = false;/, 'top-ups ship switched off until the purchase flow');
  assert.doesNotMatch(game, /\bCAD\b|\$1\.99|\$4\.99/, 'no real-money prices anywhere in the game');
  // a ticket with gems counts toward the parent's gem limits, and a child without enough gems is never shown a price
  assert.match(game, /const SPEND_PARTS = new Set\(\[[^\]]*'sky', 'workshop'\]\)/);
  assert.match(game, /: `<div class="trow"><div class="tside">\$\{esc\(SKY_TEXT\.getTicket\)\}<\/div><button class="tbuy" data-sky="buy">\$\{esc\(SKY_TEXT\.ask\)\}<\/button><\/div>`\);   \/\/ not enough gems: no price shown/);
});

test('SPEC-073 done when 8, SPEC-074 7, SPEC-077 7, SPEC-076 7: How to play has a Sky travel part and What is new has the release', () => {
  assert.match(guide, /<h2 id="sky">\d+\. Sky travel<\/h2>/);
  assert.match(guide, /^Places to go: sky$/m, 'its own group, "Places to go"');
  for (const words of ['Look for the tall towers with a lantern on top', 'On board you can walk around', 'Visit a workshop on the sky islands', 'Sky islands float high above the land']) assert.ok(guide.includes(words), words);
  const hist = game.slice(game.indexOf('const GAME_HISTORY = ['), game.indexOf('const GAME_HISTORY = [') + 3000);
  for (const words of ['sky harbours and the Skyround airship', 'Ride the Skyround', 'gliders you can upgrade', 'Sky islands to explore']) assert.ok(hist.includes(words), words);
});

// ---- SPEC-074: the Skyround ----
const perm = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
test('SPEC-074 done when 1: ten airship kinds, each with a name, all ten seen over time, never two of a kind in the sky at once', () => {
  assert.equal(A.SKY_SHIPS.length, 10);
  assert.deepEqual(plain(A.SKY_SHIPS.map(s => s.name)), ['the Brass Gull', 'the Copper Kite', 'the Lantern Whale', 'Old Patience', 'the Thimble', 'the Grand Galumph', 'the Wandering Walnut', 'the Merry Moth', 'the Tea Cosy', 'the Hummingbird']);
  assert.ok(new Set(A.SKY_SHIPS.map(s => [s.balloon, s.hull, s.bc, s.fig, s.len].join())).size === 10, 'each looks different');
  const seen = new Set(), loop = PA.legS * PA.n * 1000;
  for (let t = 0; t < loop * 4; t += 5000) {
    const now = Array.from({ length: PA.ships }, (_, j) => A.skyKindAt(PA, A.SKY, j, t, perm));
    assert.equal(new Set(now).size, now.length, 'two airships of the same kind at ' + t);
    now.forEach(k => seen.add(k));
  }
  assert.equal(seen.size, 10, 'all ten kinds within four rounds');
});

// Ten minutes of the sky with the most airships the owner can set: never closer than the nearest distance, never inside an
// island, a castle, a Lanternmast, the land or anything a child can build (the world is 96 blocks tall)
test('SPEC-074 done when 2: ten minutes with the most airships, no airship touches another, an island, a castle, a tower or a build', () => {
  const C = device(); C.initWorld(SEED);
  C.setSky({ ...C.SKY, ships: 8 });
  const P = C.skyPlan(), S = C.SKY;
  assert.equal(P.ships, 8);
  // a 95-block tower built under a harbour's moored airship raises its deck, never into the lanes
  const h0 = P.stops.find(s => s.kind === 'harbour');
  const top = (x, z) => { for (let y = C.H - 1; y > 0; y--) { const t = C.get(x, y, z); if (t !== C.T.AIR && t !== C.T.WATER) return y; } return -1; };
  const tower = [Math.floor(h0.dock.x), Math.floor(h0.dock.z)];
  for (let y = C.groundY(...tower) + 1; y < C.H; y++) C.setBlock(tower[0], y, tower[1], C.T.STONE);
  const deckNow = P.stops.map(s => s.kind === 'harbour' ? C.skyDeckFor(s, top) : s.deck);
  assert.ok(deckNow[P.stops.indexOf(h0)] >= C.H - 1 + 12 - 1, 'the deck rose above the tower: ' + deckNow[P.stops.indexOf(h0)]);
  let closest = 1e9;
  for (let t = 0; t <= 600e3; t += 1000) {
    const ships = Array.from({ length: P.ships }, (_, j) => C.skyShipAt(P, S, j, t, i => deckNow[i]));
    for (let a = 0; a < ships.length; a++) {
      const s = ships[a];
      assert.ok(s.y >= Math.min(...deckNow) - 0.01, 'never below a deck');
      if (s.stop < 0 && s.y < C.SKY_LANE0 - 0.01) {   // rising or coming down: right beside a stop only
        const near = P.stops.some(st => Math.hypot(st.dock.x - s.x, st.dock.z - s.z) < 1);
        assert.ok(near, 'below the lanes only at a stop');
      }
      for (const I of P.islands) {   // clear of every island: beside it at a stop, or far above it
        const d = Math.hypot(I.x - s.x, I.z - s.z);
        if (d < I.R + 13) assert.ok(s.y > I.top + 30, `${a} over ${I.id} at ${s.y}`);
      }
      for (let b = a + 1; b < ships.length; b++) closest = Math.min(closest, Math.hypot(s.x - ships[b].x, s.y - ships[b].y, s.z - ships[b].z));
    }
  }
  assert.ok(closest >= S.gap, 'closest two airships came: ' + Math.round(closest));
  for (const s of P.stops) assert.ok(s.kind === 'harbour' || s.deck === s.top + 1);
  assert.ok(C.SKY_LANE0 > C.H + 40, 'the lowest lane is far above the highest block');
});

test('SPEC-074 done when 4: aboard, the airship passes every stop in order and comes round again, for two full rounds', () => {
  const got = [];
  for (let t = 0; t < PA.legS * PA.n * 2 * 1000; t += 1000) {
    const s = A.skyShipAt(PA, A.SKY, 0, t);
    if (s.stop >= 0 && got[got.length - 1] !== s.stop) got.push(s.stop);
  }
  const order = got.slice(0, PA.n * 2), first = order[0];
  assert.equal(order.length, PA.n * 2);
  order.forEach((s, k) => assert.equal(s, (first + k) % PA.n));
  // the round: an airship leaves a stop only once the one ahead has reached the next stop
  for (let t = 0; t < PA.legS * 1000 * 3; t += 2000) {
    const s = [0, 1, 2, 3].map(j => A.skyShipAt(PA, A.SKY, j, t));
    for (let j = 1; j < 4; j++) assert.ok(((s[j - 1].leg - s[j].leg + PA.n) % PA.n) !== 0 || s[j].leg !== s[j - 1].leg, 'two airships on the same leg');
  }
});

test('SPEC-074 done when 3, 5: one free umbrella on boarding only when the bag has none; Jump off opens the glider first, else the umbrella', () => {
  const wait = game.slice(game.indexOf('function skyWaitTick'), game.indexOf('// Aboard: the hero walks the deck'));
  assert.match(wait, /const gave = !\(inv\.umbrella > 0\);\n    if \(gave\) inv\.umbrella = 1;/);
  const open = game.slice(game.indexOf('function skyOpenFloat'), game.indexOf('// Every frame in the air'));
  assert.match(open, /if \(skyHasGlider\(\)\) skyFloat = 'glider';\n  else if \(inv\.umbrella > 0\) \{ inv\.umbrella -= 1; skyFloat = 'umbrella';/);
  const off = game.slice(game.indexOf('function skyGetOff'), game.indexOf('function skyJumpOff'));
  assert.match(off, /o\.s\.stop >= 0 \? P\.stops\[o\.s\.stop\] : sec/, 'Get off here only at a stop (or a secret stop of this hero)');
  assert.equal(A.SKY_TEXT.boarded, "Welcome aboard! Here's your umbrella. Pop it open if you hop off.");
});

test('SPEC-074 done when 6: a fall from an island with nothing to open lands softly, with the kind gust', () => {
  const landed = game.slice(game.indexOf('function skyLanded'), game.indexOf('// ---- Islands visited'));
  assert.match(landed, /if \(skyFromSky && !was && fell >= 8\) \{ say\(SKY_TEXT\.gust/);
  assert.equal(A.SKY_TEXT.gust, 'Whoosh! A kind gust caught you and set you down.');
  assert.doesNotMatch(game, /fallDamage|hurtPlayer|playerHp\s*-=/, 'the game has no fall damage at all');
});

test('SPEC-074: no countdown or timer is shown anywhere in sky travel', () => {
  const a = game.indexOf('// ---- Sky travel in the world'), b = game.indexOf('// ---- end of sky travel in the world ----');
  const words = Object.values(A.SKY_TEXT).flat(2).join(' ');
  assert.doesNotMatch(words, /second|minute|countdown|hurry up|left to|leaves in/i);
  assert.doesNotMatch(game.slice(a, b).replace(/\/\/.*$/gm, ''), /countdown|secondsLeft|timeLeft/);
});

// ---- SPEC-077: gliders and the workshop ----
test('SPEC-077 done when 1, 2: the Driftwing at level 1 and its four upgrades, in order, prices shown before paying', () => {
  assert.deepEqual(plain(A.GLIDER_LEVELS.map(g => g.name)), ['Driftwing', 'Broadwing', 'Steadytail', 'Breezecatcher', 'Goldengear']);
  assert.deepEqual(plain(A.SKY.glider), [250, 750, 2000, 5000, 12000]);
  for (let lv = 0; lv < 5; lv++) { const n = A.gliderNext(lv, A.SKY); assert.equal(n.lv, lv + 1); assert.equal(n.gems, A.SKY.glider[lv]); }
  assert.equal(A.gliderNext(5, A.SKY), null);
  for (let i = 1; i < 5; i++) { const a = A.GLIDER_LEVELS[i - 1], b = A.GLIDER_LEVELS[i]; assert.ok(b.sink < a.sink && b.fwd > a.fwd && b.turn > a.turn, 'each level glides farther and steers better'); }
  assert.match(game, /if \(\/\^glider_\/\.test\(id\) && \+id\.slice\(7\) !== skyHero\.glider \+ 1\) return skyRenderWorkshop\(\);/, 'only the next level can be bought');
  // how far a glide goes from the sky lanes, per level (builder's question 3): forward speed x fall time
  const dist = A.GLIDER_LEVELS.map(g => Math.round(g.fwd * (140 - 20) / g.sink));
  assert.deepEqual(plain(dist), [180, 255, 343, 470, 667]);
});

test('SPEC-077 done when 3, 4: a glider opens on any fall of 30 blocks or more (the owner\'s setting), not on a shorter one', () => {
  const chk = game.slice(game.indexOf('function skyFallCheck'), game.indexOf('const skyFallVy'));
  assert.match(chk, /if \(skyHasGlider\(\) && fell >= SKY\.glideFall\) \{ skyOpenFloat\(\); return; \}/);
  assert.equal(A.SKY.glideFall, 30);
});

test('SPEC-077 done when 5, 6: goggles and backpack are looks sold only at the workshop; a hero carries one umbrella at most', () => {
  assert.match(game, /TAILOR_ITEMS\.hat_goggles = \{ kind: 'hat', step: -1, [^}]*sky: true \};/);
  assert.match(game, /TAILOR_ITEMS\.cape_backpack = \{ kind: 'cape', step: -1, [^}]*sky: true \};/);
  assert.match(game, /!TAILOR_ITEMS\[id\]\.sky && \(!\(catalog/, 'never at the Tailor');
  assert.match(game, /if \(id === 'umbrella' && inv\.umbrella > 0\) return skyRenderWorkshop\(SKY_TEXT\.umbrellaHave\);/);
  assert.match(game, /if \(id === 'umbrella'\) \{ inv\.umbrella = 1;/, 'a bought umbrella sets one, never two');
});

// ---- SPEC-076: sky islands ----
test('SPEC-076 done when 1: at least 6 linked, 2 secret and 3 far islands, the same on two devices, with the Lore Keeper\'s names', () => {
  assert.equal(sky(PA, 'tour').length, 6);
  assert.ok(sky(PA, 'secret').length >= 2, 'secret: ' + sky(PA, 'secret').length);
  assert.equal(sky(PA, 'far').length, 3);
  assert.deepEqual(plain(PA.islands), plain(PB.islands));
  assert.deepEqual(plain(sky(PA, 'tour').map(I => I.name).sort()), ['Cogwhistle Isle', 'Kettlecloud', 'Lantern Reef', 'Mistfall Isle', 'Puddingstone Isle', 'Spindlespire']);
  for (const I of PA.islands) {
    assert.ok(I.top <= A.H - 8 && I.top - I.depth >= 60, I.id + ' floats between 60 and 88 blocks');
    for (let a = 0; a < 8; a++) { const x = Math.floor(I.x + Math.cos(a) * I.R * 0.5), z = Math.floor(I.z + Math.sin(a) * I.R * 0.5); assert.ok(A.groundY(x, z) <= I.top - I.depth - 20, I.id + ' is at least 20 blocks over the land'); }
  }
});

test('SPEC-076 done when 1: islands are real blocks of the land, made the same on two devices, and old worlds get them in empty sky only', () => {
  const I = sky(PA, 'tour')[0];
  assert.equal(A.get(I.x, I.top, I.z) === A.T.GRASS || A.get(I.x, I.top + 1, I.z) === A.T.GRASS, true, 'grass on top');
  assert.equal(A.get(I.x, I.top - 4, I.z), B.get(I.x, I.top - 4, I.z));
  // an old world: a chunk changed before 0.6.140 is saved without islands; opened again, the island is added into empty sky only
  const D = device(); D.initWorld(SEED);
  const cx = Math.floor(I.x / D.CS), cz = Math.floor(I.z / D.CS);
  D.setBlock(I.x + 1, D.groundY(I.x + 1, I.z) + 1, I.z, D.T.WOOD);   // a child built here
  const w = D.encodeWorld();
  const k = cx * 1000003 + cz;
  w.sky = (w.sky || []).filter(x => x !== k);                       // as saved by 0.6.137: no record of islands
  w.edits = w.edits.map(([x, z, b64]) => { if (x !== cx || z !== cz) return [x, z, b64]; const d = Buffer.from(b64, 'base64'); for (let y = 50; y < D.H; y++) for (let i = 0; i < D.CS * D.CS; i++) { const at = y * D.CS * D.CS + i; if (d[at] !== D.T.WOOD) d[at] = D.T.AIR; } return [x, z, d.toString('base64')]; });
  const E = device(); E.applyWorld(w);
  assert.equal(E.get(I.x, I.top - 4, I.z), A.get(I.x, I.top - 4, I.z), 'the island is there again');
  assert.equal(E.get(I.x + 1, E.groundY(I.x + 1, I.z) + 1, I.z), E.T.WOOD, 'what the child built is kept');
});

test('SPEC-076 done when 2: every linked island is a stop of the tour; a secret island only for a hero with its chart', () => {
  for (const I of sky(PA, 'tour')) assert.ok(PA.stops.some(s => s.id === I.id), I.id);
  for (const I of sky(PA, 'secret')) { assert.ok(!PA.stops.some(s => s.id === I.id), I.id + ' is not a stop for everyone'); assert.ok(Number.isInteger(I.leg)); }
  for (const I of sky(PA, 'far')) assert.ok(!PA.stops.some(s => s.id === I.id), I.id + ' is on no route');
});

test('SPEC-076 done when 3: a far island can be reached by building up to it', () => {
  for (const I of sky(PA, 'far')) {
    const x = I.x, z = I.z, g = A.groundY(x, z);
    let bottom = -1;
    const open = t => t === A.T.AIR || t === A.T.WATER;   // a lake under it is swum through
    for (let y = g + 1; y < A.H; y++) if (!open(A.get(x, y, z))) { bottom = y; break; }
    assert.ok(bottom > g + 15 && bottom < A.H - 2, I.id + ': an island block over open sky at ' + bottom);
    for (let y = g + 1; y < bottom; y++) assert.ok(open(A.get(x, y, z)), 'nothing in the way up');
  }
});

test('SPEC-076 done when 4: the challenge chest gives the first-time gems once, then the small amount at most once a day', () => {
  const h = A.skyHeroNew(), S = A.SKY;
  let p = A.skyChestPay(h, 'spindlespire', '2026-12-02', S);
  assert.deepEqual(plain(p), { gems: 60, key: 'first', line: 'chestFirst' });
  h.chest.spindlespire = '2026-12-02';
  p = A.skyChestPay(h, 'spindlespire', '2026-12-02', S); assert.equal(p.gems, 0, 'not twice the same day');
  p = A.skyChestPay(h, 'spindlespire', '2026-12-03', S); assert.deepEqual(plain(p), { gems: 5, key: '2026-12-03', line: 'chestDay' });
  assert.match(game, /grantOnce\('skychest:' \+ badgeState\.hero \+ ':' \+ I\.id \+ ':' \+ pay\.key, pay\.gems, 'sky_chest'\)/, 'a one-time key: never paid twice, also from a cloud save');
  // the gear steps can be climbed: each one block higher than the one before, close enough to jump
  const sp = PA.islands.find(I => I.extra === 'challenge'), G = A.skyGears(sp, 0);
  assert.equal(G.length, 12);
  for (let k = 1; k < G.length; k++) { assert.ok(Math.hypot(G[k].x - G[k - 1].x, G[k].z - G[k - 1].z) - G[k].r - G[k - 1].r < 1.2); }
});

test('SPEC-076 done when 5: no monster appears on a sky island', () => {
  assert.match(game, /if \(skyIslandCol\(x, z\)\) continue;   \/\/ no monsters on sky islands/);
});

test('SPEC-076 done when 6: the Badges page has Sky explorer with its progress, and the sky charts on the same row', () => {
  assert.match(game, /sky: \{ name: 'Sky explorer', what: 'sky islands visited'/);
  assert.match(game, /\{ id: 'sky', levels: \(\) => SKY\.badges, count: \(\) => skyHero\.visited\.length, open: \(\) => true, extra: /);
  assert.deepEqual(plain(A.SKY.badges), [1, 3, 6, 11]);
});

// ---- The rules for the whole epic ----
test('the owner\'s Sky travel card: every number is a setting, the same in the game and the admin page; records wait for the review', () => {
  for (const k of ['sky_harbours', 'sky_charts', 'sky_ticket', 'sky_ships', 'sky_kinds', 'sky_speed', 'sky_size', 'sky_lane', 'sky_gap', 'sky_linked', 'sky_secret', 'sky_far', 'sky_top', 'sky_chest_first', 'sky_chest_day', 'sky_glider_1', 'sky_glide_fall', 'sky_records'])
    { assert.match(game, new RegExp("\\['" + k + "', 'sky', ")); assert.match(admin, new RegExp("\\['" + k + "', 'sky', ")); }
  assert.match(game, /\['sky_records', 'sky', 0, 0, 1\]/, 'the code starts at 0; the live row is 1 since Nick\'s review (migration 0034)');
  assert.match(game, /function skyLog\(kind, detail = ''\) \{\n  if \(SKY\.records\) logEvent\(kind, detail\);/);
  for (const k of ['sky_ticket_earned', 'sky_ticket_bought', 'sky_chart_found', 'tour_boarded', 'tour_left', 'island_visited', 'sky_challenge_done']) {
    assert.match(game, new RegExp("skyLog\\('" + k + "'"), k);
    assert.match(events, new RegExp('\\| `' + k + '` \\|[^\\n]*Approved by Nick on 2 Dec 2026'), k + ' is listed, approved in the privacy review');
  }
  assert.match(admin, /\['sky', 'Sky travel \(owner only\)', \['sky', 'workshop', 'sky_chest'\]\]/, 'on the economy chart with its gem parts');
});

test('sky things are the hero\'s own: a broken saved game never breaks them; nothing typed, no names in records', () => {
  const h = A.skyHeroFrom({ first: 'yes', chore: 7, charts: [1, 1, 9, -1, 'x'], visited: ['kettlecloud', 'nowhere'], glider: 9, chest: { spindlespire: '2026-12-02', bad: 'x' }, ride: { last: 'h1' } });
  assert.deepEqual(plain(h), { first: false, chore: 1, charts: [1], visited: ['kettlecloud'], glider: 5, chest: { spindlespire: '2026-12-02' }, ride: { last: 'h1' }, seen: false });
  for (const m of game.matchAll(/skyLog\(([^;]*)\);/g)) assert.doesNotMatch(m[1], /playerName|\.name\b|input|value/);
  assert.match(game, /air: skyRide && skyRide\.j !== undefined \? \[skyRide\.j, Math\.round\(skyRide\.a \* 10\) \/ 10, Math\.round\(skyRide\.b \* 10\) \/ 10\] : undefined/, 'presence: the airship number and deck spot only');
});

test('everything is drawn in code: no new model, picture or sound file for sky travel', () => {
  const a = game.indexOf('// ---- Sky travel in the world'), b = game.indexOf('// ---- end of sky travel in the world ----');
  assert.doesNotMatch(game.slice(a, b), /\.glb|\.png|\.jpg|\.mp3|\.ogg|GLTFLoader|fetch\(/);
});
