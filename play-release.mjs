// Releases to Google Play from this PC (SPEC-115, 9 Dec 2026). Nothing to install: it uses only what comes with Node.js
// and the sign-in of upload-play.mjs. The game folder gives the version, the release note and the settings.
//
//   node play-release.mjs testing releases\drenerics-0.6.219-code58.aab   upload, then internal testing ONLY (every build, the
//                                                                          automatic build too; Play review rule of 12 Dec 2026)
//   node play-release.mjs internal 0.6.219                                the version's app file from releases\ to internal
//                                                                          testing (a build held back while a review ran)
//   node play-release.mjs closed 0.6.219 0.6.219                          closed testing (alpha): the version's build from
//                                                                          internal testing, typed twice; at most once a
//                                                                          Toronto day, never while a review runs
//   node play-release.mjs opentest 0.6.260 0.6.260                        open testing (beta, SPEC-134): the version's build from
//                                                                          closed testing, every country, no tester cap; the
//                                                                          version is typed twice; the app file is checked first
//   node play-release.mjs earlyaccess 0.6.260 0.6.260                     Early access (SPEC-135, before the first production
//                                                                          release): the version's build from closed testing to
//                                                                          the Early access track (earlyTrack in the settings),
//                                                                          every country; typed twice; the app file is checked
//   node play-release.mjs production 0.6.260 0.6.260                      production: the first release only a version that has
//                                                                          been on Early access for openDays (7), later ones on
//                                                                          open testing for openDays; the very first production
//                                                                          release goes to everyone (Google allows no staged
//                                                                          first release), later ones start at 20%
//   node play-release.mjs pause | resume                                  halt or continue the production rollout
//   node play-release.mjs complete [early]                                production to everyone (refused before the wait,
//                                                                          2 days, unless "early" is given)
//   node play-release.mjs listing                                         store words only (docs/STORE_LISTING.md); the
//                                                                          pictures on Google Play are left as they are (SPEC-153)
//   node play-release.mjs listing --pictures                              store words AND pictures (assets/store/listing/):
//                                                                          the picture check runs first, the contact sheet
//                                                                          opens, and nothing is sent until SEND PICTURES is
//                                                                          typed (or given after --pictures). From GitHub:
//                                                                          remote-build.sh listing pictures SEND PICTURES
//                                                                          Pictures made from an older game version are
//                                                                          refused unless --old-pictures-ok (oldpicturesok)
//   node play-release.mjs datasafety                                      Data safety answers (docs/play/data-safety.csv)
//   node play-release.mjs status                                          what is on each track, and the name of every track
//                                                                          Google lists (changes nothing)
//   Options: --key <file> (else PLAY_RELEASE_KEY, else %USERPROFILE%\.drenerics\play-release.json), --by <who ran it>,
//            override crash | override safety | override nicola (see the Play review rule below)
//
// The Play review rule (the PM, 12 Dec 2026; on 11 Dec nine releases in 70 minutes restarted Google's review nine times):
//   1. Every save asks Google to refuse it if a review is in progress (changesInReviewBehavior=ERROR_IF_IN_REVIEW), so this
//      tool never cancels or restarts a review by itself. When Google refuses, nothing is sent: "PLAY QUEUED" (exit 3).
//   2. Closed testing, Early access, open testing and production: at most one send a Toronto day (the laptop's log and
//      docs/PLAY_RELEASES.md are read), so the day's builds go out as one release (the newest build has them all).
//   3. Internal testing needs no review: every build goes there, never in the same edit as another track (checked before
//      every save).
//   4. "override crash" or "override safety" (a crash or safety fix: the release note must say so) or "override nicola"
//      (Nicola said yes to restarting the review) skips 1 and 2 and lets Google cancel the review in progress.
//   5. Early access is never sent by itself: only "earlyaccess V V" on the PM's or Nicola's word.
//   6. The builder logs every send (time, tracks, version) in the CHANGELOG release section.
//
// The key is the service account drenerics-release (release permissions only, never money). It is a secret: it is read
// here and never printed, copied or written anywhere. The purchases account drenerics-purchases is never used here.
// Every run adds a line to build-requests\play-releases.md (date, who, version, track, share, result) and ends with
// one line "PLAY DONE: ..." or "PLAY STOPPED: ...", which the build watcher posts on build-status.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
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
export const SHOTS_FILE = 'assets/store/listing/shots.json';       // what store-shots.mjs saw in each picture (SPEC-153)
export const CONTACT_SHEET = 'assets/store/listing/contact-sheet.png';
export const ICON_ART = 'www/app-icon/source/icon-foreground.png';  // the wand hero of the feature graphic (SPEC-112)
export const SEND_WORDS = 'SEND PICTURES';
export const HERO_SHARE_MIN = 0.2;   // the 3D hero is at least a fifth of a game-world picture's height (SPEC-153)
export const NOTE_MAX = 500;   // Google's limit for release notes, per language
// Words a release note may not use (Google's rule: no promotion and no calls to action)
export const NOTE_BANNED = /\b(free|sale|discount|offer|price|download now|install now|update now|rate us|rate the game|review us|best|top|#1|number one|limited time|hurry|buy|subscribe)\b/i;

// ---- The Play review rule (12 Dec 2026) ----
export const AUTO_TRACK = 'internal';                     // the only track a build goes to by itself
export const OVERRIDES = ['crash', 'safety', 'nicola'];   // override words: a crash fix, a safety fix, Nicola's yes
export const REVIEW_TZ = 'America/Toronto';               // "once a day" is a Toronto day
export const REVIEWED_LOG_TRACK = /alpha|closed testing|early access|open testing|production/i;   // log tracks Google reviews
export const QUEUED_EXIT = 3;
export const torontoDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: REVIEW_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const logDate = s => { const d = new Date(String(s || '').trim().replace(' ', 'T').replace(/Z?$/, 'Z')); return isNaN(d) ? null : d; };

// The last OK send to a reviewed track on the same Toronto day as now, from the log lines (or null). Pause, resume and
// complete are not sends of a new build, so they do not count; the store page and Data safety are not tracks.
export function reviewedSendToday(logText, now = new Date()) {
  let last = null;
  for (const line of String(logText || '').split(/\r?\n/)) {
    const c = line.split('|').map(x => x.trim());
    if (c.length < 7 || !/^OK/.test(c[6]) || !REVIEWED_LOG_TRACK.test(c[4]) || /rollout/i.test(c[4])) continue;
    const d = logDate(c[1]);
    if (d && torontoDay(d) === torontoDay(now) && (!last || d > last.when)) last = { when: d, version: c[3], track: c[4] };
  }
  return last;
}

// The override words, at the laptop (--override crash) or from GitHub (override crash). Anything else after override stops.
export function overrideOf(args) {
  const a = (args || []).map(String), i = a.findIndex(x => x === 'override' || x === '--override');
  if (i < 0) return { override: null, rest: a };
  const word = (a[i + 1] || '').toLowerCase();
  if (!OVERRIDES.includes(word)) throw new Error(`override needs one of: ${OVERRIDES.join(', ')} (got "${a[i + 1] || 'nothing'}"). Nothing was sent.`);
  return { override: word, rest: a.filter((x, j) => j !== i && j !== i + 1) };
}

// Before a send to a reviewed track: '' when it may go, else why not. sentToday is reviewedSendToday's answer.
export function reviewGate({ what, override = null, note = '', sentToday = null, daily = true }) {
  if (override && !OVERRIDES.includes(override)) return `Unknown override "${override}". Nothing was sent.`;
  if ((override === 'crash' || override === 'safety') && !new RegExp(override, 'i').test(String(note)))
    return `override ${override} is for a ${override} fix, and the release note must say so (the word "${override}" in ${NOTE_FILE}). Nothing was sent.`;
  if (!override && daily && sentToday)
    return `${sentToday.version} already went to ${sentToday.track} today (${sentToday.when.toISOString().slice(0, 16).replace('T', ' ')}Z): ${what} gets at most one send a Toronto day, so Google's review is not restarted. Send tomorrow with the newest build (it carries the day's changes), or add override crash / override safety for a crash or safety fix, or override nicola on Nicola's yes. Nothing was sent.`;
  return '';
}

export class ReviewRunning extends Error {
  constructor(what) {
    super(`A review is in progress on Google Play, so ${what} was not sent (Google was asked not to cancel it). Nothing was changed on Google Play. Check Publishing overview; send again once the review has finished, or with override crash / override safety for a crash or safety fix, or override nicola on Nicola's yes.`);
    this.queued = true;
  }
}

export class PlayError extends Error {
  constructor(step, status, message) {
    super(`${step} failed (${status}): ${message}`);
    this.step = step; this.status = status; this.googleMessage = message;
    // Someone changed the app in Play Console while this ran: Google throws the edit away. Say so and stop, never retry.
    // ERROR_IF_IN_REVIEW: Google refuses the save while a review is in progress (FAILED_PRECONDITION, CHANGES_ALREADY_IN_REVIEW)
    this.inReview = /CHANGES_ALREADY_IN_REVIEW|already in review|changes are in review/i.test(String(message || ''));
    this.editLost = !this.inReview && status === 409 || /edit.*(deleted|no longer|expired|not valid|invalid)|conflict/i.test(String(message || ''));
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
  if (!res.ok) {
    const reasons = JSON.stringify(data?.error?.details || data?.error?.errors || '').match(/CHANGES_ALREADY_IN_REVIEW/) ? ' (CHANGES_ALREADY_IN_REVIEW)' : '';
    throw new PlayError(step, res.status, (data?.error?.message || data?.error_description || data?.error || text.slice(0, 500) || res.statusText) + reasons);
  }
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
  if ('openDays' in s && !(s.openDays >= 0)) bad.push('openDays (days on open testing before production) must be 0 or more');
  if ('earlyTrack' in s && s.earlyTrack !== null && !/^[A-Za-z0-9 :._-]{1,100}$/.test(String(s.earlyTrack))) bad.push('earlyTrack is the Early access track\'s name as status lists it (or null until it is known)');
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

// SPEC-153 (11 Dec 2026): what the listing step was asked for. The build watcher passes on only letters, digits and dots,
// so from GitHub the words are: listing pictures SEND PICTURES [oldpicturesok]. Typed at the laptop: --pictures, --old-pictures-ok
export function listingArgs(args) {
  const a = (args || []).filter(Boolean).map(String);
  // the first word asks for pictures; SEND PICTURES after it is the typed yes (its PICTURES is not the flag, and case counts)
  const pictures = ['--pictures', 'pictures'].includes(a[0]);
  const oldOk = a.some(x => ['--old-pictures-ok', 'oldpicturesok'].includes(x));
  const rest = a.slice(pictures ? 1 : 0).filter(x => !['--old-pictures-ok', 'oldpicturesok'].includes(x));
  return { pictures, oldOk, typed: rest.join(' ').trim() };
}
export const versionAtLeast = (a, b) => {   // is game version a the same as or newer than b?
  const p = v => String(v || '').split('.').map(n => parseInt(n, 10) || 0), x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return true;
};
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
// The picture check (SPEC-153 part B), before any picture leaves. files: the names in the pictures folder; readFile(name)
// gives a file's bytes from that folder; shots: shots.json as text (or null); art: icon-foreground.png's bytes (or null);
// version: the game version being released. Returns one line per problem ("phone-03-fireball.png: ..."); empty means ok.
export function checkPictures({ files, readFile, shots, art, version, oldOk = false }) {
  const bad = [];
  let S = null;
  try { S = JSON.parse(shots); } catch (e) { /* below */ }
  if (!S || !Array.isArray(S.pictures)) return [`${SHOTS_FILE} is missing or not readable: run scripts/store-shots.mjs again`];
  const kinds = pictureKinds(files), send = [...kinds.featureGraphic, ...kinds.phoneScreenshots, ...kinds.tenInchScreenshots];
  if (kinds.featureGraphic.length !== 1) bad.push('feature-graphic.png is missing');
  if (kinds.phoneScreenshots.length < 2 || kinds.phoneScreenshots.length > 8) bad.push(`Google needs 2 to 8 phone pictures; there are ${kinds.phoneScreenshots.length}`);
  if (!files.includes(path.basename(CONTACT_SHEET))) bad.push('contact-sheet.png is missing: the owner looks at it before saying SEND PICTURES');
  const row = new Map(S.pictures.map(r => [r.file, r]));
  for (const f of send) {
    const r = row.get(f);
    if (!r) { bad.push(`${f}: not in ${path.basename(SHOTS_FILE)}, so nobody checked what it shows`); continue; }
    if (r.sha256 !== sha256(readFile(f))) { bad.push(`${f}: changed after the check (it is not the picture store-shots.mjs made)`); continue; }
    const heroes = Array.isArray(r.heroes) ? r.heroes : [];
    if (r.box) bad.push(`${f}: shows the old box hero`);
    if (r.kind === 'world') {
      const need = Math.max(1, r.min3d || 1);
      if (heroes.length < need) bad.push(`${f}: ${heroes.length} 3D hero${heroes.length === 1 ? '' : 'es'} on screen, needs ${need}`);
      const big = Math.max(0, ...heroes.map(h => +h.share || 0));
      if (heroes.length && big < HERO_SHARE_MIN) bad.push(`${f}: the 3D hero is ${Math.round(big * 100)}% of the height, needs ${HERO_SHARE_MIN * 100}%`);
    } else if (r.kind === 'maker') {
      if (!heroes.length) bad.push(`${f}: the 3D hero is not in Make your hero`);
    } else if (r.kind === 'feature') {
      if (!art) bad.push(`${f}: ${ICON_ART} was not found`);
      else if (r.art !== sha256(art)) bad.push(`${f}: made from older wand hero art than ${ICON_ART}`);
    } else if (r.kind !== 'panel') bad.push(`${f}: unknown kind ${r.kind}`);
  }
  for (const r of S.pictures) if (!send.includes(r.file)) bad.push(`${r.file}: listed in ${path.basename(SHOTS_FILE)} but not in the folder`);
  if (!/^\d+\.\d+\.\d+$/.test(String(S.game || ''))) bad.push(`${path.basename(SHOTS_FILE)} does not say which game version the pictures were made from`);
  else if (version && !versionAtLeast(S.game, version) && !oldOk) bad.push(`the pictures were made from game ${S.game}, older than ${version}: make them again, or add --old-pictures-ok on Nicola's word`);
  return bad;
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

// When a version went on open testing (SPEC-134) or Early access (SPEC-135), from the log lines: its first OK line on
// that track. A release made by hand in Play Console counts when the builder logged it in docs/PLAY_RELEASES.md.
export function openedAt(logText, version, trackName = OPEN_TRACK_NAME) {
  let when = null;
  for (const line of String(logText || '').split(/\r?\n/)) {
    const c = line.split('|').map(x => x.trim());
    if (c.length >= 7 && c[3] === version && c[4] === trackName && /^OK/.test(c[6])) {
      const d = new Date(c[1].replace(' ', 'T').replace(/Z?$/, 'Z'));
      if (!isNaN(d) && (!when || d < when)) when = d;
    }
  }
  return when;
}
export const OPEN_TRACK_NAME = 'open testing';
export const EARLY_TRACK_NAME = 'early access';
export const OPEN_DAYS_DEFAULT = 7;   // SPEC-134: at least 7 days on open testing before production
export const day = d => d.toISOString().slice(0, 10);

// ---- The app file check (SPEC-134 and SPEC-114 rule: a children's app under the Families policy) ----
// Reads the .aab (a zip) and refuses permissions and code a child-directed app must not have. Manifest permission names
// and DEX class names are plain text inside the file, so a text search finds them.
export const BANNED_PERMISSIONS = [
  [/com\.google\.android\.gms\.permission\.AD_ID/, 'the advertising ID permission (AD_ID)'],
  [/android\.permission\.ACCESS_(FINE|COARSE|BACKGROUND)_LOCATION/, 'a location permission'],
  [/android\.permission\.BLUETOOTH/, 'a Bluetooth permission'],
];
export const BANNED_CODE = [
  ['Lcom/facebook/', "Facebook's SDK"],
  ['Lcom/google/android/gms/ads/', "Google's ads or advertising ID library"],
  ['Lcom/google/firebase/analytics/', 'Firebase Analytics'],
];
export function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('the app file is not a zip (.aab)');
  const out = [];
  let n = buf.readUInt16LE(eocd + 10), p = buf.readUInt32LE(eocd + 16);
  for (; n > 0; n--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("the app file's list of contents is damaged");
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    out.push({ name, read: () => {
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(start, start + csize);
      return method === 8 ? zlib.inflateRawSync(raw) : raw;
    } });
    p += 46 + nl + xl + cl;
  }
  return out;
}
export function bundleCheck(buf) {
  const entries = zipEntries(buf);
  const manifests = entries.filter(e => /(^|\/)manifest\/AndroidManifest\.xml$/.test(e.name));
  if (!manifests.length) throw new Error('the app file has no AndroidManifest.xml');
  const problems = [], permissions = new Set();
  for (const m of manifests) {
    const t = m.read().toString('latin1');
    for (const x of t.match(/[a-z][a-z0-9_.]*\.permission\.[A-Z][A-Z0-9_]*/g) || []) permissions.add(x);
    for (const [re, what] of BANNED_PERMISSIONS) if (re.test(t) && !problems.includes(what)) problems.push(what);
  }
  const dex = entries.filter(e => /(^|\/)dex\/[^/]+\.dex$/.test(e.name));
  for (const d of dex) {
    const t = d.read().toString('latin1');
    for (const [sign, what] of BANNED_CODE) if (t.includes(sign) && !problems.includes(what)) problems.push(what);
  }
  return { problems, permissions: [...permissions].sort(), dexFiles: dex.length };
}

// Open testing must reach every country production reaches (SPEC-134). Google's API can read a track's countries but not
// set them: they are set once in Play Console (Open testing, Countries/regions). Google Play serves about 175 countries.
export const ALL_COUNTRIES_MIN = 150;
export function countriesProblem(open, prod) {
  if (open?.syncWithProduction) return '';
  const o = (open?.countries || []).length, p = (prod?.countries || []).length;
  if (o >= Math.max(p, ALL_COUNTRIES_MIN)) return '';
  return `Open testing is available in ${o} countries${p ? ` (production: ${p})` : ''}, not every country. In Play Console, Testing, Open testing, Countries/regions, add all countries and regions, then run it again.`;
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
// The Play review rule: internal testing is never in the same edit as another track, and the save asks Google to refuse
// it while a review is in progress, unless an override word was given (then Google may cancel the review in progress).
export const commitQuery = override => '?changesInReviewBehavior=' + (override ? 'CANCEL_IN_REVIEW_AND_SUBMIT' : 'ERROR_IF_IN_REVIEW');
export function mixedTracks(tracks) {
  const t = [...new Set(tracks)];
  return t.includes(AUTO_TRACK) && t.length > 1 ? `internal testing and ${t.filter(x => x !== AUTO_TRACK).join(', ')} may never be in the same edit (Play review rule). Nothing was sent.` : '';
}
async function inEdit({ key, packageName, fetchFn, override = null, what = 'this change' }, work) {
  const auth = await signIn(key, fetchFn);
  const json = { ...auth, 'content-type': 'application/json' };
  const app = API + encodeURIComponent(packageName);
  const edit = await call(fetchFn, 'Opening the app in Google Play', app + '/edits', { method: 'POST', headers: json, body: '{}' });
  const e = `${app}/edits/${edit.id}`;
  const ctx = {
    get: (step, p) => call(fetchFn, step, `${e}/${p}`, { method: 'GET', headers: auth }),
    tracks: [],
    put: (step, p, body) => { if (/^tracks\//.test(p)) ctx.tracks.push(decodeURIComponent(p.slice(7))); return call(fetchFn, step, `${e}/${p}`, { method: 'PUT', headers: json, body: JSON.stringify(body) }); },
    del: (step, p) => call(fetchFn, step, `${e}/${p}`, { method: 'DELETE', headers: auth }),
    upload: (step, p, type, bytes) => call(fetchFn, step, `${UPLOAD_API}${encodeURIComponent(packageName)}/edits/${edit.id}/${p}?uploadType=media`, { method: 'POST', headers: { ...auth, 'content-type': type }, body: bytes }),
  };
  const close = () => call(fetchFn, 'Closing the edit', e, { method: 'DELETE', headers: auth }).catch(() => {});
  let out;
  try {
    out = await work(ctx);
    const mixed = mixedTracks(ctx.tracks);
    if (mixed) throw new Error(mixed);
  }
  catch (err) { await close(); throw err; }
  if (out?.noCommit) { await close(); return out; }
  try { await call(fetchFn, 'Saving the change on Google Play', `${e}:commit${commitQuery(override)}`, { method: 'POST', headers: auth }); }
  catch (err) {
    if (err instanceof PlayError && err.inReview) { await close(); throw new ReviewRunning(what); }   // the edit is not thrown away: close it
    throw err;
  }
  return out;
}

const notes = (language, text) => [{ language, text }];

// Every build (the automatic one too): internal testing ONLY, named by its version, with the version's release note.
// Closed testing is its own send (closed), at most once a day (Play review rule, 12 Dec 2026).
export async function testing({ key, packageName, aab, version, note, settings, fetchFn = fetch, log = console.log }) {
  if (!isVersion(version)) throw new Error('No game version found for this build.');
  const bad = checkNote(note); if (bad) throw new Error(bad);
  return inEdit({ key, packageName, fetchFn, what: `build ${version} for internal testing` }, async ed => {
    log(`Uploading ${path.basename(aab)} (${(fs.statSync(aab).size / 1048576).toFixed(1)} MB)`);
    const bundle = await ed.upload('Uploading the app file', 'bundles', 'application/octet-stream', fs.readFileSync(aab));
    const code = String(bundle.versionCode);
    await ed.put(`Putting build ${code} on the ${AUTO_TRACK} track`, `tracks/${AUTO_TRACK}`,
      { track: AUTO_TRACK, releases: [{ name: version, versionCodes: [code], status: 'completed', releaseNotes: notes(settings.language, note.trim()) }] });
    return { versionCode: code, tracks: [AUTO_TRACK] };
  });
}

// Closed testing (alpha), typed twice: the version's build from internal testing (nothing is uploaded again), at most one
// reviewed send a Toronto day and never while a review is in progress, unless an override word was given.
export async function closed({ key, packageName, version, typed, note, settings, override = null, sentToday = null, fetchFn = fetch }) {
  if (!isVersion(version)) throw new Error('Give the version for closed testing, for example: closed 0.6.260 0.6.260');
  if (typed !== version) throw new Error(`The version was not typed back the same (${version} and ${typed || 'nothing'}). Closed testing was not touched.`);
  const bad = checkNote(note); if (bad) throw new Error(bad);
  const gate = reviewGate({ what: 'closed testing', override, note, sentToday }); if (gate) throw new Error(gate);
  return inEdit({ key, packageName, fetchFn, override, what: `${version} for closed testing` }, async ed => {
    const rel = releaseOf(await ed.get('Reading internal testing', `tracks/${AUTO_TRACK}`), version);
    if (!rel) throw new Error(`${version} is not on internal testing. Only a version on internal testing can go to closed testing. Closed testing was not touched.`);
    await ed.put(`Putting ${version} on closed testing`, 'tracks/alpha',
      { track: 'alpha', releases: [{ name: version, versionCodes: rel.versionCodes, status: 'completed', releaseNotes: rel.releaseNotes || notes(settings.language, note.trim()) }] });
    return { versionCode: rel.versionCodes.join(','), override };
  });
}

// Open testing (SPEC-134): the version's build from closed testing goes to the beta track, typed twice, after the app file
// check. Nothing is uploaded again: the same build testers have. Saved only if open testing reaches every country.
export async function opentest({ key, packageName, version, typed, note, aab, settings, override = null, sentToday = null, fetchFn = fetch }) {
  if (!isVersion(version)) throw new Error('Give the version for open testing, for example: opentest 0.6.260 0.6.260');
  if (typed !== version) throw new Error(`The version was not typed back the same (${version} and ${typed || 'nothing'}). Open testing was not touched.`);
  const bad = checkNote(note); if (bad) throw new Error(bad);
  if (!aab) throw new Error(`The app file of ${version} was not found in releases\\ on the build laptop, so it cannot be checked. Open testing was not touched.`);
  const check = bundleCheck(aab);
  if (check.problems.length) throw new Error(`The app file of ${version} has ${check.problems.join(', ')}: not allowed in a children's app (Families policy). Open testing was not touched.`);
  const gate = reviewGate({ what: 'open testing', override, note, sentToday }); if (gate) throw new Error(gate);
  return inEdit({ key, packageName, fetchFn, override, what: `${version} for open testing` }, async ed => {
    const closed = await ed.get('Reading closed testing', 'tracks/alpha');
    const rel = releaseOf(closed, version);
    if (!rel) throw new Error(`${version} is not on closed testing. Only a version testers already have can go to open testing.`);
    await ed.put(`Putting ${version} on open testing`, 'tracks/beta',
      { track: 'beta', releases: [{ name: version, versionCodes: rel.versionCodes, status: 'completed', releaseNotes: rel.releaseNotes || notes(settings.language, note.trim()) }] });
    const open = await ed.get('Reading the countries of open testing', 'countryAvailability/beta');
    const prod = await ed.get('Reading the countries of production', 'countryAvailability/production').catch(() => null);
    const where = countriesProblem(open, prod);
    if (where) throw new Error(where + ' Open testing was not touched.');
    return { versionCode: rel.versionCodes.join(','), countries: open.syncWithProduction ? 'same as production' : (open.countries || []).length, permissions: check.permissions };
  });
}

// The names of every track Google lists for the app (the Early access track has no fixed name: SPEC-135 Q1)
export const trackNames = list => (list?.tracks || []).map(t => t.track).filter(Boolean);
const HAND = 'In Play Console: Test and release, Early access, Create a release, Add from library, pick the build, save and send it; then tell the builder, who logs it in docs/PLAY_RELEASES.md.';

// Early access (SPEC-135): before the first production release, the version's build from closed testing goes to the
// Early access track, typed twice, after the app file check. Saved only if the track reaches every country.
export async function earlyaccess({ key, packageName, version, typed, note, aab, settings, override = null, sentToday = null, fetchFn = fetch }) {
  if (!isVersion(version)) throw new Error('Give the version for Early access, for example: earlyaccess 0.6.260 0.6.260');
  if (typed !== version) throw new Error(`The version was not typed back the same (${version} and ${typed || 'nothing'}). Early access was not touched.`);
  const bad = checkNote(note); if (bad) throw new Error(bad);
  const name = settings.earlyTrack;
  if (!name) throw new Error(`The Early access track's name is not in ${SETTINGS_FILE} (earlyTrack). Create the track once in Play Console, run playstatus to see its name, and set it there. Early access was not touched.`);
  if (!aab) throw new Error(`The app file of ${version} was not found in releases\\ on the build laptop, so it cannot be checked. Early access was not touched.`);
  const check = bundleCheck(aab);
  if (check.problems.length) throw new Error(`The app file of ${version} has ${check.problems.join(', ')}: not allowed in a children's app (Families policy). Early access was not touched.`);
  const gate = reviewGate({ what: 'Early access', override, note, sentToday }); if (gate) throw new Error(gate);
  return inEdit({ key, packageName, fetchFn, override, what: `${version} for Early access` }, async ed => {
    const names = trackNames(await ed.get('Listing the tracks', 'tracks'));
    if (!names.includes(name)) throw new Error(`Google's Publishing API does not list the track "${name}" (it lists: ${names.join(', ') || 'none'}), so this tool cannot release to Early access. ${HAND} Early access was not touched.`);
    const closed = await ed.get('Reading closed testing', 'tracks/alpha');
    const rel = releaseOf(closed, version);
    if (!rel) throw new Error(`${version} is not on closed testing. Only a version testers already have can go to Early access.`);
    const t = encodeURIComponent(name);
    await ed.put(`Putting ${version} on Early access`, `tracks/${t}`,
      { track: name, releases: [{ name: version, versionCodes: rel.versionCodes, status: 'completed', releaseNotes: rel.releaseNotes || notes(settings.language, note.trim()) }] });
    const where = countriesProblem(await ed.get('Reading the countries of Early access', `countryAvailability/${t}`), null);
    if (where) throw new Error(where.replace('Open testing is', 'Early access is').replace('Testing, Open testing,', 'Early access, Manage track,') + ' Early access was not touched.');
    return { versionCode: rel.versionCodes.join(','), permissions: check.permissions };
  });
}

// Production, typed twice. The very first production release (SPEC-135) takes a version that has been on Early access for
// openDays (from the Early access track, or closed testing when Early access was released by hand); later releases
// (SPEC-134) a version on open testing for openDays. The very first production release goes to everyone (Google allows
// no staged first release); later ones start at firstFraction (20%).
export async function production({ key, packageName, version, typed, note, settings, openedFor = () => null, now = new Date(), override = null, sentToday = null, fetchFn = fetch }) {
  if (!isVersion(version)) throw new Error('Give the version to release, for example: production 0.6.260 0.6.260');
  if (typed !== version) throw new Error(`The version was not typed back the same (${version} and ${typed || 'nothing'}). Production was not touched.`);
  const bad = checkNote(note); if (bad) throw new Error(bad);
  if (!openedFor(version, EARLY_TRACK_NAME) && !openedFor(version, OPEN_TRACK_NAME))
    throw new Error(`${version} has no Early access or open testing start in the log. A version goes to production only after ${settings.openDays} days on Early access (the first release) or open testing (later ones). Production was not touched.`);
  const gate = reviewGate({ what: 'production', override, note, sentToday }); if (gate) throw new Error(gate);
  return inEdit({ key, packageName, fetchFn, override, what: `${version} for production` }, async ed => {
    const prod = await ed.get('Reading production', 'tracks/production');
    const first = !(prod?.releases || []).some(r => (r.versionCodes || []).length);
    const stage = first ? EARLY_TRACK_NAME : OPEN_TRACK_NAME;
    const since = openedFor(version, stage);
    const days = since ? (now - since) / 86400000 : null;
    if (days === null) throw new Error(`${version} has no ${stage} start in the log. ${first ? 'The first production release' : 'A production update'} needs ${settings.openDays} days on ${stage} first. Production was not touched.`);
    if (days < settings.openDays) throw new Error(`${version} has been on ${stage} since ${day(since)} (${days.toFixed(1)} days); production needs ${settings.openDays} days, so from ${day(new Date(since.getTime() + settings.openDays * 86400000))}. Production was not touched.`);
    let rel = null;
    if (first) {
      const early = settings.earlyTrack ? await ed.get('Reading Early access', `tracks/${encodeURIComponent(settings.earlyTrack)}`).catch(e => { if (e.status === 404) return null; throw e; }) : null;
      rel = releaseOf(early, version) || releaseOf(await ed.get('Reading closed testing', 'tracks/alpha'), version);
      if (!rel) throw new Error(`${version} is on neither Early access nor closed testing now. Only the version testers have can go to production.`);
    } else {
      rel = releaseOf(await ed.get('Reading open testing', 'tracks/beta'), version);
      if (!rel) throw new Error(`${version} is not on open testing now. Only the version open testers have can go to production.`);
    }
    const busy = rolling(prod);
    if (busy && busy.name !== version) throw new Error(`${busy.name || 'Another version'} is still rolling out on production (${busy.status}). Complete it first.`);
    const release = { name: version, versionCodes: rel.versionCodes, releaseNotes: rel.releaseNotes || notes(settings.language, note.trim()) };
    if (first) Object.assign(release, { status: 'completed' });
    else Object.assign(release, { status: 'inProgress', userFraction: settings.firstFraction });
    const share = first ? '100%' : Math.round(settings.firstFraction * 100) + '%';
    await ed.put(`Putting ${version} on production for ${share}`, 'tracks/production', { track: 'production', releases: [release] });
    return { versionCode: rel.versionCodes.join(','), share, first, stage, openSince: day(since) };
  });
}

// Pause, resume and complete act on the release that is rolling out on production
export async function rollout({ key, packageName, action, early = false, startedFor = () => null, settings, now = new Date(), override = null, fetchFn = fetch }) {
  const gate = reviewGate({ what: 'production', override, note: override === 'crash' || override === 'safety' ? override : '', daily: false }); if (gate) throw new Error(gate);
  return inEdit({ key, packageName, fetchFn, override, what: `production ${action}` }, async ed => {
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

// Store words, and pictures only when asked (SPEC-153: words alone never touch the pictures on Google Play)
export async function listing({ key, packageName, words, pictures = null, settings, override = null, fetchFn = fetch, log = console.log }) {
  return inEdit({ key, packageName, fetchFn, override, what: 'the store page' }, async ed => {
    const all = await ed.get('Reading the store page', 'listings');
    const langs = (all?.listings || []).map(l => l.language);
    if (!langs.includes(settings.language)) throw new Error(`The store page has no ${settings.language} listing (it has ${langs.join(', ') || 'none'}). Check language in ${SETTINGS_FILE}.`);
    await ed.put('Sending the store words', `listings/${settings.language}`, { language: settings.language, ...words });
    for (const [kind, files] of Object.entries(pictures || {})) {
      if (!files.length) continue;
      await ed.del(`Removing the old ${kind}`, `listings/${settings.language}/${kind}`);
      for (const f of files) { log(`Picture ${kind}: ${path.basename(f.name)}`); await ed.upload(`Sending ${f.name}`, `listings/${settings.language}/${kind}`, 'image/png', f.bytes); }
    }
    return { pictures: Object.values(pictures || {}).reduce((n, l) => n + l.length, 0) };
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
    for (const t of ['internal', 'alpha', 'beta', 'production']) {
      const tr = await ed.get(`Reading ${t}`, `tracks/${t}`).catch(e => { if (e.status === 404) return null; throw e; });
      out[t] = (tr?.releases || []).map(r => `${r.name || '?'} (${(r.versionCodes || []).join(',')}) ${r.status}${r.userFraction ? ' ' + Math.round(r.userFraction * 100) + '%' : ''}`).join('; ') || 'nothing';
    }
    out.tracks = trackNames(await ed.get('Listing the tracks', 'tracks').catch(() => null));   // SPEC-135: the Early access track's name
    return { ...out, noCommit: true };
  });
}

// ---- Run from the command line ----
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = name => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const keyPath = opt('--key') || process.env.PLAY_RELEASE_KEY || DEFAULT_KEY;
  const by = opt('--by') || 'by hand';
  let ov = { override: null, rest: args };
  try { ov = overrideOf(args); } catch (e) { console.error('\nPLAY STOPPED: ' + e.message); process.exit(1); }
  const override = ov.override;
  args.splice(0, args.length, ...ov.rest);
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
  const done = (msg, version, track, share) => {
    const line = record(version, track, share, 'OK' + (override ? ` (override ${override}: Google may have restarted the review)` : ''));
    console.log('PLAY DONE: ' + msg + (override ? ` (override ${override}: a review in progress may have been cancelled and restarted; say so in the CHANGELOG release section)` : '') + '\nLog: ' + line);
  };
  // Play review rule: a review in progress stops the send without changing anything (exit 3, the build watcher reports it)
  const queued = (msg, version, track) => { const line = record(version, track, '-', 'QUEUED: review in progress, nothing sent'); console.log('\nPLAY QUEUED: ' + msg + '\nLog: ' + line); process.exit(QUEUED_EXIT); };
  const logBoth = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '') + '\n' + (() => { try { return read('docs/PLAY_RELEASES.md'); } catch (e) { return ''; } })();
  (async () => {
    let version = null, track = cmd;
    try {
      if (!['testing', 'internal', 'closed', 'earlyaccess', 'opentest', 'production', 'pause', 'resume', 'complete', 'listing', 'datasafety', 'status'].includes(cmd)) throw new Error('Use: testing <file.aab>, internal <version>, closed <version> <version again>, earlyaccess <version> <version again>, opentest <version> <version again>, production <version> <version again>, pause, resume, complete [early], listing, datasafety or status (add override crash, override safety or override nicola only for a crash or safety fix or on Nicola\'s yes).');
      if (override && ['testing', 'internal', 'datasafety', 'status'].includes(cmd)) throw new Error(`override is not used with ${cmd}. Nothing was sent.`);
      if (!fs.existsSync(keyPath)) throw new Error(`The release key was not found at ${keyPath}. Set PLAY_RELEASE_KEY to its path (the path only, never the file's contents).`);
      let key; try { key = JSON.parse(fs.readFileSync(keyPath, 'utf8')); } catch (e) { throw new Error('The release key file is not valid JSON: ' + keyPath); }
      const settings = JSON.parse(read(SETTINGS_FILE));
      const badS = checkSettings(settings); if (badS.length) throw new Error(SETTINGS_FILE + ': ' + badS.join('; '));
      if (!('openDays' in settings)) settings.openDays = OPEN_DAYS_DEFAULT;   // a game folder not yet updated keeps the 7 days
      const packageName = JSON.parse(read('capacitor.config.json')).appId;
      const base = { key, packageName, settings, override };
      const sentToday = reviewedSendToday(logBoth());
      const appPath = v => {   // the newest app file of a version in releases\
        const rel = path.join(here, 'releases');
        const file = isVersion(v) && fs.existsSync(rel) ? fs.readdirSync(rel).filter(f => f.startsWith(`drenerics-${v}-code`) && f.endsWith('.aab')).sort().pop() : null;
        return file ? path.join(rel, file) : null;
      };
      const appFile = v => { const f = appPath(v); return f ? fs.readFileSync(f) : null; };
      if (cmd === 'testing' || cmd === 'internal') {
        version = cmd === 'internal' ? a1 : versionNow(); track = AUTO_TRACK;
        const aab = cmd === 'internal' ? appPath(a1) : a1;
        if (cmd === 'internal' && !isVersion(a1)) throw new Error('Give the version: internal 0.6.260');
        if (cmd === 'internal' && a1 !== versionNow()) throw new Error(`internal sends the game folder's version (${versionNow()}) with its release note; ${a1} is not it. Nothing was sent.`);
        if (!aab || !fs.existsSync(aab)) throw new Error(cmd === 'internal' ? `No app file of ${a1} in releases\\.` : 'Give the .aab file: testing <file.aab>');
        const r = await testing({ ...base, aab, version, note: read(NOTE_FILE) });
        console.log(`Done: build ${r.versionCode} is on the internal track (internal testing only; closed testing is its own send, at most once a day).`);
        done(`${version} (build ${r.versionCode}) on internal testing`, version, track, '100%');
      } else if (cmd === 'closed') {
        version = a1; track = 'closed testing';
        const r = await closed({ ...base, version: a1, typed: a2, note: read(NOTE_FILE), sentToday });
        done(`${a1} (build ${r.versionCode}) on closed testing (alpha), the day's one reviewed send`, a1, track, '100%');
      } else if (cmd === 'earlyaccess') {
        version = a1; track = EARLY_TRACK_NAME;
        const r = await earlyaccess({ ...base, version: a1, typed: a2, note: read(NOTE_FILE), aab: appFile(a1), sentToday });
        console.log(`Permissions in the app file: ${r.permissions.join(', ') || 'none'}`);
        done(`${a1} (build ${r.versionCode}) on Early access (${settings.earlyTrack}), every country; app file checked (no AD_ID, location, Bluetooth, ads or Facebook code). Production from ${day(new Date(Date.now() + settings.openDays * 86400000))} at the earliest`, a1, track, '100%');
      } else if (cmd === 'opentest') {
        version = a1; track = OPEN_TRACK_NAME;
        const r = await opentest({ ...base, version: a1, typed: a2, note: read(NOTE_FILE), aab: appFile(a1), sentToday });
        console.log(`Permissions in the app file: ${r.permissions.join(', ') || 'none'}`);
        done(`${a1} (build ${r.versionCode}) on open testing, countries: ${r.countries}, no tester cap; app file checked (no AD_ID, location, Bluetooth, ads or Facebook code). Production from ${day(new Date(Date.now() + settings.openDays * 86400000))} at the earliest`, a1, track, '100%');
      } else if (cmd === 'production') {
        version = a1;
        const game = (() => { try { return read('docs/PLAY_RELEASES.md'); } catch (e) { return ''; } })();
        const logText = (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '') + '\n' + game;
        const r = await production({ ...base, version: a1, typed: a2, note: read(NOTE_FILE), openedFor: (v, t) => openedAt(logText, v, t), sentToday });
        done(`${a1} (build ${r.versionCode}) on production for ${r.share}${r.first ? ' (first production release: Google allows no staged start; Early access ends)' : ''}; on ${r.stage} since ${r.openSince}`, a1, 'production', r.share);
      } else if (['pause', 'resume', 'complete'].includes(cmd)) {
        track = 'production rollout';
        const logText = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
        const r = await rollout({ ...base, action: cmd, early: a1 === 'early', startedFor: v => startedAt(logText, v) });
        version = r.version;
        done(`${r.version} on production: ${r.status}, ${r.share}`, r.version, 'production rollout', r.share);
      } else if (cmd === 'listing') {
        track = 'store page';
        const { words, bad } = parseListing(read(LISTING_FILE)); if (bad.length) throw new Error(LISTING_FILE + ': ' + bad.join('; '));
        const ask = listingArgs(args.slice(1));
        if (!ask.pictures) {   // SPEC-153: words only; Google Play keeps the pictures it has
          if (ask.typed || ask.oldOk) throw new Error('Pictures were not asked for (listing --pictures), so nothing else may be given. Nothing was sent.');
          await listing({ ...base, words });
          done('store words sent; pictures not sent (Google Play keeps the pictures it has)', versionNow(), track, '-');
        } else {
          const dir = path.join(game, PICTURES_DIR), files = fs.readdirSync(dir), gameV = versionNow();
          const shots = fs.existsSync(path.join(game, SHOTS_FILE)) ? read(SHOTS_FILE) : null;
          const art = fs.existsSync(path.join(game, ICON_ART)) ? fs.readFileSync(path.join(game, ICON_ART)) : null;
          const problems = checkPictures({ files, readFile: n => fs.readFileSync(path.join(dir, n)), shots, art, version: gameV, oldOk: ask.oldOk });
          if (problems.length) throw new Error('The picture check failed, so nothing was sent: ' + problems.join('; '));
          let typed = ask.typed;
          if (!typed && process.stdin.isTTY) {   // at the laptop: show the contact sheet, then ask
            const sheet = path.join(game, CONTACT_SHEET);
            try { spawn('cmd', ['/c', 'start', '', sheet], { detached: true, stdio: 'ignore' }).unref(); } catch (e) { /* the path is printed below */ }
            console.log(`Look at the contact sheet: ${sheet}`);
            const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            typed = await new Promise(r => rl.question(`Type ${SEND_WORDS} to send the store words and these pictures to Google Play: `, a => { rl.close(); r(a.trim()); }));
          }
          if (typed !== SEND_WORDS) throw new Error(`${SEND_WORDS} was not typed${typed ? ` (got "${typed}")` : ''}. Nothing was sent.`);
          const S = JSON.parse(shots), kinds = pictureKinds(files);
          const pictures = Object.fromEntries(Object.entries(kinds).map(([k, l]) => [k, l.map(n => ({ name: n, bytes: fs.readFileSync(path.join(dir, n)) }))]));
          const r = await listing({ ...base, words, pictures });
          done(`store words and ${r.pictures} pictures sent (pictures made from game ${S.game}${ask.oldOk && !versionAtLeast(S.game, gameV) ? ', older pictures allowed' : ''}), after ${SEND_WORDS} was typed`, gameV, track, '-');
        }
      } else if (cmd === 'datasafety') {
        track = 'data safety';
        await dataSafety({ ...base, csv: read(SAFETY_FILE) });
        done('Data safety answers sent (Google reviews them)', versionNow(), track, '-');
      } else {
        const r = await status(base);
        console.log(`PLAY DONE: internal: ${r.internal}. closed: ${r.alpha}. open: ${r.beta}. production: ${r.production}. tracks Google lists: ${r.tracks.join(', ') || 'none'}.`);
      }
    } catch (e) {
      if (e instanceof ReviewRunning) queued(e.message, version, track);
      stop(e.message + (e.hint ? ' What to do: ' + e.hint : ''), version, track);
    }
  })();
}
