// Takes the Google Play store pictures (SPEC-057) from the current game in one step: 8 phone screenshots at 1920 by 1080
// (7 when the first adventure is not in the game), 4 tablet screenshots at 2560 by 1440 and the feature graphic at
// 1024 by 500, each with its caption band, from the list in scripts/shots-list.mjs. The store's twin of site-shots.mjs:
// a local browser with no internet and the same kind of made-up test game (a name from the game's own list, made-up
// numbers, never a real child's game, no world code). The owner looks at every picture before uploading it.
//   CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs              all pictures
//   CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs land quiz    only those scenes
// Writes PNG files to assets/store/listing/ and the list of files with their words to assets/store/listing/README.md.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { PICTURES, FEATURE, SETS, BAND } from './shots-list.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'assets/store/listing');
const only = process.argv.slice(2);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.csv': 'text/csv', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const SUPABASE_STUB = `const h = { get: (t, p) => p === 'then' ? (r) => r({ data: { session: null, user: null }, error: null }) : P, apply: () => P };
const P = new Proxy(function () {}, h); export const createClient = () => P;`;
const CENTER = 200000;
const PIN = '2580';   // a made-up grown-up PIN, only for the test game on this browser

function serve() {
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

// The made-up test game: a name from the game's own list, made-up numbers, a world that is not shared (no code shows)
let SPOT = [CENTER + 0.5, 62, CENTER + 0.5];
function testGame(o = {}) {
  return JSON.stringify({
    v: 1, at: Date.now(), name: 'Kestrel', profile: { race: 'human', cls: 'ranger', avatar: 1, name: 'Kestrel' }, worldId: 'SHOTWORLD',
    inv: { dirt: 8, stone: 6, gem: 148, pick: 1, sword: 1 }, qb: ['pick', 'sword', 'dirt', 'stone', null, null],
    recent: ['pick', 'sword', 'dirt', 'stone'], sel: 0,
    pw: { dig: { lvl: 6, xp: 0 }, build: { lvl: 5, xp: 0 }, inv: { lvl: 6, xp: 0 }, fight: { lvl: 4, xp: 0 } },
    pos: o.pos || SPOT, yaw: o.yaw ?? 0.6,
    world: { v: 2, seed: 4242, edits: [] }, drops: [], skills: ['fireball'],
    quiz: { math: { opened: 46, first: 31, later: 9, hints: 3, swaps: 1 }, words: { opened: 28, first: 17, later: 7, hints: 2, swaps: 1 }, since: '2026-11-02', last: '2026-11-22' },
    levels: { band: 0, math: { use: 48, best: 48 }, words: { use: 31, best: 31 } },
  });
}

// Opens the game in a browser of the given size. o.save: false for a new device (the hero maker), o.vital: Vital on
async function openGame(browser, base, device, o = {}) {
  const page = await browser.newPage(device);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\//, r => {
    const local = path.join(root, 'node_modules', 'three', new URL(r.request().url()).pathname.replace('/npm/three@0.160.0/', ''));
    return fs.existsSync(local) ? r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(local) }) : r.fulfill({ status: 404, body: '' });
  });
  await page.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: SUPABASE_STUB }));
  await page.route(/\/rest\/v1\/game_settings/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.addInitScript(([save, vital]) => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('kidsgame.quiz', '0');
    for (const k of ['storySeen', 'storyOffer', 'storyArrived', 'togetherCard']) localStorage.setItem('kidsgame.' + k, '1');
    localStorage.setItem('kidsgame.vital', JSON.stringify(vital || { on: false, adv: 'stopped', pal: 'rest', asked: true, dive: 'stopped' }));
    if (save) { localStorage.setItem('kidsgame.slot.0', save); sessionStorage.setItem('kidsgame.choice', '0'); }
    sessionStorage.setItem('seeded', '1');
  }, [o.save === false ? null : (o.save || testGame()), o.vital || null]);
  await page.goto(base + '/play/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.gameTest && typeof window.gameTest.stepFrames === 'function', null, { timeout: 120000 });
  await page.waitForTimeout(o.save === false ? 2500 : 4000);
  return page;
}
const settle = async (page, n = 220) => { await page.evaluate(n => window.gameTest.stepFrames(Array(n).fill(1 / 30)), n); await page.waitForTimeout(2500); };
// Things that never go in a store picture: the activity peek, any world code line
async function tidy(page) {
  await page.evaluate(() => {
    const peek = document.getElementById('chatPeek'); if (peek) peek.style.opacity = '0';
    for (const el of document.querySelectorAll('body *')) if (!el.children.length && /\b(World|Code)\b.*\b[A-Z0-9]{5,}\b/.test(el.textContent)) el.style.visibility = 'hidden';
  });
}
// The caption band along the bottom: warm menu colours, under one fifth of the picture's height
async function caption(page, text) {
  await page.evaluate(([text, B]) => {
    const old = document.getElementById('shotBand'); if (old) old.remove();
    const band = document.createElement('div');
    band.id = 'shotBand';
    band.textContent = text;
    band.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${B.share * 100}vh;z-index:2147483647;display:flex;align-items:center;justify-content:center;
      background:${B.bg};color:${B.text};border-top:${Math.max(3, innerHeight * 0.008)}px solid ${B.border};box-sizing:border-box;
      font:800 ${innerHeight * B.share * 0.42}px system-ui,'Segoe UI',sans-serif;letter-spacing:.01em;pointer-events:none`;
    document.body.append(band);
  }, [text, BAND]);
}

