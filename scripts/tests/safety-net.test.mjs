// 0.6.144 (Nick's rule of 2 Dec 2026): "the error logs need a fail safe to communicate that the game is not working, even
// if the db is down for start up problems". The safety net is the first script of the game page. Here it is cut out of the
// game file and run with stand-ins for the browser, the database and the website's backup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { startOrder, gameScript } from '../start-order.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const game = fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8');
const MARK = "<!-- ---- Safety net (0.6.144, Nick's rule of 2 Dec 2026) ----";
const from = game.indexOf(MARK);
const code = game.slice(game.indexOf('<script>', from) + 8, game.indexOf('</script>', from));
const flush = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await flush(); };

// A page with the safety net. db / backup: 'ok', 'down' (answers 503) or 'offline' (no answer at all)
function page({ db = 'ok', backup = 'ok', store = {}, title = 'Play Adventurers of Drenerics in your browser', version = '0.6.144' } = {}) {
  const sent = { db: [], backup: [] }, listeners = {}, timers = [], body = { children: [], appendChild(c) { this.children.push(c); } };
  const els = {};
  const mk = tag => {
    const e = { tagName: tag.toUpperCase(), style: {}, attrs: {}, children: [], listeners: {}, textContent: '', id: '',
      setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.listeners[k] = f; }, remove() { this.removed = true; } };
    Object.defineProperty(e, 'innerHTML', { set(v) { this._html = v; for (const id of ['startFailRetry', 'startFailLines']) if (v.includes(`id="${id}"`)) els[id] = mk(id === 'startFailRetry' ? 'button' : 'div'); }, get() { return this._html; } });
    return e;
  };
  const answer = (how, list, req) => {
    if (how === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    list.push(req);
    if (how === 'has') return Promise.resolve({ ok: false, status: 409 });
    return Promise.resolve({ ok: how === 'ok', status: how === 'ok' ? 201 : 503 });
  };
  const ctx = {
    document: { title, body, createElement: mk, getElementById: id => els[id] || null, addEventListener() {}, querySelector: q => q === 'meta[name="game-version"]' ? { content: version } : null },   // SPEC-102: the version is in a meta tag
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    fetch: (url, o) => url.startsWith('https://rsrmuruskjtnxqmzvmnl.supabase.co/rest/v1/game_errors')
      ? answer(db, sent.db, { url, ...o, rows: [JSON.parse(o.body)] })
      : answer(backup, sent.backup, { url, ...o, row: JSON.parse(o.body) }),
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; },
    location: { reload() { ctx.reloaded = true; } },
    addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
    Promise, JSON, Math, Date, String, Array, TypeError,
  };
  ctx.window = ctx;
  vm.runInNewContext(code, ctx);
  const fire = (k, e) => { for (const f of listeners[k] || []) f(e); };
  return { S: ctx.__startup, sent, store, fire, timers, ctx, card: () => body.children.find(c => c.id === 'startFail'), els };
}
const queue = p => JSON.parse(p.store['kidsgame.errq'] || '[]');

test('the safety net is the first script on the game page, before the game itself', () => {
  assert.ok(from > 0, 'safety net mark not found');
  assert.equal(game.indexOf('<script'), game.indexOf('<script>', from), 'no script may come before the safety net');
  assert.ok(from < game.indexOf('<script type="module">'));
  assert.ok(new vm.Script(code), 'the safety net is plain script that every browser can read');
  assert.ok(fs.readFileSync(path.join(root, 'www', 'play', 'index.html'), 'utf8') === game, 'the deployed game is the build file');
});

