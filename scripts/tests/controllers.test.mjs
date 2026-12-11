// Game controllers (0.6.300, SPEC-144). Checks the block "Game controllers" in the game file: the button map, the owner's
// card, the record (never the controller's name or id), no vibration, the Controls screen's key list and its words. The
// browser test "SPEC-144" plays a made-up standard controller in the game (gameTest.ctl).
// Run from the repository root:  node --test scripts/tests/controllers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('build'), events = read('docs/EVENTS.md');
const A = '// ---- Game controllers (', Z = '// ---- end of game controllers ----';
const block = game.slice(game.indexOf(A), game.indexOf(Z));
const en = JSON.parse(read('www/lang/en.json')).lines;

test('the block is marked once and keeps to its rules: no vibration, no name or id sent or kept', () => {
  for (const m of [A, Z]) assert.equal(game.split(m).length, 2, m);
  assert.ok(block.length > 5000);
  assert.doesNotMatch(block.replace(/\/\/[^\n]*/g, ''), /vibrat|hapticActuator|playEffect/i, 'no vibration in this version');
  assert.doesNotMatch(block, /localStorage|sb\.|fetch\(|channel\.send/, 'nothing kept or sent');
  // the id is read only to pick ✕ or A; the record says standard or other
  const logs = block.match(/log(Event|Once)\([^)]*\)/g) || [];
  assert.deepEqual(logs, ["logOnce('controller_used', g.mapping === 'standard' ? 'standard' : 'other', 86400000)"]);
  assert.doesNotMatch(game, /logEvent\([^)]*gamepad\.id|logEvent\([^)]*\.id\b[^)]*ctl/);
  assert.match(events, /^\| `controller_used` \|.*`standard` or `other`.*Never the controller's name or id/m);
});

test('SPEC-144: every standard button in the map does what the spec says', () => {
  const poll = block.slice(block.indexOf('function ctlPoll('), block.indexOf('function ctlAimShow('));
  const want = {
    1: 'backAction()', 3: 'toggleBag()', 8: 'toggleMap()', 9: 'toggleSettings()', 14: 'toggleLog()', 15: 'togglePowers()',
    12: "setView(viewMode === 'eyes' ? 'back' : 'eyes')", 11: 'fireAt(c.x, c.y)', 2: 'ctlTap()', 6: 'ctlBuild()', 7: 'ctlDigStart()'
  };
  for (const [i, call] of Object.entries(want)) assert.ok(poll.includes(`hit(${i})`) && poll.includes(call), 'button ' + i + ': ' + call);
  assert.match(poll, /pad\.J = !busy && now\[0\]/, '✕ / A jumps (held, as Space: twice is the double jump)');
  assert.match(poll, /hit\(10\)[^\n]*runPad = true[^\n]*runPress\('controller'\)/, 'L3 runs with the RUN button\'s rules');
  assert.match(poll, /hit\(4\) \|\| hit\(5\)[^\n]*selectSlot/, 'L1 and R1 move along the quick bar');
  assert.match(poll, /hit\(13\)[^\n]*setLogTab\('quests'\)/, 'D-pad down opens Quests');
  assert.match(poll, /camYaw -= rx \* r/, 'the right stick turns');
  assert.match(poll, /LOOK_STEPS\[lookSpeed\.touch\][^\n]*CTL\.look/, 'turning uses the Turning setting times the owner\'s number');
  // the walk adds the left stick beside the keys and the touch stick
  assert.match(game, /\+ stick\.x \+ pad\.x\)/); assert.match(game, /\+ stick\.z \+ pad\.z\)/);
  assert.match(game, /const jd = !catAt && \(k\('Space'\) \|\| touch\.J \|\| pad\.J/);
  // read by index: older Android WebViews hand back a list without array methods
  assert.match(block, /for \(let i = 0; i < list\.length; i\+\+\)/);
  assert.doesNotMatch(block, /getGamepads\(\)\.(find|filter|map|some)/);
});

