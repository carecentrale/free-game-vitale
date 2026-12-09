// Releases to Google Play from this PC (SPEC-115, 9 Dec 2026). Nothing to install: it uses only what comes with Node.js
// and the sign-in of upload-play.mjs. The game folder gives the version, the release note and the settings.
//
//   node play-release.mjs testing releases\drenerics-0.6.219-code58.aab   upload, then internal AND closed testing (alpha)
//   node play-release.mjs production 0.6.219 0.6.219                      production at the first step (20%): the version
//                                                                          is typed twice, the second time as the check
//   node play-release.mjs pause | resume                                  halt or continue the production rollout
//   node play-release.mjs complete [early]                                production to everyone (refused before the wait,
//                                                                          2 days, unless "early" is given)
//   node play-release.mjs listing                                         store words (docs/STORE_LISTING.md) and pictures
//                                                                          (assets/store/listing/) to the store page
//   node play-release.mjs datasafety                                      Data safety answers (docs/play/data-safety.csv)
//   node play-release.mjs status                                          what is on each track (changes nothing)
//   Options: --key <file> (else PLAY_RELEASE_KEY, else %USERPROFILE%\.drenerics\play-release.json), --by <who ran it>
//
// The key is the service account drenerics-release (release permissions only, never money). It is a secret: it is read
// here and never printed, copied or written anywhere. The purchases account drenerics-purchases is never used here.
// Every run adds a line to build-requests\play-releases.md (date, who, version, track, share, result) and ends with
// one line "PLAY DONE: ..." or "PLAY STOPPED: ...", which the build watcher posts on build-status.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeJwt, hint } from './upload-play.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/';
export const UPLOAD_API = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/';
export const DEFAULT_KEY = path.join(os.homedir(), '.drenerics', 'play-release.json');
export const SETTINGS_FILE = 'docs/play/release-settings.json';
export const NOTE_FILE = 'docs/play/release-note.txt';
export const LISTING_FILE = 'docs/STORE_LISTING.md';
export const SAFETY_FILE = 'docs/play/data-safety.csv';
export const PICTURES_DIR = 'assets/store/listing';
export const NOTE_MAX = 500;   // Google's limit for release notes, per language
// Words a release note may not use (Google's rule: no promotion and no calls to action)
export const NOTE_BANNED = /\b(free|sale|discount|offer|price|download now|install now|update now|rate us|rate the game|review us|best|top|#1|number one|limited time|hurry|buy|subscribe)\b/i;

export class PlayError extends Error {
  constructor(step, status, message) {
    super(`${step} failed (${status}): ${message}`);
    this.step = step; this.status = status; this.googleMessage = message;
    // Someone changed the app in Play Console while this ran: Google throws the edit away. Say so and stop, never retry.
    this.editLost = status === 409 || /edit.*(deleted|no longer|expired|not valid|invalid)|conflict/i.test(String(message || ''));
    this.hint = this.editLost
      ? 'Someone changed the app in Play Console while this ran, so Google threw this change away. Nothing was changed on Google Play. Run it again once Play Console is not being edited.'
      : hint(status, message);
  }
}

// Only "try again" answers (429, 500, 502, 503, 504) or a dropped connection are sent again, at most 3 times.
export const retry = { waits: [5000, 15000, 45000], sleep: ms => new Promise(r => setTimeout(r, ms)), log: console.log };
const TRY_AGAIN = new Set([429, 500, 502, 503, 504]);
async function callOnce(fetchFn, step, url, opts) {
  const res = await fetchFn(url, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
  if (!res.ok) throw new PlayError(step, res.status, data?.error?.message || data?.error_description || data?.error || text.slice(0, 500) || res.statusText);
  return data;
}
async function call(fetchFn, step, url, opts) {
  for (let attempt = 0; ; attempt++) {
    try { return await callOnce(fetchFn, step, url, opts); }
    catch (e) {
      const again = e instanceof PlayError ? TRY_AGAIN.has(e.status) && !e.editLost : true;
      if (!again || attempt >= retry.waits.length) throw e;
      retry.log(`${step}: Google did not answer properly (${e instanceof PlayError ? e.status : e.message}). Trying again in ${retry.waits[attempt] / 1000} s.`);
      await retry.sleep(retry.waits[attempt]);
    }
  }
}

// ---- Rules (no Google, no files: the tests run these) ----

export function checkSettings(s) {
  const bad = [];
  if (!(s.firstFraction > 0 && s.firstFraction < 1)) bad.push('firstFraction must be between 0 and 1 (0.2 is 20%)');
  if (!(s.waitDays >= 0)) bad.push('waitDays must be 0 or more');
  if (!Array.isArray(s.testingTracks) || !s.testingTracks.length || s.testingTracks.some(t => !['internal', 'alpha', 'beta'].includes(t))) bad.push('testingTracks lists only internal, alpha or beta');
  if (!/^[a-z]{2}-[A-Z]{2}$/.test(s.language || '')) bad.push('language is like en-US');
  return bad;
}

// The release note: refused when too long or when it promotes (never cut or reworded here)
export function checkNote(note) {
  const n = String(note || '').trim();
  if (!n) return 'The release note is empty (' + NOTE_FILE + ').';
  if (n.length > NOTE_MAX) return `The release note is ${n.length} characters; Google allows ${NOTE_MAX}. Shorten it in the game's What has changed.`;
  const m = n.match(NOTE_BANNED);
  if (m) return `The release note uses "${m[0]}": no promotion or calls to action in release notes (Google's rule).`;
  return '';
}

export const isVersion = v => /^\d+\.\d+\.\d+$/.test(String(v || ''));

// The store words from docs/STORE_LISTING.md: the first text block under each heading
export function parseListing(md) {
  const block = name => {
    const i = md.indexOf('\n## ' + name + '\n');
    if (i < 0) return null;
    const m = md.slice(i).match(/```text\r?\n([\s\S]*?)\r?\n```/);
    return m ? m[1] : null;
  };
  const words = { title: block('Title'), shortDescription: block('Short description'), fullDescription: block('Full description') };
  const bad = [];
  for (const [k, max] of [['title', 30], ['shortDescription', 80], ['fullDescription', 4000]]) {
    if (!words[k]) bad.push(`${k} is missing`);
    else if (words[k].length > max) bad.push(`${k} is ${words[k].length} characters (Google allows ${max})`);
  }
  return { words, bad };
}

// Which pictures go where on the store page (names as made by scripts/store-shots.mjs)
export function pictureKinds(files) {
  const png = files.filter(f => /\.png$/i.test(f)).sort();
  return {
    featureGraphic: png.filter(f => /^feature-graphic\.png$/i.test(f)),
    phoneScreenshots: png.filter(f => /^phone-/i.test(f)),
    tenInchScreenshots: png.filter(f => /^tablet-/i.test(f)),
  };
}

// The Data safety answers: Play Console's own CSV export, with at least one answer row
export function checkSafety(csv) {
  const lines = String(csv || '').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
  if (!lines.length || !/Question ID/i.test(lines[0])) return 'docs/play/data-safety.csv is not Play Console\'s Data safety export (its first line names "Question ID").';
  if (lines.length < 2) return 'docs/play/data-safety.csv has no answers yet: export it from Play Console (App content, Data safety, Export to CSV) once Google has approved the last change.';
  return '';
}

// The release of a version on a track (named by its version, as "testing" names them)
export const releaseOf = (track, version) => (track?.releases || []).find(r => r.name === version);
export const rolling = track => (track?.releases || []).find(r => r.status === 'inProgress' || r.status === 'halted');

// When the production rollout of a version started, from the log lines (ISO date first)
export function startedAt(logText, version) {
  let when = null;
  for (const line of String(logText || '').split(/\r?\n/)) {
    const c = line.split('|').map(x => x.trim());
    if (c.length >= 7 && c[3] === version && c[4] === 'production' && /^OK/.test(c[6]) && /%/.test(c[5]) && !/^100/.test(c[5])) when = when || c[1];
  }
  return when ? new Date(when) : null;
}

export function logLine({ when = new Date(), by, version, track, share, result }) {
  return `| ${when.toISOString().slice(0, 16).replace('T', ' ')}Z | ${by || 'unknown'} | ${version || '-'} | ${track || '-'} | ${share || '-'} | ${String(result).replace(/\|/g, '/').replace(/\s+/g, ' ')} |`;
}

// ---- Google Play ----

async function signIn(key, fetchFn) {
  if (!key?.client_email || !key?.private_key) throw new Error('The key file is not a service account key.');
  if (/drenerics-purchases@/i.test(key.client_email)) throw new Error('This is the purchases account: releases use drenerics-release only.');
  const token = (await call(fetchFn, 'Signing in', key.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: makeJwt(key) }),
  })).access_token;
  return { authorization: 'Bearer ' + token };
}

