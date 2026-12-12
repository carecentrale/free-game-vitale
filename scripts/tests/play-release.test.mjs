// SPEC-115: automatic releases to Google Play. The release tool itself (play-release.mjs) lives on the build laptop with
// the other build tools and has its own tests there; this file checks the game repository's side:
// no service-account key is ever in the repository, the settings, the release note, the Data safety file and the log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gameHistory, playNote, PLAY_NOTE_FILE } from '../site-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// Built from pieces so this file never matches itself
const KEY_SIGNS = [new RegExp('"' + 'private' + '_key"\\s*:'), new RegExp('-----BEGIN ' + '(RSA |EC |ENCRYPTED )?PRIVATE KEY-----'),
  new RegExp('"type"\\s*:\\s*"' + 'service' + '_account"')];
const SKIP_DIRS = new Set(['.git', 'node_modules', 'android', 'build-android-work', 'releases']);
// The same rule as the laptop's play-release.mjs (NOTE_BANNED): no promotion and no calls to action
const NOTE_BANNED = /\b(free|sale|discount|offer|price|download now|install now|update now|rate us|rate the game|review us|best|top|#1|number one|limited time|hurry|buy|subscribe)\b/i;

function allFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) allFiles(p, out); else if (e.isFile()) out.push(p);
  }
  return out;
}

test('key scan: no service-account key or private key anywhere in the repository (tracked or not)', () => {
  const found = [];
  for (const f of allFiles(root)) {
    if (fs.statSync(f).size > 5 * 1024 * 1024) continue;   // models, pictures and the like
    const t = fs.readFileSync(f, 'utf8');
    if (KEY_SIGNS.some(r => r.test(t))) found.push(path.relative(root, f));
  }
  assert.deepEqual(found, [], 'A key is in the repository folder. Move it out (the release key lives in %USERPROFILE%\\.drenerics), and if it was ever committed, delete the key in Google Cloud and make a new one.');
});

test('key scan: .gitignore keeps key files out by name, whatever they are called', () => {
  const names = ['play-release.json', 'drenerics-play-9ef1b455e555.json', 'play-service-account.json', 'drenerics-release-key.json', 'my-service-account.json', 'key.pem'];
  let ignored = '';
  try { ignored = execFileSync('git', ['check-ignore', '--no-index', ...names], { cwd: root, encoding: 'utf8' }); } catch (e) { ignored = e.stdout || ''; }
  for (const n of names) assert.ok(ignored.split(/\r?\n/).includes(n), n + ' is not ignored by .gitignore');
  for (const keep of ['package.json', 'capacitor.config.json', 'docs/play/release-settings.json']) {
    let out = '';
    try { out = execFileSync('git', ['check-ignore', '--no-index', keep], { cwd: root, encoding: 'utf8' }); } catch (e) { out = e.stdout || ''; }
    assert.equal(out.trim(), '', keep + ' must not be ignored');
  }
});

test('release settings: 20% first, 2 days before 100%, 7 days on open testing first, every build to internal testing ONLY (Play review rule, 12 Dec 2026), en-US', () => {
  const s = JSON.parse(read('docs/play/release-settings.json'));
  assert.equal(s.firstFraction, 0.2);
  assert.equal(s.waitDays, 2);
  assert.equal(s.openDays, 7, 'SPEC-134: at least 7 days on open testing before production');
  assert.equal(s.earlyTrack, 'Early access', 'SPEC-135: the Early access track made in Play Console on 10 Dec 2026');
  // The Play review rule (the PM, 12 Dec 2026): every send to closed testing restarts Google's review, so a build goes to
  // internal testing only by itself. The laptop tool installed before the rule still reads this list, so it matters there too.
  assert.deepEqual(s.testingTracks, ['internal']);
  assert.equal(s.language, 'en-US');
});

test('the Play release note is the newest version\'s What has changed, 500 characters or fewer, with no promotion', () => {
  const list = gameHistory(read('build/prototype-3d-v7.html'));
  const note = read(PLAY_NOTE_FILE);
  assert.equal(note, playNote(list), PLAY_NOTE_FILE + ' is out of date: run node scripts/site-pages.mjs');
  assert.ok(note.trim().length <= 500, `the release note is ${note.trim().length} characters; Google allows 500. Shorten the newest GAME_HISTORY items.`);
  const m = note.match(NOTE_BANNED);
  assert.equal(m, null, 'the release note promotes or calls to action: ' + (m && m[0]));
});

test('Data safety answers: Play Console\'s CSV export format', () => {
  const first = read('docs/play/data-safety.csv').split(/\r?\n/)[0];
  assert.match(first, /^Question ID \(machine readable\),Response ID \(machine readable\),Response value/);
});

test('the release log has its table, and the guide answers "How do I get the newest version on Android?"', () => {
  assert.match(read('docs/PLAY_RELEASES.md'), /\| When \(UTC\) \| Who \| Version \| Track \| Share \| Result \|/);
  assert.match(read('www/how-to-play.html'), /How do I get the newest version on Android\?<\/strong> Google Play updates the game by itself/);
  const rel = read('docs/RELEASE.md');
  assert.match(rel, /play-release\.mjs/);
  assert.match(rel, /PLAY_RELEASE_KEY/);
});

test('SPEC-135: the help answer "Can I try the game early on Google Play?" is shown since Early access went live (11 Dec 2026)', () => {
  const help = JSON.parse(read('www/data/help.json'));
  const a = help.articles.find(x => x.id === 'open-test');
  assert.ok(a, 'the open test answer is in www/data/help.json');
  assert.equal(a.title, 'Can I try the game early on Google Play?');
  const text = a.text.join(' ');
  assert.equal(a.section, 'grownups', 'Playing is the guide page: articles live under For grown-ups');
  assert.ok(!a.hidden, 'shown while Early access is live');
  assert.match(text, /anyone can join Early access from Google Play/);
  assert.match(text, /move to the full game automatically/);
  assert.match(text, /private feedback through Google Play/);
  assert.match(text, /Get help/);
  assert.match(a.changed, /\d+ [A-Z][a-z]+ 2026|\d+ [A-Z][a-z]+ 20\d\d/);
});

test('SPEC-114 version 4: the website badge and "Get the Android app" stay off during Early access (PLAY_PUBLIC)', () => {
  // Step 9: PLAY_PUBLIC turns on only after Google approves the production release and Nicola presses Publish.
  // Change this test in that release (and hide the Early access answer again).
  assert.match(read('scripts/site-pages.mjs'), /export const PLAY_PUBLIC = false;/);
});

test('the Play review rule (the PM, 12 Dec 2026) is written in CLAUDE.md, docs/RELEASE.md and docs/LESSONS.md', () => {
  const claude = read('CLAUDE.md'), release = read('docs/RELEASE.md'), lessons = read('docs/LESSONS.md');
  for (const [name, t] of [['CLAUDE.md', claude], ['docs/RELEASE.md', release]]) {
    assert.match(t, /Play review rule/, name);
    assert.match(t, /review in progress/i, name + ': check for a review in progress before a send');
    assert.match(t, /once a day/i, name + ': closed testing and Early access at most once a day');
    assert.match(t, /same edit/i, name + ': internal never in the same edit as closed or Early access');
    assert.match(t, /override crash/, name + ': only a crash or safety fix overrides');
    assert.match(t, /Early access stays on its approved build/i, name);
    assert.match(t, /CHANGELOG/, name + ': each send is logged in the CHANGELOG release section');
  }
  assert.doesNotMatch(claude, /every build on internal AND closed testing/);
  assert.match(lessons, /Play review/);
});
