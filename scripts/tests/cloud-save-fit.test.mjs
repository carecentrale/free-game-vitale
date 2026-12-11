// 0.6.181 (Nick's reports of 6 Dec 2026): the cloud save was refused by the database's size check, and Save now, Load and
// the other questions used the browser's own pop-up ("dreneric.com says"). Run: node --test scripts/tests/cloud-save-fit.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const game = read('build/prototype-3d-v7.html'), admin = portalPage('www');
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
  assert.match(game, /askBox\(txt\('Replace the game on this device with the cloud save\?'\), txt\('Replace'\)\)/);
  assert.equal(portalPage('build'), admin, 'build/admin.html is the same page');
});

// ---- Size watch (0.6.182, Nick, 6 Dec 2026: "put in some tracking pieces so it doesn't happen in production without our knowledge") ----
import vm from 'node:vm';
import { portalPage } from './portal-page.mjs';
const wStart = game.indexOf('// ---- World: 400,000'), wEnd = game.indexOf('// ---- Saving: the character', wStart);
const W = vm.runInContext(game.slice(wStart, wEnd) + '\n;({ CENTER, H, T, initWorld, get, setBlock, groundY, encodeWorld })', vm.createContext({
  Math, Uint8Array, Map, Set, JSON, Number, String,
  atob: s => Buffer.from(s, 'base64').toString('binary'), bytesToB64: u8 => Buffer.from(u8).toString('base64'),
}));

// Measured 6 Dec 2026: about 1,000 letters per built chunk after packing, so the limit is reached near 200 built chunks and the
// size record starts near 150. 80 built chunks (a 160 by 128 block area with building in every chunk) must stay under half.
test('a big real world (built and dug in 80 chunks) packs to under half the cloud limit', async () => {
  W.initWorld(777);
  let n = 0;
  for (let cx = 0; cx < 10; cx++) for (let cz = 0; cz < 8; cz++) {
    // in every chunk: a 4 by 4 pit dug 6 deep, a small house of planks, and a row of mixed blocks, like a child's building
    const x0 = W.CENTER + cx * 16 + 3, z0 = W.CENTER + cz * 16 + 3, g = W.groundY(x0, z0);
    for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) for (let y = 0; y < 6; y++) { W.setBlock(x0 + x, g - y, z0 + z, W.T.AIR); n++; }
    const kinds = Object.values(W.T).filter(v => v !== W.T.AIR && Number.isInteger(v)).slice(0, 8);
    for (let x = 6; x < 12; x++) for (let y = 1; y < 5; y++) { W.setBlock(x0 + x, g + y, z0, kinds[(x + y + cx) % kinds.length]); W.setBlock(x0 + x, g + y, z0 + 6, kinds[(x * y + cz) % kinds.length]); n += 2; }
  }
  const text = JSON.stringify({ v: 9, worldId: 'BIG100', world: W.encodeWorld() });
  assert.equal(JSON.parse(text).world.edits.length, 80);
  const packed = await P.cloudPack(text);
  assert.ok(text.length > P.CLOUD_MAX * 10, 'without packing: ' + text.length);
  assert.ok(packed.length < P.CLOUD_MAX * 0.5, `packed ${packed.length} letters (${Math.round(packed.length / P.CLOUD_MAX * 100)}% of the limit) for 80 chunks: the cloud save needs more room before players reach it`);
  assert.equal(await P.cloudUnpack(packed), text);
});

test('a save over 75% of the limit, or one refused or too big, sends one cloud_save_size record of numbers and game words', () => {
  const sent = [];
  const note = new Function('logEvent', b64 + '\n' + packBlock + '\nreturn cloudSizeNote;')((k, d) => sent.push([k, d]));
  assert.equal(note('main', 100000, 'ok'), null, 'half full: nothing sent');
  assert.equal(note('main', 150000, 'ok'), null, '75% exactly: nothing sent');
  assert.equal(note('main', 162345, 'ok'), 'main 81% 162345 near');
  assert.equal(note('slot', 210000, 'too-big'), 'slot 105% 210000 too-big');
  assert.equal(note('main', 1200, 'failed'), 'main 1% 1200 failed', 'any refusal is recorded, whatever the size');
  assert.deepEqual(sent.map(x => x[0]), ['cloud_save_size', 'cloud_save_size', 'cloud_save_size']);
  for (const [, d] of sent) assert.match(d, /^(main|slot) \d+% \d+ (near|too-big|failed)$/, 'numbers and game words only');
  // every place that writes a cloud save notes its size
  assert.match(game, /cloudSizeNote\('main', packed\.length, error \? 'failed' : 'ok'\)/);
  assert.match(game, /cloudSizeNote\('main', packed\.length, 'too-big'\)/);
  assert.match(game, /cloudSizeNote\('slot', packed\.length, data === 'ok' \? 'ok' : 'failed'\)/);
  assert.match(game, /cloudSizeNote\('slot', packed\.length, 'too-big'\)/);
  assert.match(read('docs/EVENTS.md'), /\| `cloud_save_size` \|[^\n]*\| "Gameplay records" \|/);
});

test('the owner\'s Cloud save size card: owner only, a warning for refused saves, one row per world', () => {
  assert.match(admin, /<div class="card hide" id="cloudSizeCard">/);
  assert.match(admin, /\$\('cloudSizeCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\);/);
  assert.match(admin, /cloud: \(\) => loadCloudSizes\(\)/);   // SPEC-154: loaded when Health and metrics first opens
  const esc = admin.slice(admin.indexOf('const esc = '), admin.indexOf('\n', admin.indexOf('const esc = ')));
  const blk = cut(admin, '// ---- Cloud save size (0.6.182', '// ---- end of cloud save size ----');
  const C = new Function(esc + '\n' + blk + '\nreturn { cloudSizeRows, cloudSizeHtml };')();
  assert.equal(C.cloudSizeHtml(C.cloudSizeRows([])), 'No cloud save came near the limit.');
  const rows = C.cloudSizeRows([
    { created_at: '2026-12-06T10:00:00Z', world_id: 'W1', detail: 'main 81% 162345 near' },
    { created_at: '2026-12-06T11:00:00Z', world_id: 'W1', detail: 'main 92% 184000 near' },
    { created_at: '2026-12-06T12:00:00Z', world_id: 'W2', detail: 'slot 105% 210000 too-big' },
    { created_at: '2026-12-06T12:00:00Z', world_id: 'W3', detail: 'something else' },
  ]);
  assert.deepEqual(rows.map(r => [r.world, r.pct, r.n, r.bad, r.outcome]), [['W2', 105, 1, 1, 'too-big'], ['W1', 92, 2, 0, 'near']]);
  assert.match(C.cloudSizeHtml(rows), /1 world\(s\) had a cloud save refused or too big/);
});
