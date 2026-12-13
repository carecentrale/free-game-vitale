// Sterrow the Skyreader and the Long Glass (SPEC-160, EPIC-20): Sterrow aboard every airship on every leg (at the rail by
// day, at the Long Glass at night), her lines from one function (fixed lines, never twice in a row, overtone lines only
// where that far world is), the Long Glass (cap by day, the night's finds the same for friends, at most 6 a hero), the
// owner's card. The world code runs as in sky-crew.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/parents.mjs');
const cut = (a, b) => { const i = game.indexOf(a), j = game.indexOf(b, i); assert.ok(i > 0 && j > i, a); return game.slice(i, j); };
const rules = cut('// ---- Sterrow and the Long Glass: the rules (SPEC-160, EPIC-20) ----', '// ---- end of Sterrow and the Long Glass rules ----');
const world = cut('// ---- Sterrow and the Long Glass in the world (SPEC-160, EPIC-20) ----', '// ---- end of Sterrow and the Long Glass in the world ----');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const api = `;({ initWorld, SKY, skyPlan, skyHull, skyShipLen, SKY_SHIPS, AIR, airPeople, airLeg, STER, STER_KINDS, setSterrowSettings, sterPool, sterNext, sterNightOf,
  sterFinds, sterNew, sterFrom, sterFind, sterSpot, sterGlassAt, staffDayAt, setDayNightSettings, STER_LINE_WHEN })`;
function device() {
  const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object,
    atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
  return vm.runInContext(game.slice(start, end) + api, ctx);
}
const A = device(), B = device();
A.initWorld(4242); B.initWorld(4242);
const plain = o => JSON.parse(JSON.stringify(o));
const T0 = Date.UTC(2026, 11, 12, 15);
const ctx = (D, j, t, night) => {
  const P = D.skyPlan(), G = D.skyHull(D.skyShipLen(D.SKY, D.SKY_SHIPS[0])), s = D.airLeg(P, j, t), st = P.stops[s.stop];
  return { P, S: D.SKY, A: D.AIR, j, t, G, plank: s.s < D.SKY.dock ? st.dock.side * st.dock.plank : 0, stopNext: P.stops[(s.stop + 1) % P.n].kind,
    kindAt: () => 0, lenOf: k => D.skyShipLen(D.SKY, D.SKY_SHIPS[k]), mult: () => 1, norm: 1, wet: false, night: false, hero: null, ster: true, sterNight: night };
};

test('done when 1: every airship on every leg has Sterrow, at the rail by day and at the Long Glass (the stern) at night', () => {
  const P = A.skyPlan();
  for (let j = 0; j < P.ships; j++) for (let k = 0; k < 40; k++) {
    const t = T0 + k * 97000, night = k % 2 === 1, o = ctx(A, j, t, night), ppl = A.airPeople(o), st = ppl.filter(p => p.id === 'ster');
    assert.equal(st.length, 1, 'one Sterrow, airship ' + j + ' step ' + k);
    const S = st[0], G = o.G, glass = A.sterGlassAt(G);
    assert.equal(S.name, 'Sterrow'); assert.equal(S.job, 'skyreader'); assert.ok(S.crew && S.ster);
    if (night) { assert.equal(S.at, 'glass'); assert.ok(Math.abs(S.pos[2] - glass[2]) < 1 && S.pos[2] < -G.L / 2 + 6, 'at the stern'); }
    else assert.equal(S.at, 'rail');
    assert.deepEqual(plain(st), plain(B.airPeople(ctx(B, j, t, night)).filter(p => p.id === 'ster')), 'the same on a friend\'s device');
  }
  // never rolled with the crew, and not there when the owner turns her off (the caller passes ster)
  for (let w = 0; w < 200; w++) assert.ok(!A.airPeople({ ...ctx(A, 0, T0 + w * 61000, false), ster: false }).some(p => p.job === 'skyreader'));
  assert.match(game, /ster: !!STER\.on, sterNight: sterNight\(\) >= 0,/);
  // night is the Lantern Feast and the Night Watch
  assert.equal(A.sterNightOf({ part: 4, num: 7 }), 7); assert.equal(A.sterNightOf({ part: 5, num: 7 }), 7);
  for (const p of [0, 1, 2, 3]) assert.equal(A.sterNightOf({ part: p, num: 7 }), -1);
});

