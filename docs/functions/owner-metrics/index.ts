// Supabase Edge Function "owner-metrics" (SPEC-149 parts B and C). Source kept here so every change has a commit. Deploy
// with verify_jwt off, together with ./logic.mjs.
// Once a night (the owner's metrics_hour, Toronto time) it saves yesterday's numbers in owner_metrics_daily, one row per
// day, source, number and detail, from four sources: our own game records (owner_metrics_game, counts only, kinds from
// fewer than 3 visit codes left out), PostHog (website visits, query API), Google Search Console (search analytics) and
// Google Play Console (statistics CSV files in the reports bucket). It also sends PostHog the day's game totals, one
// game_daily_total event per record kind from the fixed sender "dreneric-server" (part B). Nothing about any player leaves.
// A source that fails or is not connected is noted in owner_metrics_runs; the other sources still run, and the Owner
// metrics tab shows "Waiting for numbers" (or "not connected yet") for it.
// Secrets, set only in Supabase (never in this repository): POSTHOG_READ_KEY (PostHog personal API key, read-only query
// scope, project "Drenerics website"), GOOGLE_METRICS_SA (the JSON key of the service account drenerics-metrics, no Cloud
// roles: Search Console restricted user, Play Console "View app information and download bulk reports"). Optional:
// POSTHOG_PROJECT_ID. The PostHog project key (phc_, public by design) and region come from site_settings. The schedule's
// call carries a secret made inside the database and kept in its vault (owner_metrics_cron_ok checks it).
//
// POST {action:'tick'} (the schedule, every hour at :20): does the night's work once, at the owner's hour.
// POST {action:'run', days?: 1..90} (the owner's "Collect now"): does it now; days > 1 also fills earlier days.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { runDue, utcDay, isDay, gameRows, gameEvents, phApp, phIngest, phQueries, phRows, PH_PROJECT, parseServiceAccount, googleAssertion,
  scUrl, scBody, searchRows, scNotConnected, playMonths, PLAY_FILES, PLAY_PACKAGE, playUrl, decodeCsv, playRows, why } from './logic.mjs';

const OWNER = 'yammay@gmail.com';   // the owner's sign-in account (only it may start a run by hand), not the public contact
const SITE = 'https://dreneric.com';
const url = Deno.env.get('SUPABASE_URL')!;
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type, apikey, authorization', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
type Row = { day: string; source: string; metric: string; dimension: string; value: number };

async function save(rows: Row[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from('owner_metrics_daily').upsert(rows.slice(i, i + 500).map(r => ({ ...r, saved_at: new Date().toISOString() })), { onConflict: 'day,source,metric,dimension' });
    if (error) throw new Error('save ' + error.message);
  }
  return rows.length;
}
async function note(day: string, source: string, ok: boolean, numbers: number, w: string, byOwner: boolean) {
  try { await db.from('owner_metrics_runs').insert({ day, source, ok, numbers, why: w ? w.slice(0, 120) : null, by_owner: byOwner }); } catch (_e) { /* best effort */ }
}
const days = (n: number) => Array.from({ length: n }, (_, i) => utcDay(Date.now(), n - i));   // oldest first, ending yesterday

// ---- Our game records ----
async function gameDay(day: string) {
  const { data, error } = await db.rpc('owner_metrics_game', { p_day: day });
  if (error) throw new Error('game ' + error.message);
  return data;
}

