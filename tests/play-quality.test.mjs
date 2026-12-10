// Tests for play-quality.mjs (10 Dec 2026). No Google and no laptop needed: Google's answers are stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { stateOf, tierOf, limitBytes, unitOf, judgeMemory, dexBytes, judgeDex, queryBody, readRows, readMemory, report, hint,
  GAME_RSS_GB, BITMAP_MB, REPORTING } from '../play-quality.mjs';

test('Google\'s limits are the ones of 9 Dec 2026 (games; bitmaps for any app)', () => {
  assert.deepEqual(GAME_RSS_GB, { 4: [2.25, 2.0, 2.0], 6: [2.75, 2.5, 2.5], 8: [3.5, 2.75, 2.75], 12: [4, 3.2, 3.2], 16: [5, 3.5, 3.5] });
  assert.deepEqual(BITMAP_MB, { foreground: null, perceived: 200, background: 200, cached: 400 });
});

test('app states and RAM tiers are read whatever their exact spelling', () => {
  assert.equal(stateOf('FOREGROUND'), 'foreground');
  assert.equal(stateOf('USER_PERCEIVED_SERVICE'), 'perceived');
  assert.equal(stateOf('BACKGROUND'), 'background');
  assert.equal(stateOf('CACHED'), 'cached');
  assert.equal(tierOf(3072), null);   // under 4 GB: no limit
  assert.equal(tierOf(4096), 4);
  assert.equal(tierOf(6144), 6);
  assert.equal(tierOf(8192), 8);
  assert.equal(tierOf(12288), 12);
  assert.equal(tierOf(16384), 16);
  assert.equal(tierOf(24576), null);  // over 16 GB: no limit
});

test('limits in bytes: games by tier and state, bitmaps by state; cached and foreground bitmaps have none', () => {
  assert.equal(limitBytes('rss', 'foreground', 4), 2.25e9);
  assert.equal(limitBytes('rss', 'background', 8), 2.75e9);
  assert.equal(limitBytes('rss', 'cached', 8), null);
  assert.equal(limitBytes('rss', 'foreground', null), null);
  assert.equal(limitBytes('bitmap', 'background'), 200e6);
  assert.equal(limitBytes('bitmap', 'cached'), 400e6);
  assert.equal(limitBytes('bitmap', 'foreground'), null);
});

test('the unit (bytes, KB or MB) is told apart by size', () => {
  assert.equal(unitOf([750e6], 'rss'), 1);
  assert.equal(unitOf([750e3], 'rss'), 1024);
  assert.equal(unitOf([750], 'rss'), 1048576);
  assert.equal(unitOf([40e6], 'bitmap'), 1);
  assert.equal(unitOf([40e3], 'bitmap'), 1024);
  assert.equal(unitOf([40], 'bitmap'), 1048576);
});

test('memory: the worst day per state and tier is judged ok, NEAR (80%) or OVER; tablets and phones only', () => {
  const rows = [
    { day: '2027-01-01', state: 'FOREGROUND', ramMb: '4096', p90: 700e6, type: 'PHONE' },
    { day: '2027-01-02', state: 'FOREGROUND', ramMb: '4096', p90: 900e6, type: 'PHONE' },
    { day: '2027-01-02', state: 'BACKGROUND', ramMb: '4096', p90: 1.7e9, type: 'TABLET' },
    { day: '2027-01-03', state: 'FOREGROUND', ramMb: '6144', p90: 3e9, type: 'PHONE' },
    { day: '2027-01-03', state: 'FOREGROUND', ramMb: '4096', p90: 9e9, type: 'TV' },   // not a phone or tablet: left out
  ];
  const j = judgeMemory(rows, 'rss');
  const fg4 = j.lines.find(l => l.state === 'foreground' && l.tier === 4);
  assert.equal(fg4.bytes, 900e6); assert.equal(fg4.verdict, 'ok'); assert.equal(fg4.day, '2027-01-02');
  assert.equal(j.lines.find(l => l.state === 'background').verdict, 'NEAR');   // 1.7 of 2.0 GB
  assert.equal(j.lines.find(l => l.tier === 6).verdict, 'OVER');               // 3 of 2.75 GB
  assert.equal(j.warn, true);
  assert.equal(judgeMemory(rows.slice(0, 2), 'rss').warn, false);
});