test('SPEC-144: the controller is polled every frame, also below and with a card open; disconnecting rests the game', () => {
  const frame = game.slice(game.indexOf('function frame(now) {'), game.indexOf("if (dunInside()) { try { wxQuiet()", game.indexOf('function frame(now) {')));
  assert.match(frame, /ctlPoll\(dt\)/);
  assert.match(block, /function ctlRest\(\)[\s\S]*paused = true/);
  assert.match(block, /if \(ctlRestEl\) \{ if \(any\) ctlWake\(\); return; \}/, 'a button goes on');
  assert.match(block, /e\.isTrusted && ctlRestEl\) \{ ctlWake\(\)/, 'a touch goes on');
  assert.match(game, /!document\.getElementById\('ctlRest'\) && !\(!!teachPanel/, 'below, the still-game guard leaves the resting card alone');
});

test('SPEC-144 part D: the owner\'s card has the four settings in the game and on the admin page, with the same numbers', () => {
  const rows = [['ctl_on', 1, 0, 1], ['ctl_dead', 0.15, 0.02, 0.6], ['ctl_look_speed', 1, 0.2, 4], ['ctl_ready_line', 1, 0, 1]];
  for (const [k, d, lo, hi] of rows) {
    assert.match(game, new RegExp(`\\['${k}', 'ctl', ${d}, ${lo}, ${hi}`), 'game ' + k);
    assert.match(admin, new RegExp(`\\['${k}', 'ctl', ${d}, ${lo}, ${hi}, (true|false), '`), 'admin ' + k);
  }
  assert.match(admin, /\['ctl', 'Game controllers \(owner only\)', \[\]\]/);
  assert.doesNotMatch(admin, /CHART_NO_MARK[^\n]*'ctl'/, 'shown as markers on the economy chart');
  assert.match(game, /setCtlSettings\(v\);/);
  assert.match(block, /const CTL = \{ on: 1, dead: 0\.15, look: 1, ready: 1 \}/, 'the game starts with the card\'s values');
});

test('SPEC-144 part B: the Controls screen draws its keyboard from the game\'s own key list', () => {
  const list = block.slice(block.indexOf('const GAME_KEYS = ['), block.indexOf('];', block.indexOf('const GAME_KEYS = [')));
  const codes = [...list.matchAll(/'((?:Key|Digit|Arrow|Shift)\w*|Space|Escape)'/g)].map(m => m[1]);
  assert.ok(codes.length >= 20, String(codes.length));
  const input = game.slice(game.indexOf('// ---- Input ----'), game.indexOf('// ---- Input ----') + 3000) + game.slice(game.indexOf('function runKeyDown'), game.indexOf('function runKeyUp')) + game.slice(game.indexOf('function update(dt) {'), game.indexOf('function update(dt) {') + 5000);
  for (const c of codes) {
    if (/^Digit/.test(c)) { assert.match(input, /\^Digit\[1-6\]\$/); continue; }
    assert.ok(input.includes(`'${c}'`) || (c === 'KeyE' && /staffKeyE/.test(input)) || (c === 'KeyM' && /e\.code === 'KeyM'/.test(game)), 'the game listens for ' + c);
  }
  // every key the picture can show sits on the drawn keyboard
  const rows = block.slice(block.indexOf('const KB_ROWS'), block.indexOf('const keyUse'));
  for (const c of codes) assert.ok(rows.includes(`'${c}'`), c + ' is drawn');
  assert.match(block, /const ctlDefaultTab = \(\) => ctlEver \? 'pad' : isTouch \? 'touch' : 'keys'/, 'opens on the device in use');
  assert.match(block, /ctlFull', !!ctlTab && isPhone\(\)/, 'full screen on a phone');
  assert.match(game, /id="settingsCtl"/);
});

test('SPEC-144: every word goes through the language tables', () => {
  assert.match(game, /langTable\('ctl', CTL_TEXT\);/);
  for (const k of ['readyPs', 'readyXb', 'rest', 'none', 'row', 'tabKeys', 'tabTouch', 'tabPad', 'keyShift', 'keySpace', 'keyEsc'])
    assert.ok(en['ctl.' + k], 'en.json has ctl.' + k);
  assert.equal(en['ctl.readyPs'], 'Controller ready! ✕ jumps, L3 runs.');
  assert.equal(en['ctl.rest'], 'Your controller is resting. Press a button or touch the screen to go on.');
  assert.equal(en['ctl.none'], "No controller yet? Connect one in your device's Bluetooth settings, then press any button.");
});