// One edit: open, do the work, commit. Nothing is published unless the commit at the end goes through.
async function inEdit({ key, packageName, fetchFn }, work) {
  const auth = await signIn(key, fetchFn);
  const json = { ...auth, 'content-type': 'application/json' };
  const app = API + encodeURIComponent(packageName);
  const edit = await call(fetchFn, 'Opening the app in Google Play', app + '/edits', { method: 'POST', headers: json, body: '{}' });
  const e = `${app}/edits/${edit.id}`;
  const ctx = {
    get: (step, p) => call(fetchFn, step, `${e}/${p}`, { method: 'GET', headers: auth }),
    put: (step, p, body) => call(fetchFn, step, `${e}/${p}`, { method: 'PUT', headers: json, body: JSON.stringify(body) }),
    del: (step, p) => call(fetchFn, step, `${e}/${p}`, { method: 'DELETE', headers: auth }),
    upload: (step, p, type, bytes) => call(fetchFn, step, `${UPLOAD_API}${encodeURIComponent(packageName)}/edits/${edit.id}/${p}?uploadType=media`, { method: 'POST', headers: { ...auth, 'content-type': type }, body: bytes }),
  };
  let out;
  try { out = await work(ctx); }
  catch (err) { await call(fetchFn, 'Closing the edit', e, { method: 'DELETE', headers: auth }).catch(() => {}); throw err; }
  if (out?.noCommit) { await call(fetchFn, 'Closing the edit', e, { method: 'DELETE', headers: auth }).catch(() => {}); return out; }
  await call(fetchFn, 'Saving the change on Google Play', `${e}:commit`, { method: 'POST', headers: auth });
  return out;
}

