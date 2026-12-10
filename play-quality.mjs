// Google Play quality check (10 Dec 2026, Nicola's request). Google's Product Requirements from 15 Feb 2027:
//   memory: P90 anonymous RSS + swap, and bitmap memory, under Google's limits on phones and tablets (Android vitals);
//   DEX: games with more than 50 MB of DEX code need 25% optimization (apps: more than 10 MB).
// Limits: Play Console Help answer 17492799 ("Play Console technical quality requirements"), read 9 Dec 2026. When Google
// changes them, change GAME_RSS_GB and BITMAP_MB below and the test.
//
//   node play-quality.mjs now       check now
//   node play-quality.mjs weekly    check only when the last check is 7 days old (the watcher asks about once an hour)
//
// Memory comes from the Play Developer Reporting API (vitals.anonrssandswapmemoryusage, vitals.bitmapmemoryusage), read
// with the release key (PLAY_RELEASE_KEY, the drenerics-release account; read here, never printed or copied). The DEX size
// is read from the newest .aab in releases\ (the sizes of base\dex\*.dex inside it). Nothing is changed on Google Play.
// Results: play-quality.txt (the last check in words) and play-quality-log.csv (one row per check) in the Drive folder
// "Adventurers of Drenerics - Build machine reports". The last line printed is "PLAY DONE: quality ..." or
// "PLAY STOPPED: quality ..."; "QUALITY WARNING" in it means something is over or near a limit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { findReportsFolder, cleanText, csvRow } from './build-report.mjs';

// v1beta1 first; the memory sets came out in v1alpha1 (Aug 2026), which is tried when beta does not know them
export const REPORTING = ['https://playdeveloperreporting.googleapis.com/v1beta1/', 'https://playdeveloperreporting.googleapis.com/v1alpha1/'];
export const SCOPE = 'https://www.googleapis.com/auth/playdeveloperreporting';
export const DEFAULT_KEY = path.join(os.homedir(), '.drenerics', 'play-release.json');
export const DAYS = 28;   // Google judges the last 28 days
export const NEAR = 0.8;  // "near" from 80% of a limit

// Games, GB, by device RAM tier: [foreground, user-perceived, background]. Cached: no limit. Under 4 GB or over 16 GB: none.
export const GAME_RSS_GB = { 4: [2.25, 2.0, 2.0], 6: [2.75, 2.5, 2.5], 8: [3.5, 2.75, 2.75], 12: [4, 3.2, 3.2], 16: [5, 3.5, 3.5] };
// Bitmap memory, MB, any device: foreground none, user-perceived 200, background 200, cached 400
export const BITMAP_MB = { foreground: null, perceived: 200, background: 200, cached: 400 };
export const DEX_GAME_MB = 50, DEX_APP_MB = 10;

// ---- Rules (no Google, no files: the tests run these) ----

// Google's app states, whatever their exact spelling in the API
export function stateOf(s) {
  const t = String(s || '').toUpperCase();
  if (/CACHED/.test(t)) return 'cached';
  if (/PERCEIV|PERCEPT|USER/.test(t)) return 'perceived';
  if (/BACKGROUND/.test(t)) return 'background';
  if (/FOREGROUND|TOP|VISIBLE/.test(t)) return 'foreground';
  return 'other';
}
// The RAM tier (4, 6, 8, 12, 16 GB) of a deviceRamBucket in MB, or null where Google sets no limit
export function tierOf(bucketMb) {
  const gb = Number(bucketMb) / 1024;
  if (!(gb > 0)) return null;
  if (gb < 3.5) return null;
  if (gb < 5) return 4;
  if (gb < 7) return 6;
  if (gb < 9.5) return 8;
  if (gb < 14) return 12;
  if (gb < 18) return 16;
  return null;
}
const IDX = { foreground: 0, perceived: 1, background: 2 };
// The limit in bytes for one row (GB and MB counted as 1000^3 and 1000^2: the stricter reading)
export function limitBytes(kind, state, tier) {
  if (kind === 'bitmap') { const mb = BITMAP_MB[state]; return mb ? mb * 1e6 : null; }
  if (tier === null || !(state in IDX)) return null;
  const row = GAME_RSS_GB[tier]; return row ? row[IDX[state]] * 1e9 : null;
}
// Google does not say the unit of the percentiles. Phones use between about 20 MB and 20 GB, so the size of the
// biggest value tells bytes, KB or MB apart. Bitmaps are smaller: a separate guess for them.
export function unitOf(values, kind) {
  const max = Math.max(0, ...values.filter(Number.isFinite));
  if (!max) return 1;
  if (kind === 'bitmap') return max >= 1e7 ? 1 : max >= 1e4 ? 1024 : 1048576;
  return max >= 2e7 ? 1 : max >= 2e4 ? 1024 : 1048576;
}
export const mb = b => (b / 1e6).toFixed(0) + ' MB';

