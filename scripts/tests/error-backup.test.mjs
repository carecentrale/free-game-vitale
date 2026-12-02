// 0.6.144: the website's backup for error reports (api/report.mjs, api/report-sync.mjs, rules in api/_report-logic.mjs).
// Used only when the game could not reach the database. It tries the database itself, otherwise keeps the report in the
// private backup store, and moves it into game_errors later, so every report ends up in one place, once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanReport, handleReport, syncBackups, toDatabase, PREFIX, ORIGINS } from '../../api/_report-logic.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = Date.parse('2026-12-02T15:00:00Z');
const report = (o = {}) => ({ report_id: 'abc123def456', version: '0.6.144', player_id: 'visit1', message: 'Boom', stack: 'at x', where_seen: 'startup window', seen_at: '2026-12-02T14:59:00.000Z', via: 'game', ...o });
const db = (ok = true) => { const rows = []; return { rows, fetch: async (url, o) => { rows.push({ url, ...o, body: JSON.parse(o.body) }); if (ok === 'throw') throw new Error('offline'); return { ok }; } }; };

test('a report is cleaned to the database limits, marked via backup, and anything else is refused', () => {
  const r = cleanReport(report({ message: 'x'.repeat(900), stack: 'y'.repeat(3000), where_seen: 'w'.repeat(99), extra: 'no', player_id: 7 }), NOW);
  assert.deepEqual(Object.keys(r).sort(), ['message', 'player_id', 'report_id', 'seen_at', 'stack', 'version', 'via', 'where_seen']);
  assert.equal(r.message.length, 500); assert.equal(r.stack.length, 2000); assert.equal(r.where_seen.length, 80);
  assert.equal(r.player_id, '7');
  assert.equal(r.via, 'backup');
  assert.equal(r.seen_at, '2026-12-02T14:59:00.000Z', 'kept as the device saw it');
  assert.equal(cleanReport(report({ seen_at: '2020-01-01' }), NOW).seen_at, new Date(NOW).toISOString(), 'a time that cannot be right becomes now');
  for (const bad of [null, [], 'text', report({ report_id: 'x' }), report({ report_id: 'ABC<script>123' }), report({ report_id: undefined })]) assert.equal(cleanReport(bad, NOW), null);
});

test('the backup tries the database first; a report the database takes is not kept', async () => {
  const d = db(true), kept = [];
  const out = await handleReport({ method: 'POST', origin: 'https://dreneric.com', body: JSON.stringify(report()) }, { fetch: d.fetch, putBlob: async (...a) => kept.push(a), now: () => NOW });
  assert.equal(out.status, 200); assert.equal(out.body, 'database');
  assert.equal(kept.length, 0);
  assert.match(d.rows[0].url, /\/rest\/v1\/game_errors$/);
  assert.equal(d.rows[0].headers.Prefer, 'return=minimal');
  assert.equal(d.rows[0].body.via, 'backup');
  assert.equal(out.headers['Access-Control-Allow-Origin'], 'https://dreneric.com');
});

test('when the database cannot be reached, the report is kept in the private backup store under its report number', async () => {
  for (const how of [false, 'throw']) {
    const d = db(how), kept = [];
    const out = await handleReport({ method: 'POST', origin: 'https://localhost', body: JSON.stringify(report()) }, { fetch: d.fetch, putBlob: async (p, t) => kept.push([p, JSON.parse(t)]), now: () => NOW });
    assert.equal(out.status, 200); assert.equal(out.body, 'kept');
    assert.equal(kept[0][0], PREFIX + 'abc123def456.json');
    assert.equal(kept[0][1].message, 'Boom');
    assert.equal(out.headers['Access-Control-Allow-Origin'], 'https://localhost', 'the Android app');
  }
  const out = await handleReport({ method: 'POST', origin: '', body: JSON.stringify(report()) }, { fetch: db(false).fetch, putBlob: async () => { throw new Error('store down'); } });
  assert.equal(out.status, 503, 'the game keeps it on the device and tries again later');
});

test('the backup refuses what is not a report: other methods, too long, not JSON; other websites get no permission', async () => {
  const deps = { fetch: db(true).fetch, putBlob: async () => {} };
  assert.equal((await handleReport({ method: 'GET', origin: '', body: '' }, deps)).status, 405);
  assert.equal((await handleReport({ method: 'OPTIONS', origin: 'https://dreneric.com', body: '' }, deps)).status, 204);
  assert.equal((await handleReport({ method: 'POST', origin: '', body: 'x'.repeat(5000) }, deps)).status, 413);
  assert.equal((await handleReport({ method: 'POST', origin: '', body: '{not json' }, deps)).status, 400);
  assert.equal((await handleReport({ method: 'POST', origin: '', body: '{"a":1}' }, deps)).status, 400);
  const other = await handleReport({ method: 'POST', origin: 'https://example.com', body: JSON.stringify(report()) }, deps);
  assert.equal(other.headers['Access-Control-Allow-Origin'], undefined);
  assert.ok(ORIGINS.includes('https://dreneric.com') && ORIGINS.includes('https://localhost'));
});

test('kept reports are moved into the database and deleted from the backup only once the database has them', async () => {
  const store = new Map([[PREFIX + 'a1234567.json', JSON.stringify(report({ report_id: 'a1234567' }))], [PREFIX + 'b1234567.json', JSON.stringify(report({ report_id: 'b1234567' }))], [PREFIX + 'junk.json', 'not json']]);
  const deps = (ok) => ({ fetch: db(ok).fetch, now: () => NOW,
    listBlobs: async (prefix, limit) => [...store.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(pathname => ({ pathname })),
    readBlob: async p => store.get(p), delBlob: async p => { store.delete(p); } });
  const away = await syncBackups(deps(false));
  assert.deepEqual(away, { moved: 0, failed: 1, dropped: 0, waiting: 3 }, 'the database is still away: nothing deleted');
  assert.equal(store.size, 3);
  const back = await syncBackups(deps(true));
  assert.deepEqual(back, { moved: 2, failed: 0, dropped: 1, waiting: 0 });
  assert.equal(store.size, 0);
});

test('toDatabase says no when the database does not answer', async () => {
  assert.equal(await toDatabase(report(), async () => { throw new Error('x'); }), false);
  assert.equal(await toDatabase(report(), async () => ({ ok: false, status: 503 })), false);
  assert.equal(await toDatabase(report(), async () => ({ ok: false, status: 409 })), true, '409: the database has this report number already');
});

test('the routes, the daily move-in, the private store and the database change are in place', () => {
  const r = fs.readFileSync(path.join(root, 'api', 'report.mjs'), 'utf8'), s = fs.readFileSync(path.join(root, 'api', 'report-sync.mjs'), 'utf8');
  assert.match(r, /access: 'private'/, 'kept reports are private');
  assert.match(s, /access: 'private'/);
  assert.doesNotMatch(r + s + fs.readFileSync(path.join(root, 'api', '_report-logic.mjs'), 'utf8'), /BLOB_READ_WRITE_TOKEN\s*=|vercel_blob_rw_/, 'the store key is a setting of the website, never in the code');
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.deepEqual(v.crons, [{ path: '/api/report-sync', schedule: '17 9 * * *' }], 'moved in once a day (the free plan allows one a day)');
  const m = fs.readFileSync(path.join(root, 'docs', 'migrations', '0035_error_reports.sql'), 'utf8');
  assert.match(m, /create unique index if not exists game_errors_report_id on public\.game_errors \(report_id\)/);
  assert.match(m, /via is null or via in \('game', 'backup'\)/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['@vercel/blob'], 'the website needs the store library');
});
