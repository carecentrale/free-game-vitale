// Tests for play-release.mjs (SPEC-115). Google is replaced by a stand-in, so nothing is sent anywhere.
// Run in the build tools folder:  node --test tests\play-release.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { retry, testing, production, rollout, listing, dataSafety, status, checkNote, checkSettings, checkSafety, parseListing,
  pictureKinds, startedAt, logLine, DEFAULT_KEY, PlayError } from '../play-release.mjs';
retry.sleep = async () => {};
retry.log = () => {};

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = { client_email: 'drenerics-release@example.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const settings = { firstFraction: 0.2, waitDays: 2, testingTracks: ['internal', 'alpha'], language: 'en-US' };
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

test('every build goes to internal AND closed testing in one edit, named by its version, with the release note', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { versionCode: 58 }), OK, OK, OK]);
  const r = await testing({ ...base, aab, version: '0.6.219', note, fetchFn: g.fetchFn, log: () => {} });
  assert.deepEqual(r, { versionCode: '58', tracks: ['internal', 'alpha'] });
  assert.match(g.calls[2].url, /\/upload\/.*\/edits\/e1\/bundles\?uploadType=media$/);
  for (const [i, t] of [[3, 'internal'], [4, 'alpha']]) {
    assert.match(g.calls[i].url, new RegExp(`/edits/e1/tracks/${t}$`));
    assert.deepEqual(g.body(i), { track: t, releases: [{ name: '0.6.219', versionCodes: ['58'], status: 'completed', releaseNotes: [{ language: 'en-US', text: note }] }] });
  }
  assert.match(g.calls[5].url, /\/edits\/e1:commit$/);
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

test('production puts the closed-testing build on 20% (inProgress), with its release note', async () => {
  const closed = { releases: [{ name: '0.6.219', versionCodes: ['58'], status: 'completed', releaseNotes: [{ language: 'en-US', text: note }] }] };
  const g = fakeGoogle([TOK, EDIT, reply(200, closed), reply(200, { releases: [{ name: '0.6.210', versionCodes: ['50'], status: 'completed' }] }), OK, OK]);
  const r = await production({ ...base, version: '0.6.219', typed: '0.6.219', note, fetchFn: g.fetchFn });
  assert.equal(r.share, '20%');
  assert.match(g.calls[4].url, /tracks\/production$/);
  assert.deepEqual(g.body(4), { track: 'production', releases: [{ name: '0.6.219', versionCodes: ['58'], status: 'inProgress', userFraction: 0.2, releaseNotes: closed.releases[0].releaseNotes }] });
  assert.match(g.calls[5].url, /:commit$/);
});

test('production refuses a version testers do not have, or while another version is rolling out; the edit is closed, not saved', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { releases: [] }), OK]);
  await assert.rejects(production({ ...base, version: '0.6.219', typed: '0.6.219', note, fetchFn: g.fetchFn }), /not on closed testing/);
  assert.equal(g.calls[3].method, 'DELETE');
  assert.ok(!g.calls.some(c => /:commit$/.test(c.url)));
  const g2 = fakeGoogle([TOK, EDIT, reply(200, { releases: [{ name: '0.6.219', versionCodes: ['58'] }] }), reply(200, { releases: [{ name: '0.6.215', status: 'inProgress', userFraction: 0.2 }] }), OK]);
  await assert.rejects(production({ ...base, version: '0.6.219', typed: '0.6.219', note, fetchFn: g2.fetchFn }), /0\.6\.215 is still rolling out/);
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

test('listing checks the language exists, replaces each kind of picture and saves', async () => {
  const pics = { featureGraphic: [{ name: 'feature-graphic.png', bytes: Buffer.from('p') }], phoneScreenshots: [], tenInchScreenshots: [] };
  const g = fakeGoogle([TOK, EDIT, reply(200, { listings: [{ language: 'en-US' }] }), OK, OK, OK, OK]);
  await listing({ ...base, words: { title: 'T', shortDescription: 'S', fullDescription: 'F' }, pictures: pics, fetchFn: g.fetchFn, log: () => {} });
  assert.deepEqual(g.calls.slice(2).map(c => c.method), ['GET', 'PUT', 'DELETE', 'POST', 'POST']);
  assert.match(g.calls[5].url, /\/upload\/.*listings\/en-US\/featureGraphic\?uploadType=media$/);
  const g2 = fakeGoogle([TOK, EDIT, reply(200, { listings: [{ language: 'en-GB' }] }), OK]);
  await assert.rejects(listing({ ...base, words: {}, pictures: pics, fetchFn: g2.fetchFn }), /no en-US listing/);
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
  const line = logLine({ when: new Date('2026-12-10T12:00:00Z'), by: 'github', version: '0.6.219', track: 'production', share: '20%', result: 'OK' });
  assert.equal(line, '| 2026-12-10 12:00Z | github | 0.6.219 | production | 20% | OK |');
  const log = line + '\n' + logLine({ when: new Date('2026-12-11T12:00:00Z'), by: 'github', version: '0.6.219', track: 'production', share: '-', result: 'STOPPED: x' });
  assert.equal(startedAt(log, '0.6.219').toISOString(), '2026-12-10T12:00:00.000Z');
  assert.equal(startedAt(log, '0.6.220'), null);
});

test('status reads the tracks and saves nothing', async () => {
  const g = fakeGoogle([TOK, EDIT, reply(200, { releases: [{ name: '0.6.219', versionCodes: ['58'], status: 'completed' }] }), reply(404, {}), reply(200, { releases: [] }), OK]);
  const r = await status({ ...base, fetchFn: g.fetchFn });
  assert.equal(r.internal, '0.6.219 (58) completed');
  assert.equal(r.alpha, 'nothing');
  assert.equal(g.calls.at(-1).method, 'DELETE');
});
