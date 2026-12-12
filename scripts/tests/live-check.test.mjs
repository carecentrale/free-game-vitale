// Live-site check (11 Dec 2026): scripts/live-check.mjs, its GitHub workflow, the commit stamp written on Vercel, and the
// fast tests running on dev pushes too. The check itself is run against fake servers here; the real one runs on GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PAGES, pageProblems, liveCheck, liveVersion, VERCEL_ERRORS } from '../live-check.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const SHA = '0123456789abcdef0123456789abcdef01234567';

// A fake dreneric.com: every page fine unless `over` says otherwise
function fakeSite(over = {}, { builds = [SHA], version = '0.6.300' } = {}) {
  let buildCalls = 0;
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push(u.pathname);
    const reply = (status, body, headers = {}) => ({
      status, text: async () => body, headers: new Map(Object.entries(headers)),
    });
    if (u.pathname in over) { const o = over[u.pathname]; if (o instanceof Error) throw o; return reply(...o); }
    if (u.host.endsWith('supabase.co')) return reply(200, '{"counts":false}');
    if (u.pathname === '/live-build.txt') return reply(200, builds[Math.min(buildCalls++, builds.length - 1)] + '\n');
    if (u.pathname === '/play/') return reply(200, `<html><meta name="game-version" content="${version}">`);
    if (u.pathname === '/') return reply(200, '<html><title>Adventurers of Drenerics</title>');
    if (u.pathname === '/api/site-settings') return reply(200, '{"counts":false,"ga":null,"play":false,"gsc":[]}');
    if (u.pathname === '/live-check-no-such-page') return reply(404, '<html>Page not found</html>');
    return reply(200, '<html><body>ok</body></html>');
  };
  return { fetchFn, calls };
}
const quick = { tries: 3, pauseMs: 0, sleep: async () => {} };

test('a healthy site passes: every page, the server route, the missing page and the database', async () => {
  const { fetchFn, calls } = fakeSite();
  assert.deepEqual(await liveCheck({ fetchFn, commit: SHA, version: '0.6.300', ...quick }), []);
  for (const p of PAGES) assert.ok(calls.includes(p.path), p.path + ' is opened');
  assert.ok(calls.includes('/rest/v1/rpc/site_public'), 'the database is asked');
});

test('the pages cover the home page, the game, the parents page and a server route', () => {
  const paths = PAGES.map(p => p.path);
  for (const p of ['/', '/play/', '/parents', '/api/site-settings']) assert.ok(paths.includes(p), p);
  assert.ok(PAGES.some(p => p.kind === 'missing'), 'a missing page must give 404, not a crash');
  for (const p of PAGES.filter(p => p.kind === 'html' && p.path.endsWith('.html'))) assert.ok(fs.existsSync(path.join(root, 'www', p.path)), p.path + ' exists');
});

test("today's outage fails the check: 500 MIDDLEWARE_INVOCATION_FAILED on the home page", async () => {
  const { fetchFn } = fakeSite({ '/': [500, 'A server error has occurred\n\nMIDDLEWARE_INVOCATION_FAILED', { 'x-vercel-error': 'MIDDLEWARE_INVOCATION_FAILED' }] });
  const problems = await liveCheck({ fetchFn, ...quick });
  assert.ok(problems.some(p => p.startsWith('/: answered 500')), problems.join('; '));
  assert.ok(problems.some(p => p.includes('MIDDLEWARE_INVOCATION_FAILED')));
});

test("Vercel's crash words fail a page even when it answers 200", () => {
  for (const w of VERCEL_ERRORS) assert.ok(pageProblems(PAGES[2], 200, '<html>' + w).length, w);
  assert.deepEqual(pageProblems(PAGES[2], 200, '<html>fine'), []);
});

test('a server route that answers but not with JSON fails; a missing page that crashes fails', async () => {
  const { fetchFn } = fakeSite({ '/api/site-settings': [200, '<html>oops'], '/live-check-no-such-page': [500, 'crash'] });
  const problems = await liveCheck({ fetchFn, ...quick });
  assert.ok(problems.some(p => p.includes('/api/site-settings: the answer is not JSON')), problems.join('; '));
  assert.ok(problems.some(p => p.includes('expected our page-not-found (404)')));
});

test('no answer at all, or a database that does not answer, fails', async () => {
  const { fetchFn } = fakeSite({ '/play/': new Error('timed out'), '/rest/v1/rpc/site_public': [503, 'down'] });
  const problems = await liveCheck({ fetchFn, ...quick });
  assert.ok(problems.some(p => p.includes('/play/: no answer (timed out)')), problems.join('; '));
  assert.ok(problems.some(p => p.startsWith('database: answered 503')));
});

test('it waits for the pushed commit, and fails if Vercel never serves it (a failed build or the daily limit)', async () => {
  const later = fakeSite({}, { builds: ['aaaaaaa', 'aaaaaaa', SHA] });
  assert.deepEqual(await liveCheck({ fetchFn: later.fetchFn, commit: SHA, ...quick }), []);
  const never = fakeSite({}, { builds: ['aaaaaaa'] });
  const problems = await liveCheck({ fetchFn: never.fetchFn, commit: SHA, ...quick });
  assert.ok(problems.some(p => p.includes('still built from aaaaaaa')), problems.join('; '));
});

test('the game must be the version in the pushed file', async () => {
  assert.equal(liveVersion('<meta name="game-version" content="0.6.300">'), '0.6.300');
  const { fetchFn } = fakeSite({}, { version: '0.6.299' });
  const problems = await liveCheck({ fetchFn, version: '0.6.300', ...quick });
  assert.deepEqual(problems, ['/play/: the game is 0.6.299, expected 0.6.300']);
});

test('the build step stamps the commit into live-build.txt on Vercel, and never fails the build', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
  // No page in the folder: the tags step is skipped without asking the database, and the stamp is still written
  const page = path.join(dir, 'index.html');
  const env = { ...process.env, VERCEL_GIT_COMMIT_SHA: SHA };
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'site-tags.mjs'), page], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.readFileSync(path.join(dir, 'live-build.txt'), 'utf8'), SHA + '\n');
  const bad = spawnSync(process.execPath, [path.join(root, 'scripts', 'site-tags.mjs'), page], { env: { ...env, VERCEL_GIT_COMMIT_SHA: 'not a sha; rm -rf' }, encoding: 'utf8', timeout: 30000 });
  assert.equal(bad.status, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'live-build.txt'), 'utf8'), SHA + '\n', 'a strange value is not written');
  assert.match(read('.gitignore'), /^www\/live-build\.txt$/m, 'the stamp is never committed');
});

test('GitHub runs the live check after every push to main, with the pushed commit and game version', () => {
  const y = read('.github/workflows/live-check.yml');
  assert.match(y, /push:\s*\n\s*branches: \[main\]/);
  assert.match(y, /workflow_dispatch/);
  assert.match(y, /node scripts\/live-check\.mjs --commit "\$GITHUB_SHA" --version "\$VERSION"/);
  assert.doesNotMatch(y, /run: \|[\s\S]*\$\{\{\s*inputs\./, 'inputs reach the shell through env only');
});

test('the fast tests run on dev pushes too, not only on main', () => {
  const y = read('.github/workflows/tests.yml');
  assert.match(y, /push:\s*\n\s*branches: \[main, dev\]/);
  assert.match(y, /npm run test:quick/);
});
