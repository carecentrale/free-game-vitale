// Fixes from the weekly security review (register: claude/security/security-register.md in the project files).
// SR-01 (19 Dec 2026): the server keeps any text a device sent as its game name, so every name the game shows from the
// server (Worlds list, trading post shelf, family games, Friends) goes through the same filter as shared-world names.
// SR-06: the website sends safety headers (no framing by other sites, no type guessing, short referrers, no camera or place).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');

test('SR-01: safeNames passes only game-made names and keeps empty ones', () => {
  const line = game.split('\n').find(l => l.startsWith('const safeNames = '));
  assert.ok(line, 'safeNames is defined');
  const ctx = { safeName: n => (n === 'Sir Bram 2' ? n : 'A player') };
  vm.runInNewContext(line.replace('const safeNames', 'globalThis.safeNames'), ctx);
  const rows = [{ hero: 'Sir Bram 2' }, { hero: 'visit my site' }, { hero: '' }, { other: 1 }, null];
  ctx.safeNames(rows, 'hero');
  assert.deepEqual(rows.slice(0, 4), [{ hero: 'Sir Bram 2' }, { hero: 'A player' }, { hero: '' }, { other: 1 }]);
  assert.equal(ctx.safeNames(undefined, 'hero'), undefined);
});

test('SR-01: every list of names from the server goes through safeNames', () => {
  assert.match(game, /P\.shelf = safeNames\([^;]*'seller_name'\)/, 'trading post shelf');
  assert.match(game, /P\.family = safeNames\([^;]*'name'\)/, 'family games');
  assert.match(game, /WT\.list = data; if \(data && typeof data === 'object'\) safeNames\(data\.worlds, 'hero'\)/, 'Worlds list');
  assert.match(game, /FR\.data = data;\n\s*if \(typeof data === 'object'\) for \(const k of \['friends', 'asks', 'invites', 'spots'\]\) safeNames\(data\[k\], 'name'\)/, 'Friends');
  // shared-world presence already used it
  assert.match(game, /name: safeName\(meta\.name\)/);
});

test('SR-06: the website sends safety headers on every page', () => {
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const all = v.headers.find(h => h.source === '/(.*)');
  assert.ok(all, 'a header rule for every page');
  const H = Object.fromEntries(all.headers.map(h => [h.key.toLowerCase(), h.value]));
  assert.equal(H['x-frame-options'], 'DENY');
  assert.match(H['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(H['x-content-type-options'], 'nosniff');
  assert.equal(H['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(H['permissions-policy'], /camera=\(\)/);
  assert.match(H['permissions-policy'], /geolocation=\(\)/);
});
