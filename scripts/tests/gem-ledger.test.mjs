// SPEC-050 part K (0.6.109): the gem ledger, one-time grant keys, the trusted clock, the save version, the economy record
// and the catalog. The ledger and clock block is cut out of the game file by its mark and run here with small stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { txt, txtG } from './lang-stub.mjs';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const block = game.slice(game.indexOf('// ---- Gem ledger (0.6.109, SPEC-050 part K) ----'), game.indexOf('function addItem(id, n = 1, reason'));
const catalogBlock = game.slice(game.indexOf('// ---- Catalog of goods (0.6.109, SPEC-050 part K) ----'), game.indexOf('setInterval(loadCatalog, 5 * 60e3);'));

// Runs the block with a bag, a clock and a stand-in database; returns its functions
function ledger({ clock = 1e12, perf = 0, stored = null, rpc = null, signedIn = false } = {}) {
  const store = new Map(stored ? [['kidsgame.trustedTime', JSON.stringify(stored)]] : []);
  const env = {
    jarCheck: () => {}, inv: { gem: 0 }, ITEMS: { dirt: { name: 'Dirt' } }, GEAR: { iron_sword: { name: 'Iron sword' } },
    esc: s => String(s), Date: { now: () => env.clock, parse: Date.parse }, clock, perfNow: perf,
    performance: { now: () => env.perfNow },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    sb: rpc ? { rpc } : null,
  };
  if (signedIn) env.signedIn = true;
  const names = ['gemChange', 'gemLoad', 'gemSave', 'gemSum', 'grantOnce', 'gemWords', 'myGemsHtml', 'trustedNow', 'clockAhead', 'keepTime', 'syncServerTime'];
  const f = new Function(...Object.keys(env).filter(k => !['clock', 'perfNow'].includes(k)), 'env',
    block + `\nif (env.signedIn) cloudSignedIn = () => true;\nreturn { ${names.join(', ')}, get log() { return gemLog; }, get keys() { return gemKeys; }, get session() { return gemSession; } };`);
  const api = f(...Object.keys(env).filter(k => !['clock', 'perfNow'].includes(k)).map(k => env[k]), env);
  return { api, env, store };
}

test('K1: every gem change has a reason, the balance always equals the ledger, and a spend below zero is refused', () => {
  const { api, env } = ledger();
  api.gemLoad(undefined, 0);
  for (const [n, r] of [[5, 'quiz'], [3, 'monster'], [1, 'mining'], [2, 'pickup'], [4, 'selling'], [10, 'share_reward']]) assert.equal(api.gemChange(n, r), true);
  assert.equal(api.gemChange(-15, 'merchant:iron_sword'), true);
  assert.equal(api.gemChange(-100, 'merchant:dirt'), false, 'a spend below zero is refused');
  assert.equal(api.gemChange(3, ''), false, 'a change with no reason is refused');
  assert.equal(env.inv.gem, 10);
  assert.equal(api.gemSum(), env.inv.gem);
  assert.deepEqual(api.log.map(e => e[2]), ['quiz', 'monster', 'mining', 'pickup', 'selling', 'share_reward', 'merchant:iron_sword']);
  assert.match(api.myGemsHtml(), /-15 Iron sword/);
  assert.match(api.myGemsHtml(), /\+5 Quiz friend/);
  assert.equal((api.myGemsHtml().match(/gemRow/g) || []).length, 7);
});

test('K1: My gems shows the last 20 changes, newest first, and the save keeps 500 with older ones folded into one total', () => {
  const { api, env } = ledger();
  api.gemLoad(undefined, 0);
  for (let i = 0; i < 520; i++) api.gemChange(1, 'mining');
  assert.equal(api.log.length, 500);
  assert.equal(api.log[0][2], 'earlier');
  assert.equal(api.gemSum(), 520);
  assert.equal(env.inv.gem, 520);
  assert.equal((api.myGemsHtml().match(/gemRow/g) || []).length, 20);
});

test('K6: an old save with no ledger starts with what it held; a save with a ledger loads it unchanged', () => {
  const a = ledger();
  a.env.inv.gem = 42;
  a.api.gemLoad(undefined, 42);
  assert.deepEqual(a.api.log.map(e => [e[1], e[2]]), [[42, 'start']]);
  const saved = JSON.parse(JSON.stringify(a.api.gemSave()));
  const b = ledger();
  b.api.gemLoad(saved, 42);
  assert.equal(b.api.log.length, 1);
  assert.equal(b.api.gemSum(), 42);
  // a ledger that does not match the bag (an older game changed it) is put right with one admin_fix line
  const c = ledger();
  c.api.gemLoad(saved, 50);
  assert.deepEqual(c.api.log.at(-1).slice(1), [8, 'admin_fix']);
});

