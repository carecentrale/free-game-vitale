// SPEC-055 (0.6.108): the game moves to dreneric.com.
// One address (SITE in scripts/site-pages.mjs, SHARE_URL in the game), one public contact (drenerics@gmail.com),
// a canonical link on every website page, robots.txt and sitemap.xml, and the old address redirected in vercel.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE, CONTACT_EMAIL, SITE_PAGES, robotsTxt, sitemapXml, INDEXED } from '../site-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => {
  const f = path.join(d, e.name);
  return e.isDirectory() ? walk(f) : [f];
});
const textFiles = dirs => dirs.flatMap(walk).filter(f => /\.(html|js|mjs|ts|json|css|txt|xml|md|sql)$/.test(f))
  .filter(f => !/build\/prototype-3d-v[56]\.html$/.test(f));   // old builds kept only for rollback

test('the site address is dreneric.com, in one place, and the game share link matches it', () => {
  assert.equal(SITE, 'https://dreneric.com');
  for (const f of ['build/prototype-3d-v7.html', 'www/play/index.html', 'www/parents.mjs'])   // SPEC-084: the parents page's code
    assert.ok(read(f).includes(`const SHARE_URL = '${SITE}/';`), f);
  for (const f of ['docs/functions/teacher-interest/index.ts', 'docs/functions/bird-facts/index.ts'])
    assert.ok(read(f).includes(`const SITE = '${SITE}';`), f);
});

test('"vercel.app" appears nowhere in www/, build/, scripts/ or docs/functions/ (only in vercel.json)', () => {
  const hits = textFiles(['www', 'build', 'scripts', 'docs/functions'])
    .filter(f => f !== 'scripts/tests/dreneric.test.mjs' && read(f).includes('vercel.app'));
  assert.deepEqual(hits, []);
});

test('the public contact is support@send.dreneric.com on the website (Nick, 6 Dec 2026); the owner sign-in account is never shown', () => {
  assert.equal(CONTACT_EMAIL, 'support@send.dreneric.com');
  for (const f of ['www/contact.html', 'www/privacy.html']) assert.ok(!read(f).includes('drenerics@gmail.com') || f === 'www/privacy.html' && /drenerics@gmail\.com still sends the teacher emails/.test(read(f)), f + ' still gives the old address');
  assert.ok(read('www/contact.html').includes(`mailto:${CONTACT_EMAIL}`));
  assert.ok(read('www/privacy.html').includes(CONTACT_EMAIL));
  for (const f of Object.keys(SITE_PAGES)) assert.ok(!read(f).includes('yammay@gmail.com'), f);
  // the teacher emails are sent from the contact address when no sender is set
  assert.match(read('docs/functions/teacher-interest/index.ts'), /Deno\.env\.get\('GMAIL_USER'\) \|\| CONTACT/);
});

test('every website page has a canonical link to its dreneric.com address (not the page-not-found page)', () => {
  for (const [f, p] of Object.entries(SITE_PAGES)) {
    const html = read(f);
    if (p.noPreview) { assert.ok(!html.includes('rel="canonical"'), f); continue; }
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}${p.path}">`), f);
  }
});

test('robots.txt and sitemap.xml are written from the site pages, and leave out /admin.html', () => {
  assert.equal(read('www/robots.txt'), robotsTxt());
  assert.equal(read('www/sitemap.xml'), sitemapXml());
  const map = read('www/sitemap.xml');
  assert.ok(!map.includes('admin') && !map.includes('404'));
  // SPEC-102: indexed pages only (no redirect, no noindex), each with its last change date
  for (const p of Object.values(SITE_PAGES)) assert.equal(map.includes(`<loc>${SITE}${p.path}</loc>`), INDEXED(p), p.path);
  assert.ok(!map.includes('how-to-play.html') && !map.includes('delete-my-data.html'));
  assert.match(read('www/robots.txt'), /Disallow: \/admin\.html/);
});

test('vercel.json sends the old address, any page, permanently to the same page on dreneric.com', () => {
  const v = JSON.parse(read('vercel.json'));
  const r = v.redirects.find(r => (r.has || []).some(h => h.type === 'host' && h.value === 'free-game-vitale.vercel.app'));
  assert.ok(r, 'old-address redirect');
  assert.equal(r.source, '/:path*');
  assert.equal(r.destination, `${SITE}/:path*`);
  assert.equal(r.permanent, true);
  // nothing else is redirected, so dreneric.com itself and preview links keep working; since 0.6.157 (SPEC-081) the old
  // guide address goes to the guide's place in the help centre (its part links keep their #part)
  // SPEC-119 (0.6.289): the same for the French and Spanish copies of the website
  assert.equal(v.redirects.length, 3);
  assert.deepEqual(v.redirects[1], { source: '/how-to-play.html', destination: '/help/playing/', permanent: true });
  assert.deepEqual(v.redirects[2], { source: '/:lang(fr|es)/how-to-play.html', destination: '/:lang/help/playing/', permanent: true });
});

test('the guide and the release notes tell players about the new home', () => {
  assert.match(read('www/how-to-play.html'), /Play at <strong>dreneric\.com<\/strong>, in any web browser, or get the app\./);
  assert.ok(read('www/release-notes.html').includes('The game has a new home: dreneric.com! Old links still work and bring you there.'));
});