test('done when 2: her lines fit day or night and the world (overtone lines only where that far world is), never twice in a row; the goodbye when getting off', () => {
  const day = A.sterPool({ night: false, kinds: [], dusky: false, aboard: [] }), night = A.sterPool({ night: true, kinds: [], dusky: false, aboard: [] });
  assert.deepEqual(plain(day), [0, 1, 15]); assert.deepEqual(plain(night), [2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [ot, i] of [['circlet', 10], ['harmony', 11], ['pale', 13], ['banded', 14]]) {
    const all = [...A.sterPool({ night: false, kinds: [ot], aboard: [] }), ...A.sterPool({ night: true, kinds: [ot], aboard: [] })];
    assert.ok(all.includes(i), ot);
    for (const other of ['circlet', 'harmony', 'pale', 'banded'].filter(x => x !== ot)) assert.ok(![...A.sterPool({ night: false, kinds: [other] }), ...A.sterPool({ night: true, kinds: [other] })].includes(i), ot + ' only with ' + ot);
  }
  assert.ok(A.sterPool({ night: false, dusky: true }).includes(12) && !A.sterPool({ night: false, dusky: false }).includes(12), 'the honey line only under a honey sky');
  assert.deepEqual(plain(A.sterPool({ night: false, aboard: ['above', 'halo', 'twinkle'] }).slice(-2)), ['above', 'halo'], 'the SPEC-158 aboard lines that fit');
  let last = null;
  for (let k = 0; k < 500; k++) { const c = { night: k % 3 === 0, kinds: ['circlet'], dusky: true, aboard: ['twinkle'] }, id = A.sterNext(c, last, (k * 0.6180339) % 1); assert.notEqual(id, last); assert.ok(A.sterPool(c).includes(id)); last = id; }
  assert.equal(A.STER_LINE_WHEN.length, 16);
  const T = vm.runInNewContext('(' + world.match(/lines: (\[[\s\S]*?\]),\n/)[1] + ')');
  assert.equal(T.length, 16); for (const l of T) assert.ok(l.length < 80, l);
  assert.equal(T[15], 'Never look at the sun through a telescope. I keep the cap on by day!');
  assert.match(world, /hello: "Hello! I'm Sterrow\. Trees have rings, and so does the sky\. Look!"/);
  assert.match(world, /bye: 'Keep looking up, friend\. The sky never runs out of things to show\.'/);
  assert.match(game, /say\(SKY_TEXT\.captain \+ ': ' \+ SKY_TEXT\.offLine, 3500\); sterBye\(\); \}/, 'goodbye when getting off');
});

test('done when 3: by day the Long Glass shows the cap line and does not open; at night up to 6 finds, the same for two heroes aboard together', () => {
  assert.match(world, /if \(sterNight\(\) < 0\) \{ sterSay\(STER_TEXT\.cap, 4000\); sfx\('tap'\); return; \}/);
  A.setSterrowSettings({}); B.setSterrowSettings({});
  for (let N = 1; N < 60; N++) for (const j of [0, 1]) {
    const opts = { bead: N % 33 === 0, homespark: N % 5 === 0, overtone: N % 2 ? 'circlet' : '', glint: N % 3 ? 2 : null };
    const a = A.sterFinds(4242, j, N, opts), b = B.sterFinds(4242, j, N, opts);
    assert.deepEqual(plain(a), plain(b), 'friends see the same');
    assert.ok(a.length <= 6 && a.length >= 5, 'up to 6');
    assert.equal(new Set(a.map(f => f.kind)).size, a.length);
    for (const f of a) assert.ok(f.h >= 0.15 && f.h <= 0.85 && f.a >= 0 && f.a <= 360, 'always up in the sky');
    if (opts.bead) assert.equal(a[0].kind, 'bead', 'the Bead first on Bead Night'); else assert.ok(!a.some(f => f.kind === 'bead'));
    if (!opts.overtone) assert.ok(!a.some(f => f.kind === 'overtone'));
  }
  assert.notDeepEqual(plain(A.sterFinds(4242, 0, 5, {})), plain(A.sterFinds(4242, 0, 6, {})), 'a new night, new finds');
  // the owner's numbers: finds a night, kinds off
  A.setSterrowSettings({ ster_finds: 3, ster_k_moon: 0 });
  for (let N = 1; N < 30; N++) { const a = A.sterFinds(4242, 0, N, {}); assert.equal(a.length, 3); assert.ok(!a.some(f => f.kind === 'moon')); }
  A.setSterrowSettings({});
  // never the Harmony Sun (a sun) through the glass
  assert.match(world, /K\.overtones\.find\(o => o\.kind !== 'harmony'\)/);
});