// The castles near the start of the test world, nearest first: each castle's sky harbour (from the sky plan) marks where it is
async function findSpot(browser, base) {
  const page = await openGame(browser, base, { viewport: { width: 400, height: 300 } });
  const r = await page.evaluate(C => {
    const g = window.gameTest, H = g.sky.plan().harbours.slice();
    H.sort((a, b) => Math.hypot(a.x - C, a.z - C) - Math.hypot(b.x - C, b.z - C));
    return H.slice(0, 6).map(h => ({ x: h.x, z: h.z, biome: g.biomeAt(h.x, h.z) }));
  }, CENTER);
  await page.close();
  return r;
}

// Stand d blocks from the castle C on the side of the start, fall to the ground, look at the castle; no monsters
// side: turns the place where the hero stands round the castle (radians), so the harbour's mast is not in front of the camera
async function standNear(page, C, d, turn = 0, side = 0.7) {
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
const zoomOut = (page, steps) => page.evaluate(n => { const c = document.querySelector('canvas'); for (let i = 0; i < n; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })); }, steps);
const VITAL_ON = { adv: 'run', step: 0, asked: true };   // the first adventure as on a new device: Vital beside the hero

// The feature graphic: a wide view of the land with the hero and Vital on the left and a castle on the right, and the
// game's name in the logo's own lettering in the middle. The view is taken wider than 1024 and cut so the hero is on the left
const FEATURE_VIEW = { width: 1700, height: 500 }, FEATURE_CUT = { x: 640, y: 0, width: FEATURE.width, height: FEATURE.height };
async function featureScene(page, C) {
  await standNear(page, C, 45, 0, 1.1);
  await vitalBeside(page);
  await page.evaluate(C => {
    const g = window.gameTest;
    g.setYaw(Math.atan2(g.pos[0] - C.x, g.pos[2] - C.z) + 0.45); g.setPitch(-0.05); g.settleCamera();
    for (const el of document.body.children) if (el.tagName !== 'CANVAS' && !el.querySelector('canvas')) el.style.visibility = 'hidden';
  }, C);
  await settle(page, 20);
  await page.evaluate(cut => {
    const name = document.createElement('div');
    name.textContent = 'Adventurers of Drenerics';
    // the logo's lettering (www/logo.svg): heavy, dark blue, a thick white outline
    name.style.cssText = `position:fixed;z-index:2147483647;left:${cut.x + cut.width / 2}px;top:${cut.height * 0.2}px;transform:translateX(-50%);white-space:nowrap;
      font:800 50px system-ui,'Segoe UI',sans-serif;color:#1d2a3d;-webkit-text-stroke:10px #fff;paint-order:stroke fill;letter-spacing:.01em;visibility:visible`;
    document.body.append(name);
  }, FEATURE_CUT);
}

// The castle in open land (the savanna has few trees in front of the camera), else the nearest one
const open = (all, C) => all.find(c => c.biome === 'savanna') || C;

