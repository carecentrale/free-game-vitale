// Castle staff and their day (0.6.253, SPEC-106): the staff engine's rules are copied out of the game file and run here, as in
// castle-life.test.mjs. Who works where, their names, the castle day and where everyone is come from the seed, the castle and
// the shared clock only, so two devices agree; the chores and the memory of each hero are the child's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'www', 'parents.mjs'), 'utf8');
const start = game.indexOf('// ---- World: 400,000'), end = game.indexOf('// ---- Saving: the character', start);
const rules = game.slice(game.indexOf('// ---- Castle staff: the rules'), game.indexOf('// ---- end of castle staff rules ----'));
const world = game.slice(game.indexOf('// ---- Castle staff in the world'), game.indexOf('// ---- end of castle staff in the world ----'));
const api = `;({ CENTER, T, initWorld, castlesIn, castleStaff, staffPlaces, staffAt, staffDayAt, STAFF, STAFF_JOBS, STAFF_ACTS, STAFF_CHORES, STAFF_DEPT_IDS, STAFF_NAMES,
  staffChoresToday, staffChoreMarks, staffCellOpen, staffZone, staffActOf, staffLine, staffMemAdd, staffNeeds, staffSmallAct, setStaffSettings, setDayNightSettings, STAFF_SPEED, STAFF_HURRY, courtyardSpots })`;
const ctx = vm.createContext({ Math, Uint8Array, Int16Array, Float32Array, Map, Set, JSON, Number, String, Array, Object, Date, Intl,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u => Buffer.from(u).toString('base64') });
const W = vm.runInContext(game.slice(start, end) + api, ctx);
// SPEC-156: the day is 20 minutes now; these tests of the staff's habits keep the old 24-minute layout as their fixture
const OLD_DAY = { sky_day_len: 24, sky_part_1: 2, sky_part_2: 6, sky_part_3: 4, sky_part_4: 6, sky_part_5: 3, sky_part_6: 3 };
W.setDayNightSettings(OLD_DAY);
const plain = v => JSON.parse(JSON.stringify(v));
const MIN = 60e3, DAY = 24 * MIN;
const kinds = {};
for (const s of [1234, 4242, 77]) {
  W.initWorld(s);
  for (const c of W.castlesIn(W.CENTER - 3000, W.CENTER - 3000, W.CENTER + 3000, W.CENTER + 3000)) if (!kinds[c.kind]) kinds[c.kind] = { seed: s, c };
}
const castleOf = kind => { const k = kinds[kind]; W.initWorld(k.seed); return W.castlesIn(k.c.sx, k.c.sz, k.c.sx, k.c.sz).find(c => c.kind === kind); };
const count = (list, f) => list.filter(f).length;

test('a castle has 12 staff and a great castle 30, in the six real departments; a tower house has a gatekeeper and a keeper', () => {
  assert.ok(kinds.great && kinds.castle && kinds.tower, 'the test seeds have every size');
  const want = { castle: [3, 2, 2, 1, 2, 2], great: [8, 6, 5, 3, 5, 3] };
  for (const kind of ['castle', 'great']) {
    const st = W.castleStaff(castleOf(kind));
    assert.equal(st.length, kind === 'great' ? 30 : 12);
    W.STAFF_DEPT_IDS.forEach((d, i) => assert.equal(count(st, s => s.dept === d), want[kind][i], kind + ' ' + d));
    assert.equal(new Set(st.map(s => s.name)).size, st.length, 'no two people of one castle share a name');
    assert.deepEqual(plain(W.castleStaff(castleOf(kind))), plain(st), 'the same people every time (seed and castle only)');
  }
  assert.deepEqual(plain(W.castleStaff(castleOf('tower')).map(s => s.job)), ['gatekeeper', 'keeper']);
  assert.equal(W.STAFF_NAMES.length, 60);
  assert.equal(new Set(W.STAFF_NAMES).size, 60);
});

