// SPEC-102 part H and part C, without a middleware (0.6.297, after the 0.6.296 bug: the home page's middleware crashed on
// load and Vercel showed "500 MIDDLEWARE_INVOCATION_FAILED" to every visitor). Vercel runs this as the build command
// (vercel.json "buildCommand"), before it publishes www/: it reads the owner's Search Console codes and the Play switch
// from the database's site_public() and writes their tags into www/index.html once. Nothing runs before the home page
// any more, so nothing can stop it opening. A new code typed in the owner card reaches the page at the next release.
// It never fails a build: if the settings can't be read, the page is published as it is (no tags), and it exits 0.
//   node scripts/site-tags.mjs [file]      (default www/index.html)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSettings, withHomeTags } from '../api/_site-logic.mjs';

const MARK = /<!-- site-server-tags -->\n[\s\S]*?\n(?=<\/head>)/;
// Takes out tags an earlier run wrote, so running it twice gives the same page
export const withoutHomeTags = html => html.replace(MARK, '');
export async function writeHomeTags(file, fetchFn) {
  const html = fs.readFileSync(file, 'utf8');
  const set = await readSettings(fetchFn);
  const out = withHomeTags(withoutHomeTags(html), set);
  if (out !== html) fs.writeFileSync(file, out);
  return { codes: set.gsc.length, play: set.play };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'www', 'index.html');
  try {
    const r = await writeHomeTags(file, fetch);
    console.log(`site-tags: ${r.codes} Search Console code(s), app details ${r.play ? 'on' : 'off'}`);
  } catch (e) { console.log('site-tags: skipped (' + e.message + '); the home page is published as it is'); }
  // Live-site check (11 Dec 2026): which commit this deployment was built from, so scripts/live-check.mjs knows when the
  // new site is live. The repository is public, so the commit is no secret. Never fails the build either.
  try {
    const sha = process.env.VERCEL_GIT_COMMIT_SHA;
    if (sha && /^[0-9a-f]{7,40}$/.test(sha)) fs.writeFileSync(path.join(path.dirname(file), 'live-build.txt'), sha + '\n');
  } catch (e) { console.log('site-tags: live-build.txt skipped (' + e.message + ')'); }
  process.exit(0);
}
