// Tests for play-release.mjs (SPEC-115). Google is replaced by a stand-in, so nothing is sent anywhere.
// Run in the build tools folder:  node --test tests\play-release.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { retry, testing, closed, reviewGate, reviewedSendToday, overrideOf, mixedTracks, commitQuery, ReviewRunning, torontoDay, AUTO_TRACK, earlyaccess, opentest, production, rollout, bundleCheck, countriesProblem, openedAt, listing, dataSafety, status, checkNote, checkSettings, checkSafety, parseListing,
  pictureKinds, startedAt, logLine, DEFAULT_KEY, PlayError, listingArgs, checkPictures, versionAtLeast, SEND_WORDS } from '../play-release.mjs';
retry.sleep = async () => {};
retry.log = () => {};

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = { client_email: 'drenerics-release@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const settings = { firstFraction: 0.2, waitDays: 2, openDays: 7, testingTracks: ['internal', 'alpha'], language: 'en-US' };
const reply = (status, body) => ({ ok: status < 400, status, statusText: '', text: async () => (body === undefined ? '' : JSON.stringify(body)) });
const aab = path.join(os.tmpdir(), 'play-release-test.aab');
fs.writeFileSync(aab, 'not a real app file');
const note = 'Updates now reach Android players faster, a few at a time to keep everything working.';
function fakeGoogle(answers) {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push({ url, method: opts.method, body: opts.body }); const a = answers[calls.length - 1]; return typeof a === 'function' ? a(url, opts) : a; };
  return { calls, fetchFn, body: i => JSON.parse(calls[i].body) };
}
const base = { key, packageName: 'com.example.app', settings };
const TOK = reply(200, { access_token: 'tok' }), EDIT = reply(200, { id: 'e1' }), OK = reply(200, {});

test('the key lives outside the game folder, in .drenerics, by default', () => {
  assert.equal(DEFAULT_KEY, path.join(os.homedir(), '.drenerics', 'play-release.json'));
});

test('every build goes to internal testing ONLY (Play review rule, 12 Dec 2026), named by its version, with the release note', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { versionCode: 58 }), OK, OK]);
  const r = await testing({ ...base, aab, version: '0.6.219', note, fetchFn: g.fetchFn, log: () => {} });
  assert.deepEqual(r, { versionCode: '58', tracks: ['internal'] });
  assert.match(g.calls[2].url, /\/upload\/.*\/edits\/e1\/bundles\?uploadType=media$/);
  assert.match(g.calls[3].url, /\/edits\/e1\/tracks\/internal$/);
  assert.deepEqual(g.body(3), { track: 'internal', releases: [{ name: '0.6.219', versionCodes: ['58'], status: 'completed', releaseNotes: [{ language: 'en-US', text: note }] }] });
  assert.match(g.calls[4].url, /\/edits\/e1:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/);
  assert.equal(g.calls.length, 5, 'no other track is touched');
  assert.ok(!g.calls.some(c => /tracks\/(alpha|beta|production|Early)/.test(c.url)));
});

test('release notes over 500 characters, or that promote, are refused before anything is sent', async () => {
  assert.match(checkNote('x'.repeat(501)), /501 characters/);
  assert.equal(checkNote('x'.repeat(500)), '');
  assert.match(checkNote('Rate the game and get free gems!'), /promotion/);
  assert.match(checkNote('Update now for the best version'), /promotion/);
  assert.equal(checkNote(note), '');
  const g = fakeGoogle([]);
  await assert.rejects(testing({ ...base, aab, version: '0.6.219', note: 'y'.repeat(600), fetchFn: g.fetchFn }), /Google allows 500/);
  assert.equal(g.calls.length, 0);
});

test('production needs the version typed back the same, before Google is even asked', async () => {
  const g = fakeGoogle([]);
  await assert.rejects(production({ ...base, version: '0.6.219', typed: '0.6.218', note, fetchFn: g.fetchFn }), /not typed back the same/);
  await assert.rejects(production({ ...base, version: '0.6.219', note, fetchFn: g.fetchFn }), /not typed back/);
  await assert.rejects(production({ ...base, version: 'latest', typed: 'latest', note, fetchFn: g.fetchFn }), /Give the version/);
  assert.equal(g.calls.length, 0);
});

