// SPEC-146 (EPIC-5): crew and passengers aboard the Skyround. The world code is copied out of the game file, as in
// sky-travel.test.mjs, and the rules ("Sky crew: the rules") run on a real world: two devices, 100 simulated trips, crews
// changing at a Lanternmast, travellers getting on and off, nobody staying in the hero's way.
// Run from the repository root:  node --test scripts/tests/sky-crew.test.mjs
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
const api = `;({ initWorld, SKY, skyPlan, skyHull, skyShipLen, SKY_SHIPS, AIR, AIR_JOBS, AIR_KINDS, AIR_ACTS, AIR_TEXT, setAirSettings, airSpots, airPeople, airLeg, airLegT, airWatch, airCrewOf,
  airPassengers, airTraveller, airInWay, airWay, airWayLen, airZoneOf, skyHullAt, airTravellerLine, airCrewLine, airWanAboard, WAN_LIST, AIR_KIND_IDS })`;
function device() {
  const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object,
    atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
  return vm.runInContext(game.slice(start, end) + api, ctx);
}
const A = device(), B = device();
A.initWorld(4242); B.initWorld(4242);
const P = A.skyPlan(), PB = B.skyPlan();
const plain = o => JSON.parse(JSON.stringify(o));
const stopOf = V => ((V % P.n) + P.n) % P.n;
const isMast = V => P.stops[stopOf(V)].kind === 'harbour';
const mult = V => isMast(V) ? A.AIR.mast : A.AIR.isle;
const norm = P.stops.reduce((s, x) => s + (x.kind === 'harbour' ? A.AIR.mast : A.AIR.isle), 0) / P.n;
const T0 = Date.UTC(2026, 11, 11, 15);
const ctx = (D, PP, j, t, hero = null, kind = 0) => {
  const G = D.skyHull(D.skyShipLen(D.SKY, D.SKY_SHIPS[kind]));
  const s = D.airLeg(PP, j, t), st = PP.stops[s.stop];
  return { P: PP, S: D.SKY, A: D.AIR, j, t, G, plank: s.s < D.SKY.dock ? st.dock.side * st.dock.plank : 0, stopNext: PP.stops[(s.stop + 1) % PP.n].kind,
    kindAt: () => kind, lenOf: k => D.skyShipLen(D.SKY, D.SKY_SHIPS[k]), mult: V => (PP.stops[((V % PP.n) + PP.n) % PP.n].kind === 'harbour' ? D.AIR.mast : D.AIR.isle), norm, wet: false, night: false, hero };
};

test('SPEC-146 done when 1: two devices in one shared world show the same crew and travellers in the same places at the same time', () => {
  for (let k = 0; k < 40; k++) {
    const t = T0 + k * 9137, j = k % P.ships;
    const a = A.airPeople(ctx(A, P, j, t)), b = B.airPeople(ctx(B, PB, j, t));
    assert.ok(a.length > 0);
    assert.deepEqual(plain(a), plain(b), 'time ' + t);
  }
});

test('SPEC-146 done when 2: over 100 simulated trips, crew and traveller counts stay within the owner\'s numbers and the average load is within 1 of air_pass_avg', () => {
  const G = A.skyHull(64), room = A.airSpots(G).room;
  assert.ok(room >= A.AIR.passMax * 4, 'the hull has room for every seat: ' + room);
  let tot = 0, n = 0, lo = 99, hi = 0;
  for (let j = 0; j < P.ships; j++) for (let V = 40000; V < 40000 + 100 * P.n / P.ships; V++) {
    const aboard = A.airPassengers(A.AIR, j, V, room, mult, norm).filter(tr => tr.from <= V && tr.to > V).length;
    tot += aboard; n++; lo = Math.min(lo, aboard); hi = Math.max(hi, aboard);
  }
  assert.ok(lo >= A.AIR.passMin && hi <= A.AIR.passMax, `aboard ${lo} to ${hi}`);
  assert.ok(Math.abs(tot / n - A.AIR.avg) <= 1, 'average ' + (tot / n).toFixed(2));
  const sizes = new Set();
  for (let w = 0; w < 400; w++) { const c = A.airCrewOf(A.AIR, w % 4, w, 64 + (w % 33)); sizes.add(c.length); assert.ok(c.length >= A.AIR.crewMin && c.length <= A.AIR.crewMax, 'crew ' + c.length); assert.equal(c[0].job, 'engineer'); assert.equal(c[1].job, 'lookout'); assert.equal(new Set(c.map(x => x.name)).size, c.length, 'names differ'); }
  assert.ok(sizes.has(A.AIR.crewMin) && sizes.has(A.AIR.crewMax), 'from the smallest to the largest crew: ' + [...sizes]);
  // a busier owner setting: never more than the maximum, never fewer than the minimum
  A.setAirSettings({ avg: 10, passMin: 2, passMax: 12 });
  for (let V = 50000; V < 50300; V++) { const c = A.airPassengers(A.AIR, 1, V, room, mult, norm).filter(tr => tr.from <= V && tr.to > V).length; assert.ok(c >= 2 && c <= 12, 'aboard ' + c); }
  A.setAirSettings({ avg: 6, passMin: 0, passMax: 16 });
});

