// What the picture scripts share (SPEC-136): the local server, the made-up test game, opening the game in a browser with
// no internet, and the steps that place the hero (castles found from their sky harbours, standing near one, zooming out).
// Used by scripts/store-shots.mjs (Google Play pictures) and scripts/site-shots.mjs (website pictures), so a fix to how the
// game opens (a new card at start, a new first-time step) is made once for both. A tool for releases, not part of the site.
// The test game: a name from the game's own list (Kestrel), made-up numbers, a world that is not shared (no code shows),
// never a real child's game.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const { chromium } = require('playwright');
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CENTER = 200000;
export const PIN = '2580';   // a made-up grown-up PIN, only for the test game on this browser
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.csv': 'text/csv', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const SUPABASE_STUB = `const h = { get: (t, p) => p === 'then' ? (r) => r({ data: { session: null, user: null }, error: null }) : P, apply: () => P };
const P = new Proxy(function () {}, h); export const createClient = () => P;`;

// Serves www/ on a free local port
export function serve() {
  const dir = path.join(root, 'www');
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const p = path.join(dir, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
      if (!p.startsWith(dir) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
// The browser: the system Chrome when CHROME_PATH is set, drawing in software so it works with no graphics card
export const launch = () => chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// Where the test game starts: a script moves it (place.spot = [...]) before opening the game for its pictures
export const place = { spot: [CENTER + 0.5, 62, CENTER + 0.5] };
export function testGame(o = {}) {
  return JSON.stringify({
    v: 1, at: Date.now(), name: 'Kestrel', profile: { race: 'human', cls: 'ranger', avatar: 1, name: 'Kestrel' }, worldId: 'SHOTWORLD',
    inv: { dirt: 8, stone: 6, gem: 148, pick: 1, sword: 1 }, qb: ['pick', 'sword', 'dirt', 'stone', null, null],
    recent: ['pick', 'sword', 'dirt', 'stone'], sel: 0,
    pw: { dig: { lvl: 6, xp: 0 }, build: { lvl: 5, xp: 0 }, inv: { lvl: 6, xp: 0 }, fight: { lvl: 4, xp: 0 } },
    pos: o.pos || place.spot, yaw: o.yaw ?? 0.6,
    world: o.world || { v: 2, seed: 4242, edits: [] }, drops: [], skills: ['fireball'], wn: { met: 1 },   // wn: the Wanderers' first-meeting card was seen (EPIC-19)
    quiz: { math: { opened: 46, first: 31, later: 9, hints: 3, swaps: 1 }, words: { opened: 28, first: 17, later: 7, hints: 2, swaps: 1 }, since: '2026-11-02', last: '2026-11-22' },
    levels: { band: 0, math: { use: 48, best: 48 }, words: { use: 31, best: 31 } },
  });
}

// Everything a returning player has already seen, so no card covers the picture: the opening story, the "Playing together"
// safety card, Vital's "Want to try the first adventure?" and the First dive step bar (SPEC-136's stale points 1 and 2)
export const SEEN_KEYS = ['storySeen', 'storyOffer', 'storyArrived', 'togetherCard'];
export const VITAL_STOPPED = { on: false, adv: 'stopped', pal: 'rest', asked: true, dive: 'stopped' };
export const VITAL_ON = { adv: 'run', step: 0, asked: true };   // the first adventure as on a new device: Vital beside the hero
export const VITAL_WITH = { adv: 'done', pal: 'with', asked: true };   // after the adventure: Vital walks with the hero

// Opens the game in a browser of the given size. o.save: false for a new device (the hero maker), o.vital: Vital's state
export async function openGame(browser, base, device, o = {}) {
  const page = await browser.newPage(device);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\//, r => {
    const local = path.join(root, 'node_modules', 'three', new URL(r.request().url()).pathname.replace('/npm/three@0.160.0/', ''));
    return fs.existsSync(local) ? r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(local) }) : r.fulfill({ status: 404, body: '' });
  });
  await page.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPABASE_STUB }));
  await page.route(/\/rest\/v1\/game_settings/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.addInitScript(([save, vital, seen]) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('kidsgame.quiz', '0');
    for (const k of seen) localStorage.setItem('kidsgame.' + k, '1');
    localStorage.setItem('kidsgame.vital', JSON.stringify(vital));
    if (save) { localStorage.setItem('kidsgame.slot.0', save); sessionStorage.setItem('kidsgame.choice', '0'); }
    sessionStorage.setItem('seeded', '1');
  }, [o.save === false ? null : (o.save || testGame()), o.vital || VITAL_STOPPED, SEEN_KEYS]);
  await page.goto(base + '/play/' + (o.lang ? '?lang=' + o.lang : ''), { waitUntil: 'domcontentloaded' });   // ?lang: the owner's look at a language (SPEC-153 French and Spanish pictures)
  await page.waitForFunction(() => window.gameTest && typeof window.gameTest.stepFrames === 'function', null, { timeout: 120000 });
  await page.waitForTimeout(o.save === false ? 2500 : 4000);
  await page.evaluate(() => { const D = window.gameTest.dayNight; if (D) D.at(Math.floor(Date.UTC(2026, 5, 1) / 1200000) * 1200000 + 330000); });   // SPEC-156: pictures at the Long Table (midday), never at night
  return page;
}
// Clear sky for a picture (SPEC-153): the game's weather comes from the seed and the shared clock (SPEC-096), so the clock of
// the weather is moved, for this page only, to the first quarter hour with no shower or wet ground
export async function clearSky(page) {
  await page.evaluate(() => {
    const W = window.gameTest.weather, t0 = Date.UTC(2026, 5, 1, 15);
    for (let k = 0; k < 400; k++) { W.at(t0 + k * 900000); W.tick(1 / 30); const s = W.now(); if (!s.kind || (!s.f && !s.wet && !s.bow)) return; }
  });
}
export const settle = async (page, n = 220) => { await page.evaluate(n => window.gameTest.stepFrames(Array(n).fill(1 / 30)), n); await page.waitForTimeout(2500); };
// Things that never go in a picture: the activity peek, any world code line
export async function tidy(page) {
  await page.evaluate(() => {
    const peek = document.getElementById('chatPeek'); if (peek) peek.style.opacity = '0';
    for (const el of document.querySelectorAll('body *')) if (!el.children.length && /\b(World|Code)\b.*\b[A-Z0-9]{5,}\b/.test(el.textContent)) el.style.visibility = 'hidden';
  });
}

// The castles near the start of the test world, nearest first: each castle's sky harbour (from the sky plan) marks where it is
export async function findCastles(browser, base) {
  const page = await openGame(browser, base, { viewport: { width: 400, height: 300 } });
  const r = await page.evaluate(C => {
    const g = window.gameTest, H = g.sky.plan().harbours.slice();
    H.sort((a, b) => Math.hypot(a.x - C, a.z - C) - Math.hypot(b.x - C, b.z - C));
    return H.slice(0, 6).map(h => ({ x: h.x, z: h.z, biome: g.biomeAt(h.x, h.z) }));
  }, CENTER);
  await page.close();
  return r;
}
// The castle in open land (the savanna has few trees in front of the camera), else the nearest one
export const openCastle = (all, C) => all.find(c => c.biome === 'savanna') || C;

// Stand d blocks from the castle C on the side of the start, fall to the ground, look at the castle; no monsters
// side: turns the place where the hero stands round the castle (radians), so the harbour's mast is not in front of the camera
export async function standNear(page, C, d, turn = 0, side = 0.7) {
  await page.evaluate(([C, d, turn, side]) => {
    const g = window.gameTest, a = Math.atan2(200000 - C.z, 200000 - C.x) + side;
    const x = C.x + 0.5 + Math.cos(a) * d, z = C.z + 0.5 + Math.sin(a) * d;
    g.setPos(x, 95, z);
    for (let k = 0; k < 6; k++) g.stepFrames(Array(20).fill(0.05));   // the land there is made
    let y = 95; while (y > 1 && !(g.isSolid(g.blockAt(Math.floor(x), y - 1, Math.floor(z))))) y--;
    g.setPos(x, y + 0.01, z);
    g.clearEnemies();
    for (let k = 0; k < 4; k++) g.stepFrames(Array(20).fill(0.05));
    g.clearEnemies();
    g.setYaw(Math.atan2(g.pos[0] - C.x, g.pos[2] - C.z) + turn);   // facing the castle, turned a little if asked
  }, [C, d, turn, side]);
  await settle(page, 60);
  await page.evaluate(() => window.gameTest.clearEnemies());
}
// Zooms the view out the way a player does with the mouse wheel or a pinch (1: as the game starts)
export const zoomOut = (page, steps) => page.evaluate(n => { const c = document.querySelector('canvas'); for (let i = 0; i < n; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })); }, steps);
// Vital beside the hero, the way the game brings him back when he is far away (a puff); then he settles
export async function vitalBeside(page) {
  await page.evaluate(() => {
    const g = window.gameTest, [hx, hy, hz] = g.pos;
    g.tut.callBack();
    g.setPos(hx + 40, hy, hz); g.stepFrames(Array(5).fill(0.05));
    g.setPos(hx, hy, hz); g.stepFrames(Array(5).fill(0.05));
    for (let k = 0; k < 60 && !(g.tut.pal && Math.abs(g.tut.pal.y - g.pos[1]) < 2 && Math.hypot(g.tut.pal.x - g.pos[0], g.tut.pal.z - g.pos[2]) < 5); k++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
  });
}

// A camera held still for the picture (gameTest.holdCamera): from the hero's front, turned by ang (radians) from where the
// hero looks, d blocks away and h blocks up, looking at a spot sh blocks to the side of the hero so the hero sits off the
// middle (sh > 0: the hero on the left). turn: the hero is first turned toward the camera (false at a catapult, where the
// game turns the hero to the field every frame)
export async function frontView(page, { ang = 0.35, d = 4.5, h = 1.9, sh = 0, up = 1.0, turn = true, yaw = null } = {}) {
  return page.evaluate(([ang, d, h, sh, up, turn, yaw]) => {
    const G = window.gameTest, [x, y, z] = G.pos, fy = yaw ?? G.heroYaw();
    // the nearest angle (and then a little closer) from which nothing solid stands between the camera and the hero
    const clear = (cx, cy, cz) => { for (let k = 0; k <= 24; k++) { const t = k / 24, px = cx + (x - cx) * t, py = cy + (y + 1 - cy) * t, pz = cz + (z - cz) * t; for (const [ox, oz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (G.isSolid(G.blockAt(Math.floor(px + ox), Math.floor(py), Math.floor(pz + oz)))) return false; } return true; };
    let best = null;
    for (const dd of [d, d * 0.85, d * 0.7]) {
      for (const k of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.1, -1.1]) {
        const a = fy + ang + k, cx = x + Math.sin(a) * dd, cz = z + Math.cos(a) * dd;
        if (clear(cx, y + h, cz)) { best = [a, cx, cz]; break; }
      }
      if (best) break;
    }
    if (!best) { const a = fy + ang; best = [a, x + Math.sin(a) * d, z + Math.cos(a) * d]; }
    const [a, cx, cz] = best, vx = x - cx, vz = z - cz, l = Math.hypot(vx, vz), rx = -vz / l, rz = vx / l;
    G.holdCamera([cx, y + h, cz], [x + rx * sh, y + up, z + rz * sh]);
    if (turn) G.faceTo(x + Math.sin(a - ang * 0.6) * 5, z + Math.cos(a - ang * 0.6) * 5);   // three-quarters on to the camera
    G.stepFrames(Array(4).fill(0.05));
    return [cx, cz];
  }, [ang, d, h, sh, up, turn, yaw]);
}

// PNG to WebP at a width and height (cut from the middle when the shape differs), under a size limit (needs Python with Pillow)
export function webp(png, out, width, height, maxKB) {
  const py = `
import sys, os
from PIL import Image, ImageOps
src, out, w, h, kb = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
im = ImageOps.fit(Image.open(src).convert('RGB'), (w, h), Image.LANCZOS)
for q in (82, 75, 68, 60, 52, 45):
    im.save(out, 'WEBP', quality=q, method=6)
    if os.path.getsize(out) <= kb * 1024: break
print(out, im.size, os.path.getsize(out) // 1024, 'KB')
`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  process.stdout.write(execFileSync('python3', ['-c', py, png, out, String(width), String(height), String(maxKB)]).toString());
}
