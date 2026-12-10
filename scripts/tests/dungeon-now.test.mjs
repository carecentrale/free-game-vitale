// The dungeon being played now (0.6.276, Nick's report of 10 Dec 2026: "Not showing me the active dungeon I am in").
// Below in a dungeon, the Quests tab opens with that dungeon: name, kind of run, floor (and how far through the run),
// minutes, the room's goal and Walk out; its row further down says "You are here" instead of Go. Run:
//   node --test scripts/tests/dungeon-now.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const START = "// ---- The dungeon being played now (0.6.276", END = '// ---- end of the dungeon being played now ----';
const block = game.slice(game.indexOf(START), game.indexOf(END));
const text = (game.match(/nowHead: '([^']+)'/) || [])[1];

function make(DG, room) {
  const DUN_TEXT = { nowHead: 'You are here now', nowHere: 'You are here', nowRun: 'Floor {n}, {i} of {of} in this run', nowDaily: "Today's quest",
    fdTitle: 'First dive', team: 'Team dungeon', special: 'Special quest', dive: 'Dive deeper', loadFloor: 'Floor {n}', clockS: '{m} min',
    goal: 'Goal: {goal}', roomWaits: 'This room waits for a friend.', leave: 'Walk out' };
  const fillText = (t, o) => t.replace(/\{(\w+)\}/g, (_, k) => o[k]);
  const esc = s => String(s).replace(/</g, '&lt;');
  return new Function('DG', 'DUN_TEXT', 'fillText', 'esc', 'dunById', 'dunTitle', 'dunDoneKey', 'dunP', 'dunRoomNow', 'pzKind', 'DUN_BAND_NAMES', 'dunBandOf',
    block + '; return { dunNowHtml, dunHereKey };')(DG, DUN_TEXT, fillText, esc, id => ({ id, name: 'the Runeround' }), d => d.name.replace(/^the /, 'The '),
    q => q.id + ':' + q.label, room ? { rooms: [room] } : null, room ? 0 : -1, () => ({ goal: 'Step on the colours in order', play: 'solo' }), ['Toe-deep'], () => 0);
}

test('the block and its words are in the game', () => {
  assert.ok(game.includes(START) && game.includes(END));
  assert.equal(text, 'You are here now');
  assert.match(game, /return dunNowHtml\(\) \+ fdHtml \+/, 'the dungeon now is the first thing on the Quests tab');
  assert.match(game, /if \(!dunParentOn\(\)\) return dunNowHtml\(\) \+/, 'also when dungeons rest');
  assert.match(game, /b\.dataset\.qleave\) \{ toggleLog\(false\); if \(DG\) dunLeaveAsk\(\)/, 'Walk out asks first, as the dungeon menu does');
});

test('up in the world nothing is shown', () => {
  assert.equal(make(null).dunNowHtml(), '');
  assert.equal(make(null).dunHereKey(), '');
});

test("a daily quest below shows its name, the floor, how far through the run, the room's goal and Walk out", () => {
  const DG = { id: 'runeround', q: { id: 'runeround', label: 'd2' }, label: 'd2', from: 1, last: 10, floor: 3, secs: 250, team: 0, fd: false };
  const m = make(DG, { p: {}, solved: false, kind: 'tiles' });
  const html = m.dunNowHtml();
  assert.match(html, /You are here now/);
  assert.match(html, /<b>The Runeround<\/b>/);
  assert.match(html, /Today's quest/);
  assert.match(html, /Floor 3, 3 of 10 in this run/);
  assert.match(html, /4 min/);
  assert.match(html, /Goal: Step on the colours in order/);
  assert.match(html, /data-qleave="1">Walk out/);
  assert.match(html, /class="qrow qfollow qnow"/, 'drawn in the chosen blue');
  assert.equal(m.dunHereKey(), 'runeround:d2', 'its row further down says You are here');
});

test('a free dive shows the floor only; a solved room shows no goal; the special and team runs are named', () => {
  const dive = make({ id: 'x', q: null, label: null, from: 11, last: 60, floor: 14, secs: 0, team: 0, fd: false }, { p: {}, solved: true, kind: 'tiles' }).dunNowHtml();
  assert.match(dive, /Dive deeper<\/span> · Floor 14 ·/);
  assert.doesNotMatch(dive, /in this run|Goal:/);
  assert.match(make({ id: 'x', q: { id: 'x', label: 'sp' }, label: 'sp', from: 1, last: 12, floor: 1, secs: 0, team: 0 }).dunNowHtml(), /Special quest<\/span> · Floor 1, 1 of 12/);
  assert.match(make({ id: 'x', q: null, label: null, from: 1, last: 5, floor: 2, secs: 0, team: 2 }).dunNowHtml(), /Team dungeon<\/span> · Floor 2, 2 of 5/);
});