test('every job is a row: a department, a prop, an activity for each part of the day from the activity list, and a line', () => {
  for (const [id, J] of Object.entries(W.STAFF_JOBS)) {
    assert.ok(W.STAFF_DEPT_IDS.includes(J.dept) || J.dept === 'town', id);   // town: SPEC-108's townsfolk
    assert.equal(J.acts.length, 6, id);
    for (const a of [...J.acts, ...J.can]) assert.ok(W.STAFF_ACTS[a], id + ' ' + a);
    assert.ok(J.line && J.line.length <= 90, id);
    assert.ok(!/chaplain|priest|church|pray/i.test(JSON.stringify(J)), 'no religious roles');
  }
  // an AI-written plan (SPEC-109) is used only where it names something the job may do
  const s = { slot: 0, job: 'baker' };
  assert.equal(W.staffActOf(s, 1, { 0: ['x', 'carry_bread'] }), 'carry_bread');
  assert.equal(W.staffActOf(s, 1, { 0: ['x', 'smith'] }), 'bake', 'a baker is never sent to the smithy');
  assert.equal(W.staffActOf(s, 1, null), 'bake');
});

test('the castle day: six parts in order on the shared clock, 24 minutes, lengths 2, 6, 4, 6, 3 and 3 minutes', () => {
  const t0 = Date.UTC(2026, 11, 10) - (Date.UTC(2026, 11, 10) % DAY);
  const seen = [];
  for (let m = 0; m < 24; m += 0.5) { const D = W.staffDayAt(t0 + m * MIN); if (seen[seen.length - 1] !== D.part) seen.push(D.part); }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual([0, 2, 8, 12, 18, 21].map(m => W.staffDayAt(t0 + m * MIN + 1000).part), [0, 1, 2, 3, 4, 5]);
  assert.equal(Math.round(W.staffDayAt(t0 + 9 * MIN).len), 240, 'the Midday meal lasts 4 minutes');
  W.setDayNightSettings({ ...OLD_DAY, sky_day_len: 48 });
  assert.equal(W.staffDayAt(t0 + 9 * MIN).part, 1, 'a longer day from the owner: still morning work at 9 minutes');
  W.setDayNightSettings({});
  assert.equal(W.STAFF.dayLen, 20, 'SPEC-156: one 20-minute day for the sky and the castles');
  assert.deepEqual(plain(W.STAFF.parts), [1, 3.5, 2, 3.5, 1.5, 8.5]);
  W.setDayNightSettings(OLD_DAY);
});

test('at the Midday meal everyone but the watch sits in the great hall; at night most are in bed and the watch walks the wall', () => {
  for (const kind of ['castle', 'great']) {
    const c = castleOf(kind), st = W.castleStaff(c), meal = 10.5 * MIN, night = 23 * MIN;
    for (const s of st) {
      const at = W.staffAt(c, s, meal, null), J = W.STAFF_JOBS[s.job];
      if (J.watch) { assert.notEqual(W.staffZone(c, at), 'keep', s.job + ' stays on watch'); continue; }
      assert.equal(W.staffZone(c, at), 'keep', kind + ' ' + s.job + ' is in the great hall at the Midday meal');
      assert.ok(['sit', 'work', 'walk'].includes(at.pose) || at.act === 'usher', s.job + ' ' + at.pose);
    }
    const asleep = st.filter(s => W.staffAt(c, s, night, null).hide).length, watch = st.filter(s => W.STAFF_JOBS[s.job].watch);
    assert.ok(asleep >= st.length - watch.length - 1, kind + ': most are in bed at night (' + asleep + ')');
    for (const s of watch) assert.equal(W.staffAt(c, s, night, null).hide, false, s.job + ' keeps watch at night');
  }
});