// A tiny .aab (zip) with a manifest and a DEX file holding the given text, stored or deflated like real bundles
function fakeAab(manifest, dex, deflate = true) {
  const files = [['base/manifest/AndroidManifest.xml', Buffer.from(manifest, 'latin1')], ['base/dex/classes.dex', Buffer.from(dex, 'latin1')]];
  const locals = [], centrals = []; let off = 0;
  for (const [name, data] of files) {
    const body = deflate ? zlib.deflateRawSync(data) : data, n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, body); centrals.push(ch, n); off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const CLEAN = fakeAab('\x0aandroid.permission.INTERNET\x12com.android.vending.BILLING\x0aandroid.permission.USE_CREDENTIALS', 'Lcom/getcapacitor/Bridge;Lcom/android/billingclient/api/BillingClient;');
const ALL = { syncWithProduction: false, countries: Array.from({ length: 170 }, (_, i) => ({ countryCode: 'C' + i })) };
const closedRel = { releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed', releaseNotes: [{ language: 'en-US', text: note }] }] };

test('SPEC-134: the app file check finds AD_ID, location, Bluetooth, Facebook and ads code, and lists the permissions', () => {
  const ok = bundleCheck(CLEAN);
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.permissions, ['android.permission.INTERNET', 'android.permission.USE_CREDENTIALS', 'com.android.vending.BILLING'].filter(p => /permission/.test(p)));
  assert.deepEqual(bundleCheck(fakeAab('com.google.android.gms.permission.AD_ID', '', false)).problems, ['the advertising ID permission (AD_ID)']);
  assert.deepEqual(bundleCheck(fakeAab('android.permission.ACCESS_COARSE_LOCATION android.permission.BLUETOOTH_CONNECT', '')).problems, ['a location permission', 'a Bluetooth permission']);
  assert.deepEqual(bundleCheck(fakeAab('', 'Lcom/facebook/login/LoginManager;')).problems, ["Facebook's SDK"]);
  assert.deepEqual(bundleCheck(fakeAab('', 'Lcom/google/android/gms/ads/identifier/AdvertisingIdClient;')).problems, ["Google's ads or advertising ID library"]);
  assert.throws(() => bundleCheck(Buffer.from('not a zip')), /not a zip/);
});

test('SPEC-134: open testing means every country (or the same as production), set once in Play Console', () => {
  assert.equal(countriesProblem(ALL, { countries: ALL.countries }), '');
  assert.equal(countriesProblem({ syncWithProduction: true }, null), '');
  assert.match(countriesProblem({ countries: [{ countryCode: 'CA' }] }, ALL), /available in 1 countries \(production: 170\)/);
  assert.match(countriesProblem({ countries: [] }, null), /Countries\/regions, add all/);
});

test('SPEC-134: opentest moves the closed-testing build to the beta track, after the version typed twice and the app file check', async () => {
  const g0 = fakeGoogle([]);
  await assert.rejects(opentest({ ...base, version: '0.6.260', typed: '0.6.259', note, aab: CLEAN, fetchFn: g0.fetchFn }), /not typed back the same/);
  await assert.rejects(opentest({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: null, fetchFn: g0.fetchFn }), /app file of 0\.6\.260 was not found/);
  await assert.rejects(opentest({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: fakeAab('com.google.android.gms.permission.AD_ID', ''), fetchFn: g0.fetchFn }), /AD_ID.*Families policy/);
  assert.equal(g0.calls.length, 0);
  const g = fakeGoogle([TOK, EDIT, reply(200, closedRel), OK, reply(200, ALL), reply(200, ALL), OK]);
  const r = await opentest({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g.fetchFn });
  assert.equal(r.versionCode, '130');
  assert.equal(r.countries, 170);
  assert.match(g.calls[3].url, /\/edits\/e1\/tracks\/beta$/);
  assert.deepEqual(g.body(3), { track: 'beta', releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed', releaseNotes: closedRel.releases[0].releaseNotes }] });
  assert.match(g.calls[4].url, /countryAvailability\/beta$/);
  assert.ok(!g.calls.some(c => /\/bundles/.test(c.url)), 'nothing is uploaded again');
  assert.match(g.calls[6].url, /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/);
});

test('SPEC-134: opentest is not saved when open testing does not reach every country, or the version is not on closed testing', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, closedRel), OK, reply(200, { countries: [{ countryCode: 'CA' }] }), reply(200, ALL), OK]);
  await assert.rejects(opentest({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g.fetchFn }), /available in 1 countries.*not touched/);
  assert.equal(g.calls.at(-1).method, 'DELETE');
  assert.ok(!g.calls.some(c => /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/.test(c.url)));
  const g2 = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), OK]);
  await assert.rejects(opentest({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g2.fetchFn }), /not on closed testing/);
});

test('SPEC-135: the first production release refuses a version on Early access for less than 7 days, and says from when; accepts it after', async () => {
  const since = new Date('2026-12-11T15:00:00Z');
  const onEarly = (v, t) => t === 'early access' ? since : null;
  const g0 = fakeGoogle([]);
  await assert.rejects(production({ ...base, version: '0.6.260', typed: '0.6.260', note, fetchFn: g0.fetchFn }), /no Early access or open testing start/);
  assert.equal(g0.calls.length, 0);
  const gShort = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), OK]);
  await assert.rejects(production({ ...base, version: '0.6.260', typed: '0.6.260', note, openedFor: onEarly, now: new Date('2026-12-17T15:00:00Z'), fetchFn: gShort.fetchFn }),
    /on early access since 2026-12-11 \(6\.0 days\); production needs 7 days, so from 2026-12-18/);
  assert.equal(gShort.calls.at(-1).method, 'DELETE');
  // days on open testing do not count for the first production release
  const gOpen = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), OK]);
  await assert.rejects(production({ ...base, version: '0.6.260', typed: '0.6.260', note, openedFor: (v, t) => t === 'open testing' ? since : null, now: new Date('2026-12-30T00:00:00Z'), fetchFn: gOpen.fetchFn }), /no early access start/);
  const early = { releases: [{ ...closedRel.releases[0] }] };
  const s2 = { ...settings, earlyTrack: 'Early access' };
  const g = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), reply(200, early), OK, OK]);
  const r = await production({ ...base, settings: s2, version: '0.6.260', typed: '0.6.260', note, openedFor: onEarly, now: new Date('2026-12-18T15:01:00Z'), fetchFn: g.fetchFn });
  assert.match(g.calls[3].url, /tracks\/Early%20access$/);
  assert.equal(r.openSince, '2026-12-11');
  assert.equal(r.stage, 'early access');
  assert.equal(r.first, true);
  assert.equal(r.share, '100%');
  assert.deepEqual(g.body(4), { track: 'production', releases: [{ name: '0.6.260', versionCodes: ['130'], releaseNotes: early.releases[0].releaseNotes, status: 'completed' }] });
});

