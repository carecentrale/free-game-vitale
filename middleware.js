// SPEC-102 part H and part C: the home page only. Writes the owner's Search Console codes (google-site-verification) and,
// while the app is public on Google Play, the app's structured data into the home page's HTML, because Google reads the
// page without running scripts. The settings come from /api/site-settings (Vercel's CDN keeps them 5 minutes), so this
// adds no database call. If anything fails, the page is served exactly as it is in www/index.html.
//
// 0.6.296 (bug of 11 Dec 2026, home page 500 MIDDLEWARE_INVOCATION_FAILED): this file must import NOTHING. Vercel turns
// it into CommonJS, and its old `import ... from './api/_site-logic.mjs'` became a require() of an ES module, which
// crashed before any code ran, so no try/catch could save the page. The few rules it needs are copied below, between the
// "site-logic copy" lines; scripts/tests/search-and-visits.test.mjs checks they give the same HTML as api/_site-logic.mjs.

export const config = { matcher: '/' };   // only '/': the page is fetched as /index.html, which must not run this again

// ---- site-logic copy (keep the same as api/_site-logic.mjs) ----
const OFF = Object.freeze({ counts: false, ga: null, play: false, gsc: [] });
const GA_ID = /^G-[A-Z0-9]{4,16}$/;
const GSC_CODE = /^[A-Za-z0-9_-]{10,100}$/;
function cleanSettings(x) {
  if (!x || typeof x !== 'object') return { ...OFF };
  return {
    counts: x.counts === true,
    ga: typeof x.ga === 'string' && GA_ID.test(x.ga) ? x.ga : null,
    play: x.play === true,
    gsc: Array.isArray(x.gsc) ? x.gsc.filter(c => typeof c === 'string' && GSC_CODE.test(c)).slice(0, 5) : [],
  };
}
const escAttr = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const APP_LD = {
  '@context': 'https://schema.org', '@type': ['VideoGame', 'MobileApplication'], name: 'Adventurers of Drenerics',
  url: 'https://play.google.com/store/apps/details?id=com.drenerics.adventurers', operatingSystem: 'Android',
  applicationCategory: 'GameApplication', contentRating: 'Everyone 10+',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};
function homeTags(s) {
  const c = cleanSettings(s);
  let out = c.gsc.map(code => `<meta name="google-site-verification" content="${escAttr(code)}">`).join('\n');
  if (c.play) out += (out ? '\n' : '') + `<script type="application/ld+json">${JSON.stringify(APP_LD)}</script>`;
  return out;
}
function withHomeTags(html, s) {
  const tags = homeTags(s);
  if (!tags || !html.includes('</head>')) return html;
  return html.replace('</head>', `<!-- site-server-tags -->\n${tags}\n</head>`);
}
// ---- end site-logic copy ----

export default async function middleware(request) {
  try {
    const url = new URL(request.url);
    const [page, set] = await Promise.all([
      fetch(new URL('/index.html', url), { headers: { 'x-site-tags': '1' } }),
      fetch(new URL('/api/site-settings', url), { signal: AbortSignal.timeout(3000) })
        .then(r => r.ok ? r.json() : OFF).catch(() => OFF),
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