test('two devices see the same person doing the same thing at the same place; nobody jumps: they walk, or hurry across a great castle', () => {
  const c = castleOf('great'), st = W.castleStaff(c);
  for (const s of st) for (let t = 0; t < DAY; t += 37000) assert.deepEqual(plain(W.staffAt(c, s, t, null)), plain(W.staffAt(c, s, t, null)));
  for (const s of st.slice(0, 12)) {
    let prev = null;
    for (let t = 0; t < DAY; t += 1000) {
      const at = W.staffAt(c, s, t, null);
      if (prev && !prev.hide && !at.hide) {
        const d = Math.hypot(at.a - prev.a, at.b - prev.b) + Math.abs(at.l - prev.l) * 1.5;
        assert.ok(d <= W.STAFF_HURRY * 1.1 + 0.01 || at.part !== prev.part, s.job + ' moved ' + d.toFixed(1) + ' blocks in one second at ' + t);
      }
      prev = at;
    }
  }
});

test('places to stand are open floor with room above, clear of the gate path, the stalls, the well and the board', () => {
  for (const kind of ['castle', 'great', 'tower']) {
    const c = castleOf(kind), P = W.staffPlaces(c), spots = W.courtyardSpots(c), mid = c.A / 2;
    for (const [k, list] of Object.entries(P)) for (const p of list) {
      if (p.out || k === 'bed') continue;
      assert.ok(W.staffCellOpen(c, Math.floor(p.a), Math.floor(p.b), p.l), kind + ' ' + k + ' at ' + p.a + ',' + p.b + ',' + p.l + ' is open');
      if (W.staffZone(c, p) !== 'yard' || kind === 'tower' || ['well', 'hay', 'gate', 'stall'].includes(k)) continue;
      assert.ok(!(p.b < c.keep.b0 && Math.abs(p.a - mid) <= 4), kind + ' ' + k + ' stands in the way from the gate to the keep');
      for (const s of spots) assert.ok(Math.abs(s.a + 0.5 - p.a) > 2.4 || Math.abs(s.b + 0.5 - p.b) > 2.4, kind + ' ' + k + ' stands in front of a stall or the well');
    }
    for (const k of ['gate', 'rest', 'seat', 'bed']) assert.ok(P[k] && P[k].length, kind + ' has a ' + k);
  }
  const P = W.staffPlaces(castleOf('great'));
  assert.ok(P.seat.length >= 30, 'thirty seats in a great castle\'s hall');
  assert.ok((P.wall || []).length >= 2, 'a wall walk to watch from');
});

test('chores: one a day per castle for each hero, from the seed and the day; carry, tap and find; lanterns only at the evening feast', () => {
  const c = castleOf('great'), st = W.castleStaff(c);
  const seen = new Set();
  for (let d = 1; d <= 40; d++) {
    const day = '2026-12-' + String((d % 28) + 1).padStart(2, '0'), ch = W.staffChoresToday(c, day);
    assert.equal(ch.length, 1);
    assert.deepEqual(plain(W.staffChoresToday(c, day)), plain(ch), 'the same chore on every device');
    const C = W.STAFF_CHORES.find(x => x.id === ch[0].id);
    assert.ok(C.asker.includes(st[ch[0].asker].job), 'asked by the right job');
    const marks = W.staffChoreMarks(c, ch[0], day);
    assert.equal(marks.length, C.tap || C.far ? C.n : C.n * 2, C.id);
    seen.add(C.id);
  }
  assert.ok(seen.size >= 4, 'different chores on different days');
  assert.equal(W.STAFF_CHORES.find(x => x.id === 'lanterns').part, 'feast');
  assert.deepEqual(plain(W.STAFF_CHORES.map(x => x.id).sort()), ['bread', 'flour', 'hawk', 'hay', 'lanterns', 'logs', 'shoes', 'water']);
  W.setStaffSettings({ staff_chores: 0 });
  assert.equal(W.staffChoresToday(c, '2026-12-10').length, 0, 'the owner can turn chores off');
  W.setStaffSettings({});
});

