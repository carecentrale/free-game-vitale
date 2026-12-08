// Pictures of the parent portal and the parents page with stand-in data (SPEC-098, SPEC-084 question 8).
// The page is served from www/ and its database library is replaced by a stand-in that answers with made-up data,
// so no real account, real family or live database is touched. The stand-in exists only here, never in the live page.
//   CHROME_PATH=/usr/bin/google-chrome node scripts/portal-shots.mjs [outDir] [signedOut]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const STAND_IN_SAVE = {
  v: 1, at: Date.now() - 3 * 3600e3, name: 'Brave Mossa', profile: { tag: 'bravemossa-482' },
  levels: { band: 0, math: { use: 34, best: 36 }, words: { use: 28, best: 28 } },
  quiz: { math: { opened: 140, first: 110, later: 20 }, words: { opened: 100, first: 70, later: 12 }, since: '2026-11-20', last: '2026-12-08' },
  gems: { log: [[Date.now() - 2 * 3600e3, 140, 'quiz:math'], [Date.now() - 3600e3, -60, 'tailor:cape_red']] },
};

// The database library's stand-in: a signed-in grown-up with one game in the cloud
export function standIn({ signedIn = true, data = {} } = {}) {
  const D = JSON.stringify({
    session: signedIn ? { access_token: 'x.' + Buffer.from(JSON.stringify({ session_id: 'shot' })).toString('base64') + '.x', user: { id: 'u1', email: 'parent@example.com' } } : null,
    tables: { cloud_saves: { save: JSON.stringify(STAND_IN_SAVE), updated_at: new Date(STAND_IN_SAVE.at).toISOString() }, parent_settings: null, parent_requests: [{ id: 1, kind: 'buy', what: 'cape', label: 'Red cape', gems: 40, status: 'waiting', created_at: new Date().toISOString() }], market_settings: [], ...data.tables },
    rpc: { step2_status: { done: true, method: 'app' }, hero_tags_for_parent: [{ id: 'g1', name: 'Brave Mossa', tag: 'bravemossa-482' }], supporter_mine: {}, ...data.rpc },
  });
  return `const D = ${D};
const res = v => ({ data: v === undefined ? null : v, error: null });
function q(table) {
  const val = () => D.tables[table] === undefined ? [] : D.tables[table];
  const b = new Proxy({}, { get: (t, p) => p === 'then' ? (ok, no) => Promise.resolve(res(val())).then(ok, no)
    : p === 'maybeSingle' || p === 'single' ? () => Promise.resolve(res(Array.isArray(val()) ? val()[0] || null : val())) : () => b });
  return b;
}
const auth = { getSession: async () => ({ data: { session: D.session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  signOut: async () => ({}), mfa: new Proxy({}, { get: () => async () => res(null) }), refreshSession: async () => res(D.session), signInWithOtp: async () => res(null), verifyOtp: async () => res(null), signInWithOAuth: async () => res(null) };
export const createClient = () => ({ auth, from: q, rpc: async name => res(D.rpc[name]), functions: { invoke: async () => res(null) }, channel: () => ({ on() { return this; }, subscribe() { return this; } }) });
`;
}

export async function openPortal(browser, { width, height = 900, dark = false, signedIn = true, data, url = '/parents' } = {}) {
  const dir = path.join(root, 'www');
  const MIME = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  const server = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/parents') u = '/admin.html';
    const p = path.join(dir, u.replace(/\/$/, '/index.html'));
    if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light' });
  await page.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({ contentType: 'text/javascript', body: standIn({ signedIn, data }) }));
  await page.goto(`http://127.0.0.1:${server.address().port}${url}`);
  page.on('close', () => server.close());
  return page;
}

// SPEC-084: the parents page's pictures of the portal's parts, light and dark, 640 by 400, from the stand-in data only
//   CHROME_PATH=/usr/bin/google-chrome node scripts/portal-shots.mjs parents
export async function parentsPictures(browser, parts) {
  const { execFileSync } = await import('node:child_process');
  const out = path.join(root, 'www/parents'); fs.mkdirSync(out, { recursive: true });
  for (const dark of [false, true]) for (const id of parts) {
    const page = await openPortal(browser, { width: 1000, height: 1400, dark });
    await page.waitForSelector('#portalTabs button, #portalTabs a', { timeout: 15000 });
    await page.evaluate(id => { const t = document.querySelector(`#portalTabs [data-part="${id}"], #portalTabs [data-ptab="${id}"]`); if (t) t.click(); }, id);
    await page.waitForTimeout(900);
    const box = await page.evaluate(() => { const r = document.getElementById('partHead').getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top + scrollY - 12) }; });
    const png = path.join(out, `.${id}.png`);
    await page.screenshot({ path: png, clip: { x: box.x, y: box.y, width: 1000, height: 625 }, fullPage: true });
    await page.close();
    const py = 'import sys,os\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert("RGB").resize((640,400),Image.LANCZOS)\nfor q in (80,70,60,50):\n    im.save(sys.argv[2],"WEBP",quality=q,method=6)\n    if os.path.getsize(sys.argv[2])<=45*1024: break\nprint(sys.argv[2],os.path.getsize(sys.argv[2])//1024,"KB")';
    process.stdout.write(execFileSync('python3', ['-c', py, png, path.join(out, id + (dark ? '-dark' : '') + '.webp')]).toString());
    fs.unlinkSync(png);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === 'parents') {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const { PARENTS_PICS } = await import('./site-pages.mjs');
  await parentsPictures(browser, PARENTS_PICS);
  await browser.close();
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] || '/tmp/portal-shots';
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  for (const [name, width, dark] of [['computer', 1366, false], ['phone', 412, false], ['phone-dark', 360, true], ['computer-dark', 1366, true]]) {
    const page = await openPortal(browser, { width, dark, signedIn: process.argv[3] !== 'signedOut' });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, name + '.png'), fullPage: false });
    await page.close();
  }
  await browser.close();
  console.log('pictures in', out);
}
