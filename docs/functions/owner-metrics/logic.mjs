// The rules of the server function "owner-metrics" (SPEC-149 parts B and C), kept apart from index.ts so the tests can run
// them (scripts/tests/owner-metrics.test.mjs). Pure functions only: no network, no database, no secrets.
// Every number it makes is a day's total. Nothing here ever holds a visit code, a world code, a name or anything a player typed.

export const SOURCES = ['game', 'posthog', 'search', 'play'];
export const SERVER_ID = 'dreneric-server';          // the one fixed sender of the nightly totals in PostHog
export const PH_PROJECT = '821090';                   // PostHog US project "Drenerics website" (Nick's choice of 15 Dec 2026)
export const PH_EVENTS = ['play_now_clicked', 'get_app_clicked', 'parents_signin_started', 'help_search_used'];
export const SC_SITE = 'sc-domain:dreneric.com';
export const PLAY_BUCKET = 'pubsite_prod_8987665401217843877';
export const PLAY_PACKAGE = 'com.drenerics.adventurers';
export const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/devstorage.read_only';
const DAY = 864e5;

// ---- When the job runs: pg_cron calls every hour at :20 (UTC); the work happens once, at the owner's Toronto hour ----
export function torontoParts(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
// settings: { on, hour, top_n } from owner_metrics_settings(); lastRunAt: when the last nightly run started (ms) or null
export function runDue(ms, settings, lastRunAt) {
  if (!settings || settings.on === false) return false;
  const now = torontoParts(ms);
  if (now.hour !== Number(settings.hour ?? 4)) return false;
  return !lastRunAt || torontoParts(lastRunAt).date !== now.date;
}
// The UTC day n days before the day of ms, as YYYY-MM-DD (our records and Insights count by UTC day)
export const utcDay = (ms, back = 1) => new Date(Math.floor(ms / DAY) * DAY - back * DAY).toISOString().slice(0, 10);
export const nextDay = d => new Date(Date.parse(d + 'T00:00:00Z') + DAY).toISOString().slice(0, 10);
export const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'));

// ---- Rows for owner_metrics_daily ----
export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'x';
// A detail (a page, a search, a country) as kept: one line, no query string, at most 200 characters
export const dim = s => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[?#].*$/, m => /^#(home|limits|activity|learning|account|support)$/.test(m) ? m : '').trim().slice(0, 200);
const num = v => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[,%\s]/g, '')); return Number.isFinite(n) ? n : null; };
export function row(day, source, metric, value, dimension = '') {
  const v = num(value);
  if (!isDay(day) || !SOURCES.includes(source) || v === null) return null;
  return { day, source, metric: slug(metric), dimension: dim(dimension), value: v };
}
// Rows with the same key are added up (a CSV can hold one detail twice); null rows are dropped
export function merge(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!r) continue;
    const k = [r.day, r.source, r.metric, r.dimension].join('\u0001');
    const was = m.get(k);
    m.set(k, was ? { ...was, value: was.value + r.value } : { ...r });
  }
  return [...m.values()];
}

// ---- Our game records (owner_metrics_game) ----
export function gameRows(day, g) {
  if (!g) return [];
  const out = [row(day, 'game', 'active_players', g.active_players), row(day, 'game', 'active_players_week', g.active_players_week),
    row(day, 'game', 'new_games', g.new_games), row(day, 'game', 'tutor_talks', g.tutor_talks)];
  let total = 0;
  for (const k of g.kinds || []) { if (/^[a-z0-9_]{1,60}$/.test(k.kind || '')) { out.push(row(day, 'game', 'kind_count', k.n, k.kind)); total += Number(k.n) || 0; } }
  out.push(row(day, 'game', 'records', total));
  // families holding each plan that day (a count, not a total: the tab shows the latest day's)
  for (const [plan, n] of Object.entries(g.plans || {})) if (/^[a-z0-9_]{1,30}$/.test(plan)) out.push(row(day, 'game', 'plan_' + plan, n));
  return merge(out);
}
// Part B: the day's totals for PostHog, one game_daily_total event per record kind plus active players. Only kind, count
// and day: never a visit code, world code or name (the kinds already passed the "3 visit codes" rule in the database).
export function gameEvents(day, g) {
  if (!g || !isDay(day)) return [];
  const at = day + 'T12:00:00Z', ev = (kind, count) => ({ event: 'game_daily_total', timestamp: at,
    properties: { distinct_id: SERVER_ID, kind, count: Number(count) || 0, day, $process_person_profile: false, $lib: 'dreneric-server' } });
  return [ev('active_players', g.active_players), ...(g.kinds || []).filter(k => /^[a-z0-9_]{1,60}$/.test(k.kind || '')).map(k => ev(k.kind, k.n))];
}