test('memory: thanks for yesterday, best helper after three, at most 200 people remembered (the oldest dropped)', () => {
  const s = { slot: 1, job: 'groom' };
  assert.equal(W.staffLine(s, { n: 1, what: 'hay', day: 99 }, 100, null), 'Thanks for the hay yesterday!');
  assert.equal(W.staffLine(s, { n: 4, what: 'hay', day: 90 }, 100, null), 'My best helper is back!');
  assert.equal(W.staffLine(s, null, 100, null), W.STAFF_JOBS.groom.line);
  const mem = {};
  for (let i = 0; i < 230; i++) W.staffMemAdd(mem, i + ',0|' + (i % 30), 'hay', i);
  assert.equal(Object.keys(mem).length, 200);
  assert.ok(!mem['0,0|0'] && mem['229,0|19'], 'the oldest help is dropped first');
});

test('the owner\'s Castle staff card: every number in the game and the admin page, read by setStaffSettings; only the chore gems mark the economy chart', () => {
  const keys = [...game.matchAll(/\['(staff_[a-z0-9_]+)', 'staff'/g)].map(m => m[1]);
  const akeys = [...admin.matchAll(/\['(staff_[a-z0-9_]+)', 'staff'/g)].map(m => m[1]);
  assert.equal(keys.length, 23, 'SPEC-156: staff_day_len and staff_part_1 to 6 became the Sky and time card'); assert.deepEqual(akeys, keys);
  for (const k of keys) assert.match(rules, new RegExp(k.replace(/_(castle|great)_[a-z]+$/, '_\' \\+ size') + '|' + k.replace(/_\d$/, '_\' \\+ i')), k + ' is read by setStaffSettings');
  assert.match(admin, /\['staff', 'Castle staff', \['castle_chore'\]\]/);
  assert.match(admin, /const CHART_MARK_KEYS = new Set\(\['staff_chore_gems'(, '[a-z_]+')*\]\)/);   // SPEC-132 adds travel_gems
  W.setStaffSettings({ staff_castle_guard: 5, staff_chore_gems: 9 });
  assert.equal(W.STAFF.count.castle.guard, 5); assert.equal(W.STAFF.choreGems, 9);
  W.setStaffSettings({});
});

test('wired into the game: saved, drawn with the courtyard life, tapped, the arrow, Errands, the gems once a day, the record, no words in bubbles', () => {
  assert.match(game, /pwk: petWalkSave\(\), cs: staffSave\(\),/);
  assert.match(game, /staffLoad\(saved\.cs\);/);
  assert.match(game, /if \(STAFF\.on\) \{ makeStaff\(c, L\); cdMake\(c, L\); \}/);
  assert.match(game, /staffDrop\(L\); dropGroup\(L\.group\);/, 'the 3D bodies are taken off before the castle is thrown away');
  assert.match(game, /updateStaff\(dt\);/);
  assert.match(game, /if \(m\.staff\) \{ openStaff\(m\); return; \}/);
  assert.match(game, /const sa = staffArrow\(\); if \(sa\) return \[sa\];/);
  assert.match(game, /\.\.\.staffErrands\(\)\]/);
  assert.match(game, /setStaffSettings\(v\);/);
  assert.match(world, /grantOnce\('chore:' \+ \(badgeState\.hero \|\| 'hero'\) \+ ':' \+ A\.cid \+ ':' \+ A\.day \+ ':' \+ A\.i, STAFF\.choreGems, 'castle_chore'\)/);
  assert.match(game, /castle_chore: 'Castle chore'/, 'My gems says Castle chore');
  assert.match(world, /logEvent\('castle_chore', A\.id \+ ' ' \+ c\.kind\)/);
  assert.match(game, /staffCheer\(c\);/); assert.match(game, /staffCheerAt\(H0\.spot\.x, H0\.spot\.z\);/);
  const pics = world.match(/const STAFF_PICS = \{([^}]*)\}/)[1];
  for (const m of pics.matchAll(/'([^']*)'/g)) assert.ok(!/[a-z]/i.test(m[1].replace(/\\u\{[0-9A-F]+\}/g, '')), 'a bubble is a picture, never words');
  assert.ok(!/sendSync|channel\.send|logEvent\('castle_staff_[a-z]+', [^)]*name/.test(world), 'nothing about the staff is sent between devices, and no name is recorded');
  assert.ok(!/paused = true/.test(world), 'the staff card does not stop the game: walking away closes it');
});