const SCENES = {
  // 1: open land, hills and a castle in the distance, the play buttons showing
  async land(page, C, set, all) {
    await standNear(page, open(all, C), 75, 0.3, 0);
    await zoomOut(page, 3);
    await page.evaluate(() => window.gameTest.setPitch(-0.12));
    await settle(page, 30);
  },
  // 2: in the castle courtyard with a vendor's panel open (warm menu)
  async castle(page, C) {
    await standNear(page, C, 14);
    await page.evaluate(() => { const g = window.gameTest; g.missions.open(g.missions.vendor('blacksmith')); });
    await page.waitForTimeout(1500);
  },
  // 3: a dragon overhead and Vital beside the hero (the step bar of the adventure is not in this picture). The hero walks
  // to about 75 blocks from where a dragon flies, Vital is called to the hero's side, and the view turns up to the dragon
  async dragon(page, C, set, all) {
    await standNear(page, open(all, C), 60);
    await page.waitForFunction(() => window.gameTest.dragonsNear().length > 0, null, { timeout: 150000 });
    await page.evaluate(() => {
      const g = window.gameTest, d = g.dragonsNear().sort((a, b) => a.dist - b.dist)[0], [x, , z] = g.pos;
      const l = Math.hypot(x - d.x, z - d.z) || 1;
      const nx = d.x + (x - d.x) / l * 75, nz = d.z + (z - d.z) / l * 75;
      g.setPos(nx, 95, nz);
      for (let k = 0; k < 6; k++) g.stepFrames(Array(20).fill(0.05));
      let y = 95; while (y > 1 && !(g.isSolid(g.blockAt(Math.floor(nx), y - 1, Math.floor(nz))))) y--;
      g.setPos(nx, y + 0.01, nz);
      g.clearEnemies();
      for (let k = 0; k < 4; k++) g.stepFrames(Array(20).fill(0.05));
    });
    await vitalBeside(page);
    await zoomOut(page, 5);
    // turn and tip the view until the nearest dragon is in the upper middle of the picture
    const seen = await page.evaluate(() => {
      const g = window.gameTest, bar = document.getElementById('tutBar'); if (bar) bar.style.display = 'none';
      let best = null;
      for (const turn of [-0.2, 0, -0.35, 0.15]) for (let p = -0.6; p <= 0.6 && !best; p += 0.05) {
        const d = g.dragonsNear().sort((a, b) => a.dist - b.dist)[0];
        g.setYaw(Math.atan2(g.pos[0] - d.x, g.pos[2] - d.z) + turn); g.setPitch(p); g.settleCamera();
        const [sx, sy, front] = g.screenOf(d);
        if (front && sy > innerHeight * 0.14 && sy < innerHeight * 0.45 && sx > innerWidth * 0.15 && sx < innerWidth * 0.85) best = { turn, p, sx, sy };
      }
      return best;
    });
    console.log('  dragon in view:', JSON.stringify(seen));
    await page.waitForTimeout(400);
  },
  // 4: a quiz friend's maths question from a middle level
  async quiz(page, C) {
    await standNear(page, C, 70);
    await page.evaluate(() => { const g = window.gameTest; g.callFriend('add'); });
    await settle(page, 90);
    await page.evaluate(() => { const g = window.gameTest; g.askKind('mul'); g.openQuiz(); });
    await page.waitForTimeout(1500);
  },
  // 5: the hero maker on a new device: Pick your avatar, the line for the people picked, no "You are" row
  async hero(page) {
    await page.waitForFunction(() => !document.getElementById('wiz').classList.contains('hide'), null, { timeout: 60000 });
    await page.evaluate(() => { const q = s => document.querySelector(s); q('#wizBody [data-race="elf"]').click(); q('#wizBody [data-cls="ranger"]') && q('#wizBody [data-cls="ranger"]').click(); q('#wizBody [data-avatar="7"]').click(); });
    await page.waitForTimeout(800);
  },
  // 6: two heroes building together; the second hero has a name the game made; no world code
  async together(page, C, set, all) {
    await standNear(page, open(all, C), 60, 0.9, 0);
    await page.evaluate(() => {
      const g = window.gameTest, [x, y, z] = g.pos, W = innerWidth, H = innerHeight;
      const wall = g.sightAt(W * 0.62, H * 0.6);
      if (wall) { const [wx, wy, wz] = wall.map(Math.floor); for (let a = 0; a < 4; a++) for (let h = 1; h <= 2; h++) g.placeCell(wx + a - 2, wy + h, wz, h === 2 ? 'stone' : 'dirt'); }
      g.addOtherForTest('a1b2c3d4e5f6', { name: 'Lady Wren', x: x + 1.6, y, z: z + 0.8, yaw: 2.4 });
    });
    await settle(page, 40);
  },
  // 7: the parent area's Limits and safety, opened with the made-up PIN; made-up numbers, no email address
  async parents(page, C) {
    await standNear(page, C, 70);
    await page.evaluate(async PIN => {
      const G = window.gameTest.gate;
      if (!document.getElementById('settingsGrown')) document.getElementById('settingsBtn').click();
      document.getElementById('settingsGrown').click();
      if (G.mode() === 'set') { await G.type(PIN); await G.type(PIN); } else await G.type(PIN);
      await new Promise(r => setTimeout(r, 300));
      window.gameTest.portal.open('limits');
    }, PIN);
    await page.waitForTimeout(1500);
  },
  // 8: Vital's step bar on the first adventure
  async adventure(page, C, set, all) {
    await standNear(page, open(all, C), 60, 0.4, 0);
    await zoomOut(page, 3);
    await page.evaluate(() => { const g = window.gameTest; for (let k = 0; k < 4; k++) g.stepFrames(Array(10).fill(0.05)); });
    await settle(page, 30);
  },
};
// Vital beside the hero, the way the game brings him back when he is far away (a puff); then he settles
async function vitalBeside(page) {
  await page.evaluate(() => {
    const g = window.gameTest, [hx, hy, hz] = g.pos;
    g.tut.callBack();
    g.setPos(hx + 40, hy, hz); g.stepFrames(Array(5).fill(0.05));
    g.setPos(hx, hy, hz); g.stepFrames(Array(5).fill(0.05));
    for (let k = 0; k < 60 && !(g.tut.pal && Math.abs(g.tut.pal.y - g.pos[1]) < 2 && Math.hypot(g.tut.pal.x - g.pos[0], g.tut.pal.z - g.pos[2]) < 5); k++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
  });
}
const VITAL_WITH = { adv: 'done', pal: 'with', asked: true };   // after the adventure: Vital walks with the hero
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
fs.mkdirSync(OUT, { recursive: true });
try {
  const castles = await findSpot(browser, base);
  const C = castles[0];
  if (!C) throw new Error('no castle with a sky harbour near the start of the test world');
  SPOT = [C.x + 0.5 - 90, 62, C.z + 0.5 - 40];
  for (const row of PICTURES) {
    if (only.length && !only.includes(row.scene)) continue;
    if (!SCENES[row.scene]) { console.log('no scene yet:', row.scene); continue; }
    for (const set of row.sets) {
      const S = SETS[set];
      const page = await openGame(browser, base, { viewport: S.view, deviceScaleFactor: S.scale, hasTouch: true, isMobile: true },
        { save: row.scene === 'hero' ? false : undefined, vital: row.scene === 'dragon' ? VITAL_WITH : row.scene === 'adventure' ? VITAL_ON : null });
      if (row.needs && !(await page.evaluate(n => !!window.gameTest[n], row.needs))) { console.log('left out (not in this game):', row.id); await page.close(); break; }
      await SCENES[row.scene](page, C, set, castles);
      await tidy(page);
      await caption(page, row.caption);
      const file = path.join(OUT, `${set}-${row.id}.png`);
      await page.screenshot({ path: file });
      console.log('wrote', path.relative(root, file));
      await page.close();
    }
  }
  if (!only.length || only.includes('feature')) {
    const page = await openGame(browser, base, { viewport: FEATURE_VIEW, deviceScaleFactor: 1 }, { vital: VITAL_WITH });
    await featureScene(page, C);
    const file = path.join(OUT, FEATURE.id + '.png');
    await page.screenshot({ path: file, clip: FEATURE_CUT });
    console.log('wrote', path.relative(root, file));
    await page.close();
  }
  // The list beside the pictures: file, caption and the words for screen readers, in the store's order
  if (!only.length) {
    const lines = ['# Store pictures (SPEC-057)', '', 'Made by `scripts/store-shots.mjs` from the list in `scripts/shots-list.mjs`. Do not edit by hand: run the script again.',
      'Upload in this order. The owner looks at every picture before uploading it.', '',
      '| File | Caption | For screen readers |', '| :- | :- | :- |'];
    for (const set of Object.keys(SETS)) for (const row of PICTURES) {
      const f = `${set}-${row.id}.png`;
      if (row.sets.includes(set) && fs.existsSync(path.join(OUT, f))) lines.push(`| ${f} | ${row.caption} | ${row.alt} |`);
    }
    lines.push(`| ${FEATURE.id}.png | (none) | ${FEATURE.alt} |`, '');
    fs.writeFileSync(path.join(OUT, 'README.md'), lines.join('\n'));
  }
} finally {
  await browser.close();
  server.close();
}