// A small zip like an .aab: stored files, with a central directory
function zip(files) {
  const local = [], central = []; let off = 0;
  for (const [name, size] of files) {
    const n = Buffer.from(name), data = Buffer.alloc(size);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt32LE(size, 18); h.writeUInt32LE(size, 22); h.writeUInt16LE(n.length, 26);
    local.push(h, n, data);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(size, 20); c.writeUInt32LE(size, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, n);
    off += 30 + n.length + size;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, e]);
}

test('DEX size: only */dex/*.dex files inside the app file count; 50 MB is the games line', () => {
  const buf = zip([['base/dex/classes.dex', 3000], ['base/dex/classes2.dex', 1000], ['base/assets/public/index.html', 9000], ['base/manifest/AndroidManifest.xml', 50], ['feature/dex/classes.dex', 500]]);
  assert.deepEqual(dexBytes(buf), { bytes: 4500, files: 3 });
  assert.throws(() => dexBytes(Buffer.from('not a zip at all, just words for the test to read')), /not a zip/);
  assert.equal(judgeDex(5 * 1048576).verdict, 'ok');
  assert.equal(judgeDex(20 * 1048576).verdict, 'NEAR');
  assert.equal(judgeDex(60 * 1048576).verdict, 'OVER');
});

test('the query asks for 28 days of daily P90 in Los Angeles time, broken down by state, RAM and device type', () => {
  const b = queryBody('rss', { year: 2027, month: 2, day: 10 });
  assert.equal(b.timelineSpec.aggregationPeriod, 'DAILY');
  assert.deepEqual(b.timelineSpec.endTime, { year: 2027, month: 2, day: 10, timeZone: { id: 'America/Los_Angeles' } });
  assert.deepEqual(b.timelineSpec.startTime, { year: 2027, month: 1, day: 14, timeZone: { id: 'America/Los_Angeles' } });
  assert.deepEqual(b.metrics, ['anonRssAndSwapMemoryUsageP90', 'distinctUsers']);
  assert.deepEqual(b.dimensions, ['appState', 'deviceRamBucket', 'deviceType']);
  assert.deepEqual(queryBody('bitmap', { year: 2027, month: 2, day: 10 }).metrics, ['bitmapMemoryUsageP90', 'distinctUsers']);
});

const row = (day, state, ram, v, metric = 'anonRssAndSwapMemoryUsageP90') => ({
  startTime: { year: 2027, month: 1, day },
  dimensions: [{ dimension: 'appState', stringValue: state }, ...(ram ? [{ dimension: 'deviceRamBucket', int64Value: String(ram) }] : []), { dimension: 'deviceType', stringValue: 'PHONE' }],
  metrics: [{ metric, decimalValue: { value: String(v) } }, { metric: 'distinctUsers', decimalValue: { value: '100' } }],
});

test('Google\'s rows are read into day, state, RAM and P90', () => {
  const r = readRows([row(5, 'FOREGROUND', 4096, 750000000)])[0];
  assert.deepEqual({ day: r.day, state: r.state, ramMb: r.ramMb, p90: r.p90, type: r.type }, { day: '2027-01-05', state: 'FOREGROUND', ramMb: '4096', p90: 750e6, type: 'PHONE' });
});

const KEY = { client_email: 'drenerics-release@x.iam.gserviceaccount.com', private_key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) };
function fakeGoogle(answers) {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body });
    const a = answers(url, opts);
    return { ok: a.status === 200, status: a.status, statusText: '', text: async () => JSON.stringify(a.body) };
  };
  return { fetchFn, calls };
}