// rows: [{ day, state, ramMb, p90 }] as read from Google. Gives one line per state and tier with the worst day.
// Only phones and tablets count (Google's rule); a row without a device type is kept.
export const phoneOrTablet = r => !r.type || /PHONE|TABLET/i.test(String(r.type));
export function judgeMemory(allRows, kind) {
  const rows = allRows.filter(phoneOrTablet);
  const unit = unitOf(rows.map(r => r.p90), kind);
  const worst = new Map();
  for (const r of rows) {
    const state = stateOf(r.state), tier = kind === 'bitmap' ? null : tierOf(r.ramMb);
    const k = kind === 'bitmap' ? state : `${state}|${tier}`;
    const bytes = r.p90 * unit;
    if (!Number.isFinite(bytes)) continue;
    const w = worst.get(k);
    if (!w || bytes > w.bytes) worst.set(k, { state, tier, bytes, day: r.day });
  }
  const out = [];
  for (const w of worst.values()) {
    const lim = limitBytes(kind, w.state, w.tier);
    const verdict = lim === null ? 'no limit' : w.bytes > lim ? 'OVER' : w.bytes > lim * NEAR ? 'NEAR' : 'ok';
    out.push({ ...w, limit: lim, verdict });
  }
  const order = ['foreground', 'perceived', 'background', 'cached', 'other'];
  out.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (a.tier || 0) - (b.tier || 0));
  return { unit, lines: out, warn: out.some(l => l.verdict === 'OVER' || l.verdict === 'NEAR') };
}

// DEX bytes inside an .aab (a zip): the uncompressed sizes of every */dex/*.dex, from the zip's central directory
export function dexBytes(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('the app file is not a zip (.aab)');
  let n = buf.readUInt16LE(eocd + 10), p = buf.readUInt32LE(eocd + 16), total = 0, files = 0;
  for (; n > 0; n--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('the app file\'s list of contents is damaged');
    const size = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (/(^|\/)dex\/[^/]+\.dex$/.test(name)) { total += size; files++; }
    p += 46 + nl + xl + cl;
  }
  return { bytes: total, files };
}
export function judgeDex(bytes) {
  const m = bytes / 1048576;
  const verdict = m > DEX_GAME_MB ? 'OVER' : m > DEX_APP_MB ? 'NEAR' : 'ok';
  return { mb: m, verdict, warn: verdict !== 'ok' };
}

// Google's date for a day (Los Angeles time, as the API wants)
const gDate = d => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), timeZone: { id: 'America/Los_Angeles' } });
export function queryBody(kind, end) {
  const e = new Date(Date.UTC(end.year, end.month - 1, end.day));
  const s = new Date(e - (DAYS - 1) * 86400000);
  return {
    timelineSpec: { aggregationPeriod: 'DAILY', startTime: gDate(s), endTime: gDate(e) },
    dimensions: kind === 'bitmap' ? ['appState', 'deviceType'] : ['appState', 'deviceRamBucket', 'deviceType'],
    metrics: [kind === 'bitmap' ? 'bitmapMemoryUsageP90' : 'anonRssAndSwapMemoryUsageP90', 'distinctUsers'],
    pageSize: 10000,
  };
}
// Google's rows to [{ day, state, ramMb, p90, users }]
export function readRows(rows) {
  return (rows || []).map(r => {
    const dim = n => { const d = (r.dimensions || []).find(x => x.dimension === n); return d ? (d.stringValue ?? d.int64Value ?? null) : null; };
    const met = n => { const m = (r.metrics || []).find(x => x.metric === n); return m?.decimalValue?.value !== undefined ? Number(m.decimalValue.value) : NaN; };
    const st = r.startTime || {};
    return { type: dim('deviceType'), day: `${st.year}-${String(st.month).padStart(2, '0')}-${String(st.day).padStart(2, '0')}`, state: dim('appState'), ramMb: dim('deviceRamBucket'),
      p90: met('anonRssAndSwapMemoryUsageP90') || met('bitmapMemoryUsageP90'), users: met('distinctUsers') };
  });
}

