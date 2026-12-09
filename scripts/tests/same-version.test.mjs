// Same version to play together (0.6.141, Nick's rule of 2 Dec 2026). The browser test is in browser.test.mjs.
// Run:  node --test scripts/tests/same-version.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const i = game.indexOf('// ---- Same version to play together (0.6.141'), j = game.indexOf('// ---- end of same version ----');

test('a device on another version is not part of the world: not drawn, never listened to, never leading', () => {
  assert.ok(i > 0 && j > i, 'the block and its marks');
  assert.match(game, /if \(!sameVer\(m\.v\)\) \{ verOff\.add\(key\); continue; \}/, 'onPresence leaves it out');
  assert.match(game, /if \(!sameVer\(m\.v\)\) continue;   \/\/ a device on another version never leads/, 'chooseLeader leaves it out');
  assert.match(game, /typeof payload\.from === 'string' && !verOff\.has\(payload\.from\)\) \{ heard\.set\(payload\.from, Date\.now\(\)\); fn\(payload, payload\.from\); \}/, 'its messages are dropped');
  assert.match(game, /versionGate\(Object\.keys\(st\)\.filter\(k => k !== pid\)/, 'every other device is checked, also one that sends no version');
});

test('a device behind its friends leaves the live world, keeps the world code, and cannot put the card away', () => {
  const B = game.slice(i, j);
  assert.match(B, /function blockForUpdate\(newest\)/);
  assert.match(B, /saveGame\(\)/);
  assert.match(B, /sb\.removeChannel\(channel\)/);
  assert.doesNotMatch(B.slice(B.indexOf('function blockForUpdate'), B.indexOf("document.getElementById('newerAlone')")), /worldId = null/, 'the world code stays, so it comes back once updated');
  assert.doesNotMatch(B, /newerLater|Later</, 'no Later button');
  assert.match(B, /Play on my own/);
  assert.match(game, /if \(verGate\.blocked\) return;   \/\/ waiting for an update/, 'no reconnecting while blocked');
});

test('the records are listed', () => {
  const ev = fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8');
  for (const k of ['friend_newer', 'friend_older', 'version_alone']) assert.match(ev, new RegExp('\\| `' + k + '` \\|'), k);
});
