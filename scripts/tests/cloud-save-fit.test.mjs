// 0.6.181 (Nick's reports of 6 Dec 2026): the cloud save was refused by the database's size check, and Save now, Load and
// the other questions used the browser's own pop-up ("dreneric.com says"). Run: node --test scripts/tests/cloud-save-fit.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = read('www/admin.html');
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const packBlock = cut(game, '// ---- Cloud copy packing (0.6.181', '// ---- end of cloud copy packing ----');
const b64 = game.slice(game.indexOf('function bytesToB64'), game.indexOf('\n', game.indexOf('function bytesToB64')));
const P = new Function(b64 + '\n' + packBlock + '\nreturn { CLOUD_MAX, cloudPack, cloudUnpack, cloudErrWords, CLOUD_WORDS };')();

// A saved game shaped like the game's own: changed chunks kept whole (16 x 16 x 96 bytes), base64
function fakeSave(chunks) {
  const edits = [];
  for (let i = 0; i < chunks; i++) {
    const d = new Uint8Array(16 * 16 * 96);
    for (let k = 0; k < d.length; k++) { const y = k % 96; d[k] = y < 30 ? 1 : y < 34 ? 2 : y === 34 ? 3 : 0; }
    for (let k = 0; k < 400; k++) d[(k * 977 + i * 131) % d.length] = (k + i) % 9;   // some digging and building
    edits.push([i, -i, Buffer.from(d).toString('base64')]);
  }
  return JSON.stringify({ v: 9, worldId: 'ABC123', quiz: { math: { first: 3 } }, world: { v: 2, seed: 42, gen: 2, edits } });
}

test('a game under the limit is sent exactly as before (older versions still load it)', async () => {
  const s = fakeSave(3);
  assert.ok(s.length < P.CLOUD_MAX);
  assert.equal(await P.cloudPack(s), s);
  assert.equal(await P.cloudUnpack(s), s);
});

test('a big game (40 changed chunks, about 1.3 million letters) is packed under the limit and comes back the same', async () => {
  const s = fakeSave(40);
  assert.ok(s.length > P.CLOUD_MAX * 5, 'the old way could never fit it: ' + s.length);
  const packed = await P.cloudPack(s);
  assert.ok(packed.length <= P.CLOUD_MAX, 'packed: ' + packed.length);
  const o = JSON.parse(packed);
  assert.equal(o.worldId, 'ABC123'); assert.deepEqual(o.quiz, { math: { first: 3 } }, 'the parts the parent emails read stay readable');
  assert.deepEqual(o.world.edits, []); assert.equal(o.world.ez.h.length, 40);
  assert.equal(await P.cloudUnpack(packed), s);
});

test('database refusals become plain words; the raw message is never shown', () => {
  assert.equal(P.cloudErrWords({ code: '23514', message: 'new row for relation "cloud_saves" violates check constraint "cloud_saves_save_check"' }), P.CLOUD_WORDS.tooBig);
  assert.equal(P.cloudErrWords({ message: 'Failed to fetch' }), P.CLOUD_WORDS.failed);
  assert.doesNotMatch(game, /'Could not save to the cloud: ' \+ error\.message/);
  assert.match(game, /setStatus\(error \? cloudErrWords\(error\)/);
});

test('every cloud write and read goes through the packing', () => {
  assert.match(game, /const packed = await cloudPack\(trimLedgerForCloud\(save\)\);   \/\/ 90 days/);
  assert.match(game, /from\('cloud_saves'\)\.upsert\(\{ user_id: cloudUser\.id, save: packed,/);
  assert.match(game, /supporter_slot_put', \{ p_slot: k, p_save: packed \}/);
  assert.match(game, /text = await cloudUnpack\(data\.save\)/);
  assert.match(game, /text = await cloudUnpack\(data\)/);
  assert.doesNotMatch(game, /p_save: trimLedgerForCloud/);
});

// Code with the comments taken out, so the rule's own explanation does not count
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
test('no browser pop-ups: alert(), confirm() and prompt() are not used in the game or the parent portal', () => {
  for (const [name, s] of [['game', game], ['portal', admin]]) {
    const found = code(s).match(/(^|[^\w.$])(window\.)?(alert|confirm|prompt)\s*\(/g);
    assert.equal(found, null, name + ' still uses ' + (found || []).join(', '));
  }
  assert.match(game, /function askBox\(text, yes = 'Yes', no = 'Cancel'\)/);
  assert.match(admin, /function askBox\(text, yes = 'Yes', no = 'Cancel'\)/);
  // the game's box is a warm panel with an X and a tap outside to close (LESSONS: every menu closes the same way)
  assert.match(game, /#askBox \.abox\{[^}]*background:var\(--wp\)[^}]*border:5px solid var\(--wb\)/);
  assert.match(game, /class="askX"/); assert.match(game, /if \(e\.target === bg\) return end\(false\)/);
  assert.match(game, /askBox\('Replace the game on this device with the cloud save\?', 'Replace'\)/);
  assert.equal(read('build/admin.html'), admin, 'build/admin.html is the same page');
});