test('SPEC-146 done when 3: a traveller boards at one stop and gets off at the stop on their card, 1 to 6 stops later', () => {
  const G = A.skyHull(64), room = A.airSpots(G).room;
  let trips = 0;
  for (let V = 60000; V < 60200; V++) for (const tr of A.airPassengers(A.AIR, 2, V, room, mult, norm)) {
    if (tr.from !== V) continue;
    trips++;
    assert.ok(tr.to - tr.from >= 1 && tr.to - tr.from <= 6, 'rides ' + (tr.to - tr.from));
    // on the stop's dock they walk on; at the stop on the card they walk off, and are gone after it
    const t = A.airLegT(P, 2, tr.to) + 2000, people = A.airPeople(ctx(A, P, 2, t));
    const me = people.find(p => p.id === tr.id);
    assert.ok(me && me.state === 'off' && me.offStop === stopOf(tr.to), 'getting off at the stop on the card');
    const later = A.airPeople(ctx(A, P, 2, A.airLegT(P, 2, tr.to) + (A.SKY.dock + 1) * 1000));
    assert.ok(!later.some(p => p.id === tr.id), 'gone after the stop');
  }
  assert.ok(trips > 40, 'trips ' + trips);
});

test('SPEC-146 done when 4 and 6: an engineer and a lookout are aboard at all times; a crew changes at a Lanternmast after 1 to 3 rounds', () => {
  let changes = 0;
  for (let V = 70000; V < 70000 + 30 * P.n; V++) {
    const w = A.airWatch(P, A.AIR, 0, V);
    assert.ok(w.rounds >= 1 && w.rounds <= 3, 'rounds ' + w.rounds);
    if (w.leg0 === V) { changes++; assert.ok(isMast(V), 'the new crew comes aboard at a Lanternmast'); }
    for (const f of [0.01, 0.3, 0.48, 0.7, 0.97, 0.99]) {
      const t = A.airLegT(P, 0, V) + f * P.legS * 1000, jobs = A.airPeople(ctx(A, P, 0, t)).filter(p => p.crew).map(p => p.job);
      assert.ok(jobs.includes('engineer') && jobs.includes('lookout'), `leg ${V} at ${f}: ${jobs}`);
    }
  }
  assert.ok(changes >= 10, 'crews changed ' + changes);
});

test('SPEC-146 rules: places aboard keep clear of the hero\'s ways; while a hero comes through, nobody stays in the gangplank, its gap or on the stairs', () => {
  for (const L of [64, 80, 96]) {
    const G = A.skyHull(L), Sp = A.airSpots(G);
    for (const side of ['crew', 'pass']) for (const [k, list] of Object.entries(Sp[side])) for (const [x, y, z] of list) {
      assert.ok(!A.airInWay(G, x, y, z), `${k} spot in a way at ${x},${y},${z}`);
      assert.ok(A.skyHullAt(G, x, y - 0.25, z) && !A.skyHullAt(G, x, y + 0.75, z), 'a floor under, room above');
    }
    // crew and travellers never share a spot
    const key = ([x, y, z]) => x + ',' + y + ',' + z, crew = new Set(Object.values(Sp.crew).flat().map(key));
    assert.ok(!Object.values(Sp.pass).flat().some(p => crew.has(key(p))));
  }
  let waits = 0;
  for (let V = 80000; V < 80060; V++) for (const f of [0.1, 0.2, 0.3, 0.6, 0.7, 0.8]) {
    const t = A.airLegT(P, 1, V) + f * A.SKY.dock * 1000, G = A.skyHull(64);
    for (const hero of [[G.hw - 1, 0, 0], [-(G.hw - 1), 0, 0], [3, -2.5, -G.L / 2 + G.s1 + 5]]) {
      for (const p of A.airPeople(ctx(A, P, 1, t, hero))) {
        if (p.wait) waits++;
        if (Math.hypot(p.pos[0] - hero[0], p.pos[2] - hero[2]) < 3.5 && Math.abs(p.pos[1] - hero[1]) < 2.5) assert.ok(!A.airInWay(G, p.pos[0], p.pos[1], p.pos[2]), `in the way at ${p.pos.slice(0, 3)}`);
      }
    }
  }
  assert.ok(waits > 0, 'people waited beside the way');
});