test('K2: a grant with a one-time key is added once, also after a second call, a reload or the server saying it was used', async () => {
  const a = ledger();
  a.api.gemLoad(undefined, 0);
  assert.equal(await a.api.grantOnce('chest:2026-11-29', 50, 'supporter_chest'), true);
  assert.equal(await a.api.grantOnce('chest:2026-11-29', 50, 'supporter_chest'), false);
  assert.equal(a.env.inv.gem, 50);
  const saved = JSON.parse(JSON.stringify(a.api.gemSave()));
  const b = ledger();
  b.api.gemLoad(saved, 50);
  assert.equal(await b.api.grantOnce('chest:2026-11-29', 50, 'supporter_chest'), false, 'the key is kept in the save');
  // a second device or a restored cloud save: the server says the key was already used
  const calls = [];
  const c = ledger({ signedIn: true, rpc: async (fn, args) => { calls.push([fn, args]); return { data: false, error: null }; } });
  c.api.gemLoad(undefined, 0);
  assert.equal(await c.api.grantOnce('chest:2026-11-29', 50, 'supporter_chest'), false);
  assert.equal(c.env.inv.gem, 0);
  assert.deepEqual(calls, [['claim_grant', { p_key: 'chest:2026-11-29' }]]);
});

test('the share reward carries the one-time key "share"', () => {
  assert.ok(game.includes("if (!gemKeys.includes('share')) { gemKeys.push('share'); addItem('gem', shareGems, 'share_reward'); }"));
});

test('every place that gives or takes gems names its reason', () => {
  const calls = [...game.matchAll(/addItem\('gem'[^)]*\)/g)].map(m => m[0]);
  assert.ok(calls.length >= 4);
  for (const c of calls) assert.match(c, /addItem\('gem', [^,]+, '[a-z_]+'\)/, c);
  assert.ok(game.includes("if (id === 'gem') gemChange(-n, 'merchant:' + (t.gear || t.get[0]));"), 'merchant spends');
  assert.ok(game.includes("addItem(id, 1, 'mining');"), 'gems dug up');
  assert.ok(!/inv\.gem\s*[-+]?=[^=]/.test(game.replace(block, '')), 'nothing else writes the gem count');
});

test('K4: time comes from the server; offline it is the last server time plus time played, and a clock moved ahead waits', async () => {
  // online: the server clock
  const a = ledger({ clock: Date.parse('2026-11-29T16:00:00Z'), rpc: async () => ({ data: '2026-11-29T15:00:00Z', error: null }) });
  assert.equal(await a.api.syncServerTime(), true);
  assert.equal(new Date(a.api.trustedNow()).toISOString(), '2026-11-29T15:00:00.000Z');
  a.env.clock += 5 * 3600e3;
  assert.equal(a.api.clockAhead(), false, 'online the server time is used, whatever the device clock says');
  a.env.clock -= 5 * 3600e3;
  a.env.perfNow = 60000;
  a.api.keepTime();
  const kept = JSON.parse(a.store.get('kidsgame.trustedTime'));
  assert.deepEqual(kept, { server: Date.parse('2026-11-29T15:00:00Z'), played: 60000 });
  // offline, the device clock moved a day ahead: the trusted time stays at the last server time plus time played
  const b = ledger({ clock: Date.parse('2026-11-30T15:01:00Z'), stored: kept, perf: 0 });
  b.env.perfNow = 5 * 60000;
  assert.equal(new Date(b.api.trustedNow()).toISOString(), '2026-11-29T15:06:00.000Z');
  assert.equal(b.api.clockAhead(), true, 'no new mission or reset until online again');
  // offline with no server time ever seen: the device clock, nothing waits
  const c = ledger({ clock: 1234 });
  assert.equal(c.api.trustedNow(), 1234);
  assert.equal(c.api.clockAhead(), false);
});

test('the teleport wait uses the trusted clock', () => {
  const tele = game.slice(game.indexOf('// ---- Teleport to the start'), game.indexOf('function fmtCountdown'));
  assert.ok(!/teleReadyAt - Date\.now\(\)/.test(tele + game.slice(game.indexOf('function updateTeleport'), game.indexOf('function updateTeleport') + 1500)));
  assert.ok(game.includes('teleReadyAt = trustedNow() + TELE_RECHARGE;'));
});

