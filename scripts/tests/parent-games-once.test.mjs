// One hero, one entry on the parents page (migration 0078; Nicola's report of 12 Dec 2026: "Your child's friends" showed
// the same hero about 48 times, leftovers of the 0.6.236 bug). Run: node --test scripts/tests/parent-games-once.test.mjs
// The migration and its undo were also run on a local Postgres 16 with made-up rows (see CHANGELOG).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const sql = read('docs/migrations/0078_trade_games_retired.sql');
const undo = read('docs/migrations/0078_trade_games_retired_rollback.sql');
const code = s => s.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
const fnBody = (src, name) => { const a = src.indexOf('function public.' + name + '('); assert.ok(a > 0, name); const e = src.indexOf('$$;', src.indexOf('$$', a) + 2); return src.slice(a, e); };
const LISTS = ['friend_parent_list', 'world_parent_list', 'hero_tags_for_parent', 'play_days_parent', 'wm_packs_for_parent', 'castle_chat_kids_parent'];

test('the clean-up keeps the row seen most recently, moves what hangs on the others, unlinks them and deletes nothing', () => {
  const c = code(sql);
  assert.match(c, /partition by t\.device_hash, t\.name order by t\.seen_at desc nulls last/);
  assert.match(c, /x\.rn > 1/);
  assert.match(c, /confrelid = 'public\.trade_games'::regclass/, 'every foreign key to trade_games is moved');
  assert.match(c, /exception when unique_violation or check_violation/, 'a move that would clash is skipped, not forced');
  assert.match(c, /insert into public\.trade_games_retired \(id, kept_id, parent, moved\)/);
  assert.match(c, /update public\.trade_games set parent = null where id = r\.id/);
  assert.doesNotMatch(c, /delete\s+from/i, 'no row is deleted in this release');
  assert.match(c, /not exists \(select 1 from public\.trade_games_retired d where d\.id = x\.id\)/, 'safe to run twice');
});

test('the retired list is for the server only, and parent_games() cannot be called from the page', () => {
  assert.match(sql, /alter table public\.trade_games_retired enable row level security;/);
  assert.match(sql, /revoke all on public\.trade_games_retired from anon, authenticated;/);
  assert.match(sql, /revoke all on function public\.parent_games\(\) from public, anon, authenticated;/);
  assert.match(fnBody(sql, 'parent_games'), /distinct on \(case when t\.device_hash <> '' then t\.device_hash else t\.id::text end, t\.name\)/);
  assert.match(fnBody(sql, 'parent_games'), /t\.parent = auth\.uid\(\)/);
});

test('every parents-page list reads one row per device and hero', () => {
  for (const f of LISTS) {
    const b = fnBody(sql, f);
    assert.match(b, /from public\.parent_games\(\) t/, f);
    assert.doesNotMatch(b, /parent = auth\.uid\(\)/, f);
  }
  assert.match(fnBody(sql, 'trade_family'), /not exists \(select 1 from public\.trade_games_retired d where d\.id = t\.id\)/);
  assert.doesNotMatch(fnBody(sql, 'friend_parent_list'), /'id',/, 'still no game id but the one the page already had');
});

test('one undo relinks every retired row and puts the lists back', () => {
  assert.match(undo, /update public\.trade_games t set parent = d\.parent from public\.trade_games_retired d where t\.id = d\.id and t\.parent is null;/);
  for (const f of LISTS) assert.doesNotMatch(fnBody(undo, f), /parent_games/, f);
  assert.ok(undo.indexOf('drop table if exists public.trade_games_retired') > undo.indexOf('function public.trade_family('), 'trade_family stops reading the table first');
});

test('the owner sees the day of the clean-up as a marker on the economy chart', () => {
  const page = read('www/parents.mjs');
  assert.match(page, /const CHART_EVENTS = \['2026-12-12'\];/);
  assert.match(page, /\.concat\(CHART_EVENTS\)\)/);
});

test('the bug is in the bug log and the migration in its README', () => {
  assert.match(read('docs/BUGS.md'), /Your child's friends.*repeated about 48 times.*migration 0078/);
  assert.match(read('docs/migrations/README.md'), /0078_trade_games_retired\.sql/);
});
