// Live-site check (11 Dec 2026, Nick's choice after the middleware outage of the same day).
// Opens the live website the way a visitor does, after every push to main (.github/workflows/live-check.yml), and fails
// when a page answers with an error, shows one of Vercel's crash pages, or the game is not the version just pushed.
// The fast tests only read files; this is the one check that loads the site as Vercel really serves it.
//
//   node scripts/live-check.mjs                          check https://dreneric.com now
//   node scripts/live-check.mjs --commit <sha>           wait (up to 10 minutes) until the site is built from that commit
//                                                         (/live-build.txt, written by scripts/site-tags.mjs on Vercel)
//   node scripts/live-check.mjs --version 0.6.300        and check that /play/ is that game version
//   node scripts/live-check.mjs --base https://...       check another address (a preview deployment)
//
// It sends nothing about anyone: plain page requests, plus one read of the website's public switches from the database.
import { pathToFileURL } from 'node:url';

export const SITE = 'https://dreneric.com';
export const SUPABASE = 'https://rsrmuruskjtnxqmzvmnl.supabase.co';
export const PUBLISHABLE = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';

// Each page and what must be in it. kind: html (a web page), json (an answer from our own server code), missing (must be
// our own page-not-found, never a crash)
export const PAGES = [
  { path: '/', kind: 'html', has: 'Adventurers of Drenerics' },
  { path: '/play/', kind: 'html', has: 'name="game-version"' },
  { path: '/parents', kind: 'html', has: '<html' },
  { path: '/admin.html', kind: 'html', has: '<html' },
  { path: '/privacy.html', kind: 'html', has: '<html' },
  { path: '/help/', kind: 'html', has: '<html' },
  { path: '/release-notes.html', kind: 'html', has: '<html' },
  { path: '/whats-new/the-world/', kind: 'html', has: '<html' },   // SPEC-161: a theme page
  { path: '/store/', kind: 'html', has: '<html' },
  { path: '/api/site-settings', kind: 'json' },
  { path: '/live-check-no-such-page', kind: 'missing' },
];

// Words Vercel puts on its own error pages (a crash at load can still answer 200 on some routes)
export const VERCEL_ERRORS = [
  'MIDDLEWARE_INVOCATION_FAILED', 'FUNCTION_INVOCATION_FAILED', 'FUNCTION_INVOCATION_TIMEOUT', 'EDGE_FUNCTION_INVOCATION_FAILED',
  'DEPLOYMENT_NOT_FOUND', 'NO_RESPONSE_FROM_FUNCTION', 'INTERNAL_FUNCTION_INVOCATION_FAILED', 'This Serverless Function has crashed',
  'An error occurred with your deployment',
];

export function liveVersion(html) {
  const m = /<meta name="game-version" content="([0-9]+\.[0-9]+\.[0-9]+)"/.exec(html || '');
  return m ? m[1] : null;
}

// One page's answer: a list of problems (empty when the page is fine)
export function pageProblems(page, status, body, headers = {}) {
  const out = [];
  const err = headers['x-vercel-error'];
  if (err) out.push(`${page.path}: Vercel error ${err}`);
  const crash = VERCEL_ERRORS.find(w => (body || '').includes(w));
  if (crash) out.push(`${page.path}: Vercel's error page (${crash})`);
  if (page.kind === 'missing') {
    if (status !== 404) out.push(`${page.path}: answered ${status}, expected our page-not-found (404)`);
    return out;
  }
  if (status !== 200) out.push(`${page.path}: answered ${status}`);
  if (page.kind === 'json') {
    try { JSON.parse(body); } catch (e) { out.push(`${page.path}: the answer is not JSON`); }
  } else if (page.has && !(body || '').includes(page.has)) out.push(`${page.path}: the page is missing "${page.has}"`);
  return out;
}

async function get(fetchFn, url, opts = {}) {
  try {
    const r = await fetchFn(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), ...opts });
    const headers = {};
    if (r.headers && typeof r.headers.forEach === 'function') r.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    return { status: r.status, body: await r.text(), headers };
  } catch (e) {
    return { status: 0, body: '', headers: {}, error: String(e && e.message || e) };
  }
}

// Wait until the live site is built from the commit just pushed (Vercel takes a minute or two). Returns the commit seen.
export async function waitForCommit({ base = SITE, commit, fetchFn = fetch, tries = 40, pauseMs = 15000, sleep } = {}) {
  const nap = sleep || (ms => new Promise(r => setTimeout(r, ms)));
  let seen = null;
  for (let i = 0; i < tries; i++) {
    const r = await get(fetchFn, base + '/live-build.txt?live-check=' + Date.now(), { cache: 'no-store' });
    seen = r.status === 200 ? (r.body || '').trim() : null;
    if (seen && commit && seen.startsWith(commit.slice(0, 7)) && commit.startsWith(seen.slice(0, 7))) return seen;
    if (i < tries - 1) await nap(pauseMs);
  }
  return seen;
}

export async function liveCheck({ base = SITE, commit = null, version = null, fetchFn = fetch, tries, pauseMs, sleep } = {}) {
  const problems = [];
  if (commit) {
    const seen = await waitForCommit({ base, commit, fetchFn, tries, pauseMs, sleep });
    if (!seen || !seen.startsWith(commit.slice(0, 7))) problems.push(`the site is still built from ${seen ? seen.slice(0, 7) : 'an unknown commit'} after waiting, expected ${commit.slice(0, 7)}`);
  }
  for (const page of PAGES) {
    const r = await get(fetchFn, base + page.path);
    if (r.error) { problems.push(`${page.path}: no answer (${r.error})`); continue; }
    problems.push(...pageProblems(page, r.status, r.body, r.headers));
    if (page.path === '/play/' && version && r.status === 200) {
      const v = liveVersion(r.body);
      if (v !== version) problems.push(`/play/: the game is ${v || 'no version'}, expected ${version}`);
    }
  }
  // The database answers (the same public read the website's switches use)
  const db = await get(fetchFn, SUPABASE + '/rest/v1/rpc/site_public', {
    method: 'POST', headers: { apikey: PUBLISHABLE, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (db.status !== 200) problems.push(`database: answered ${db.status || 'nothing'}${db.error ? ' (' + db.error + ')' : ''}`);
  return problems;
}

function arg(name) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : null;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const base = (arg('base') || SITE).replace(/\/+$/, '');
  const version = arg('version');
  const commit = arg('commit');
  const problems = await liveCheck({ base, commit, version });
  if (problems.length) {
    console.log(`Live check FAILED for ${base}:`);
    for (const p of problems) console.log('  - ' + p);
    process.exit(1);
  }
  console.log(`Live check OK for ${base}${commit ? ' (commit ' + commit.slice(0, 7) + ')' : ''}${version ? ' (game ' + version + ')' : ''}: ${PAGES.length} pages and the database answer.`);
}