test('reading memory: signs in with the reporting scope, reads freshness, then 28 days; nothing is changed (no edits)', async () => {
  const g = fakeGoogle((url, opts) => {
    if (/oauth2/.test(url)) {
      const jwt = new URLSearchParams(String(opts.body)).get('assertion');
      const claims = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/playdeveloperreporting');
      return { status: 200, body: { access_token: 't' } };
    }
    if (/:query$/.test(url)) return { status: 200, body: { rows: /bitmap/.test(url) ? [row(5, 'BACKGROUND', null, 30e6, 'bitmapMemoryUsageP90')] : [row(5, 'FOREGROUND', 4096, 800e6), row(6, 'BACKGROUND', 4096, 300e6)] } };
    return { status: 200, body: { freshnessInfo: { freshnesses: [{ aggregationPeriod: 'DAILY', latestEndTime: { year: 2027, month: 1, day: 29 } }] } } };
  });
  const m = await readMemory({ key: KEY, packageName: 'com.drenerics.adventurers', fetchFn: g.fetchFn });
  assert.equal(m.rss.warn, false);
  assert.equal(m.rss.lines.find(l => l.state === 'foreground').verdict, 'ok');
  assert.equal(m.bitmap.lines[0].verdict, 'ok');
  assert.ok(g.calls.every(c => !/androidpublisher|edits/.test(c.url)), 'never opens an edit on Google Play');
  assert.ok(g.calls.some(c => c.url === REPORTING[0] + 'apps/com.drenerics.adventurers/anonRssAndSwapMemoryUsageMetricSet'));
  const q = JSON.parse(g.calls.find(c => /anonRss.*:query$/.test(c.url)).body);
  assert.deepEqual(q.timelineSpec.endTime, { year: 2027, month: 1, day: 28, timeZone: { id: 'America/Los_Angeles' } });
});

test('beta not knowing the memory sets falls back to alpha; no data at all is said plainly, not as an error', async () => {
  const g = fakeGoogle(url => /oauth2/.test(url) ? { status: 200, body: { access_token: 't' } } : { status: 404, body: { error: { message: 'not found' } } });
  const m = await readMemory({ key: KEY, packageName: 'com.drenerics.adventurers', fetchFn: g.fetchFn });
  assert.match(m.rss.none, /no memory data/);
  assert.ok(g.calls.some(c => c.url.startsWith(REPORTING[1])), 'tried v1alpha1 too');
});

test('the API switched off, or no permission, tells Nicola what to do; the purchases account is refused', async () => {
  assert.match(hint(403, 'Google Play Developer Reporting API has not been used in project 123 before or it is disabled'), /Enable "Google Play Developer Reporting API"/);
  assert.match(hint(403, 'The caller does not have permission'), /View app information/);
  await assert.rejects(readMemory({ key: { ...KEY, client_email: 'drenerics-purchases@x.iam.gserviceaccount.com' }, packageName: 'p', fetchFn: async () => { throw new Error('no call expected'); } }), /purchases account/);
});

test('the report: words per state, a summary line, a warning only when something is near or over; no key words', () => {
  const memory = { rss: judgeMemory([{ day: '2027-01-02', state: 'FOREGROUND', ramMb: '4096', p90: 2.2e9 }], 'rss'), bitmap: { none: 'Google has no daily data yet' } };
  memory.rss.days = 28;
  const r = report({ when: '2027-01-29 10:00 UTC', memory, dex: { ...judgeDex(4 * 1048576), files: 2 }, aabName: 'drenerics-0.6.240-code110.aab' });
  assert.match(r.text, /foreground, 4 GB devices: 2200 MB on 2027-01-02; limit 2250 MB -> NEAR/);
  assert.match(r.text, /4\.0 MB in 2 DEX files of drenerics-0\.6\.240-code110\.aab -> ok, the rule does not apply/);
  assert.match(r.text, /Government seals/);
  assert.equal(r.summary, 'rss NEAR, bitmap no data; DEX 4.0 MB ok');
  assert.equal(r.warn, true);
  const quiet = report({ when: 'x', memoryError: 'the release key was not found', dex: { ...judgeDex(4 * 1048576), files: 2 }, aabName: 'a.aab' });
  assert.equal(quiet.warn, false);
  assert.match(quiet.summary, /memory not read; DEX 4\.0 MB ok/);
  assert.doesNotMatch(r.text + quiet.text, /private_key|BEGIN/);
});