test('done when 4: a find shows its line and goes into the Sky book page "Through the Long Glass"; at most 6 a night per hero', () => {
  const o = A.sterNew();
  const kinds = ['moon', 'stillfold', 'double', 'colours', 'holdstill', 'morelings', 'overtone'];
  const got = kinds.map((k, i) => A.sterFind(o, 9, i < 4 ? 0 : 1, k));
  assert.deepEqual(got, ['new', 'new', 'new', 'new', 'new', 'new', 'full']);
  assert.equal(A.sterFind(o, 9, 0, 'moon'), 'had');
  assert.deepEqual(plain(o.book).sort(), ['colours', 'double', 'holdstill', 'moon', 'morelings', 'stillfold']);
  assert.equal(A.sterFind(o, 10, 0, 'moon'), 'new', 'a new night starts again; the book keeps every kind');
  assert.equal(o.book.length, 6);
  assert.deepEqual(plain(A.sterFrom(JSON.parse(JSON.stringify(o)))), plain(o), 'kept with the saved game');
  assert.deepEqual(plain(A.sterFrom({ book: ['moon', 'nope'], got: ['x'], n: -2 })), { night: -1, n: 0, got: [], book: ['moon'] });
  assert.match(game, /if \(a\.ster && typeof sterFrom === 'function'\) h\.ster = sterFrom\(a\.ster\);/);
  assert.match(world, /book: 'Through the Long Glass'/);
  for (const k of A.STER_KINDS) assert.ok(new RegExp("n_" + k + ": ").test(world) && (k === 'overtone' || new RegExp('\\b' + k + ': ').test(world)), 'a name and a line for ' + k);
});

test('done when 5: Sterrow\'s talk comes from one function with no network call (fixed lines only, no AI, records through skyRec only)', () => {
  assert.ok(!/fetch\(|sb\.|\.rpc\(|logEvent|logOnce|skyLog|channel\.send|anthropic/i.test(rules + world.replace(/\/\/[^\n]*/g, '')), 'nothing sent');
  assert.equal((world.match(/function sterTalk\(/g) || []).length, 1);
  assert.match(world, /const id = sterNext\(sterCtx\(\), sterLast,/);
  assert.match(world, /if \(!P\.ster\) \{ P\.ster = sterTalk\(\); skyRec\('sterrow_talk', 'line ' \+ sterLast\); \}/);   // the one record (0.6.337, Nick's yes): the line's id only
  assert.match(game, /langTable\('sterrow', STER_TEXT\);/);
});

test('owner card: Sterrow and the Long Glass (on, finds a night, zoom, kinds), the same rows in the game and the parents page', () => {
  const rows = s => [...s.matchAll(/\['(ster_[a-z_]+)', 'sterrow', ([\d.]+), ([\d.]+), ([\d.]+)/g)].map(m => m.slice(1).join(' '));
  const g = rows(game), w = rows(admin);
  assert.equal(g.length, 3 + 11); assert.deepEqual(g, w);
  assert.ok(g.includes('ster_on 1 0 1') && g.includes('ster_finds 6 1 12') && g.includes('ster_zoom 4 2 8'));
  assert.match(admin, /\['sterrow', 'Sterrow and the Long Glass', \[\]\]/);
  assert.match(admin, /sterrow: 'tuning'/);
  assert.match(game, /setWorldSkySettings\(v\); setSterrowSettings\(v\);/);
  A.setSterrowSettings({ ster_on: 0, ster_zoom: 99 }); assert.equal(A.STER.on, 0); assert.equal(A.STER.zoom, 8); A.setSterrowSettings({});
});