test('the game sends every error report through the safety net, and the safety net knows the game version', () => {
  const v = game.match(/const VERSION = '([\d.]+)';/)[1];
  assert.ok(game.includes(`<meta name="game-version" content="${v}">`), 'the page carries the game version (the safety net reads it there, SPEC-102)');
  assert.ok(game.includes(`<title>Play Adventurers of Drenerics in your browser</title>`), 'SPEC-102: no version in the title');
  assert.match(game, /function logError\(err, where\) \{\n  try \{ window\.__startup\.report\(err, where\); \} catch \(e\) \{\}\n\}/);
  assert.doesNotMatch(game, /sb\.from\('game_errors'\)/, 'no second way to the error table');
  assert.doesNotMatch(game.slice(game.indexOf('<script type="module">')), /addEventListener\('error', e => logError/, 'one listener for page errors, in the safety net');
  assert.match(game, /const pid = \(window\.__startup && window\.__startup\.visit\) \|\|/, 'reports and records share the visit code');
  assert.match(game, /if \(window\.__startup\) window\.__startup\.done = true;\njarReady = true;/, 'start-up is done at the end of the game script');
});

test('a report goes to the database, with report number, version, visit code, where and when; nothing waits afterwards', async () => {
  const p = page();
  p.S.report(new Error('Boom'), 'castle life');
  await settle();
  assert.equal(p.sent.db.length, 1);
  const r = p.sent.db[0];
  assert.match(r.url, /\/rest\/v1\/game_errors$/);
  assert.equal(r.headers.Prefer, 'return=minimal', 'a plain insert: the public key cannot read the table');
  assert.deepEqual(Object.keys(r.rows[0]).sort(), ['message', 'player_id', 'report_id', 'seen_at', 'stack', 'version', 'via', 'where_seen']);
  assert.equal(r.rows[0].version, '0.6.144');
  assert.equal(r.rows[0].message, 'Boom');
  assert.equal(r.rows[0].where_seen, 'startup castle life', 'before start-up is done, where says startup');
  assert.equal(r.rows[0].player_id, p.S.visit);
  assert.equal(r.rows[0].via, 'game');
  assert.equal(p.sent.backup.length, 0, 'the backup is not used when the database answers');
  assert.deepEqual(queue(p), []);
});

test('when the database is down, the report goes to the website backup; when both are away, it waits on the device and goes later', async () => {
  const p = page({ db: 'down' });
  p.S.done = true;
  p.S.report(new Error('Down'), 'realtime');
  await settle();
  assert.equal(p.sent.backup.length, 1);
  assert.equal(p.sent.backup[0].url, 'https://dreneric.com/api/report');
  assert.equal(p.sent.backup[0].headers['Content-Type'], 'text/plain', 'a simple request: no extra question from the browser first');
  assert.equal(p.sent.backup[0].row.where_seen, 'realtime');
  assert.deepEqual(queue(p), [], 'the backup took it');

  const q = page({ db: 'offline', backup: 'offline' });
  q.S.report(new Error('No internet'), 'window');
  await settle();
  assert.equal(queue(q).length, 1, 'kept on the device');
  const keptId = queue(q)[0].report_id;
  // The next visit: the internet is back
  const later = page({ store: q.store });
  await settle();
  const t = later.timers.find(x => x.ms === 3000);
  assert.ok(t, 'kept reports are sent 3 seconds after the game opens');
  t.f();
  await settle();
  assert.equal(later.sent.db.length, 1);
  assert.equal(later.sent.db[0].rows[0].message, 'No internet');
  assert.equal(later.sent.db[0].rows[0].report_id, keptId, 'the same report number, so it is stored once');
  assert.deepEqual(queue(later), []);
});

test('a report the database already has (409: its number is there) counts as delivered, and is not sent to the backup', async () => {
  const p = page({ db: 'has' });
  p.S.report(new Error('Twice'), 'window');
  await settle();
  assert.equal(p.sent.db.length, 1);
  assert.equal(p.sent.backup.length, 0);
  assert.deepEqual(queue(p), []);
});

test('the same error is reported once a visit, at most 20 reports a visit, and at most 30 wait on the device', async () => {
  const p = page({ db: 'offline', backup: 'offline' });
  for (let i = 0; i < 5; i++) p.S.report(new Error('Same'), 'window');
  for (let i = 0; i < 40; i++) p.S.report(new Error('Other ' + i), 'window');
  await settle();
  assert.equal(queue(p).length, 20);
  const store = { 'kidsgame.errq': JSON.stringify(Array.from({ length: 29 }, (_, i) => ({ report_id: 'old' + i + 'aaaaaa', message: 'old' }))) };
  const q = page({ db: 'offline', backup: 'offline', store });
  q.S.report('a', 'x'); q.S.report('b', 'x'); q.S.report('c', 'x');
  await settle();
  assert.equal(queue(q).length, 30, 'the oldest go first');
  assert.equal(queue(q)[29].message, 'c');
});

// (A page error's target is the window itself; here it is left out, which the safety net treats the same way)
test('an error before start-up is done shows the friendly card with Try again; after start-up, no card', async () => {
  const p = page();
  p.fire('error', { message: "Cannot access 'DYES' before initialization", lineno: 12341, error: new Error("Cannot access 'DYES' before initialization") });
  await settle();
  const card = p.card();
  assert.ok(card, 'the card is shown');
  assert.match(card.innerHTML, /Oh no! The game could not start\./);
  assert.match(card.innerHTML, /It is not your fault\. The game makers get a note about it\./);
  assert.match(card.innerHTML, /Try again/);
  assert.match(card.innerHTML, /#f6e3c6/, 'the warm look');
  assert.match(card.innerHTML, /<details[^>]*><summary[^>]*>For grown-ups<\/summary>/, 'technical lines folded away');
  assert.match(p.els.startFailLines.textContent, /Version 0\.6\.144\nCannot access 'DYES' before initialization \(line 12341\)/);
  p.els.startFailRetry.listeners.click();
  assert.equal(p.ctx.reloaded, true, 'Try again opens the game again');
  assert.equal(p.sent.db[0].rows[0].where_seen, 'startup window');

  const q = page();
  q.S.done = true;
  q.fire('error', { message: 'Later', error: new Error('Later') });
  await settle();
  assert.equal(q.card(), undefined, 'no card once the game is running');
  assert.equal(q.sent.db[0].rows[0].where_seen, 'window');
});

test('a game script that cannot be downloaded is reported and shows the card; a picture or sound that does not load is not', async () => {
  const p = page();
  p.fire('error', { target: { tagName: 'IMG', src: 'x.png' } });
  p.fire('error', { target: { tagName: 'AUDIO', src: 'x.mp3' } });
  await settle();
  assert.equal(p.sent.db.length, 0);
  p.fire('error', { target: { tagName: 'SCRIPT', src: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js' } });
  await settle();
  assert.match(p.sent.db[0].rows[0].message, /could not be downloaded: https:\/\/cdn\.jsdelivr\.net/);
  assert.equal(p.sent.db[0].rows[0].where_seen, 'startup script');
  assert.ok(p.card());
});

test('a failed promise is reported; a game not started after 90 seconds is reported as startup slow, without a card', async () => {
  const p = page();
  p.fire('unhandledrejection', { reason: new Error('Promise broke') });
  await settle();
  assert.equal(p.sent.db[0].rows[0].where_seen, 'startup promise');
  const q = page();
  q.timers.find(x => x.ms === 90000).f();
  await settle();
  assert.equal(q.sent.db[0].rows[0].where_seen, 'startup slow');
  assert.equal(q.card(), undefined);
  const r = page();
  r.S.done = true;
  r.timers.find(x => x.ms === 90000).f();
  await settle();
  assert.equal(r.sent.db.length, 0, 'a game that started sends nothing');
});

test('reports hold no name and nothing typed: only the error, where, when, version, visit code and report number', () => {
  assert.doesNotMatch(code, /playerName|heroName|localStorage\.getItem\('kidsgame\.slot/);
  assert.match(code, /player_id: cut\(S\.visit, 40\)/);
});

test('the safety net itself reads nothing before it is set up (start-order check)', () => {
  assert.deepEqual(startOrder(code), []);
  const { code: mod } = gameScript(game);
  assert.deepEqual(startOrder(mod), []);
});

test('rounded boxes are drawn on browsers without roundRect (castle life: "g.roundRect is not a function")', () => {
  const block = game.slice(game.indexOf("if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect)"));
  const body = block.slice(0, block.indexOf('\n}\n') + 3);
  const calls = [];
  function C() {}
  C.prototype = { moveTo: (...a) => calls.push(['moveTo', ...a]), arcTo: (...a) => calls.push(['arcTo', ...a]), closePath: () => calls.push(['closePath']) };
  vm.runInNewContext(body, { CanvasRenderingContext2D: C, Math, Number, Array });
  assert.equal(typeof C.prototype.roundRect, 'function');
  new C().roundRect(4, 4, 248, 60, 18);
  assert.deepEqual(calls[0], ['moveTo', 22, 4]);
  assert.equal(calls.filter(c => c[0] === 'arcTo').length, 4);
  assert.deepEqual(calls.at(-1), ['closePath']);
  calls.length = 0;
  new C().roundRect(0, 0, 10, 10, 50);
  assert.equal(calls[1][5], 5, 'the radius is never more than half the box');
  // A browser that has roundRect keeps its own
  const own = () => 'own';
  function D() {}
  D.prototype = { roundRect: own };
  vm.runInNewContext(body, { CanvasRenderingContext2D: D, Math, Number, Array });
  assert.equal(D.prototype.roundRect, own);
});
