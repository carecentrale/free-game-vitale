// SPEC-147 (EPIC-5): things to do aboard the Skyround. The rules ("Sky things to do: the rules") run on a real world copied out
// of the game file, as in sky-crew.test.mjs: crew chores within the owner's gems and the day's cap, the telescope's things
// and spots, sky stamps and a full round's ticket once a week, parcels, and the captain's song.
// Run from the repository root:  node --test scripts/tests/sky-things.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ initWorld, skyPlan, SKYDO, setSkyDoSettings, SKY_DO_CHORES, SKY_DO_TEXT, AIR_JOB_IDS, skyChoreRoll, skyChoreGems, skyThingsNew, skyThingsFrom,
  skyThingsDay, skySpotThings, skySpot, skyStamp, skyRoundPay, skyParcelRoll, skyParcelPay, skySongOn, skyDoWeek })`;
function device() {
  const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date,
    atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
  return vm.runInContext(game.slice(start, end) + api, ctx);
}
const A = device(), B = device();
A.initWorld(4242); B.initWorld(4242);
const P = A.skyPlan();
const plain = o => JSON.parse(JSON.stringify(o));
const rules = game.slice(game.indexOf('// ---- Sky things to do: the rules'), game.indexOf('// ---- end of sky things to do rules ----'));
const world = game.slice(game.indexOf('// ---- Sky things to do in the world'), game.indexOf('// ---- end of sky things to do in the world ----'));
const opts = { dragons: true, ships: ['The Copper Kite', 'The Puffin'], castles: ['Larkspur', 'Oakhollow'], islands: ['Kettlecloud', 'Mistfall Isle'], glint: null };

test('SPEC-147 done when 1: every crew job aboard offers one chore a leg, giving sky_chore_gems_min to max gems, never more than sky_chore_gems_day in a Toronto day', () => {
  const jobs = Object.keys(A.SKY_DO_CHORES);
  assert.deepEqual(jobs.sort(), ['cook', 'deckhand', 'engineer', 'lookout', 'rigger', 'steward', 'tender']);
  for (const j of jobs) assert.ok(A.AIR_JOB_IDS.includes(j), j + ' is a crew job');
  const o = A.skyThingsDay(A.skyThingsNew(), '2026-12-11'), keys = new Set();
  for (let V = 5000; V < 5040; V++) for (const job of jobs) {
    const r = A.skyChoreRoll('heroabc123', o.day, V % 4, V, job);
    assert.ok(r.taps >= A.SKYDO.tapsMin && r.taps <= A.SKYDO.tapsMax, 'taps ' + r.taps);
    assert.ok(r.gems >= A.SKYDO.choreMin && r.gems <= A.SKYDO.choreMax, 'gems ' + r.gems);
    assert.deepEqual(plain(r), plain(B.skyChoreRoll('heroabc123', o.day, V % 4, V, job)), 'the same on every device');
    const key = (V % 4) + ':' + V + ':' + job;
    assert.ok(!keys.has(key)); keys.add(key);
    o.choreGems += A.skyChoreGems(o.choreGems, r.gems);
  }
  assert.equal(o.choreGems, A.SKYDO.choreDay, 'the day stops at the cap');
  assert.equal(A.skyChoreGems(10, 3), 0); assert.equal(A.skyChoreGems(9, 3), 1);
  A.skyThingsDay(o, '2026-12-12');
  assert.equal(o.choreGems, 0, 'a new Toronto day starts again');
  assert.match(world, /grantOnce\('skychore:' \+ skyDoHero\(\) \+ ':' \+ o\.day \+ ':' \+ A\.key, gems, 'sky_chore'\)/, 'once, with hero, day, airship, leg and job in the key');
  assert.match(world, /const C = SKY_DO_CHORES\[A\.job\], gems = skyChoreGems\(o\.choreGems, A\.gems\);/);
  assert.doesNotMatch(world, /setTimeout|setInterval/, 'nothing is timed');
});

test('SPEC-147 done when 2: the telescope shows things to spot, counts n of the day\'s number, the badge at the owner\'s spot count; no dragon when Dragons is Off', () => {
  let dragons = 0;
  for (let V = 0; V < 300; V++) {
    const on = A.skySpotThings(V % 4, V, opts), off = A.skySpotThings(V % 4, V, { ...opts, dragons: false });
    assert.ok(on.length >= 4, 'things to spot');
    assert.deepEqual(plain(on), plain(B.skySpotThings(V % 4, V, opts)));
    dragons += on.filter(t => t.kind === 'dragon').length;
    assert.ok(!off.some(t => t.kind === 'dragon'), 'no dragon when Dragons is Off');
    for (const t of on) assert.ok(t.a >= 0 && t.a <= 360 && t.h >= -1 && t.h <= 1);
  }
  assert.ok(dragons > 0, 'far dragons do show when Dragons is On');
  const g = A.skySpotThings(1, 7, { ...opts, glint: 2 });
  assert.equal(g.filter(t => t.kind === 'glint').length, 1); assert.equal(g.find(t => t.kind === 'glint').chart, 2);
  assert.ok(!A.skySpotThings(1, 7, opts).some(t => t.kind === 'glint'), 'a glint only near a secret island without its chart');
  const o = A.skyThingsNew();
  assert.ok(A.skySpot(o, '1:7', 0)); assert.ok(!A.skySpot(o, '1:7', 0), 'the same thing counts once a leg');
  for (let V = 8; o.spots < A.SKYDO.spotDay; V++) A.skySpot(o, '1:' + V, 0);
  assert.ok(!A.skySpot(o, '1:99', 1), 'no more than the day\'s number');
  assert.equal(o.spotsEver, A.SKYDO.spotDay);
  assert.match(game, /\{ id: 'skyspot', nogems: true, levels: \(\) => \[SKYDO\.spotBadge\], count: \(\) => \(skyHero\.things \? skyHero\.things\.spotsEver : 0\)/, 'Sky spotter: the 10th spot ever, no gems');
  assert.match(world, /dragons: dragonMode !== 'off'/);
  assert.match(world, /say\(SKY_DO_TEXT\[\{ cave: 'hintCave', castle: 'hintCastle', riddle: 'hintRiddle' \}/, 'the glint only hints: never gives a chart');
  assert.doesNotMatch(world, /skyHero\.charts\.push|charts\.push/);
});

test('SPEC-147 done when 3: reaching a stop stamps it; a full round gives a ticket at most once a week and the badge the first time', () => {
  const ids = P.stops.map(s => s.id), o = A.skyThingsDay(A.skyThingsNew(), '2026-12-11');
  for (let i = 0; i < ids.length - 1; i++) assert.equal(A.skyStamp(o, ids[i], i % 4, ids), 'new');
  assert.equal(A.skyStamp(o, ids[0], 1, ids), 'had');
  assert.equal(A.skyStamp(o, ids[ids.length - 1], 2, ids), 'full');
  assert.equal(o.rounds, 1); assert.deepEqual(plain(o.stamps), {}, 'a new round starts');
  assert.equal(A.skyRoundPay(o, '2026-12-11'), A.SKYDO.roundTickets);
  for (const id of ids) A.skyStamp(o, id, 0, ids);
  assert.equal(o.rounds, 2);
  assert.equal(A.skyRoundPay(o, '2026-12-13'), 0, 'a second round the same week: no ticket (13 Dec is a Sunday)');
  assert.equal(A.skyRoundPay(o, '2026-12-14'), A.SKYDO.roundTickets, 'next Monday: a new week');
  assert.equal(A.skyDoWeek('2026-12-14') - A.skyDoWeek('2026-12-13'), 1);
  assert.match(game, /\{ id: 'skyround', nogems: true, levels: \(\) => \[1\], count: \(\) => \(skyHero\.things \? skyHero\.things\.rounds : 0\)/);
  assert.match(world, /skyDoClaim\('skystamps:' \+ skyDoHero\(\) \+ ':' \+ skyDoWeek\(o\.day\)\)/, 'one ticket a week, also from a cloud save');
  assert.match(world, /if \(s\.stop >= 0 && prev\.stop < 0\) skyDoArrive/, 'stamped when the airship ties up with the hero aboard');
});

test('SPEC-147 done when 4: a parcel gives a ticket for the first of the day and gems after; never two parcels; never traded', () => {
  const o = A.skyThingsDay(A.skyThingsNew(), '2026-12-11');
  const a = A.skyParcelPay(o, 'heroabc123', o.day); assert.deepEqual(plain(a), { tickets: 1, gems: 0 });
  for (let k = 1; k < A.SKYDO.parcelDay; k++) { const p = A.skyParcelPay(o, 'heroabc123', o.day); assert.equal(p.tickets, 0); assert.ok(p.gems >= A.SKYDO.parcelMin && p.gems <= A.SKYDO.parcelMax); }
  assert.deepEqual(plain(A.skyParcelPay(o, 'heroabc123', o.day)), { tickets: 0, gems: 0 }, 'no more than the day\'s parcels');
  let offers = 0;
  for (let V = 0; V < 2000; V++) { const r = A.skyParcelRoll('heroabc123', V % 4, V, P.n); if (r) { offers++; assert.ok(r.legs >= 1 && r.legs < P.n); } }
  assert.ok(Math.abs(offers / 2000 - A.SKYDO.parcelChance) < 0.05, 'offers ' + offers);
  assert.equal(A.skyThingsFrom({ parcel: [{ to: 'h1' }, { to: 'h2' }] }).parcel, null, 'one parcel at a time');
  assert.match(game, /sky_parcel: +\{ name: 'Sky parcel', +kind: 'sky'/, "kind 'sky': never traded, sold, dropped or shelved");
  assert.match(game, /const tradable = id => [^\n]*ITEMS\[id\]\.kind !== 'sky'/);
  assert.match(world, /if \(o\.parcel \|\| o\.parcels >= SKYDO\.parcelDay\) return;/, 'no offer while one is held');
  assert.match(world, /grantOnce\('skyparcel:' \+ skyDoHero\(\) \+ ':' \+ o\.day \+ ':' \+ o\.parcels, pay\.gems, 'sky_parcel'\)/);
});

test('SPEC-147 done when 5: the captain sings on some departures, the same on every device, never twice in a leg; Skip says Fair winds', () => {
  let n = 0;
  for (let V = 0; V < 2000; V++) { const s = A.skySongOn(V % 4, V); assert.equal(s, B.skySongOn(V % 4, V)); if (s) n++; }
  assert.ok(Math.abs(n / 2000 - A.SKYDO.songChance) < 0.05, 'songs ' + n);
  assert.match(world, /if \(skyDoSang !== j \+ ':' \+ L\.V && skySongOn\(j, L\.V\)\) \{ skyDoSang = j \+ ':' \+ L\.V; skySongStart\(j\); \}/);
  assert.match(world, /if \(skipped\) say\(SKY_TEXT\.captain \+ ': ' \+ SKY_DO_TEXT\.fairWinds/);
  assert.match(world, /if \(!audioStarted \|\| audioQuit \|\| document\.hidden \|\| !vol\.music\) return;/, 'the music volume applies');
  assert.equal(A.SKY_DO_TEXT.song.length, 4);
});

test('SPEC-147 done when 6: every reward goes through the gem ledger once, and shows on the economy chart', () => {
  assert.match(game, /sky_chore: 'Airship chore', sky_parcel: 'Parcel delivered'/, 'words in My gems');
  assert.match(admin, /\['skydo', 'Sky things to do \(owner only\)', \['sky_chore', 'sky_parcel'\]\]/, 'markers on the economy chart');
  assert.match(world, /skyGiveTicket\(t, 'stamps'\)/); assert.match(world, /skyGiveTicket\(pay\.tickets, 'parcel'\)/);
});

test('SPEC-147: owner settings in Market prices (part skydo), in the game and the parents page alike', () => {
  const keys = ['sky_chore_gems_min', 'sky_chore_gems_max', 'sky_chore_gems_day', 'sky_chore_taps_min', 'sky_chore_taps_max', 'sky_spot_day', 'sky_spot_badge', 'sky_stamp_round_tickets',
    'sky_stamp_rounds_week', 'sky_parcel_chance', 'sky_parcel_tickets_day', 'sky_parcel_gems_min', 'sky_parcel_gems_max', 'sky_parcel_day', 'sky_song_chance'];
  for (const k of keys) {
    const g = game.match(new RegExp(`\\['${k}', 'skydo', ([0-9.]+),`)), a = admin.match(new RegExp(`\\['${k}', 'skydo', ([0-9.]+),`));
    assert.ok(g && a, k); assert.equal(g[1], a[1], k + ' starts the same');
    assert.match(game, new RegExp(`v\\.${k}\\b`), k + ' is applied');
  }
  for (const [k, v] of Object.entries({ choreMin: 1, choreMax: 3, choreDay: 10, tapsMin: 3, tapsMax: 6, spotDay: 10, spotBadge: 10, roundTickets: 1, roundsWeek: 1, parcelChance: 0.3, parcelTickets: 1, parcelMin: 3, parcelMax: 6, parcelDay: 5, songChance: 0.5 })) assert.equal(A.SKYDO[k], v, k);
});

test('SPEC-147: the hero\'s own, safe to load; only the approved records with game words; nothing with Sky travel off; nothing sent', () => {
  const t = A.skyThingsFrom({ day: 'x', choreGems: -4, done: [5, 'a:1:cook'], spotted: ['x', 2], stamps: { h0: 2, 'bad key!': 1, h1: 'x' }, gold: ['hushaway', 'kettlecloud'], paid: { 2900: 1, x: 2 }, parcel: { to: 'h1', legs: 3 } });
  assert.deepEqual(plain(t), { ...plain(A.skyThingsNew()), done: ['a:1:cook'], spotted: [2], stamps: { h0: 2 }, gold: ['hushaway'], paid: { 2900: 1 }, parcel: { to: 'h1', legs: 3 } });
  const kinds = [...world.matchAll(/skyLog\('([a-z_]+)', (.*?)\);/g)].map(m => [m[1], m[2]]);
  assert.deepEqual([...new Set(kinds.map(k => k[0]))].sort(), ['sky_chore', 'sky_parcel', 'sky_spot', 'sky_stamp_round']);
  for (const [, d] of kinds) assert.match(d, /^(A\.job|t\.kind|String\(o\.rounds\)|String\(legs\))$/, 'game words and counts only: ' + d);
  assert.match(world, /function skyThingsTick\(dt\) \{\n  if \(!skyParentOn\(\)\) \{ skySongEnd\(false\); return; \}/);
  assert.match(world, /function skyDoMark\(v\) \{\n  if \(!skyParentOn\(\)\) return '';/);
  assert.match(world, /function skyDoCardHtml\(v\) \{\n  if \(!skyParentOn\(\)\) return '';/);
  assert.doesNotMatch(world, /sendWorld|broadcast|channel\.send|presence/i);
  assert.doesNotMatch(rules.replace(/^\/\/.*$/gm, ""), /Math\.random|Date\.now|trustedNow|THREE/);
  assert.doesNotMatch(world, /<input|<textarea|contenteditable/);
  for (const f of ['ask', 'words', 'thanks']) for (const C of Object.values(A.SKY_DO_CHORES)) assert.doesNotMatch(C[f], /\b(trade|gift you|your name|how old|where do you live)\b/i);
});
