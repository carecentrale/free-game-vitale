// Worlds and My World tabs (SPEC-113, EPIC-12): the rules that must hold without a browser. Run:
//   node --test scripts/tests/worlds-tab.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const game = read('build/prototype-3d-v7.html');
const sql = read('docs/migrations/0053_shared_worlds.sql');
const i = game.indexOf('// ---- Worlds and My World tabs (SPEC-113, EPIC-12) ----');
const j = game.indexOf('// ---- end of worlds and my world tabs ----');
const block = game.slice(i, j);
const fnBody = name => { const a = sql.indexOf('function public.' + name + '('); return sql.slice(a, sql.indexOf('end $$;', a)); };

test('the block and its marks are there; the tabs are in the activity log', () => {
  assert.ok(i > 0 && j > i);
  assert.match(game, /id="logTabMine"/); assert.match(game, /id="logTabWorlds"/); assert.match(game, /<div id="worldsPane"/);
});

test('rule 2: the list function never returns a world code, a typed name or anything about a child', () => {
  const list = fnBody('world_list');
  const keys = [...list.slice(list.lastIndexOf('jsonb_build_object(')).matchAll(/'([a-z_]+)', e ->/g)].map(m => m[1]);
  assert.deepEqual(keys.sort(), ['count', 'dreneric', 'hero', 'home_until', 'limit', 'mine', 'n', 'name', 'paused'].sort());
  assert.doesNotMatch(list, /'code'/);
  assert.match(list, /left\(t\.name, 40\)/, 'the hero name is the game-made trading name');
  assert.doesNotMatch(block, /data-wtj="\$\{[^}]*code/, 'Join from the list sends the world number, never a code');
});

test('typed hero names are never sent or shown in Open or Dreneric worlds', () => {
  assert.match(game, /nk: profile && profile\.own && !wtPublic\(\)/);
});

test('names: WorldGame-NNN from a sequence that never cycles; Dreneric worlds keep their own name', () => {
  assert.match(sql, /create sequence if not exists public\.world_num_seq start 100 minvalue 100 no cycle;/);
  assert.match(fnBody('world_label'), /'WorldGame-' \|\| r\.num/);
});

test('limits: Free 4, Guardian 8, Family 10 (Nick: at most 10 per world), Dreneric 32; no game-wide limit to start', () => {
  for (const [k, v] of [['world_lim_free', 4], ['world_lim_guardian', 8], ['world_lim_family', 10], ['world_lim_dreneric', 32], ['world_all_max', 0]])
    assert.match(sql, new RegExp(`\\('${k}', ${v}\\)`), k);
  assert.match(fnBody('world_seat'), /pg_advisory_xact_lock/, 'two heroes for the last place: one gets it');
});

test('send home is checked on the server and names nobody', () => {
  assert.match(fnBody('world_seat'), /world_home_until\(p_code, g\.id\)/);
  assert.match(fnBody('world_list_join'), /world_seat\(/);
  assert.doesNotMatch(fnBody('world_send_home'), /'by'|by_name/);
});

test('grown-up switches: in portal.json, the website, the game, the security email and the server', () => {
  const portal = JSON.parse(read('www/data/portal.json'));
  const web = read('www/parents.mjs'), signin = read('docs/functions/parent-signin/logic.mjs');
  for (const k of ['join_worlds', 'join_open', 'share_world', 'open_worlds']) {
    const r = portal.rows.find(x => x.key === k);
    assert.ok(r && r.part === 'limits' && r.group === 'others' && r.safe.join() === 'off,on', k);
    assert.match(web, new RegExp(`  ${k}: S => psSel\\('${k}'`), k + ' on the website');
    assert.match(game, new RegExp(`${k}: \\['${k}', \\[\\['on', 'On'\\], \\['off', 'Off'\\]\\]\\]`), k + ' in the game');
    assert.match(signin, new RegExp(`${k}: `), k + ' named in the security email');
    assert.match(sql, new RegExp(`world_switch\\([a-z_.]+, '${k}'\\)`), k + ' kept by the server');
  }
  assert.match(fnBody('signin_less_safe'), /'join_worlds', 'join_open', 'share_world', 'open_worlds'/);
  assert.match(web, /sb\.rpc\('world_parent_list'\)/); assert.match(web, /sb\.rpc\('world_parent_set'/);
});

test('the weekly report gets one line when a child made a world Open', async () => {
  const L = await import(path.join(root, 'docs/functions/parent-email/logic.mjs'));
  const now = Date.parse('2026-12-13T23:30:00Z');
  assert.deepEqual(L.openedLines([{ hero: 'Sir Kestrel 4', num: 208, at: '2026-12-08T15:00:00Z' }, { hero: 'X', num: 1, at: '2026-11-01T00:00:00Z' }], 'weekly', now),
    ['Sir Kestrel 4 made WorldGame-208 an Open world on Tuesday.']);
  assert.ok(L.reportParts(null, 0, 'weekly', now, [{ hero: 'Sir Kestrel 4', num: 208, at: '2026-12-08T15:00:00Z' }]).lines.some(l => /WorldGame-208 an Open world/.test(l)));
  assert.match(read('docs/functions/parent-email/index.ts'), /from\('world_share'\)\.select\('num,opened_at,owner_game'\)/);
});

test('owner admin: the Shared worlds card, owner only and checked by the database', () => {
  assert.match(read('www/owner-admin.html'), /<div class="card hide" id="worldsCard">/);
  assert.match(read('www/parents.mjs'), /sb\.rpc\('world_admin_list'\)/);
  for (const f of ['world_admin_list', 'world_admin_set', 'world_dreneric_make']) assert.match(fnBody(f), /if not public\.trade_is_owner\(\) then raise exception 'owner_only'/, f);
});

test('the guide and the help centre no longer say worlds are never listed', () => {
  for (const f of ['www/how-to-play.html', 'www/data/help.json']) assert.doesNotMatch(read(f), /never listed publicly/, f);
  assert.match(read('www/how-to-play.html'), /<strong>My World<\/strong> tab/);
});

test('fewer calls on a world hop (Nick, 9 Dec 2026, "what about caching results?"): shared world info, a fresh seat reused, lists reused', () => {
  assert.match(block, /if \(!force && wtInfoP && wtInfoCode === code\) return wtInfoP;/, 'two asks for the same world share one call');
  assert.match(block, /if \(!force && WT\.info && WT\.infoCode === code && Date\.now\(\) - WT\.infoAt < WT_INFO_KEEP\)/);
  assert.match(block, /if \(!force && WT\.seatCode === worldId && Date\.now\(\) - \(WT\.seatAt \|\| 0\) < WT_SEAT_FRESH\) return \{ ok: true, cached: true \};/);
  assert.match(block, /setInterval\(\(\) => \{ wtSeat\(true\)/, 'the every-30-seconds seat is never skipped');
  assert.match(block, /WT\.msg = ''; wtSeatGot\(data\.code\);/, 'a join from the list counts as the seat');
  assert.match(game, /if \(t === 'worlds'\) wtList\(false\)\.then\(wtDraw\);/, 'the list is reused for list_secs');
  assert.match(game, /frPing\(Date\.now\(\) - FR\.at > 15000\)/);
  assert.doesNotMatch(game, /await wtVisit\(data\.code, data\.dreneric \? 'dreneric' : how\);\n    frPing\(true\);/, 'no extra friends call on a hop');
  // a refused call keeps the last good list (0.6.231)
  assert.match(block, /WT\.listErr = !WT\.list;/);
});

test('Join (Nick, 10 Dec 2026: it joined the same world over and over): the world you are in shows You are here, one trip at a time', () => {
  assert.match(block, /here: 'You are here'/);
  assert.match(block, /const wtHereCard = w =>/);
  assert.match(block, /!w\.mine && !here && !net/, 'no Join on the world you are in');
  const join = block.slice(block.indexOf('async function wtJoinNum('), block.indexOf('async function wtJoinCode('));
  assert.match(join, /\n  WT\.busy = true; WT\.msg = WT_TEXT\.joining;/, 'the busy mark is set (it was lost inside a comment in 0.6.223)');
  assert.match(join, /wtHereCard\(w\)\)\)\) \{ WT\.msg = ''; wtDraw\(\); return; \}/);
  assert.match(block, /async function wtVisit\(code, how\) \{\n  if \(code === worldId && !localWorld\) return true;/);
});

test('a visited world keeps where the hero stood (Nick, 10 Dec 2026): kept on leaving, put back on the next visit, never sent', () => {
  const visit = block.slice(block.indexOf('async function wtVisit('), block.indexOf('async function wtGoHome('));
  assert.match(visit, /if \(wtHome\) wtPosKeep\(\);/, 'leaving a visited world for another');
  assert.match(visit, /localWorld = false;\n  wtPosBack\(code\);/, 'back to the spot after the join');
  assert.match(block, /async function wtGoHome\(card\) \{\n  const h = wtHome;\n  WT\.here = null;\n  wtPosKeep\(\);/);
  assert.match(block, /const wtSave = \(\) => \(\{ home: wtHome \|\| null, pos: wtPos \}\);/);
  assert.doesNotMatch(block, /sendSync\([^)]*wtPos|wtRpc\([^)]*wtPos/, 'the spots are never sent');
});