// Plain-language help for Google's answers
export function hint(status, message) {
  const m = String(message || '');
  if (/has not been used|is disabled|SERVICE_DISABLED|API not enabled/i.test(m)) return 'The Google Play Developer Reporting API is not switched on for the release key\'s Google Cloud project. Nicola: Google Cloud console, project of drenerics-release, APIs and services, Enable "Google Play Developer Reporting API". Then run this again.';
  if (status === 403) return 'The release account may not read Android vitals. Nicola: Play Console, Users and permissions, drenerics-release, app permission "View app information (read-only)".';
  if (status === 404) return 'Google has no memory data for the app yet (too few players on Android 13 or later). Nothing to fix: it fills in as more people play.';
  if (status === 401) return 'The sign-in was refused: check that the release key file is the current one.';
  return '';
}

// ---- Google ----
const b64url = b => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
export function makeJwt(key, now = Math.floor(Date.now() / 1000)) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  return head + '.' + body + '.' + b64url(crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(key.private_key));
}
async function call(fetchFn, step, url, opts) {
  const res = await fetchFn(url, opts);
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { }
  if (!res.ok) {
    const msg = data?.error?.message || data?.error_description || data?.error || text.slice(0, 300) || res.statusText;
    const e = new Error(`${step} failed (${res.status}): ${msg}`); e.status = res.status; e.hint = hint(res.status, msg); throw e;
  }
  return data;
}

// Reads both memory sets for the last 28 days with data. Gives { rss, bitmap } judged, or { none: why } per set.
export async function readMemory({ key, packageName, fetchFn = fetch }) {
  if (!key?.client_email || !key?.private_key) throw new Error('The key file is not a service account key.');
  if (/drenerics-purchases@/i.test(key.client_email)) throw new Error('This is the purchases account: use drenerics-release.');
  const token = (await call(fetchFn, 'Signing in', key.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: makeJwt(key) }),
  })).access_token;
  const auth = { authorization: 'Bearer ' + token };
  const out = {};
  for (const [kind, set] of [['rss', 'anonRssAndSwapMemoryUsageMetricSet'], ['bitmap', 'bitmapMemoryUsageMetricSet']]) {
    const name = `apps/${encodeURIComponent(packageName)}/${set}`;
    let done = false;
    for (const base of REPORTING) {
      try {
        const meta = await call(fetchFn, `Reading when ${kind} memory was last counted`, base + name, { headers: auth });
        const f = (meta?.freshnessInfo?.freshnesses || []).find(x => x.aggregationPeriod === 'DAILY');
        if (!f?.latestEndTime) { out[kind] = { none: 'Google has no daily data yet' }; done = true; break; }
        const end = new Date(Date.UTC(f.latestEndTime.year, f.latestEndTime.month - 1, f.latestEndTime.day) - 86400000);   // latestEndTime is the end of the last whole day
        const body = queryBody(kind, { year: end.getUTCFullYear(), month: end.getUTCMonth() + 1, day: end.getUTCDate() });
        const data = await call(fetchFn, `Reading ${kind} memory`, `${base}${name}:query`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
        const rows = readRows(data?.rows).filter(phoneOrTablet);
        out[kind] = rows.length ? { ...judgeMemory(rows, kind === 'bitmap' ? 'bitmap' : 'rss'), days: new Set(rows.map(r => r.day)).size, to: body.timelineSpec.endTime }
          : { none: 'Google has no rows for the last 28 days (too few players on Android 13 or later)' };
        done = true; break;
      } catch (e) { if (e.status !== 404) throw e; }
    }
    if (!done) out[kind] = { none: hint(404) };
  }
  return out;
}

