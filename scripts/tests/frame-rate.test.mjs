// The frame rate record (0.6.139, Nick, 1 Dec 2026): what it holds and when it is sent. The browser test is in
// browser.test.mjs. Run:  node --test scripts/tests/frame-rate.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const i = game.indexOf('// ---- Frame rate record (0.6.139) ----'), j = game.indexOf('// ---- end of frame rate record ----');

test('the frame rate record is one gameplay record, sent after a minute of play and then every 5 minutes, only while playing and shown', () => {
  assert.ok(i > 0 && j > i, 'the block and its marks');
  const B = game.slice(i, j);
  assert.match(B, /const FRAME_FIRST = 30, FRAME_EVERY = 150;/);
  assert.match(B, /if \(paused \|\| document\.hidden \|\| !\(fps > 0\)\) return;/);
  assert.match(B, /logEvent\('frame_rate', frameDetail\(frameSamples\)\)/);
  assert.match(game, /frameSample\(perfStats\.fps\);/, 'fed by the game\'s own 2-second frame count');
});

test('it holds numbers and game words only: nothing that tells one device from another', () => {
  const B = game.slice(i, j);
  assert.doesNotMatch(B, /userAgent|navigator\.(platform|language|hardware|deviceMemory)|innerWidth|innerHeight|screen\.width|devicePixelRatio|getParameter|WEBGL_debug/);
  assert.match(B, /isPhone\(\) \? 'phone' : isTouch \? 'tablet' : 'computer'/);
  const ev = read('docs/EVENTS.md');
  assert.match(ev, /\| `frame_rate` \|.*\| "Gameplay records" \|/);
});
