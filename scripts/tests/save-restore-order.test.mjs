// The saved game is read near the top of the game's script (the block "Restore the saved character"), before many of
// the parts it fills are declared further down. A top-level `var x = <start value>` below that block runs after the
// restore and sets x back, so what was saved is lost on every start (dunHero in 0.6.172; tradeGame, the game's server
// identity, postsSeen, toysGot, keeperReqs, keeperDone, lessonDone, postGoal and playDiary until 0.6.236).
// Such a var is declared without a start value, with `if (x === undefined) x = ...` (or `if (!x) ...`) after it. Run:
//   node --test scripts/tests/save-restore-order.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const L = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8').split('\n');

test('nothing the saved game fills is set back by a later var with a start value', () => {
  const start = L.findIndex(l => l.startsWith('// ---- Restore the saved character'));
  assert.ok(start > 0, 'the restore block is there');
  const calls = new Set([...L.slice(start, start + 170).join('\n').matchAll(/\b([A-Za-z_]\w*)\(/g)].map(m => m[1]));
  const late = new Map();   // var name -> line, for top-level vars with a start value below the restore block
  L.forEach((l, i) => {
    if (i <= start) return;
    const m = /^var (.*);/.exec(l);
    if (!m) return;
    for (const part of m[1].split(/,\s*(?![^()[\]{}]*[)\]}])/)) {
      const [name, init] = part.split('=');
      if (/^\w+$/.test(name.trim()) && init !== undefined) late.set(name.trim(), i + 1);
    }
  });
  const bad = [];
  L.forEach((l, i) => {
    const m = /^(?:async )?function (\w+)\(/.exec(l);
    if (!m || !calls.has(m[1])) return;
    let j = i + 1; while (j < L.length && !L[j].startsWith('}')) j++;
    const body = L.slice(i, j + 1).join('\n');
    for (const [v, at] of late) if (new RegExp('(?<![\\w.])' + v + '\\s*=(?!=)').test(body)) bad.push(`${m[1]} sets ${v}, then line ${at} sets it back`);
  });
  assert.deepEqual(bad, []);
});

test('one registration at a time: calls made together share it, and a saved identity always wins', () => {
  const s = L.join('\n');
  assert.match(s, /if \(!tradeJoinP\) tradeJoinP = tradeRegister\(\)\.finally/);
  assert.match(s, /if \(tradeGame && tradeGame\.id\) return tradeGame;   \/\/ a saved game's own identity always wins/);
});