const notes = (language, text) => [{ language, text }];

// Every build: internal testing and closed testing (alpha), named by its version, with the version's release note
export async function testing({ key, packageName, aab, version, note, settings, fetchFn = fetch, log = console.log }) {
  if (!isVersion(version)) throw new Error('No game version found for this build.');
  const bad = checkNote(note); if (bad) throw new Error(bad);
  return inEdit({ key, packageName, fetchFn }, async ed => {
    log(`Uploading ${path.basename(aab)} (${(fs.statSync(aab).size / 1048576).toFixed(1)} MB)`);
    const bundle = await ed.upload('Uploading the app file', 'bundles', 'application/octet-stream', fs.readFileSync(aab));
    const code = String(bundle.versionCode);
    for (const track of settings.testingTracks) {
      await ed.put(`Putting build ${code} on the ${track} track`, `tracks/${track}`,
        { track, releases: [{ name: version, versionCodes: [code], status: 'completed', releaseNotes: notes(settings.language, note.trim()) }] });
    }
    return { versionCode: code, tracks: settings.testingTracks };
  });
}

// Production, first step: the version must already be on closed testing, and typed twice
export async function production({ key, packageName, version, typed, note, settings, fetchFn = fetch }) {
  if (!isVersion(version)) throw new Error('Give the version to release, for example: production 0.6.219 0.6.219');
  if (typed !== version) throw new Error(`The version was not typed back the same (${version} and ${typed || 'nothing'}). Production was not touched.`);
  const bad = checkNote(note); if (bad) throw new Error(bad);
  return inEdit({ key, packageName, fetchFn }, async ed => {
    const closed = await ed.get('Reading closed testing', 'tracks/alpha');
    const rel = releaseOf(closed, version);
    if (!rel) throw new Error(`${version} is not on closed testing. Only a version testers already have can go to production.`);
    const prod = await ed.get('Reading production', 'tracks/production');
    const now = rolling(prod);
    if (now && now.name !== version) throw new Error(`${now.name || 'Another version'} is still rolling out on production (${now.status}). Complete it first.`);
    await ed.put(`Putting ${version} on production for ${Math.round(settings.firstFraction * 100)}%`, 'tracks/production',
      { track: 'production', releases: [{ name: version, versionCodes: rel.versionCodes, status: 'inProgress', userFraction: settings.firstFraction, releaseNotes: rel.releaseNotes || notes(settings.language, note.trim()) }] });
    return { versionCode: rel.versionCodes.join(','), share: Math.round(settings.firstFraction * 100) + '%' };
  });
}