test('K3: one count-only economy_session record per session, with no visit code and no world code', () => {
  const s = game.slice(game.indexOf('// ---- Economy record, once per play session'), game.indexOf('// ---- Catalog of goods'));
  assert.ok(s.includes("evQueue.push({ kind: 'economy_session', version: VERSION, player_id: null, world_id: null, detail: economyDetail(minutes) });"));
  const gemBand = new Function('return ' + s.match(/const gemBand = ([^;]+);/)[1])();
  const playBand = new Function('return ' + s.match(/const playBand = ([^;]+);/)[1])();
  assert.deepEqual([0, 99, 100, 999, 1000, 9999, 10000].map(gemBand), ['0-99', '0-99', '100-999', '100-999', '1000-9999', '1000-9999', '10000+']);
  assert.deepEqual([5, 10, 29, 30, 59, 60, 90].map(playBand), ['<10', '10-30', '10-30', '30-60', '30-60', '>60', '>60']);
  assert.match(s, /600e3/, 'after 10 minutes in the background');
  assert.match(s, /30 \* 60e3/, 'every 30 minutes of play');
  assert.match(s, /addEventListener\('pagehide'/, 'when the game closes');
  const { api } = ledger();
  api.gemLoad(undefined, 0);
  api.gemChange(5, 'quiz'); api.gemChange(2, 'quiz'); api.gemChange(-3, 'merchant:dirt');
  assert.deepEqual(api.session.earn, { quiz: 7 });
  assert.deepEqual(api.session.spend, { merchant: 3 });
  assert.ok(fs.readFileSync(path.join(root, 'docs/EVENTS.md'), 'utf8').includes('`economy_session`'));
});

test('save version: saves carry it, a save made by a newer game is never written back', () => {
  assert.match(game, /const SAVE_V = 2;/);
  assert.ok(game.includes('v: SAVE_V, at: Date.now(), gems: gemSave(),'));
  assert.ok(game.includes('if (wiping || activeSlot === null || saveTooNew) return;'));
  assert.ok(game.includes('saveTooNew = Number(saved.v) > SAVE_V;'));
});

test('K5: catalog rows are checked, priced by step, and a row switched off is not sold', () => {
  const f = new Function('SB_URL', 'SB_KEY', 'fetch', catalogBlock + '\nreturn { catalogRow, catalogPrice, catalogSells, set: rows => { catalog = new Map(rows.map(catalogRow).filter(Boolean).map(r => [r.id, r])); } };');
  const c = f('', '', () => Promise.resolve({ ok: false }));
  c.set([{ id: 'cape_fine_red', part: 'tailor', name_id: 'cape_fine_red', base: 75, growth: 3, steps: 5, is_on: true },
    { id: 'old_hat', part: 'tailor', name_id: 'old_hat', base: 10, growth: 1, is_on: false },
    { id: 'Bad Id', part: 'x', base: 1, growth: 1 }, { id: 'neg', part: 'x', base: -1, growth: 1 }]);
  assert.equal(c.catalogPrice('cape_fine_red', 0), 75);
  assert.equal(c.catalogPrice('cape_fine_red', 2), 675);
  assert.equal(c.catalogSells('cape_fine_red'), true);
  assert.equal(c.catalogSells('old_hat'), false);
  assert.equal(c.catalogPrice('Bad Id'), null);
  assert.equal(c.catalogPrice('neg'), null);
  assert.match(game, /setInterval\(loadCatalog, 5 \* 60e3\);/, 'read again every 5 minutes');
});

test('migration 0023 holds the server clock, the one-time keys and the catalog, and the admin page switches rows', () => {
  const m = fs.readFileSync(path.join(root, 'docs/migrations/0023_market_foundation.sql'), 'utf8');
  assert.match(m, /create or replace function public\.server_now\(\)/);
  assert.match(m, /create or replace function public\.claim_grant\(p_key text\) returns boolean/);
  assert.match(m, /on conflict \(key\) do nothing/);
  assert.match(m, /revoke all on public\.gem_grant_claims from anon, authenticated;/);
  assert.match(m, /create table if not exists public\.market_catalog/);
  assert.match(m, /create policy "owner changes the catalog" on public\.market_catalog for all to authenticated\s+using \(\(auth\.jwt\(\) ->> 'email'\) = 'yammay@gmail\.com'\)/);
  for (const f of ['www', 'build']) assert.ok(portalPage(f).includes("from('market_catalog').update({ is_on:"), f);
});

test('the guide, the release notes and the privacy page tell about My gems', () => {
  assert.ok(fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8').includes('Tap your gem count to see where your gems came from and where they went.'));
  assert.ok(fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8').includes('Tap your gem count to see where your gems came from and where they went.'));
  assert.ok(fs.readFileSync(path.join(root, 'www/privacy.html'), 'utf8').includes('We keep a record of each gem earned and spent (what for, and when)'));
});