test('SPEC-135: Early access released by hand: the first production release takes the same build from closed testing', async () => {
  const since = new Date('2026-12-11T15:00:00Z');
  const g = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), reply(200, closedRel), OK, OK]);
  const r = await production({ ...base, version: '0.6.260', typed: '0.6.260', note, openedFor: (v, t) => t === 'early access' ? since : null, now: new Date('2026-12-19T00:00:00Z'), fetchFn: g.fetchFn });
  assert.match(g.calls[3].url, /tracks\/alpha$/);
  assert.equal(r.versionCode, '130');
  assert.match(g.calls[5].url, /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/);
});

test('SPEC-135: earlyaccess moves the closed-testing build to the Early access track, every country, after the version typed twice and the app file check', async () => {
  const s2 = { ...settings, earlyTrack: 'Early access' };
  const g0 = fakeGoogle([]);
  await assert.rejects(earlyaccess({ ...base, settings: s2, version: '0.6.260', typed: '0.6.259', note, aab: CLEAN, fetchFn: g0.fetchFn }), /not typed back the same/);
  await assert.rejects(earlyaccess({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g0.fetchFn }), /track's name is not in .*earlyTrack/);
  await assert.rejects(earlyaccess({ ...base, settings: s2, version: '0.6.260', typed: '0.6.260', note, aab: fakeAab('android.permission.ACCESS_FINE_LOCATION', ''), fetchFn: g0.fetchFn }), /location permission.*Families policy/);
  assert.equal(g0.calls.length, 0);
  const LIST = reply(200, { tracks: [{ track: 'internal' }, { track: 'alpha' }, { track: 'Early access' }, { track: 'production' }] });
  const g = fakeGoogle([TOK, EDIT, LIST, reply(200, closedRel), OK, reply(200, ALL), OK]);
  const r = await earlyaccess({ ...base, settings: s2, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g.fetchFn });
  assert.equal(r.versionCode, '130');
  assert.match(g.calls[4].url, /\/edits\/e1\/tracks\/Early%20access$/);
  assert.deepEqual(g.body(4), { track: 'Early access', releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed', releaseNotes: closedRel.releases[0].releaseNotes }] });
  assert.match(g.calls[5].url, /countryAvailability\/Early%20access$/);
  assert.ok(!g.calls.some(c => /\/bundles/.test(c.url)), 'nothing is uploaded again');
  assert.match(g.calls[6].url, /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/);
});

test('SPEC-135: earlyaccess says plainly when Google does not list the track (release by hand), and saves nothing short of every country', async () => {
  const s2 = { ...settings, earlyTrack: 'Early access' };
  const g = fakeGoogle([TOK, EDIT, reply(200, { tracks: [{ track: 'internal' }, { track: 'alpha' }] }), OK]);
  await assert.rejects(earlyaccess({ ...base, settings: s2, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g.fetchFn }), /does not list the track "Early access".*Add from library/);
  assert.equal(g.calls.at(-1).method, 'DELETE');
  const LIST = reply(200, { tracks: [{ track: 'Early access' }] });
  const g2 = fakeGoogle([TOK, EDIT, LIST, reply(200, closedRel), OK, reply(200, { countries: [{ countryCode: 'CA' }] }), OK]);
  await assert.rejects(earlyaccess({ ...base, settings: s2, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, fetchFn: g2.fetchFn }), /Early access is available in 1 countries.*not touched/);
  assert.ok(!g2.calls.some(c => /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/.test(c.url)));
  assert.deepEqual(checkSettings({ ...settings, earlyTrack: 'Early access' }), []);
  assert.deepEqual(checkSettings({ ...settings, earlyTrack: null }), []);
  assert.match(checkSettings({ ...settings, earlyTrack: 'x/y?' }).join(), /earlyTrack/);
});

test('production: later releases start at 20% (inProgress); refused when not on open testing now or another is rolling out', async () => {
  const since = new Date('2026-12-01T00:00:00Z'), now = new Date('2026-12-20T00:00:00Z');
  const onOpen = (v, t) => t === 'open testing' ? since : null;
  const live = reply(200, { releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed' }] });
  const open = { releases: [{ name: '0.6.270', versionCodes: ['140'], status: 'completed', releaseNotes: [{ language: 'en-US', text: note }] }] };
  const g = fakeGoogle([TOK, EDIT, live, reply(200, open), OK, OK]);
  const r = await production({ ...base, version: '0.6.270', typed: '0.6.270', note, openedFor: onOpen, now, fetchFn: g.fetchFn });
  assert.match(g.calls[3].url, /tracks\/beta$/);
  assert.equal(r.share, '20%');
  assert.equal(r.stage, 'open testing');
  assert.deepEqual(g.body(4).releases[0], { name: '0.6.270', versionCodes: ['140'], releaseNotes: open.releases[0].releaseNotes, status: 'inProgress', userFraction: 0.2 });
  const g1 = fakeGoogle([TOK, EDIT, live, reply(200, { releases: [] }), OK]);
  await assert.rejects(production({ ...base, version: '0.6.270', typed: '0.6.270', note, openedFor: onOpen, now, fetchFn: g1.fetchFn }), /not on open testing now/);
  assert.equal(g1.calls[4].method, 'DELETE');
  const g2 = fakeGoogle([TOK, EDIT, reply(200, { releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed' }, { name: '0.6.265', versionCodes: ['135'], status: 'inProgress', userFraction: 0.2 }] }), reply(200, open), OK]);
  await assert.rejects(production({ ...base, version: '0.6.270', typed: '0.6.270', note, openedFor: onOpen, now, fetchFn: g2.fetchFn }), /0\.6\.265 is still rolling out/);
  // days on Early access do not count for an update
  const g3 = fakeGoogle([TOK, EDIT, live, OK]);
  await assert.rejects(production({ ...base, version: '0.6.270', typed: '0.6.270', note, openedFor: (v, t) => t === 'early access' ? since : null, now, fetchFn: g3.fetchFn }), /no open testing start/);
});

test('SPEC-134: the open testing start is the first OK open testing line of that version in the log', () => {
  const L = (when, v, track, result) => logLine({ when: new Date(when), by: 'github', version: v, track, share: '100%', result });
  const log = [L('2026-12-11T10:00:00Z', '0.6.260', 'open testing', 'STOPPED: countries'), L('2026-12-11T15:00:00Z', '0.6.260', 'open testing', 'OK'),
    L('2026-12-12T15:00:00Z', '0.6.260', 'open testing', 'OK'), L('2026-12-11T09:00:00Z', '0.6.260', 'internal+alpha', 'OK')].join('\n');
  assert.equal(openedAt(log, '0.6.260').toISOString(), '2026-12-11T15:00:00.000Z');
  assert.equal(openedAt(log, '0.6.261'), null);
  const hand = L('2026-12-12T18:00:00Z', '0.6.259', 'early access', 'OK (by hand in Play Console)');
  assert.equal(openedAt(hand, '0.6.259', 'early access').toISOString(), '2026-12-12T18:00:00.000Z');
  assert.equal(openedAt(hand, '0.6.259'), null);
});

test('pause halts, resume continues, complete puts it on 100% only after the wait (or early)', async () => {
  const rolling = st => reply(200, { releases: [{ name: '0.6.219', versionCodes: ['58'], status: st, userFraction: 0.2 }] });
  let g = fakeGoogle([TOK, EDIT, rolling('inProgress'), OK, OK]);
  assert.equal((await rollout({ ...base, action: 'pause', fetchFn: g.fetchFn })).status, 'halted');
  assert.equal(g.body(3).releases[0].status, 'halted');
  assert.equal(g.body(3).releases[0].userFraction, 0.2);
  g = fakeGoogle([TOK, EDIT, rolling('halted'), OK, OK]);
  assert.equal((await rollout({ ...base, action: 'resume', fetchFn: g.fetchFn })).status, 'inProgress');
  const started = new Date('2026-12-10T12:00:00Z');
  g = fakeGoogle([TOK, EDIT, rolling('inProgress'), OK]);
  await assert.rejects(rollout({ ...base, action: 'complete', startedFor: () => started, now: new Date('2026-12-11T12:00:00Z'), fetchFn: g.fetchFn }), /1\.0 days ago; the wait is 2 days/);
  g = fakeGoogle([TOK, EDIT, rolling('inProgress'), OK, OK]);
  const r = await rollout({ ...base, action: 'complete', startedFor: () => started, now: new Date('2026-12-12T13:00:00Z'), fetchFn: g.fetchFn });
  assert.equal(r.share, '100%');
  assert.deepEqual(g.body(3).releases[0], { name: '0.6.219', versionCodes: ['58'], status: 'completed' });
  g = fakeGoogle([TOK, EDIT, rolling('inProgress'), OK, OK]);
  assert.equal((await rollout({ ...base, action: 'complete', early: true, fetchFn: g.fetchFn })).share, '100%');
});

test('an edit thrown away by Google (Play Console changed at the same time) stops at once, with no retry', async () => {
  let commits = 0;
  const g = fakeGoogle([TOK, EDIT, reply(200, { releases: [{ name: '0.6.219', status: 'inProgress', userFraction: 0.2 }] }), OK,
    () => { commits++; return reply(400, { error: { message: 'This Edit has been deleted.' } }); }, OK]);
  const err = await rollout({ ...base, action: 'pause', fetchFn: g.fetchFn }).catch(e => e);
  assert.ok(err instanceof PlayError && err.editLost);
  assert.match(err.hint, /threw this change away/);
  assert.equal(commits, 1);
  assert.ok(new PlayError('x', 409, 'Conflict').editLost);
  assert.ok(!new PlayError('x', 403, 'The caller does not have permission').editLost);
});

test('the purchases account is never used for releases', async () => {
  await assert.rejects(status({ ...base, key: { ...key, client_email: 'drenerics-purchases@drenerics-play.iam.gserviceaccount.com' }, fetchFn: fakeGoogle([]).fetchFn }), /purchases account/);
});

test('store words come from STORE_LISTING.md text blocks, within Google\'s limits', () => {
  const md = '# x\n\n## Title\n\n```text\nAdventurers of Drenerics\n```\n\n## Short description\n\n```text\nDig and build.\n```\n\n## Full description\n\n```text\nLine one.\n\nLine two.\n```\n';
  const { words, bad } = parseListing(md);
  assert.deepEqual(words, { title: 'Adventurers of Drenerics', shortDescription: 'Dig and build.', fullDescription: 'Line one.\n\nLine two.' });
  assert.deepEqual(bad, []);
  assert.match(parseListing(md.replace('Adventurers of Drenerics', 'A'.repeat(31))).bad.join(), /title is 31/);
  assert.match(parseListing('# nothing').bad.join(), /title is missing/);
});

test('the real STORE_LISTING.md and pictures of the game parse (when the game folder is beside the tests)', { skip: !process.env.DRENERICS_GAME_DIR }, () => {
  const g = process.env.DRENERICS_GAME_DIR;
  assert.deepEqual(parseListing(fs.readFileSync(path.join(g, 'docs/STORE_LISTING.md'), 'utf8')).bad, []);
  const k = pictureKinds(fs.readdirSync(path.join(g, 'assets/store/listing')));
  assert.equal(k.featureGraphic.length, 1);
  assert.ok(k.phoneScreenshots.length >= 2 && k.phoneScreenshots.length <= 8);
});

test('pictures: feature graphic, phone and tablet screenshots, in name order', () => {
  assert.deepEqual(pictureKinds(['phone-02.png', 'README.md', 'tablet-01.png', 'feature-graphic.png', 'phone-01.png']),
    { featureGraphic: ['feature-graphic.png'], phoneScreenshots: ['phone-01.png', 'phone-02.png'], tenInchScreenshots: ['tablet-01.png'] });
});

test('listing checks the language exists, replaces each kind of picture and saves (only when pictures are given)', async () => {
  const pics = { featureGraphic: [{ name: 'feature-graphic.png', bytes: Buffer.from('p') }], phoneScreenshots: [], tenInchScreenshots: [] };
  const g = fakeGoogle([TOK, EDIT, reply(200, { listings: [{ language: 'en-US' }] }), OK, OK, OK, OK]);
  await listing({ ...base, words: { title: 'T', shortDescription: 'S', fullDescription: 'F' }, pictures: pics, fetchFn: g.fetchFn, log: () => {} });
  assert.deepEqual(g.calls.slice(2).map(c => c.method), ['GET', 'PUT', 'DELETE', 'POST', 'POST']);
  assert.match(g.calls[5].url, /\/upload\/.*listings\/en-US\/featureGraphic\?uploadType=media$/);
  const g2 = fakeGoogle([TOK, EDIT, reply(200, { listings: [{ language: 'en-GB' }] }), OK]);
  await assert.rejects(listing({ ...base, words: {}, pictures: pics, fetchFn: g2.fetchFn }), /no en-US listing/);
});

// ---- SPEC-153 (11 Dec 2026): listing sends words only; pictures need --pictures, the check and SEND PICTURES ----
test('SPEC-153 done when 5: listing without pictures sends the words and makes no image call at all', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { listings: [{ language: 'en-US' }] }), OK, OK]);
  const r = await listing({ ...base, words: { title: 'T', shortDescription: 'S', fullDescription: 'F' }, fetchFn: g.fetchFn, log: () => {} });
  assert.equal(r.pictures, 0);
  assert.deepEqual(g.calls.slice(2).map(c => c.method), ['GET', 'PUT', 'POST']);
  assert.match(g.calls[3].url, /\/listings\/en-US$/);
  assert.match(g.calls[4].url, /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/);
  for (const c of g.calls) assert.doesNotMatch(c.url, /featureGraphic|Screenshots|\/upload\//, 'no picture call: ' + c.url);
});

test('SPEC-153: the words after listing: pictures only when asked, SEND PICTURES typed exactly, old pictures only when allowed', () => {
  assert.deepEqual(listingArgs([]), { pictures: false, oldOk: false, typed: '' });
  assert.deepEqual(listingArgs(['--pictures']), { pictures: true, oldOk: false, typed: '' });
  assert.deepEqual(listingArgs(['pictures', 'SEND', 'PICTURES']), { pictures: true, oldOk: false, typed: 'SEND PICTURES' });   // from GitHub (no dashes pass the watcher)
  assert.deepEqual(listingArgs(['--pictures', 'SEND', 'PICTURES', '--old-pictures-ok']), { pictures: true, oldOk: true, typed: 'SEND PICTURES' });
  assert.equal(listingArgs(['pictures', 'oldpicturesok']).oldOk, true);
  assert.equal(SEND_WORDS, 'SEND PICTURES');
  assert.notEqual(listingArgs(['pictures', 'send', 'pictures']).typed, SEND_WORDS, 'lower case is not the typed yes');
  assert.ok(versionAtLeast('0.6.304', '0.6.304') && versionAtLeast('0.6.310', '0.6.304') && versionAtLeast('0.7.1', '0.6.399'));
  assert.ok(!versionAtLeast('0.6.300', '0.6.304') && !versionAtLeast('0.6.99', '0.6.100'));
});

// A pictures folder as store-shots.mjs leaves it: 8 phone, 4 tablet, the feature graphic, the contact sheet and shots.json
function picturesFolder(change = () => {}) {
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const art = Buffer.from('wand hero art');
  const names = ['phone-01-castle', 'phone-02-catapult', 'phone-03-fireball', 'phone-04-blacksmith', 'phone-05-learn', 'phone-06-hero', 'phone-07-together', 'phone-08-parents',
    'tablet-01-castle', 'tablet-02-catapult', 'tablet-05-learn', 'tablet-08-parents'].map(n => n + '.png');
  const bytes = new Map([...names, 'feature-graphic.png', 'contact-sheet.png'].map(n => [n, Buffer.from('png ' + n)]));
  const kind = n => /castle|catapult|fireball|together/.test(n) ? 'world' : /hero/.test(n) ? 'maker' : 'panel';
  const S = { game: '0.6.304', pictures: [
    ...names.map(n => ({ file: n, sha256: sha(bytes.get(n)), kind: kind(n), box: 0, min3d: /together/.test(n) ? 2 : 1,
      heroes: kind(n) === 'panel' ? [] : /together/.test(n) ? [{ model: 'hero-knight', share: 0.3 }, { model: 'hero-mage', share: 0.28 }] : [{ model: 'hero-ranger', share: 0.31 }] })),
    { file: 'feature-graphic.png', sha256: sha(bytes.get('feature-graphic.png')), kind: 'feature', art: sha(art), heroes: [], box: 0 }] };
  const o = { S, bytes, art, version: '0.6.304', oldOk: false };
  change(o);
  return { files: [...o.bytes.keys(), 'README.md', 'shots.json'], readFile: n => o.bytes.get(n), shots: o.S === null ? null : JSON.stringify(o.S), art: o.art, version: o.version, oldOk: o.oldOk };
}
test('SPEC-153 part B: the picture check passes a good folder', () => {
  assert.deepEqual(checkPictures(picturesFolder()), []);
});
test('SPEC-153 done when 4: the check fails on the box hero, a small or missing 3D hero, changed or unlisted pictures, old art, an old game version', () => {
  const fails = (change, re) => { const p = checkPictures(picturesFolder(change)); assert.ok(p.some(x => re.test(x)), re + ' in ' + JSON.stringify(p)); };
  fails(o => { o.S.pictures[0].box = 1; }, /phone-01-castle\.png: shows the old box hero/);
  fails(o => { o.S.pictures[2].heroes = []; }, /phone-03-fireball\.png: 0 3D heroes on screen, needs 1/);
  fails(o => { o.S.pictures[2].heroes[0].share = 0.12; }, /phone-03-fireball\.png: the 3D hero is 12% of the height, needs 20%/);
  fails(o => { o.S.pictures[6].heroes.pop(); }, /phone-07-together\.png: 1 3D hero on screen, needs 2/);
  fails(o => { o.S.pictures[5].heroes = []; }, /phone-06-hero\.png: the 3D hero is not in Make your hero/);
  fails(o => { o.bytes.set('phone-04-blacksmith.png', Buffer.from('an older picture')); }, /phone-04-blacksmith\.png: changed after the check/);
  fails(o => { o.bytes.set('phone-09-extra.png', Buffer.from('x')); }, /Google needs 2 to 8 phone pictures; there are 9/);
  fails(o => { o.S.pictures = o.S.pictures.filter(r => r.file !== 'tablet-01-castle.png'); }, /tablet-01-castle\.png: not in shots\.json/);
  fails(o => { o.art = Buffer.from('new wand hero art'); }, /feature-graphic\.png: made from older wand hero art/);
  fails(o => { o.bytes.delete('contact-sheet.png'); }, /contact-sheet\.png is missing/);
  fails(o => { o.S = null; }, /shots\.json is missing/);
  fails(o => { o.version = '0.6.310'; }, /made from game 0\.6\.304, older than 0\.6\.310/);
  assert.deepEqual(checkPictures(picturesFolder(o => { o.version = '0.6.310'; o.oldOk = true; })), [], '--old-pictures-ok lets older pictures go');
});
test('SPEC-153: the command line never sends a picture without --pictures, the check and the typed SEND PICTURES', () => {
  const src = fs.readFileSync(new URL('../play-release.mjs', import.meta.url), 'utf8');
  const cli = src.slice(src.indexOf("} else if (cmd === 'listing') {"), src.indexOf("} else if (cmd === 'datasafety') {"));
  assert.match(cli, /if \(!ask\.pictures\) \{[\s\S]*?await listing\(\{ \.\.\.base, words \}\)/, 'words only without --pictures');
  assert.ok(cli.indexOf('checkPictures(') < cli.indexOf('typed !== SEND_WORDS') && cli.indexOf('typed !== SEND_WORDS') < cli.indexOf('await listing({ ...base, words, pictures })'), 'check, then the typed words, then the send');
  assert.match(cli, /if \(problems\.length\) throw/);
  assert.match(cli, /pictures made from game \$\{S\.game\}/, 'the log line says the pictures\' game version');
});

test('Data safety is sent only from Play Console\'s CSV export with answers', async () => {
  const head = 'Question ID (machine readable),Response ID (machine readable),Response value,Answer requirement,Human-friendly question label';
  assert.match(checkSafety(''), /not Play Console/);
  assert.match(checkSafety(head + '\n'), /no answers yet/);
  assert.equal(checkSafety(head + '\nPSL_DATA_COLLECTION_COLLECTS_PERSONAL_DATA,,true,REQUIRED,x\n'), '');
  const g = fakeGoogle([TOK, OK]);
  await dataSafety({ ...base, csv: head + '\nA,,true,REQUIRED,x', fetchFn: g.fetchFn });
  assert.match(g.calls[1].url, /\/applications\/com\.example\.app\/dataSafety$/);
  assert.ok(JSON.parse(g.calls[1].body).safetyLabels.startsWith('Question ID'));
});

test('settings are checked; the log line has date, who, version, track, share and result; the start of a rollout is found', () => {
  assert.deepEqual(checkSettings(settings), []);
  assert.equal(checkSettings({ ...settings, firstFraction: 1, testingTracks: ['production'] }).length, 2);
  assert.match(checkSettings({ ...settings, openDays: -1 }).join(), /openDays/);
  const { openDays, ...older } = settings;
  assert.deepEqual(checkSettings(older), [], 'a game folder without openDays still works (the tool uses 7)');
  const line = logLine({ when: new Date('2026-12-10T12:00:00Z'), by: 'github', version: '0.6.219', track: 'production', share: '20%', result: 'OK' });
  assert.equal(line, '| 2026-12-10 12:00Z | github | 0.6.219 | production | 20% | OK |');
  const log = line + '\n' + logLine({ when: new Date('2026-12-11T12:00:00Z'), by: 'github', version: '0.6.219', track: 'production', share: '-', result: 'STOPPED: x' });
  assert.equal(startedAt(log, '0.6.219').toISOString(), '2026-12-10T12:00:00.000Z');
  assert.equal(startedAt(log, '0.6.220'), null);
});

test('status reads the tracks and saves nothing', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { releases: [{ name: '0.6.219', versionCodes: ['58'], status: 'completed' }] }), reply(404, {}), reply(200, { releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed' }] }), reply(200, { releases: [] }), OK]);
  const r = await status({ ...base, fetchFn: g.fetchFn });
  assert.equal(r.internal, '0.6.219 (58) completed');
  assert.equal(r.alpha, 'nothing');
  assert.equal(r.beta, '0.6.260 (130) completed');
  assert.deepEqual(r.tracks, []);
  assert.equal(g.calls.at(-1).method, 'DELETE');
  const g2 = fakeGoogle([TOK, EDIT, OK, OK, OK, OK, reply(200, { tracks: [{ track: 'production' }, { track: 'Early access' }] }), OK]);
  assert.deepEqual((await status({ ...base, fetchFn: g2.fetchFn })).tracks, ['production', 'Early access']);
});

// ---- The Play review rule (the PM, 12 Dec 2026): on 11 Dec nine releases in 70 minutes restarted Google's review nine times ----
const IN_REVIEW = reply(400, { error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Changes are already in review.', details: [{ reason: 'CHANGES_ALREADY_IN_REVIEW' }] } });
const internalRel = { releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed', releaseNotes: [{ language: 'en-US', text: note }] }] };
const sent = { when: new Date('2026-12-12T15:00:00Z'), version: '0.6.259', track: 'closed testing' };

test('review rule 1: every save asks Google to refuse it while a review is in progress; an override lets Google cancel it', () => {
  assert.equal(commitQuery(null), '?changesInReviewBehavior=ERROR_IF_IN_REVIEW');
  assert.equal(commitQuery('crash'), '?changesInReviewBehavior=CANCEL_IN_REVIEW_AND_SUBMIT');
});

test('review rule 1: a review in progress stops the send (queued), closes the edit, is never retried and changes nothing', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { versionCode: 58 }), OK, IN_REVIEW, OK]);
  await assert.rejects(testing({ ...base, aab, version: '0.6.219', note, fetchFn: g.fetchFn, log: () => {} }),
    e => e instanceof ReviewRunning && e.queued && /review is in progress.*build 0\.6\.219 for internal testing was not sent/.test(e.message));
  assert.equal(g.calls.length, 6, 'no retry');
  assert.equal(g.calls[5].method, 'DELETE');
  const g2 = fakeGoogle([TOK, EDIT, reply(200, internalRel), OK, IN_REVIEW, OK]);
  await assert.rejects(closed({ ...base, version: '0.6.260', typed: '0.6.260', note, fetchFn: g2.fetchFn }), ReviewRunning);
  assert.match(g2.calls[4].url, /ERROR_IF_IN_REVIEW$/);
  assert.equal(g2.calls[5].method, 'DELETE');
});

test('review rule 2: closed testing takes the build from internal testing, typed twice, alpha only, and saves without cancelling a review', async () => {
  const g0 = fakeGoogle([]);
  await assert.rejects(closed({ ...base, version: '0.6.260', typed: '0.6.259', note, fetchFn: g0.fetchFn }), /not typed back the same/);
  assert.equal(g0.calls.length, 0);
  const g = fakeGoogle([TOK, EDIT, reply(200, internalRel), OK, OK]);
  const r = await closed({ ...base, version: '0.6.260', typed: '0.6.260', note, fetchFn: g.fetchFn });
  assert.equal(r.versionCode, '130');
  assert.match(g.calls[2].url, /tracks\/internal$/);
  assert.equal(g.calls[2].method, 'GET');
  assert.match(g.calls[3].url, /tracks\/alpha$/);
  assert.deepEqual(g.body(3), { track: 'alpha', releases: [{ name: '0.6.260', versionCodes: ['130'], status: 'completed', releaseNotes: internalRel.releases[0].releaseNotes }] });
  assert.ok(!g.calls.some(c => /\/bundles/.test(c.url)), 'nothing is uploaded again');
  assert.match(g.calls[4].url, /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW$/);
  const g2 = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), OK]);
  await assert.rejects(closed({ ...base, version: '0.6.260', typed: '0.6.260', note, fetchFn: g2.fetchFn }), /not on internal testing/);
});

test('review rule 2: closed testing, Early access, open testing and production get one send a Toronto day, refused before Google is asked', async () => {
  const g = fakeGoogle([]);
  const s2 = { ...settings, earlyTrack: 'Early access' };
  await assert.rejects(closed({ ...base, version: '0.6.260', typed: '0.6.260', note, sentToday: sent, fetchFn: g.fetchFn }), /0\.6\.259 already went to closed testing today.*at most one send a Toronto day.*Nothing was sent/);
  await assert.rejects(earlyaccess({ ...base, settings: s2, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, sentToday: sent, fetchFn: g.fetchFn }), /Early access gets at most one send/);
  await assert.rejects(opentest({ ...base, version: '0.6.260', typed: '0.6.260', note, aab: CLEAN, sentToday: sent, fetchFn: g.fetchFn }), /open testing gets at most one send/);
  await assert.rejects(production({ ...base, version: '0.6.260', typed: '0.6.260', note, openedFor: () => new Date('2026-12-01'), sentToday: sent, fetchFn: g.fetchFn }), /production gets at most one send/);
  assert.equal(g.calls.length, 0);
});

test('review rule 2: the day\'s reviewed send is read from the log by Toronto day; internal, rollout steps and stopped or queued lines do not count', () => {
  const L = (when, v, track, result) => logLine({ when: new Date(when), by: 'github', version: v, track, share: '100%', result });
  const log = [
    L('2026-12-11T20:19:00Z', '0.6.300', 'internal+alpha', 'OK'),          // an old automatic line (internal and closed together)
    L('2026-12-12T04:30:00Z', '0.6.301', 'closed testing', 'OK'),          // 11 Dec in Toronto (23:30)
    L('2026-12-12T14:00:00Z', '0.6.302', 'internal', 'OK'),
    L('2026-12-12T14:10:00Z', '0.6.302', 'closed testing', 'STOPPED: no'),
    L('2026-12-12T14:20:00Z', '0.6.302', 'closed testing', 'QUEUED: review in progress, nothing sent'),
    L('2026-12-12T14:30:00Z', '0.6.290', 'production rollout', 'OK'),
  ].join('\n');
  assert.equal(reviewedSendToday(log, new Date('2026-12-12T16:00:00Z')), null);
  const today = reviewedSendToday(log, new Date('2026-12-12T04:59:00Z'));   // still 11 Dec in Toronto
  assert.equal(today.version, '0.6.301');
  assert.equal(reviewedSendToday(log + '\n' + L('2026-12-12T15:00:00Z', '0.6.302', 'early access', 'OK'), new Date('2026-12-13T04:00:00Z')).track, 'early access');
  // a hand-made line in docs/PLAY_RELEASES.md counts too
  assert.equal(reviewedSendToday('| 2026-12-11 12:25Z | Nicola (Publish in Play Console, by hand) | 0.6.259 | early access | 100% | OK: build 121 |', new Date('2026-12-11T20:00:00Z')).version, '0.6.259');
  assert.equal(torontoDay(new Date('2026-12-12T04:59:00Z')), '2026-12-11');
});

test('review rule 3: internal testing is never in the same edit as a reviewed track', () => {
  assert.match(mixedTracks(['internal', 'alpha']), /internal testing and alpha may never be in the same edit/);
  assert.match(mixedTracks(['alpha', 'internal', 'Early access']), /same edit/);
  assert.equal(mixedTracks(['internal']), '');
  assert.equal(mixedTracks(['alpha']), '');
  assert.equal(mixedTracks([]), '');
  assert.equal(AUTO_TRACK, 'internal');
});

test('review rule 4: override crash or safety needs the release note to say so; override nicola does not; both skip the daily limit and may cancel a review', async () => {
  assert.match(reviewGate({ what: 'closed testing', override: 'crash', note }), /release note must say so/);
  assert.match(reviewGate({ what: 'closed testing', override: 'safety', note: 'Fixes a crash.' }), /the word "safety"/);
  assert.equal(reviewGate({ what: 'closed testing', override: 'crash', note: 'Fixes a crash when opening the map.', sentToday: sent }), '');
  assert.equal(reviewGate({ what: 'closed testing', override: 'nicola', note, sentToday: sent }), '');
  assert.match(reviewGate({ what: 'closed testing', override: 'please', note }), /Unknown override/);
  const crashNote = 'Fixes a crash when opening the map.';
  const g = fakeGoogle([TOK, EDIT, reply(200, internalRel), OK, OK]);
  await closed({ ...base, version: '0.6.260', typed: '0.6.260', note: crashNote, override: 'crash', sentToday: sent, fetchFn: g.fetchFn });
  assert.match(g.calls[4].url, /:commit\?changesInReviewBehavior=CANCEL_IN_REVIEW_AND_SUBMIT$/);
  const g0 = fakeGoogle([]);
  await assert.rejects(rollout({ ...base, action: 'pause', override: 'please', fetchFn: g0.fetchFn }), /Unknown override/);
  assert.equal(g0.calls.length, 0);
});

test('review rule 4: the override words are read from the laptop (--override crash) or GitHub (override crash); anything else stops', () => {
  assert.deepEqual(overrideOf(['closed', '0.6.260', '0.6.260', 'override', 'crash']), { override: 'crash', rest: ['closed', '0.6.260', '0.6.260'] });
  assert.deepEqual(overrideOf(['pause', '--override', 'SAFETY']), { override: 'safety', rest: ['pause'] });
  assert.deepEqual(overrideOf(['closed', '0.6.260', '0.6.260']), { override: null, rest: ['closed', '0.6.260', '0.6.260'] });
  assert.throws(() => overrideOf(['closed', '0.6.260', '0.6.260', 'override']), /override needs one of: crash, safety, nicola/);
  assert.throws(() => overrideOf(['closed', 'override', 'yes']), /got "yes"/);
});

test('review rule 5: no automatic send reaches closed testing or Early access (the build sends only "testing"; testing touches internal only)', () => {
  const src = fs.readFileSync(new URL('../play-release.mjs', import.meta.url), 'utf8');
  const at = src.indexOf('export async function testing('), fn = src.slice(at, src.indexOf('\n}\n', at));
  assert.ok(fn.length > 200 && !/alpha|early|beta|production|testingTracks/i.test(fn), 'testing names only internal');
  const build = new URL('../build-android.ps1', import.meta.url);
  if (fs.existsSync(build)) {
    const ps = fs.readFileSync(build, 'utf8');
    const calls = [...ps.matchAll(/& node \$release (\w+)/g)].map(m => m[1]);
    assert.deepEqual(calls, ['testing'], 'the build calls play-release.mjs only with testing');
    assert.match(ps, /\$LASTEXITCODE -eq 3/, 'a review in progress does not fall back to the old key');
  }
  const up = new URL('../upload-play.mjs', import.meta.url);
  if (fs.existsSync(up)) assert.match(fs.readFileSync(up, 'utf8'), /:commit\?changesInReviewBehavior=ERROR_IF_IN_REVIEW/, 'the old key\'s upload never cancels a review either');
});