// Pause, resume and complete act on the release that is rolling out on production
export async function rollout({ key, packageName, action, early = false, startedFor = () => null, settings, now = new Date(), fetchFn = fetch }) {
  return inEdit({ key, packageName, fetchFn }, async ed => {
    const prod = await ed.get('Reading production', 'tracks/production');
    const rel = rolling(prod);
    if (!rel) throw new Error('Nothing is rolling out on production.');
    const r = { ...rel };
    if (action === 'pause') { if (r.status === 'halted') throw new Error(`${r.name} is already paused.`); r.status = 'halted'; }
    else if (action === 'resume') { if (r.status !== 'halted') throw new Error(`${r.name} is not paused.`); r.status = 'inProgress'; }
    else if (action === 'complete') {
      const since = startedFor(r.name);
      const days = since ? (now - since) / 86400000 : null;
      if (!early && (days === null || days < settings.waitDays)) throw new Error(`${r.name} started ${days === null ? 'at a time not in the log' : days.toFixed(1) + ' days ago'}; the wait is ${settings.waitDays} days. Check Android vitals, then use "complete early" only on Nicola's word.`);
      r.status = 'completed'; delete r.userFraction;
    } else throw new Error('Use pause, resume or complete.');
    await ed.put(`Production: ${action} ${r.name}`, 'tracks/production', { track: 'production', releases: [r] });
    return { version: r.name, share: r.status === 'completed' ? '100%' : Math.round((r.userFraction || 0) * 100) + '%', status: r.status };
  });
}

// Store words and pictures
export async function listing({ key, packageName, words, pictures, settings, fetchFn = fetch, log = console.log }) {
  return inEdit({ key, packageName, fetchFn }, async ed => {
    const all = await ed.get('Reading the store page', 'listings');
    const langs = (all?.listings || []).map(l => l.language);
    if (!langs.includes(settings.language)) throw new Error(`The store page has no ${settings.language} listing (it has ${langs.join(', ') || 'none'}). Check language in ${SETTINGS_FILE}.`);
    await ed.put('Sending the store words', `listings/${settings.language}`, { language: settings.language, ...words });
    for (const [kind, files] of Object.entries(pictures)) {
      if (!files.length) continue;
      await ed.del(`Removing the old ${kind}`, `listings/${settings.language}/${kind}`);
      for (const f of files) { log(`Picture ${kind}: ${path.basename(f.name)}`); await ed.upload(`Sending ${f.name}`, `listings/${settings.language}/${kind}`, 'image/png', f.bytes); }
    }
    return { pictures: Object.values(pictures).reduce((n, l) => n + l.length, 0) };
  });
}

// Data safety: its own call, not an edit
export async function dataSafety({ key, packageName, csv, fetchFn = fetch }) {
  const bad = checkSafety(csv); if (bad) throw new Error(bad);
  const auth = await signIn(key, fetchFn);
  await call(fetchFn, 'Sending the Data safety answers', `${API}${encodeURIComponent(packageName)}/dataSafety`,
    { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ safetyLabels: csv }) });
  return { sent: true };
}

export async function status({ key, packageName, fetchFn = fetch }) {
  return inEdit({ key, packageName, fetchFn }, async ed => {
    const out = {};
    for (const t of ['internal', 'alpha', 'production']) {
      const tr = await ed.get(`Reading ${t}`, `tracks/${t}`).catch(e => { if (e.status === 404) return null; throw e; });
      out[t] = (tr?.releases || []).map(r => `${r.name || '?'} (${(r.versionCodes || []).join(',')}) ${r.status}${r.userFraction ? ' ' + Math.round(r.userFraction * 100) + '%' : ''}`).join('; ') || 'nothing';
    }
    return { ...out, noCommit: true };
  });
}