// The words of play-quality.txt
export function report({ when, memory, memoryError, dex, dexError, aabName }) {
  const L = [`Google Play quality check (Product Requirements, enforced from 15 Feb 2027). Written ${when} by the build laptop.`, ''];
  let warn = false;
  for (const [kind, title] of [['rss', 'Memory (anonymous RSS + swap), P90'], ['bitmap', 'Bitmap memory, P90']]) {
    L.push(title + ', worst day in the last 28 days, phones and tablets:');
    if (memoryError) L.push('  not read: ' + memoryError);
    else if (memory[kind]?.none) L.push('  ' + memory[kind].none);
    else {
      const m = memory[kind];
      if (m.warn) warn = true;
      for (const l of m.lines) L.push(`  ${l.state}${l.tier ? ', ' + l.tier + ' GB devices' : ''}: ${mb(l.bytes)} on ${l.day}; limit ${l.limit === null ? 'none' : mb(l.limit)} -> ${l.verdict}`);
      L.push(`  (${m.days} days of data; Google's unit read as ${m.unit === 1 ? 'bytes' : m.unit === 1024 ? 'KB' : 'MB'})`);
    }
    L.push('');
  }
  L.push('DEX code (rule starts at 50 MB for games, 10 MB for apps):');
  if (dexError) L.push('  not read: ' + dexError);
  else { if (dex.warn) warn = true; L.push(`  ${dex.mb.toFixed(1)} MB in ${dex.files} DEX files of ${aabName} -> ${dex.verdict === 'ok' ? 'ok, the rule does not apply' : dex.verdict === 'NEAR' ? 'NEAR: over the 10 MB app line (games: 50 MB)' : 'OVER 50 MB: R8 needed'}`); }
  L.push('');
  L.push('Government seals (Deceptive Behavior): checked by hand on 9 Dec 2026, none in the game, website or store page. Not checked here.');
  L.push('Android vitals in Play Console stays the final word.');
  const summary = [
    memoryError ? 'memory not read' : ['rss', 'bitmap'].map(k => memory[k]?.none ? `${k} no data` : `${k} ${memory[k].lines.some(l => l.verdict === 'OVER') ? 'OVER' : memory[k].warn ? 'NEAR' : 'ok'}`).join(', '),
    dexError ? 'DEX not read' : `DEX ${dex.mb.toFixed(1)} MB ${dex.verdict}`,
  ].join('; ');
  return { text: cleanText(L.join('\n')) + '\n', summary, warn };
}

// ---- Run from the command line ----
function newestAab(dir) {
  const l = fs.readdirSync(dir).filter(f => /\.aab$/i.test(f)).map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  return l.length ? path.join(dir, l[0].f) : null;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const reqDir = path.join(here, 'build-requests');
  const stamp = path.join(reqDir, 'last-play-quality.txt');
  const mode = process.argv[2] || 'now';
  (async () => {
    try {
      if (mode === 'weekly') {
        let last = 0; try { last = Date.parse(fs.readFileSync(stamp, 'utf8').trim()) || 0; } catch { }
        if (Date.now() - last < 7 * 86400000) return;
      } else if (mode !== 'now') throw new Error('Use: now or weekly');
      const game = process.env.DRENERICS_GAME_DIR || path.join(os.homedir(), 'Desktop', 'adventurers-of-drenerics-game');
      const packageName = JSON.parse(fs.readFileSync(path.join(game, 'capacitor.config.json'), 'utf8')).appId;
      let memory = null, memoryError = '', dex = null, dexError = '', aabName = '';
      try {
        const keyPath = process.env.PLAY_RELEASE_KEY || DEFAULT_KEY;
        if (!fs.existsSync(keyPath)) throw new Error('the release key was not found (PLAY_RELEASE_KEY)');
        const key = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
        memory = await readMemory({ key, packageName });
      } catch (e) { memoryError = e.message + (e.hint ? ' What to do: ' + e.hint : ''); }
      try {
        const aab = newestAab(path.join(here, 'releases'));
        if (!aab) throw new Error('no .aab in releases\\');
        aabName = path.basename(aab);
        const d = dexBytes(fs.readFileSync(aab));
        dex = { ...judgeDex(d.bytes), files: d.files };
      } catch (e) { dexError = e.message; }
      const when = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      const r = report({ when, memory, memoryError, dex, dexError, aabName });
      const outDir = findReportsFolder(reqDir);
      if (outDir) {
        fs.writeFileSync(path.join(outDir, 'play-quality.txt'), r.text);
        const csv = path.join(outDir, 'play-quality-log.csv');
        if (!fs.existsSync(csv)) fs.writeFileSync(csv, 'checked,summary,warning\n');
        fs.appendFileSync(csv, csvRow([when, r.summary, r.warn ? 'yes' : 'no']) + '\n');
      }
      fs.mkdirSync(reqDir, { recursive: true });
      fs.writeFileSync(stamp, new Date().toISOString());
      console.log(r.text);
      const tail = outDir ? '' : ' (Drive reports folder not found: nothing written there)';
      if (memoryError && dexError) { console.log(`PLAY STOPPED: quality: ${r.summary}. ${memoryError}${tail}`); process.exitCode = 1; }
      else console.log(`PLAY DONE: quality: ${r.warn ? 'QUALITY WARNING: ' : ''}${r.summary}${memoryError ? '. Memory: ' + memoryError : ''}${tail}`);
    } catch (e) { console.log('PLAY STOPPED: quality: ' + e.message); process.exitCode = 1; }
  })();
}
