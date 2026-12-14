// Run and stamina (0.6.298, SPEC-143). The rules block ("Run and stamina: the rules") is cut out of the game file and run on
// its own: speeds, the ring's emptying and refilling, the colours, the places where nobody runs, the double tap of W and the
// owner's card. The browser test "SPEC-143" plays Shift, W twice and the thumb stick pushed all the way in the game.
// Run from the repository root:  node --test scripts/tests/run-stamina.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), events = read('docs/EVENTS.md');
const rules = game.slice(game.indexOf('// ---- Run and stamina: the rules ('), game.indexOf('// ---- end of run and stamina rules ----'));
const world = game.slice(game.indexOf('// ---- Run and stamina in the world ('), game.indexOf('// ---- end of run and stamina in the world ----'));
const R = new Function(rules + '\nreturn { RUN, setRunSettings, runMeter, runStep, runTop, runBlocked, runDblTap, runLook };')();
const DEF = { ...R.RUN };
const ROWS = [['run_on', 1], ['run_speed', 1.4], ['run_max_speed', 10.5], ['run_stamina_s', 8], ['run_refill_delay_s', 1], ['run_refill_s', 4], ['run_low_s', 2], ['run_restart_pct', 25], ['run_dbl_tap_ms', 300], ['run_in_dungeons', 0], ['run_tip', 1]];
const SPEED = 5, PU_RUN = 1.5;
// Runs the meter for `secs` at 60 frames a second; returns how long it was running
function play(m, secs, want, can = true, quick = false) { let on = 0, evs = []; for (let i = 0; i < Math.round(secs * 60); i++) { const ev = R.runStep(m, 1 / 60, want, can, quick); if (ev) evs.push(ev); if (m.on) on += 1 / 60; } return { on, evs }; }

test('the rules block is marked once, draws nothing, sends nothing, reads no clock and uses no chance', () => {
  assert.ok(rules.length > 1500 && world.length > 1500);
  for (const mark of ['// ---- Run and stamina: the rules (', '// ---- end of run and stamina rules ----', '// ---- Run and stamina in the world (', '// ---- end of run and stamina in the world ----'])
    assert.equal(game.split(mark).length, 2, mark);
  assert.doesNotMatch(rules, /THREE\.|document\.|logEvent|Math\.random|Date\.now|performance\.now|sb\./);
});

test('SPEC-143: running is 7 blocks a second with the defaults, 10.5 with Quick feet, never above run_max_speed', () => {
  assert.equal(R.runTop(SPEED), 7);
  assert.equal(R.runTop(SPEED * PU_RUN), 10.5);
  R.setRunSettings({ ...Object.fromEntries(ROWS), run_max_speed: 9 });
  assert.equal(R.runTop(SPEED * PU_RUN), 9, 'capped by the owner');
  R.setRunSettings(Object.fromEntries(ROWS));
  assert.deepEqual({ ...R.RUN }, DEF, 'the card\'s starting values are the rules\' own');
  assert.match(game, /const speed = \(runF > 1 \? runTop\(walkTop\) : walkTop\) \/ norm;/, 'a half push runs at half of 7 (the stick scales the speed as before)');
});

test('SPEC-143: a full ring empties after 8 seconds of running, refills 1 second after stopping and is full 4 seconds later', () => {
  const m = R.runMeter();
  let t = 0, ev = '';
  while (!ev && t < 20) { ev = R.runStep(m, 1 / 60, true, true, false); t += 1 / 60; }
  assert.equal(ev, 'out'); assert.ok(Math.abs(t - 8) < 0.03, 'empty after ' + t.toFixed(2) + ' s');
  assert.equal(m.v, 0); assert.equal(m.out, true); assert.equal(m.on, false);
  play(m, 0.95, false); assert.equal(m.v, 0, 'no refill in the first second');
  play(m, 1.05, false); assert.ok(m.v > 0.24 && m.v < 0.27, 'a quarter after 1 + 1 s: ' + m.v);
  play(m, 2.9, false); assert.ok(m.v < 1, 'not yet full');
  play(m, 0.2, false); assert.equal(m.v, 1, 'full after 1 + 4 s');
});

test('SPEC-143: after emptying, running starts again by itself at a quarter full while the key is held', () => {
  const m = R.runMeter();
  play(m, 8.1, true);
  assert.equal(m.out, true);
  let t = 0; while (!m.on && t < 10) { R.runStep(m, 1 / 60, true, true, false); t += 1 / 60; }
  assert.ok(t > 1.9 && t < 2.1, 'running again ' + t.toFixed(2) + ' s later (1 s rest + a quarter of 4 s)');
  assert.ok(m.v > 0.24 && m.v < 0.26, String(m.v));
});

