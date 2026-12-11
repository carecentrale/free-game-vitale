// Rooms behind a shut gate (Nick's report of 11 Dec 2026, 0.6.275 on a phone): over the toll room's gate, the next room's
// sign ("Copy the pattern") showed through the bars, cut into pieces ("C py he atte n"). A room's pieces now show only once
// every puzzle room before it is solved. Run:
//   node --test scripts/tests/dungeon-shut-rooms.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const START = '// ---- Rooms behind a shut gate (', END = '// ---- end of rooms behind a shut gate ----';
const block = game.slice(game.indexOf(START), game.indexOf(END));
const fnBody = name => { const i = game.indexOf('function ' + name + '('); return game.slice(i, game.indexOf('\n}\n', i)); };

function make(rooms, drawn) {
  return new Function('dunP', 'pzKind', 'dunViewDraw', block + '; return { dunRoomShut, dunShowRooms };')(
    { rooms }, k => ({ view: k !== 'old' }), rm => drawn.push(rm.name));
}

test('the block is in the game', () => {
  assert.ok(game.indexOf(START) > 0 && game.indexOf(END) > game.indexOf(START));
});

test('a room is shut while a puzzle room before it is unsolved; rooms with no puzzle never shut one', () => {
  const rooms = [{ name: 'hall', p: null, solved: true }, { name: 'toll', p: {}, solved: false, pv: {}, kind: 'change' },
    { name: 'fight', p: null, solved: true }, { name: 'pattern', p: {}, solved: false, pv: {}, kind: 'pattern' }];
  const { dunRoomShut } = make(rooms, []);
  assert.equal(dunRoomShut(rooms[1]), false, 'the room the hero is in shows');
  assert.equal(dunRoomShut(rooms[3]), true, 'the next room waits behind the gate');
  rooms[1].solved = true;
  assert.equal(dunRoomShut(rooms[3]), false, 'it shows once the gate opens');
});

test('dunShowRooms redraws every drawn room of a kind with a view', () => {
  const drawn = [], rooms = [{ name: 'a', p: {}, pv: {}, kind: 'change' }, { name: 'b', p: {}, kind: 'pattern' },
    { name: 'c', p: {}, pv: {}, kind: 'old' }, { name: 'd', p: {}, pv: {}, kind: 'pattern' }];
  make(rooms, drawn).dunShowRooms();
  assert.deepEqual(drawn, ['a', 'd']);
});

test('a shut room hides its pieces and takes no taps or hint arrow; an opened door shows them again', () => {
  const draw = fnBody('dunViewDraw');
  assert.match(draw, /shut = dunRoomShut\(rm\)/);
  assert.match(draw, /e\.o\.visible = !shut/);
  assert.match(draw, /pc\.a && !K\.stepAt && !shut/);
  assert.match(draw, /!rm\.solved && !shut/);
  assert.match(fnBody('dunSolved'), /dunShowRooms\(\)/);
  assert.match(fnBody('dunReopen'), /dunShowRooms\(\)/);
});
