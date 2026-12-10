// SPEC-102 part H and part C: the home page only. Writes the owner's Search Console codes (google-site-verification) and,
// while the app is public on Google Play, the app's structured data into the home page's HTML, because Google reads the
// page without running scripts. The settings come from /api/site-settings (Vercel's CDN keeps them 5 minutes), so this
// adds no database call. If anything fails, the page is served exactly as it is in www/index.html.
import { withHomeTags, OFF, cleanSettings } from './api/_site-logic.mjs';

export const config = { matcher: '/' };   // only '/': the page is fetched as /index.html, which must not run this again

export default async function middleware(request) {
  const url = new URL(request.url);
  try {
    const [page, set] = await Promise.all([
      fetch(new URL('/index.html', url), { headers: { 'x-site-tags': '1' } }),
      fetch(new URL('/api/site-settings', url)).then(r => r.ok ? r.json() : OFF).catch(() => OFF),
    ]);
    if (!page.ok) return;
    const html = withHomeTags(await page.text(), cleanSettings(set));
    const headers = new Headers(page.headers);
    headers.delete('content-length'); headers.delete('content-encoding'); headers.delete('etag');
    headers.set('content-type', 'text/html; charset=utf-8');
    headers.set('cache-control', 'public, max-age=0, must-revalidate');
    return new Response(html, { status: 200, headers });
  } catch (e) { return; }
}
