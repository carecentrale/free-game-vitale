// SPEC-102 (Website and search): the rules shared by /api/site-settings and the home page's middleware, kept here so the
// tests can run them. Everything here is public by design: switches, a Google Analytics 4 ID and Search Console codes.
export const SUPABASE = 'https://rsrmuruskjtnxqmzvmnl.supabase.co';
export const PUBLISHABLE = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';
// Off is always the safe side: no counter, no Google tag, no badge, no codes
export const OFF = Object.freeze({ counts: false, ga: null, play: false, gsc: [], ph: null });
export const GA_ID = /^G-[A-Z0-9]{4,16}$/;
export const GSC_CODE = /^[A-Za-z0-9_-]{10,100}$/;
export const PH_KEY = /^phc_[A-Za-z0-9_-]{20,80}$/;   // SPEC-149: PostHog's project key (public by design)
// How long Vercel's CDN keeps one answer (seconds): an admin change reaches every page within 5 minutes, and the database
// is asked about once every 5 minutes per CDN region, whatever the traffic (Nick's standard practice: cache, cut repeat calls)
export const CDN_SECONDS = 300;
export const CACHE_HEADER = `public, max-age=60, s-maxage=${CDN_SECONDS}, stale-while-revalidate=${CDN_SECONDS}`;

// Whatever the database answers, only these five values, each checked again, leave this function
export function cleanSettings(x) {
  if (!x || typeof x !== 'object') return { ...OFF };
  return {
    counts: x.counts === true,
    ga: typeof x.ga === 'string' && GA_ID.test(x.ga) ? x.ga : null,
    play: x.play === true,
    gsc: Array.isArray(x.gsc) ? x.gsc.filter(c => typeof c === 'string' && GSC_CODE.test(c)).slice(0, 5) : [],
    ph: x.counts === true && x.ph && typeof x.ph.key === 'string' && PH_KEY.test(x.ph.key)
      ? { key: x.ph.key, region: x.ph.region === 'us' ? 'us' : 'eu' } : null,
  };
}

export async function readSettings(fetchFn) {
  try {
    const r = await fetchFn(SUPABASE + '/rest/v1/rpc/site_public', {
      method: 'POST', headers: { apikey: PUBLISHABLE, 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return { ...OFF };
    return cleanSettings(await r.json());
  } catch (e) { return { ...OFF }; }
}

const escAttr = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// The tags the home page gets from the server (part H: Search Console codes; part C: the app's structured data while
// play_listing_live is on). Written into the HTML itself, because Google's verification reads the page without scripts.
export const APP_LD = {
  '@context': 'https://schema.org', '@type': ['VideoGame', 'MobileApplication'], name: 'Adventurers of Drenerics',
  url: 'https://play.google.com/store/apps/details?id=com.drenerics.adventurers', operatingSystem: 'Android',
  applicationCategory: 'GameApplication', contentRating: 'Everyone 10+',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};
export function homeTags(s) {
  const c = cleanSettings(s);
  let out = c.gsc.map(code => `<meta name="google-site-verification" content="${escAttr(code)}">`).join('\n');
  if (c.play) out += (out ? '\n' : '') + `<script type="application/ld+json">${JSON.stringify(APP_LD)}</script>`;
  return out;
}
// Puts the tags just before </head>, once
export function withHomeTags(html, s) {
  const tags = homeTags(s);
  if (!tags || !html.includes('</head>')) return html;
  return html.replace('</head>', `<!-- site-server-tags -->\n${tags}\n</head>`);
}
