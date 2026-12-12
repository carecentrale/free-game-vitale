// SPEC-050 part J (0.6.118): every Market price in one place, the same list in the game and the admin page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const admin = portalPage('build');
const gblock = game.slice(game.indexOf('// ---- Market prices set by the owner (0.6.118'), game.indexOf('function applyMarket'));
const api = new Function(gblock + '\nreturn { MARKET_SETTINGS, marketValue, marketValues };')();
const ablock = admin.slice(admin.indexOf('const MARKET = ['), admin.indexOf('const MARKET_PARTS'));
const MARKET = new Function(ablock + '\nreturn MARKET;')();

test('J1: the admin page and the game have the same settings, starting values and ranges', () => {
  assert.deepEqual(MARKET.map(r => r.slice(0, 5)), api.MARKET_SETTINGS.map(r => r.slice(0, 5)));
  assert.deepEqual(MARKET.map(r => !!r[5]), api.MARKET_SETTINGS.map(r => !!r[5]));
  for (const p of ['vendors', 'missions', 'dyes', 'blacksmith', 'alchemist', 'tailor', 'castle', 'selling']) assert.ok(MARKET.some(r => r[1] === p), p);
  assert.match(admin, /\$\('marketCard'\)\.classList\.toggle\('hide', session\.user\.email !== OWNER_EMAIL\)/, 'owner only');
});

test('J2: a wrong value is never used; without the server the starting values are', () => {
  const start = api.marketValues([]);
  assert.equal(start.mission_easy, 10); assert.equal(start.smith_growth, 1.6); assert.equal(start.castle_base, 50); assert.equal(start.tailor_dragon, 20000);
  const v = api.marketValues([{ key: 'mission_easy', value: 12 }, { key: 'mission_hard', value: 1.5 }, { key: 'castle_share', value: 5 }, { key: 'smith_growth', value: '1.75' }, { key: 'dye_basic', value: 'x' }]);
  assert.equal(v.mission_easy, 12);
  assert.equal(v.mission_hard, 60, 'not a whole number: refused');
  assert.equal(v.castle_share, 50, 'out of range: refused');
  assert.equal(v.smith_growth, 1.75);
  assert.equal(v.dye_basic, 15);
  assert.deepEqual([api.marketValues([{ key: 'sell_f2', value: 9 }]).sell_f2, api.marketValues([{ key: 'sell_f2', value: 9 }]).sell_f3], [2, 4], 'selling values may not go down');
});

test('J2: every setting is applied in the game, read at the start and every 5 minutes', () => {
  const apply = game.slice(game.indexOf('function applyMarket'), game.indexOf("const MARKET_KEY = 'kidsgame.marketSettings';"))
    + game.slice(game.indexOf('function setDunSettings'), game.indexOf('// ---- Numbers from words'));   // 0.6.163 (EPIC-8): the Quests, Dungeons and Puzzle rooms cards
  for (const [k] of api.MARKET_SETTINGS) {
    const used = apply.includes("v." + k) || apply.includes("v['" + k + "']") || apply.includes("n('" + k + "'") || (/^pz_[a-z]+_(on|w)$/.test(k) && apply.includes("n('pz_' + k.id + '_on'")) || (/^dun_look_/.test(k) && apply.includes("n('dun_look_' + k")) || (/^badge_note_/.test(k) && apply.includes("v['badge_note_' + i]")) || /'dye_' \+ k|'pu_' \+ id|'tailor_' \+ k|'castle_on_' \+ p/.test(apply);
    assert.ok(used, k);
  }
  assert.match(game, /setInterval\(loadMarket, 5 \* 60e3\);/);
});

test('J3 and J4: curves show every step while typing; every change is logged with Undo; snapshots with change markers', () => {
  assert.match(admin, /addEventListener\('input', e => \{ if \(!e\.target\.dataset \|\| !e\.target\.dataset\.mk\) return; marketTyped\[e\.target\.dataset\.mk\] = e\.target\.value; groupMetaShow\([^\n]*showCurve\('blacksmith'\); showCurve\('castle'\); \}\)/);   // SPEC-154: typed values are kept
  assert.match(admin, /data-undo=/);
  assert.match(admin, /stroke-dasharray="4 3"/);
  const sql = fs.readFileSync(path.join(root, 'docs/migrations/0025_market_prices.sql'), 'utf8');
  assert.match(sql, /create trigger market_settings_log_trigger after insert or update or delete on public\.market_settings/);
  assert.match(sql, /cron\.schedule\('economy_snapshot_nightly'/);
  assert.match(sql, /interval '2 years'/);
});

test('J5: the merchant prices card is inside the Market prices section and works as before', () => {
  const sec = admin.slice(admin.indexOf('<div class="card hide" id="marketCard">'), admin.indexOf('<div class="card" id="catalogCard">'));
  assert.ok(sec.includes('<b>Merchant prices</b>') && sec.includes('id="savePrices"') && sec.includes('id="priceRows"'));
  assert.equal(admin.split('id="savePrices"').length, 2, 'only once');
});