// ---- Run from the command line ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const keyPath = opt('--key') || process.env.PLAY_RELEASE_KEY || DEFAULT_KEY;
  const by = opt('--by') || 'by hand';
  const [cmd, a1, a2] = args;
  const game = process.env.DRENERICS_GAME_DIR || path.join(os.homedir(), 'Desktop', 'adventurers-of-drenerics-game');
  const logFile = path.join(here, 'build-requests', 'play-releases.md');
  const read = f => fs.readFileSync(path.join(game, f), 'utf8');
  const versionNow = () => (read('build/prototype-3d-v7.html').match(/const VERSION = '([^']+)'/) || [])[1];
  const record = (version, track, share, result) => {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    if (!fs.existsSync(logFile)) fs.writeFileSync(logFile, '| When (UTC) | Who | Version | Track | Share | Result |\n|---|---|---|---|---|---|\n');
    const line = logLine({ by, version, track, share, result });
    fs.appendFileSync(logFile, line + '\n');
    return line;
  };
  const stop = (msg, version, track) => { const line = record(version, track, '-', 'STOPPED: ' + msg); console.error('\nPLAY STOPPED: ' + msg + '\nLog: ' + line); process.exit(1); };
  const done = (msg, version, track, share) => { const line = record(version, track, share, 'OK'); console.log('PLAY DONE: ' + msg + '\nLog: ' + line); };
  (async () => {
    let version = null, track = cmd;
    try {
      if (!['testing', 'production', 'pause', 'resume', 'complete', 'listing', 'datasafety', 'status'].includes(cmd)) throw new Error('Use: testing <file.aab>, production <version> <version again>, pause, resume, complete [early], listing, datasafety or status.');
      if (!fs.existsSync(keyPath)) throw new Error(`The release key was not found at ${keyPath}. Set PLAY_RELEASE_KEY to its path (the path only, never the file's contents).`);
      let key; try { key = JSON.parse(fs.readFileSync(keyPath, 'utf8')); } catch (e) { throw new Error('The release key file is not valid JSON: ' + keyPath); }
      const settings = JSON.parse(read(SETTINGS_FILE));
      const badS = checkSettings(settings); if (badS.length) throw new Error(SETTINGS_FILE + ': ' + badS.join('; '));
      const packageName = JSON.parse(read('capacitor.config.json')).appId;
      const base = { key, packageName, settings };
      if (cmd === 'testing') {
        version = versionNow(); track = settings.testingTracks.join('+');
        if (!a1 || !fs.existsSync(a1)) throw new Error('Give the .aab file: testing <file.aab>');
        const r = await testing({ ...base, aab: a1, version, note: read(NOTE_FILE) });
        console.log(`Done: build ${r.versionCode} is on the alpha track (closed testing) and the internal track.`);
        done(`${version} (build ${r.versionCode}) on ${r.tracks.join(' and ')}`, version, track, '100%');
      } else if (cmd === 'production') {
        version = a1;
        const r = await production({ ...base, version: a1, typed: a2, note: read(NOTE_FILE) });
        done(`${a1} (build ${r.versionCode}) on production for ${r.share}`, a1, 'production', r.share);
      } else if (['pause', 'resume', 'complete'].includes(cmd)) {
        track = 'production';
        const logText = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
        const r = await rollout({ ...base, action: cmd, early: a1 === 'early', startedFor: v => startedAt(logText, v) });
        version = r.version;
        done(`${r.version} on production: ${r.status}, ${r.share}`, r.version, 'production', r.share);
      } else if (cmd === 'listing') {
        track = 'store page';
        const { words, bad } = parseListing(read(LISTING_FILE)); if (bad.length) throw new Error(LISTING_FILE + ': ' + bad.join('; '));
        const dir = path.join(game, PICTURES_DIR);
        const kinds = pictureKinds(fs.readdirSync(dir));
        const pictures = Object.fromEntries(Object.entries(kinds).map(([k, l]) => [k, l.map(n => ({ name: n, bytes: fs.readFileSync(path.join(dir, n)) }))]));
        const r = await listing({ ...base, words, pictures });
        done(`store words and ${r.pictures} pictures sent`, versionNow(), track, '-');
      } else if (cmd === 'datasafety') {
        track = 'data safety';
        await dataSafety({ ...base, csv: read(SAFETY_FILE) });
        done('Data safety answers sent (Google reviews them)', versionNow(), track, '-');
      } else {
        const r = await status(base);
        console.log(`PLAY DONE: internal: ${r.internal}. closed: ${r.alpha}. production: ${r.production}.`);
      }
    } catch (e) {
      stop(e.message + (e.hint ? ' What to do: ' + e.hint : ''), version, track);
    }
  })();
}