// ---- PostHog (query API, HogQL) ----
export const phApp = region => region === 'eu' ? 'https://eu.posthog.com' : 'https://us.posthog.com';
export const phIngest = region => region === 'eu' ? 'https://eu.i.posthog.com' : 'https://us.i.posthog.com';
export function phQueries(day, topN) {
  if (!isDay(day)) throw new Error('bad day');
  const n = Math.max(3, Math.min(50, Number(topN) || 10));
  const when = `timestamp >= toDateTime('${day} 00:00:00', 'UTC') and timestamp < toDateTime('${nextDay(day)} 00:00:00', 'UTC')`;
  return {
    totals: `select count(), uniq(distinct_id) from events where event = '$pageview' and ${when}`,
    pages: `select coalesce(properties.$pathname, '') as p, count() as c from events where event = '$pageview' and ${when} group by p order by c desc limit ${n}`,
    referrers: `select coalesce(properties.$referring_domain, '') as r, count() as c from events where event = '$pageview' and ${when} and r not in ('', '$direct') group by r order by c desc limit ${n}`,
    events: `select event, count() as c from events where event in (${PH_EVENTS.map(e => `'${e}'`).join(', ')}) and ${when} group by event`,
  };
}
// results: { totals, pages, referrers, events } as PostHog's `results` arrays
export function phRows(day, res) {
  const out = [];
  const t = (res.totals || [])[0] || [];
  out.push(row(day, 'posthog', 'pageviews', t[0] ?? 0), row(day, 'posthog', 'visitors', t[1] ?? 0));
  for (const [p, c] of res.pages || []) if (p) out.push(row(day, 'posthog', 'page_views', c, p));
  for (const [r, c] of res.referrers || []) if (r) out.push(row(day, 'posthog', 'referrers', c, r));
  for (const [e, c] of res.events || []) if (PH_EVENTS.includes(e)) out.push(row(day, 'posthog', e, c));
  return merge(out);
}

// ---- Google sign-in for the service account (one token for Search Console and the Play bucket, read-only scopes) ----
const b64url = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64urlText = t => b64url(new TextEncoder().encode(t));
export function parseServiceAccount(text) {
  let sa; try { sa = JSON.parse(text || ''); } catch (_e) { return null; }
  if (!sa || typeof sa.client_email !== 'string' || typeof sa.private_key !== 'string' || !sa.private_key.includes('PRIVATE KEY')) return null;
  return { email: sa.client_email, key: sa.private_key, tokenUri: sa.token_uri || 'https://oauth2.googleapis.com/token' };
}
export async function googleAssertion(sa, nowMs, scopes = GOOGLE_SCOPES) {
  const iat = Math.floor(nowMs / 1000);
  const unsigned = b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64urlText(JSON.stringify({ iss: sa.email, scope: scopes, aud: sa.tokenUri, iat, exp: iat + 3600 }));
  const pem = sa.key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  return unsigned + '.' + b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(unsigned)));
}

