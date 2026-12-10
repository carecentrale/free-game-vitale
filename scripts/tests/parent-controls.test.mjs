// SPEC-052 (0.6.120): parent portal Activity, gem spending limits and Ask a grown-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { portalPage } from './portal-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const game = fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8');
const admin = portalPage('build');
const block = game.slice(game.indexOf('// ---- Parent controls: gem spending limits and Ask a grown-up (0.6.120'), game.indexOf('function closeTrade() {'));
const tday = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const pure = block.slice(0, block.indexOf('const GATE_WORDS'));
const api = new Function('localStorage', 'gemLog', 'trustedNow', 'torontoDay', pure + '\nreturn { spentNow, gemGate };')({ getItem: () => null }, [], () => Date.now(), tday);
const now = Date.parse('2026-11-29T20:00:00Z');
const ledger = [[now - 3600e3, -40, 'dyer:dye_red'], [now - 7200e3, -20, 'castle:bridge'], [now - 3600e3, +500, 'quiz'], [now - 5 * 86400e3, -300, 'tailor:cape_plain_0'], [Date.parse('2026-10-30T15:00:00Z'), -999, 'tailor:x']];

test('3: spending counts vendors, the Blacksmith, the Alchemist, castle steps and merchants, per Toronto day and month; earning never', () => {
  assert.deepEqual(api.spentNow(ledger, now), { day: 60, month: 360 });
});

test('3: a purchase over the day or month limit, or with Ask me for every purchase, asks a grown-up', () => {
  const spent = { day: 60, month: 360 };
  assert.equal(api.gemGate(30, null, spent), '', 'no grown-up settings: nothing is limited');
  assert.equal(api.gemGate(30, { day_limit: 100, month_limit: 0 }, spent), '');
  assert.equal(api.gemGate(50, { day_limit: 100, month_limit: 0 }, spent), 'day');
  assert.equal(api.gemGate(150, { day_limit: 0, month_limit: 500 }, spent), 'month');
  assert.equal(api.gemGate(1, { ask_all: true }, spent), 'ask');
  assert.match(block, /"That's over today's gem limit\. Ask a grown-up\?"/);
  assert.match(block, /'Ask a grown-up to connect in the parent area first\.'/);
});

test('3 and 6: at most 5 requests; a yes buys at that moment\'s price; a no is a friendly line; no answer in 3 days cancels', () => {
  assert.match(block, /'A grown-up has lots to look at\. Try later\.'/);
  assert.match(block, /if \(job === 'dyer' && DYES\[id\]\) return dyerBuy\(null, \{ id, price: dyeUsual\(id\)/);
  assert.match(block, /addNote\(txt\('A grown-up said not this time\.'\)\)/);
  const sql = fs.readFileSync(path.join(root, 'docs/migrations/0026_parent_controls.sql'), 'utf8');
  assert.match(sql, />= 5 then\s+raise exception 'too_many_requests'/);
  assert.match(sql, /status = 'waiting' and created_at < now\(\) - interval '3 days'/);
  assert.match(sql, /interval '30 days'/);
  assert.match(sql, /references auth\.users\(id\) on delete cascade/, 'goes with Delete my data');
});

test('1, 2 and 5: the Activity page summarises the ledger, lists 90 days with filters, Set up card once, no email without a choice', () => {
  const ab = admin.slice(admin.indexOf('// ---- Activity, limits and reports (0.6.120'), admin.indexOf("$('activityBody').addEventListener"));
  const a = new Function('esc', 'document', '$', 'sb', ab + '\nreturn { actSummary };')(s => String(s), {}, () => ({}), {});
  const s = a.actSummary(ledger, 'day', now);
  assert.deepEqual([s.earned, s.spent, s.trades], [500, 60, 0]);
  assert.equal(a.actSummary(ledger, 'month', now).spent, 360);
  assert.match(ab, /\['all', 'earned', 'spent', 'trades'\]/);
  assert.match(ab, /histDays\(P\) \* 86400e3/); assert.match(admin, /const histDays = P => P && P\.sup && P\.sup\.kind \? Math\.max\(90, Number\(P\.sup\.history\) \|\| 180\) : 90;/);   // 90 days, 180 for a Supporter family (0.6.160, SPEC-083)
  assert.match(ab, /P\.homeTop = \(!P\.ready \? '' : !P\.settings\.setup_seen \? setupCardHtml\(\) : ''\)/, 'the set-up card once, on Home (0.6.148, SPEC-067)');
  assert.match(fs.readFileSync(path.join(root, 'docs/migrations/0026_parent_controls.sql'), 'utf8'), /email_reports text not null default 'off'/);
});

test('6: the cloud copy keeps 90 days of the ledger; nothing new is recorded about the child', () => {
  const trim = new Function(block.slice(block.indexOf('function trimLedgerForCloud')) + '\nreturn trimLedgerForCloud;')();
  const save = JSON.stringify({ gems: { log: [[now - 100 * 86400e3, 50, 'quiz'], [now - 95 * 86400e3, -20, 'dyer:x'], [now - 86400e3, 5, 'quiz']] } });
  const out = JSON.parse(trim(save, now)).gems.log;
  assert.equal(out.length, 2);
  assert.equal(out[0][1], 30, 'folded into one earlier line, so the total stays');
  assert.equal(out[0][2], 'earlier');
  assert.match(game, /const packed = await cloudPack\(trimLedgerForCloud\(save\)\);/);   // 0.6.181: packed to fit, then sent
});

test('7: the guide, the privacy page and the release notes show it', () => {
  const guide = fs.readFileSync(path.join(root, 'www/how-to-play.html'), 'utf8'), priv = fs.readFileSync(path.join(root, 'www/privacy.html'), 'utf8'), notes = fs.readFileSync(path.join(root, 'www/release-notes.html'), 'utf8');
  assert.ok(guide.includes('In the parent portal, Activity shows what your child earned, spent and traded'));
  assert.ok(guide.includes('Sometimes a grown-up wants to say yes first. Tap Ask a grown-up and keep playing.'));
  assert.ok(priv.includes('Reports use the gem and trade records we already keep; nothing new is collected about your child.'));
  assert.ok(notes.includes('New for grown-ups: see your child'));
});
