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

test('SR-01 B: the database name pattern (migration 0084) is the game\'s own name lists', () => {
  const grab = k => { const i = game.indexOf('const ' + k + ' = ['); const j = game.indexOf('];', i); return JSON.parse(game.slice(game.indexOf('[', i), j + 1).replace(/'/g, '"')); };
  const rx = '^((' + grab('titles').join('|') + ') (' + grab('names').join('|') + ') ([1-9][0-9]{0,2})|(' + grab('NAME_STARTS').join('|') + ')(' + grab('NAME_ENDS').join('|') + '))$';
  const files = fs.readdirSync(path.join(root, 'docs', 'migrations')).filter(f => /^\d{4}_.*\.sql$/.test(f) && !/rollback/.test(f)).sort();
  const last = files.filter(f => fs.readFileSync(path.join(root, 'docs', 'migrations', f), 'utf8').includes('function public.game_name_ok')).pop();
  assert.ok(last, 'a migration makes game_name_ok');
  assert.ok(fs.readFileSync(path.join(root, 'docs', 'migrations', last), 'utf8').includes("'" + rx + "'"), 'the newest game_name_ok uses the game\'s lists: write a new migration when they change');
});

test('SR-02: owner checks go through owner_email (migration 0086), which asks for the second step', () => {
  const sql = fs.readFileSync(path.join(root, 'docs', 'migrations', '0086_owner_second_step.sql'), 'utf8');
  assert.match(sql, /function public\.owner_email\(\)/);
  assert.match(sql, /'aal2'/);
  assert.match(sql, /parent_step2_sessions/);
  assert.match(sql, /email_confirmed_at is not null/);
  assert.match(sql, /raise exception 'an owner check still reads the sign-in token directly'/);
});

test('SR-04: open writes have limits (migration 0087)', () => {
  const sql = fs.readFileSync(path.join(root, 'docs', 'migrations', '0087_open_write_limits.sql'), 'utf8');
  for (const t of ['worlds', 'trade_games', 'reports', 'game_events', 'game_errors', 'debug_log']) assert.match(sql, new RegExp('before insert on public\\.' + t + ' for each row execute function public\\.write_limit_guard'), t);
  assert.match(sql, /fact_hold/);
});