// ---- Search Console (search analytics) ----
export const scUrl = () => 'https://searchconsole.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(SC_SITE) + '/searchAnalytics/query';
export const scBody = (from, to, dimensions, rowLimit = 1000) => ({ startDate: from, endDate: to, dimensions, rowLimit, dataState: 'final' });
// byDate: rows of dimension ['date']; tops: { [day]: { query: rows, page: rows } }
export function searchRows(byDate, tops) {
  const out = [];
  for (const r of byDate || []) {
    const day = (r.keys || [])[0];
    out.push(row(day, 'search', 'clicks', r.clicks), row(day, 'search', 'impressions', r.impressions), row(day, 'search', 'position', Math.round((r.position || 0) * 10) / 10));
  }
  for (const [day, t] of Object.entries(tops || {})) {
    for (const r of t.query || []) out.push(row(day, 'search', 'query_clicks', r.clicks, (r.keys || [])[0]), row(day, 'search', 'query_impressions', r.impressions, (r.keys || [])[0]));
    for (const r of t.page || []) out.push(row(day, 'search', 'page_clicks', r.clicks, String((r.keys || [])[0] || '').replace(/^https?:\/\/[^/]+/, '') || '/'));
  }
  return merge(out);
}
// Google's "not allowed" for a site the account was not added to yet: the tab then says "not connected yet"
export const scNotConnected = (status, text) => status === 403 || (status === 401) || /does not have sufficient permission|not.*(owner|user).*site/i.test(text || '');

// ---- Play Console statistics (CSV files in the reports bucket) ----
export function playMonths(ms, count = 2) {
  const out = [], d = new Date(ms);
  for (let i = 0; i < count; i++) { const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); out.push(m.toISOString().slice(0, 7).replace('-', '')); }
  return out;
}
export const PLAY_FILES = [
  { kind: 'overview', path: (pkg, ym) => `stats/installs/installs_${pkg}_${ym}_overview.csv` },
  { kind: 'country', path: (pkg, ym) => `stats/installs/installs_${pkg}_${ym}_country.csv` },
  { kind: 'traffic', path: (pkg, ym) => `stats/store_performance/store_performance_${pkg}_${ym}_traffic_source.csv` },
];
export const playUrl = path => 'https://storage.googleapis.com/storage/v1/b/' + PLAY_BUCKET + '/o/' + encodeURIComponent(path) + '?alt=media';
// Play's CSV files are UTF-16 with a byte-order mark; some are UTF-8
export function decodeCsv(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  const t = new TextDecoder('utf-8').decode(b);
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}
export function parseCsv(text) {
  const rows = []; let cur = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { cur.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; cur.push(cell); cell = ''; if (cur.some(x => x !== '')) rows.push(cur); cur = []; }
    else cell += c;
  }
  cur.push(cell); if (cur.some(x => x !== '')) rows.push(cur);
  return rows;
}
const col = (head, re) => head.findIndex(h => re.test(h));
// kind: 'overview' (every number column, one row a day), 'country' (installs by country), 'traffic' (store listing
// visitors and acquisitions by traffic source, with the UTM source when Google gives one, and their day totals)
export function playRows(kind, text, sinceDay) {
  const t = parseCsv(text); if (t.length < 2) return [];
  const head = t[0].map(h => h.trim().toLowerCase()), iDate = col(head, /^date$/);
  if (iDate < 0) return [];
  const out = [];
  for (const r of t.slice(1)) {
    const day = String(r[iDate] || '').trim();
    if (!isDay(day) || (sinceDay && day < sinceDay)) continue;
    if (kind === 'overview') {
      head.forEach((h, i) => { if (i !== iDate && !/package|^date$/.test(h) && num(r[i]) !== null && String(r[i]).trim() !== '') out.push(row(day, 'play', h, r[i])); });
    } else if (kind === 'country') {
      const iC = col(head, /^country/), iN = col(head, /daily user installs|user acquisitions|installs/);
      if (iC >= 0 && iN >= 0 && num(r[iN])) out.push(row(day, 'play', 'country_installs', r[iN], r[iC]));
    } else if (kind === 'traffic') {
      const iS = col(head, /^traffic source/), iU = col(head, /^utm source/), iV = col(head, /store listing visitors/), iA = col(head, /store listing acquisitions/);
      const src = [iS >= 0 ? r[iS] : '', iU >= 0 && r[iU] ? 'utm ' + r[iU] : ''].filter(Boolean).join(', ') || 'other';
      for (const [m, i] of [['store_listing_visitors', iV], ['store_listing_acquisitions', iA]]) {
        if (i < 0 || num(r[i]) === null) continue;
        out.push(row(day, 'play', m, r[i]), row(day, 'play', 'source_' + m.replace('store_listing_', ''), r[i], src));
      }
    }
  }
  return merge(out);
}

// A few safe words about what went wrong: never a key, an address or anything from a request
export const why = e => String((e && e.message) || e || '').replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 110);