test('SPEC-143: the ring\'s look: hidden when full, green, orange in the last 2 seconds, grey when empty, blue refilling, gold with Quick feet', () => {
  const m = R.runMeter();
  assert.equal(R.runLook(m, false), '', 'full and resting: hidden');
  play(m, 1, true); assert.equal(R.runLook(m, false), 'green');
  play(m, 5.1, true); assert.equal(R.runLook(m, false), 'orange');
  play(m, 2, true); assert.equal(R.runLook(m, false), 'grey');
  play(m, 1.5, false); assert.equal(R.runLook(m, false), 'grey', 'grey until a quarter full');
  play(m, 0.6, false); assert.equal(R.runLook(m, false), 'blue');
  play(m, 4, false); assert.equal(R.runLook(m, false), '', 'full again: hidden');
  const q = R.runMeter(); q.v = 0.3;
  const r = play(q, 20, true, true, true);
  assert.ok(Math.abs(r.on - 20) < 0.02, 'Quick feet: endless running'); assert.equal(q.v, 1); assert.equal(R.runLook(q, true), 'gold');
  R.runStep(q, 1 / 60, false, true, true); assert.equal(R.runLook(q, true), '', 'hidden while not running');
  assert.equal(R.runLook(q, false), '', 'when Quick feet ends the ring is full');
  assert.match(game, /@keyframes runPulse\{0%,100%\{transform:scale\(1\)\}50%\{transform:scale\(1\.1\)\}\}/);
  assert.match(game, /#runRing\[data-look=orange\] svg\{animation:runPulse 1s ease-in-out infinite\}/, 'a gentle pulse, never faster than once a second');
});

test('SPEC-143: no running when swimming, on a raft, aboard, gliding, at a catapult, pulling up, by Tap to go, in a panel, or below with run_in_dungeons off', () => {
  for (const k of ['swim', 'raft', 'sky', 'glide', 'cat', 'ledge', 'go', 'panel']) assert.equal(R.runBlocked({ [k]: true }), k);
  assert.equal(R.runBlocked({}), '');
  assert.equal(R.runBlocked({ below: true }), 'below');
  R.setRunSettings({ ...Object.fromEntries(ROWS), run_in_dungeons: 1 }); assert.equal(R.runBlocked({ below: true }), '', 'the owner\'s switch on');
  R.setRunSettings({ ...Object.fromEntries(ROWS), run_on: 0 }); assert.equal(R.runBlocked({}), 'off');
  R.setRunSettings(Object.fromEntries(ROWS));
  const m = R.runMeter(); play(m, 3, true, false); assert.equal(m.v, 1, 'blocked: nothing used');
  assert.match(world, /const edge = stick\.id != null && Math\.hypot\(stick\.x, stick\.z\) >= RUN_EDGE;/, 'the thumb stick pushed all the way out runs (0.6.350: no RUN button)');
  assert.match(world, /runTouch = edge && !\(runWhy && runWhy !== 'below'\);/, 'easing the stick in, or a place nobody runs, stops it');
  assert.ok(!/id="bRun"/.test(game), 'no RUN button (Nick, 13 Dec 2026)');
  assert.match(world, /if \(dunP && !RUN\.dun && RUN\.on && DG && runDunSaid !== DG\) \{ runDunSaid = DG; say\(RUN_TEXT\.below/, 'the Underhum line once per dungeon run');
});

test('SPEC-143: two taps of W within 300 ms start running; 400 ms apart do not', () => {
  assert.equal(R.runDblTap(1000, 1300), true);
  assert.equal(R.runDblTap(1000, 1250), true);
  assert.equal(R.runDblTap(1000, 1400), false);
  assert.equal(R.runDblTap(0, 200), false, 'no first tap yet');
});

test('SPEC-143: only running uses the ring; walking, jumping, swimming and digging never call it', () => {
  assert.equal((game.match(/runStep\(/g) || []).length, 2, 'the rule and one call, in runTick');
  assert.match(world, /const ev = runStep\(runM, dt, want, moving && !runWhy, quick\);/);
});

test('SPEC-143: the owner\'s Running and stamina card matches the game, and its changes are economy-chart markers', () => {
  for (const [k, v] of ROWS) {
    assert.match(game, new RegExp(`\\['${k}', 'run', ${v}, `), 'game row ' + k);
    assert.match(admin, new RegExp(`\\['${k}', 'run', ${v}, `), 'admin row ' + k);
  }
  assert.match(admin, /\['run', 'Running and stamina', \[\]\]/);
  assert.doesNotMatch(admin.match(/const CHART_NO_MARK = new Set\(\[[^\]]*\]\)/)[0], /'run'/, 'a marker on the economy chart for every change');
  assert.match(game, /setRunSettings\(v\);/);
});

test('SPEC-143: tracking records are counts and game words only, and listed in docs/EVENTS.md', () => {
  assert.match(world, /logEvent\('run_first', runTouch \? 'touch' : runPad \? 'controller' : runBy\)/);
  assert.match(world, /logEvent\('run_out', ''\)/);
  for (const k of ['run_first', 'run_out']) assert.match(events, new RegExp('\\| `' + k + '` \\|'), k);
  assert.doesNotMatch(world, /sendPresence|channel\.send|broadcast/, 'nothing new is sent to friends');
});

test('SPEC-143: the new words are in the language tables (English, French and Spanish through SPEC-117)', () => {
  assert.match(game, /langTable\('run', RUN_TEXT\);/);
  assert.match(game, /jump: 'JUMP', run: 'RUN',/);
  const names = JSON.parse(read('www/lang/names.json'));
  const run = names.lines.find(l => l.key === 'page.run');
  assert.deepEqual([run.fr, run.es], ['COURIR', 'CORRER'], 'the spec\'s words for the RUN button');
  const en = JSON.parse(read('www/lang/en.json')).lines;
  assert.equal(en['run.phew'], 'Phew! Catch your breath.');
  assert.equal(en['page.run'], 'RUN');
});

test('SPEC-144 question 1: the status line in For grown-ups says whether a controller was handed to the game, never its name or id', () => {
  assert.match(game, /addEventListener\('gamepadconnected', e => \{ ctlSeen = e\.gamepad && e\.gamepad\.mapping === 'standard' \? 'standard' : 'other'; \}\);/);
  assert.match(game, /txt\('game controller seen \(\{0\}\)', \[ctlSeen\]\)/);
  assert.doesNotMatch(game, /gamepad\.id\b/, 'the controller\'s name or id is never read');
});
