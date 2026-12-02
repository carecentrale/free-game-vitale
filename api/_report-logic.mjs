// The website's backup for error reports (0.6.144, Nick's rule of 2 Dec 2026). The game's safety net sends a report here
// only when the database could not be reached. This first tries the database itself (from the server, which may still
// reach it); if that fails too, the report is kept in the private backup store (Vercel Blob "drenerics-error-backup") and
// moved into the database's error table later (syncBackups: once a day, and from the admin page). So every report ends up
// in game_errors, once: its report number (report_id) is unique there.
// A report holds the game version, the visit code, the error's words, where it was seen and when. Nothing about a child.
// The file name starts with _ so the website does not serve it as an address of its own.
export const SB_URL = 'https://rsrmuruskjtnxqmzvmnl.supabase.co';
export const SB_KEY = 'sb_publishable_htNBh34wAtN_LnqK3Nv6_A_OYT-v_MU';   // the public key the game itself uses
export const PREFIX = 'error-reports/';
export const MAX_BODY = 4000;
// The website, and the Android app (its pages come from https://localhost inside the app)
export const ORIGINS = ['https://dreneric.com', 'https://www.dreneric.com', 'https://localhost', 'http://localhost', 'capacitor://localhost'];
const DAY = 86400000;

const cut = (v, n) => typeof v === 'string' ? v.slice(0, n) : v == null ? '' : String(v).slice(0, n);

// The report as the database takes it, or null when it is not a report from the game
export function cleanReport(r, now = Date.now()) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  if (typeof r.report_id !== 'string' || !/^[a-z0-9]{8,40}$/.test(r.report_id)) return null;
  let seen = Date.parse(r.seen_at);
  if (!Number.isFinite(seen) || seen < now - 30 * DAY || seen > now + DAY) seen = now;
  return {
    report_id: r.report_id, version: cut(r.version, 20), player_id: cut(r.player_id, 40), message: cut(r.message, 500),
    stack: cut(r.stack, 2000), where_seen: cut(r.where_seen, 80), seen_at: new Date(seen).toISOString(), via: 'backup',
  };
}

// True when the database has the report, also when it had it already: 409 is "this report number is there". (A plain
// insert: "insert or skip" needs the right to read the table, which the game's public key rightly does not have.)
export async function toDatabase(row, fetchFn = fetch) {
  try {
    const r = await fetchFn(SB_URL + '/rest/v1/game_errors', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    });
    return r.ok || r.status === 409;
  } catch (e) { return false; }
}

export function cors(origin) {
  return ORIGINS.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
    : { Vary: 'Origin' };
}

// One request to /api/report. deps: { fetch, putBlob(pathname, text) }
export async function handleReport({ method, origin, body }, deps) {
  const headers = { ...cors(origin), 'Cache-Control': 'no-store' };
  if (method === 'OPTIONS') return { status: 204, headers, body: '' };
  if (method !== 'POST') return { status: 405, headers, body: 'POST only' };
  const text = typeof body === 'string' ? body : body == null ? '' : JSON.stringify(body);
  if (text.length > MAX_BODY) return { status: 413, headers, body: 'Too long' };
  let raw;
  try { raw = JSON.parse(text); } catch (e) { return { status: 400, headers, body: 'Not a report' }; }
  const row = cleanReport(raw, deps.now ? deps.now() : Date.now());
  if (!row) return { status: 400, headers, body: 'Not a report' };
  if (await toDatabase(row, deps.fetch)) return { status: 200, headers, body: 'database' };
  try {
    await deps.putBlob(PREFIX + row.report_id + '.json', JSON.stringify(row));
    return { status: 200, headers, body: 'kept' };
  } catch (e) {
    return { status: 503, headers, body: 'Not kept' };
  }
}

// Moves kept reports into the database, oldest first. deps: { fetch, listBlobs(prefix, limit) -> [{ pathname }],
// readBlob(pathname) -> text, delBlob(pathname) }. A report is deleted from the backup only once the database has it.
export async function syncBackups(deps, max = 100) {
  const items = await deps.listBlobs(PREFIX, max);
  let moved = 0, failed = 0, dropped = 0;
  for (const b of items) {
    let row = null;
    try { row = cleanReport(JSON.parse(await deps.readBlob(b.pathname)), deps.now ? deps.now() : Date.now()); } catch (e) { row = null; }
    if (!row) { await deps.delBlob(b.pathname); dropped++; continue; }   // not a report: nothing to keep
    if (await toDatabase(row, deps.fetch)) { await deps.delBlob(b.pathname); moved++; }
    else { failed++; break; }   // the database is still away: try again next time
  }
  return { moved, failed, dropped, waiting: items.length - moved - dropped };
}