// ---- PostHog ----
async function hogql(host: string, project: string, key: string, query: string) {
  const r = await fetch(`${host}/api/projects/${project}/query/`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name: 'owner-metrics' }) });
  if (!r.ok) throw new Error('posthog ' + r.status);
  return (await r.json()).results || [];
}
async function posthogDays(list: string[], region: string, topN: number) {
  const key = Deno.env.get('POSTHOG_READ_KEY');
  if (!key) throw new Error('not connected yet: no PostHog read key');
  const host = phApp(region), project = Deno.env.get('POSTHOG_PROJECT_ID') || PH_PROJECT;
  let n = 0;
  for (const day of list) {
    const q = phQueries(day, topN), res: Record<string, unknown[]> = {};
    for (const k of Object.keys(q)) res[k] = await hogql(host, project, key, (q as Record<string, string>)[k]);
    n += await save(phRows(day, res));
  }
  return n;
}
// Part B: the day's game totals to PostHog, once a day (a day already sent is not sent again)
async function sendTotals(day: string, g: unknown, site: Record<string, string>) {
  const { data: sent } = await db.from('owner_metrics_runs').select('id').eq('source', 'posthog_send').eq('day', day).eq('ok', true).limit(1);
  if (sent && sent.length) return -1;
  if (!/^phc_[A-Za-z0-9_-]{20,80}$/.test(site.ph_key || '')) throw new Error('no PostHog project key in Website and search');
  const batch = gameEvents(day, g);
  if (!batch.length) return 0;
  const r = await fetch(phIngest(site.ph_region) + '/batch/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: site.ph_key, batch }) });
  if (!r.ok) throw new Error('posthog send ' + r.status);
  return batch.length;
}

// ---- Google (Search Console and the Play reports bucket) ----
async function googleToken() {
  const sa = parseServiceAccount(Deno.env.get('GOOGLE_METRICS_SA') || '');
  if (!sa) throw new Error('not connected yet: no Google metrics key');
  const r = await fetch(sa.tokenUri, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await googleAssertion(sa, Date.now()) }) });
  if (!r.ok) throw new Error('google sign-in ' + r.status);
  return (await r.json()).access_token as string;
}
async function sc(token: string, body: unknown) {
  const r = await fetch(scUrl(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(scNotConnected(r.status, t) ? 'not connected yet: Search Console has not added the account' : 'search ' + r.status); }
  return (await r.json()).rows || [];
}
async function searchDays(token: string, back: number, topN: number) {
  // Google's numbers are 2 to 3 days late: ask for the last few days each night and keep what has arrived
  const from = utcDay(Date.now(), back + 3), to = utcDay(Date.now(), 1);
  const byDate = await sc(token, scBody(from, to, ['date']));
  const tops: Record<string, { query: unknown[]; page: unknown[] }> = {};
  for (const r of byDate.slice(-Math.min(byDate.length, Math.max(4, back + 3)))) {
    const day = r.keys[0];
    tops[day] = { query: await sc(token, scBody(day, day, ['query'], topN)), page: await sc(token, scBody(day, day, ['page'], topN)) };
  }
  return await save(searchRows(byDate, tops));
}
async function playDays(token: string, back: number) {
  const since = utcDay(Date.now(), Math.max(back, 10)); let n = 0, files = 0;
  for (const ym of playMonths(Date.now(), back > 25 ? 4 : 2)) for (const f of PLAY_FILES) {
    const r = await fetch(playUrl(f.path(PLAY_PACKAGE, ym)), { headers: { authorization: 'Bearer ' + token } });
    if (r.status === 404) continue;   // no file yet for that month (or no store traffic)
    if (r.status === 401 || r.status === 403) throw new Error('not connected yet: the Play reports are not open to the account');
    if (!r.ok) throw new Error('play ' + r.status);
    files++;
    n += await save(playRows(f.kind, decodeCsv(new Uint8Array(await r.arrayBuffer())), since));
  }
  if (!files) throw new Error('no Play statistics files yet');
  return n;
}

async function run(back: number, byOwner: boolean) {
  const { data: S } = await db.rpc('owner_metrics_settings');
  const { data: st } = await db.from('site_settings').select('key,value').in('key', ['ph_key', 'ph_region']);
  const site: Record<string, string> = Object.fromEntries((st || []).map((r: { key: string; value: string }) => [r.key, r.value]));
  const topN = Math.max(3, Math.min(50, Number(S?.top_n) || 10)), list = days(back), yday = utcDay(Date.now(), 1), report: Record<string, unknown> = {};
  const step = async (source: string, f: () => Promise<number>) => {
    try { const n = await f(); report[source] = n; if (n >= 0) await note(yday, source, true, n, '', byOwner); }
    catch (e) { report[source] = why(e); await note(yday, source, false, 0, why(e), byOwner); console.error('owner-metrics ' + source + ': ' + why(e)); }
  };
  let gYday: unknown = null;
  await step('game', async () => { let n = 0; for (const d of list) { const g = await gameDay(d); if (d === yday) gYday = g; n += await save(gameRows(d, g)); } return n; });
  await step('posthog_send', async () => gYday ? await sendTotals(yday, gYday, site) : 0);
  await step('posthog', () => posthogDays(back > 1 ? list : days(2), site.ph_region || 'us', topN));
  let token = '';
  await step('search', async () => { token = await googleToken(); return await searchDays(token, back, topN); });
  await step('play', async () => { token = token || await googleToken(); return await playDays(token, back); });
  return report;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    // Who may call: the schedule (its secret), or the owner signed in on the admin page
    const cron = req.headers.get('x-cron-secret') || '';
    let byCron = false, allowed = false;
    if (cron.length >= 32 && cron.length <= 128) { const { data } = await db.rpc('owner_metrics_cron_ok', { p: cron }); byCron = allowed = data === true; }
    if (!allowed) {
      const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data } = await asUser.auth.getUser();
      allowed = !!data && !!data.user && data.user.email === OWNER;
    }
    if (!allowed) return json({ ok: false, error: 'owner only' }, 403);
    const body = await req.json().catch(() => ({}));
    if (body.action === 'run' && !byCron) return json({ ok: true, report: await run(Math.max(1, Math.min(90, Math.floor(Number(body.days) || 1))), true) });
    const { data: S } = await db.rpc('owner_metrics_settings');
    const { data: last } = await db.from('owner_metrics_runs').select('ran_at').eq('source', 'game').eq('by_owner', false).order('ran_at', { ascending: false }).limit(1);
    if (!runDue(Date.now(), S, last && last[0] ? Date.parse(last[0].ran_at) : null)) return json({ ok: true, waiting: true });
    return json({ ok: true, report: await run(1, false) });
  } catch (e) {
    console.error('owner-metrics: ' + why(e));
    return json({ ok: false, error: 'server', why: why(e) });
  }
});
