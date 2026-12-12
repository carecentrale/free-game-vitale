// Only the owner saves a world (CF-010, Nick's design of 9 Dec 2026; migration 0055). The 4-letter code lets a child in to
// play; saving over the world needs the owner's or maker's character id. Run:
//   node --test scripts/tests/world-owner-save.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const sql = read('docs/migrations/0055_world_owner_saves.sql');
const admin = read('www/parents.mjs');
const fnBody = name => { const a = sql.indexOf('function public.' + name + '('); assert.ok(a > 0, name + ' missing'); return sql.slice(a, sql.indexOf('$$;', sql.indexOf('$$', a) + 2)); };
const i = game.indexOf('// ---- Only the owner saves a world (CF-010');
const j = game.indexOf('// ---- end of only the owner saves a world ----');
const block = game.slice(i, j);

test('the old save by code alone is closed to the game', () => {
  assert.match(sql, /revoke all on function public\.world_save\(text, text, timestamptz\) from public, anon, authenticated;/);
  assert.doesNotMatch(sql, /grant execute on function public\.world_save\(/);
});

test('world_save_mine checks the character id, its secret and that it is the owner or maker', () => {
  const f = fnBody('world_save_mine');
  assert.match(f, /world_game_ok\(p_game, p_secret\)/);
  assert.match(f, /if not public\.world_can_save\(g, p_code\) then raise exception 'not_owner'/);
  assert.match(f, /char_length\(p_grid\) > 2000000/, 'size limit kept');
  assert.doesNotMatch(f, /insert into public\.worlds/, 'a save never makes a world');
  const c = fnBody('world_can_save');
  assert.match(c, /s\.owner_game = g or s\.maker_game = g/);
  assert.match(c, /s\.dreneric and public\.trade_is_owner\(\)/, 'Dreneric worlds: the owner account only');
  assert.match(c, /t\.parent = auth\.uid\(\)/, "the grown-up's account of the owner or maker");
  const ok = fnBody('world_game_ok');
  assert.match(ok, /secret_hash = encode\(digest\(coalesce\(p_secret, ''\), 'sha256'\), 'hex'\)/);
});

test('world_info and world_share_set never hand a world to whoever asks first', () => {
  for (const name of ['world_info', 'world_share_set']) assert.doesNotMatch(fnBody(name), /update public\.world_share set owner_game = g\.id/, name);
  assert.match(fnBody('world_info'), /'can_save', public\.world_can_save\(g\.id, p_code\)/);
});

test('every world gets its owner and maker now; helpers are closed', () => {
  assert.match(sql, /insert into public\.world_share \(world, num, owner_game, maker_game, choice\)\s+select w\.id/);
  assert.match(sql, /update public\.world_share set maker_game = owner_game where maker_game is null/);
  for (const f of ['world_game_ok(uuid,text)', 'world_can_save(uuid,text)']) assert.ok(sql.includes(`'${f}'`) && /revoke all on function public\.' \|\| f \|\| ' from public, anon, authenticated'/.test(sql), f);
});

test('support for a lost world is owner only and logged without names', () => {
  for (const name of ['world_support_give', 'world_support_delete']) {
    const f = fnBody(name);
    assert.match(f, /if not public\.trade_is_owner\(\) then raise exception 'owner_only'/, name);
    assert.match(f, /insert into public\.world_support_log/, name + ' is logged');
  }
  assert.match(sql, /'world_support_give\(text,text\)', 'world_support_delete\(text\)'\] loop\s+execute 'revoke all on function public\.' \|\| f \|\| ' from public, anon'/);
  assert.doesNotMatch(sql.slice(sql.indexOf('create table if not exists public.world_support_log'), sql.indexOf(');', sql.indexOf('create table if not exists public.world_support_log'))), /name|tag text|email/);
  assert.match(admin, /sb\.rpc\('world_support_give'/); assert.match(admin, /sb\.rpc\('world_support_delete'/);
  assert.match(admin, /askBox\('Delete world /, 'delete asks first');
});

test('the game saves through world_save_mine, and a visitor never saves', () => {
  assert.ok(i > 0 && j > i, 'the block marks are there');
  assert.match(block, /wtRpc\('world_save_mine', args\)/);
  assert.match(block, /r\.error\.code === 'PGRST202'\) return sb\.rpc\('world_save', args\)/, 'only a server from before 0055 uses the old save');
  assert.match(block, /if \(mine === false\) \{[^}]*worldDirty = false;/);
  assert.match(block, /if \(mine === null\) return;/, 'waits until the server said who saves');
  assert.equal((game.match(/sb\.rpc\('world_save'/g) || []).length, 1, 'the old save is called only from the fallback');
  assert.match(game, /if \(worldDirty && worldId && !localWorld && !twinGate\.out && worldSaveMine\(\) === true\) \{ try \{ await worldSaveCall\(/, 'leaving to visit: only the owner saves');
  assert.match(game, /setBlock\(p\.x, p\.y, p\.z, p\.t\);\n    if \(worldSaveMine\(\) === true\) worldDirty = true;/, "the owner's device keeps what visitors build");
});

test('wrong world codes are limited (CF-010: no try limit)', () => {
  const ok = fnBody('world_try_ok');
  assert.match(ok, /world_code_tries_start/); assert.match(ok, /'world_code_tries'/); assert.match(ok, /world_code_tries_all/);
  assert.match(ok, /world_can_save\(g, p_code\)/, 'own worlds always open');
  for (const name of ['world_get_mine', 'world_get']) {
    const f = fnBody(name);
    assert.match(f, /world_try_ok\(/, name + ' checks the limit');
    assert.match(f, /perform public\.world_try_miss\(/, name + ' counts a wrong code');
  }
  const seat = fnBody('world_seat');
  assert.match(seat, /if not public\.world_try_ok\(g\.id::text, g\.id, p_code\) then return jsonb_build_object\('ok', false, 'why', 'tries'\)/);
  assert.match(seat, /if r\.world is null then perform public\.world_try_miss\(g\.id::text\)/);
  const t = sql.slice(sql.indexOf('create table if not exists public.world_code_miss'), sql.indexOf(');', sql.indexOf('create table if not exists public.world_code_miss')));
  assert.doesNotMatch(t.slice(t.indexOf('(')), /code|world/, 'the counter keeps no world code');
  assert.match(game, /sb\.rpc\('world_get_mine', \{ p_game: a \? a\.p_game : null/);
  assert.equal((game.match(/sb\.rpc\('world_get'/g) || []).length, 1, 'the old lookup only as the fallback');
  assert.match(game, /d\.why === 'tries' \? WT_TEXT\.tries/);
});