test('SPEC-146 rules: cards and lines are kind (no questions about the child, nothing about trading or gems), every word in a table', () => {
  const words = JSON.stringify([A.AIR_KINDS, A.AIR_ACTS, A.AIR_TEXT]) + game.slice(game.indexOf('const AIR_CREW_LINES'), game.indexOf('// Names (working names until R-014)'));
  assert.doesNotMatch(words, /\bgems?\b|\btrad(e|ing)\b|\bswap|give me|your name|how old|where do you live|do you (have|want)|are you a/i);
  for (const k of Object.keys(A.AIR_KINDS)) for (const st of ['board', 'aboard', 'off']) assert.ok(A.airTravellerLine({ kind: k, mood: 'calm', state: st }, 'Kettlecloud').length > 10);
  for (const t of ["langTable('air', AIR_TEXT)", "langTable('airJob', AIR_JOBS, ['word'])", "langTable('airAct', AIR_ACTS, ['words'])", "langTable('airKind', AIR_KINDS, ['word', 'board', 'aboard', 'off'])", "langTable('airMood', AIR_MOODS, ['tail'])", "langTable('airCrewLine', AIR_CREW_LINES)"]) assert.ok(game.includes(t), t);
});

test('SPEC-146 rules: nothing about the people aboard is sent or saved; never in Friends or Players here; no record of its own; Sky travel Off: nobody', () => {
  const block = game.slice(game.indexOf('// ---- Sky crew in the world (SPEC-146'), game.indexOf('// ---- end of sky crew in the world ----'));
  const rules = game.slice(game.indexOf('// ---- Sky crew: the rules (SPEC-146'), game.indexOf('// ---- end of sky crew rules ----'));
  assert.ok(block.length > 1000 && rules.length > 1000);
  for (const b of [block, rules]) assert.doesNotMatch(b, /logEvent|logOnce|skyLog\(|presence|\.track\(|\.send\(|broadcast|sb\.rpc|fetch\(|localStorage/);
  assert.doesNotMatch(rules, /Math\.random/);
  assert.doesNotMatch(rules, /THREE\.|Date\.now|performance\.now|trustedNow|sharedNow/);
  assert.match(block, /const seen = new Set\(\), on = skyParentOn\(\);/);
  assert.match(block, /if \(!on \|\| !AIR\.near \|\| !o \|\| !o\.s/);
  // Players here and Friends lists never read the airship people
  const lists = game.slice(game.indexOf('// ---- Worlds and My World tabs (SPEC-113, EPIC-12) ----'), game.indexOf('// ---- end of worlds and my world tabs ----'));
  assert.doesNotMatch(lists, /airViews|airPeople/);
});

test('SPEC-146 owner settings: every Sky crew number in Market prices, part "Sky crew", the same in the game and the parents page; AI crew days start off and make no AI call', () => {
  const want = { air_crew_min: 3, air_crew_max: 9, air_crew_watch_min: 1, air_crew_watch_max: 3, air_pass_avg: 6, air_pass_min: 0, air_pass_max: 16, air_pass_rush: 1.5, air_pass_mast: 1.3,
    air_pass_isle: 0.7, air_pass_festival: 1.3, air_pass_trip_min: 1, air_pass_trip_max: 6, air_rig_max: 10, air_people_near: 60, air_lives_on: 0, air_variants: 2 };
  for (const [k, v] of Object.entries(want)) {
    assert.match(game, new RegExp(`\\['${k}', 'aircrew', ${v}, `), k);
    assert.match(admin, new RegExp(`\\['${k}', 'aircrew', ${v}, `), k);
  }
  assert.match(admin, /\['aircrew', 'Sky crew \(owner only\)', \[\]\]/);
  assert.doesNotMatch(game, /airship_lives|air_plan_get/, 'no AI-written crew days are asked for');
});

// SPEC-146 part G (built after SPEC-140): wanderers ride the Skyround like passengers, shown the way SPEC-140 marks them
test('SPEC-146 part G: wanderers ride like passengers, the same on every device, one airship at a time, 1 to 3 stops, with their mark', () => {
  const list = A.WAN_LIST.slice(0, 12), listB = B.WAN_LIST.slice(0, 12);
  assert.ok(!A.AIR_KIND_IDS.includes('wanderer'), 'a seat never picks the wanderer kind by chance');
  assert.equal(A.AIR_KINDS.wanderer.prop, 'wanmark', 'the wanderers\' lantern mark (SPEC-140)');
  let rides = 0;
  for (let V = 70000; V < 70400; V++) {
    const seen = new Map();
    for (let j = 0; j < P.ships; j++) {
      const r = A.airWanAboard(P.ships, j, V, list.length);
      assert.deepEqual(plain(r), plain(B.airWanAboard(PB.ships, j, V, listB.length)));
      for (const x of r) {
        assert.ok(x.to - x.from >= 1 && x.to - x.from <= 3 && x.from <= V && x.to >= V, 'ride ' + x.from + '..' + x.to);
        assert.ok(x.wan >= 0 && x.wan < list.length);
        assert.ok(!seen.has(x.wan) || seen.get(x.wan) === j, 'one wanderer on two airships at once');
        seen.set(x.wan, j);
        if (x.from === V) rides++;
      }
      assert.equal(new Set(r.map(x => x.wan)).size, r.length, 'twice on one airship');
      assert.equal(new Set(r.map(x => x.seat)).size, r.length, 'two in one seat');
    }
  }
  assert.ok(rides > 100, 'wanderers do ride: ' + rides);
  assert.deepEqual(plain(A.airWanAboard(P.ships, 0, 70000, 0)), [], 'no wanderers in the world: none aboard');
  // drawn aboard with their own name and look; the hero's companion is skipped; never more travellers than the owner's maximum
  let found = 0, skipped = 0;
  for (let k = 0; k < 300; k++) {
    const t = T0 + k * 41000, j = k % P.ships, c = ctx(A, P, j, t);
    const ppl = A.airPeople({ ...c, wan: list, wanSkip: new Set() }), cB = ctx(B, PB, j, t);
    assert.deepEqual(plain(ppl), plain(B.airPeople({ ...cB, wan: listB, wanSkip: new Set() })));
    const w = ppl.filter(p => p.kind === 'wanderer');
    assert.ok(ppl.filter(p => !p.crew).length <= A.AIR.passMax);
    for (const p of w) {
      found++;
      const W = list.find(x => x.n === p.wan);
      assert.equal(p.name, 'Wanderer ' + W.name);
      assert.deepEqual([p.look.o, p.look.f, p.look.h, p.look.s], [W.o, W.f, W.h, W.s]);
      const none = A.airPeople({ ...c, wan: list, wanSkip: new Set([p.wan]) });
      assert.ok(!none.some(q => q.wan === p.wan), 'the companion stays beside the hero'); skipped++;
    }
    assert.ok(!A.airPeople({ ...c, wan: [] }).some(p => p.kind === 'wanderer'), 'outside the wanderers\' hours: none aboard');
  }
  assert.ok(found > 10 && skipped === found, 'wanderers seen aboard: ' + found);
  // the game: hidden on land while riding, none at night or with the switch Off, nothing sent or saved about them
  const g = game.slice(game.indexOf('function airWanList'), game.indexOf('// What the rules need about airship j now'));
  assert.match(g, /wanWin\(t\)\.on \? wanNow\(\) : \[\]/);
  assert.match(game, /for \(const n of airWanRiding\(ms\)\) away\.add\(n\)/);
  assert.match(game, /p\.wan \? wanLook\(WAN_LIST\[p\.wan - 1\]\)/);
  assert.doesNotMatch(g, /logEvent|logOnce|skyLog|send\(|saveGame/);
});
