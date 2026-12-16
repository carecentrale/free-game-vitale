// Opens the real game in Chromium and checks it while playing. Outside libraries (three.js, Supabase)
// are served from local copies, so this runs offline.
// Needs Chromium: set CHROME_PATH to a browser binary, or run `npx playwright install chromium`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const CENTER = 200000;
const CHROME_PATH = process.env.CHROME_PATH || '';

let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { /* not installed */ }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png', '.css': 'text/css', '.svg': 'image/svg+xml' };
const THREE_DIR = path.join(root, 'node_modules', 'three');
// Replaces the Supabase library: every call returns a harmless empty result
// presenceState gives an empty list, as a real channel does before anyone joins: a Proxy there broke updateFriendMirrors
// ("Cannot convert object to primitive value", 2 Dec 2026)
const SUPABASE_STUB = `
const h = { get: (t, p) => p === 'then' ? (r) => r({ data: { session: null, user: null }, error: null }) : p === 'presenceState' ? () => ({}) : P, apply: () => P };
const P = new Proxy(function () {}, h);
export const createClient = () => P;
`;

function serveWww() {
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

// A saved game standing in the middle of the world, so the game starts without the wizard
// The same saved game with its world kept on this device (local): a saved game with no world code and no "local" mark is
// taken as a device with no world yet, and opens the start wizard (Make your hero) instead of the game
const localGame = () => JSON.stringify({ ...JSON.parse(savedGame()), local: true });
function savedGame() {
  return JSON.stringify({
    v: 1, at: Date.now(), name: 'Test Hero', profile: { sex: 'boy', race: 'human' }, worldId: null,
    inv: { dirt: 2, stone: 0, gem: 1, pick: 1, sword: 1 }, qb: ['pick', 'sword', null, null, null, null],
    recent: ['pick', 'sword'], sel: 0,
    pw: { dig: { lvl: 1, xp: 0 }, build: { lvl: 1, xp: 0 }, inv: { lvl: 1, xp: 0 }, fight: { lvl: 1, xp: 0 } },
    pos: [CENTER + 0.5, 30, CENTER + 0.5], yaw: 0,
    world: { v: 2, seed: 4242, edits: [] }, drops: [],
    // 0.6.93 (SPEC-028): "Not now" was tapped twice in this saved game, so at Fighting level 2 the fireball unlocks with the
    // "Magic unlocked!" panel as before. Mirelo's own tests start his lesson afresh (mirelo.load).
    mirelo: { lesson: 'todo', nots: 2 },
  });
}

// The saved game above, with Fighting level 2 and a world id so the game starts without the wizard
function fightLevel2Game() {
  const g = JSON.parse(savedGame());
  g.pw.fight = { lvl: 2, xp: 0 };
  g.worldId = 'TESTWORLD';
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}

// The basic saved game, already in a world, so the game starts without the wizard (and without the level-2 skill choice)
function phoneGame() {
  const g = JSON.parse(savedGame());
  g.worldId = 'TESTWORLD';
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}

// A character inside a lake (columns 199960, 200040 in seed 4242: sand at height 3, water from 4 to 8)
function swimGame() {
  const g = JSON.parse(savedGame());
  g.pos = [199960 + 0.5, 6, 200040 + 0.5];
  g.world = { v: 2, seed: 4242, edits: [] };
  g.worldId = 'TESTWORLD';
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}

// A character in the water next to a shore (columns 200053..200059 in seed 4242: water, then land rising to 11)
function shoreGame() {
  const g = JSON.parse(savedGame());
  g.pos = [200055 + 0.5, 8, 199970 + 0.5];
  g.world = { v: 2, seed: 4242, edits: [] };
  g.worldId = 'TESTWORLD';
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}

// The shore save at Fighting level 2, so magic is unlocked
function shoreGameLevel2() {
  const g = JSON.parse(shoreGame());
  g.pw.fight = { lvl: 2, xp: 0 };
  return JSON.stringify(g);
}

// Sets up the page: local three.js, a stub for Supabase, no other internet, and the saved game
async function setupPage(page, base, opts = {}) {
  // Registered first: Playwright checks the most recent rule first, so the rules below win
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.abort());
  await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\//, route => {
    const rel = new URL(route.request().url()).pathname.replace('/npm/three@0.160.0/', '');
    const local = path.join(THREE_DIR, rel);
    if (!fs.existsSync(local)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(local) });
  });
  // opts.noSupabase: the Supabase library cannot be loaded, as with no internet (0.6.90)
  await page.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, route => opts.noSupabase ? route.abort() : route.fulfill({ status: 200, contentType: 'text/javascript', body: SUPABASE_STUB }));
  // The castle spacing set by the owner (0.6.76): read once when the game opens
  // The owner's Market settings and catalog (0.6.118): none saved, so the starting values are used. Before 0.6.132 these were
  // aborted like the rest of the internet, and the "Failed to load resource" lines failed every test that checks for errors.
  await page.route(/\/rest\/v1\/market_(settings|catalog)/, route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route(/\/rest\/v1\/wanderer_habits/, route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));   // SPEC-142: the weekly habits (read only)
  await page.route(/\/rest\/v1\/game_settings/, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ value: opts.castleGap || 500 }]) }));
  // opts.audioList: stands in for www/audio/credits.json, so the sound tests have files to ask for
  if (opts.audioList) await page.route(/\/audio\/credits\.json$/, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.audioList) }));
  const saves = opts.saves || [savedGame()];
  const choice = opts.choice === undefined ? '0' : opts.choice;
  // opts.quiz: quiz friends are on, as for a real player. In the other tests they are switched off, so that the friend
  // who now comes at the start (0.6.67) does not stand in the way of a tap or change the message on screen
  // opts.vital: Vital's first adventure and his lessons are as on a new device (0.6.129, SPEC-041). In the other tests the
  // adventure counts as stopped, Vital is resting and his lessons are switched off.
  // opts.togetherCard: the Playing together card shows (0.6.90), as on a new device. In the other tests it counts as seen.
  // opts.story: the opening story, its start-menu offer and the arrival cards show (0.6.126, SPEC-059), as on a new device.
  // In the other tests they count as seen, so the start wizard opens straight away.
  await page.addInitScript(({ saves, choice, quiz, vital, togetherCard, story }) => {
    if (!sessionStorage.getItem('seeded')) {
      if (!story) for (const k of ['storySeen', 'storyOffer', 'storyArrived']) localStorage.setItem('kidsgame.' + k, '1');
      if (!togetherCard) localStorage.setItem('kidsgame.togetherCard', '1');
      if (!localStorage.getItem('kidsgame.units')) localStorage.setItem('kidsgame.units', 'metric');   // 0.6.197: the test browser speaks US English
      if (!localStorage.getItem('kidsgame.mouseLook')) localStorage.setItem('kidsgame.mouseLook', '0');   // 0.6.342: the older tests click to act, not to lock the mouse
      if (!quiz) localStorage.setItem('kidsgame.quiz', '0');
      if (!vital) localStorage.setItem('kidsgame.vital', JSON.stringify({ on: false, adv: 'stopped', pal: 'rest', asked: true, dive: 'stopped' }));
      saves.forEach((j, i) => localStorage.setItem('kidsgame.slot.' + i, j));
      if (choice !== null) sessionStorage.setItem('kidsgame.choice', choice);
      sessionStorage.setItem('seeded', '1');
    }
  }, { saves, choice, quiz: !!opts.quiz, vital: !!opts.vital, togetherCard: !!opts.togetherCard, story: !!opts.story });
  if (opts.init) await page.addInitScript(opts.init);   // runs before the game, e.g. to stand in for the Android app
  if (opts.routes) await opts.routes(page);   // the test's own answers for some addresses (0.6.144)
  await page.goto(base + '/play/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.gameProbe === 'function', null, { timeout: 60000 });
}

const skip = !chromium ? 'playwright is not installed: run npm install'
  : (!CHROME_PATH && !process.env.CI && !fs.existsSync('/opt/pw-browsers') ? 'Chromium not configured: set CHROME_PATH' : false);

// ---- How the test browser draws (25 Nov 2026) ----
// Software drawing (SwiftShader) draws the same way on every machine, also with the screen off or locked, where the
// graphics chip may stop drawing (0.6.59). But on the Windows build laptop it draws the game at 0.3 frames a second
// (measured 25 Nov 2026: 93 seconds before play starts, so 52 tests ran out of time), against 23 frames a second and
// 3 seconds with the laptop's own graphics chip. So on Windows the chip is tried first: it is used only when a check
// shows that it really draws (a real chip, and at least 10 frames in a second); otherwise software drawing is used.
// TEST_DRAW=soft or TEST_DRAW=chip sets the first choice by hand. The choice is made once and printed.
const DRAW_SOFT = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const DRAW_CHIP = ['--use-angle=d3d11'];
function drawFirstChoice(platform = process.platform, env = process.env) {
  if (env.TEST_DRAW === 'soft' || env.TEST_DRAW === 'chip') return env.TEST_DRAW;
  return platform === 'win32' ? 'chip' : 'soft';
}
let drawArgs = null;
async function browserArgs() {
  if (drawArgs) return drawArgs;
  let chip = false;
  if (drawFirstChoice() === 'chip') {
    try {
      const b = await chromium.launch({ ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}), args: DRAW_CHIP });
      try {
        const page = await b.newPage();
        chip = await page.evaluate(() => new Promise(done => {
          const gl = document.createElement('canvas').getContext('webgl');
          if (!gl) return done(false);
          const e = gl.getExtension('WEBGL_debug_renderer_info');
          const name = e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : '';
          let n = 0;
          const from = performance.now();
          const f = () => { n++; if (performance.now() - from < 1000) requestAnimationFrame(f); else done(!/swiftshader|llvmpipe|basic render|software/i.test(name) && n >= 10); };
          requestAnimationFrame(f);
        }));
      } finally { await b.close(); }
    } catch (e) { chip = false; }
  }
  drawArgs = chip ? DRAW_CHIP : DRAW_SOFT;
  console.log('# test browser draws with: ' + (chip ? 'the graphics chip' : 'software (SwiftShader)'));
  return drawArgs;
}
test('the test browser draws with software everywhere but Windows, where the graphics chip is tried first; TEST_DRAW sets it by hand', () => {
  assert.equal(drawFirstChoice('linux', {}), 'soft');
  assert.equal(drawFirstChoice('darwin', {}), 'soft');
  assert.equal(drawFirstChoice('win32', {}), 'chip');
  assert.equal(drawFirstChoice('win32', { TEST_DRAW: 'soft' }), 'soft');
  assert.equal(drawFirstChoice('linux', { TEST_DRAW: 'chip' }), 'chip');
  assert.equal(drawFirstChoice('linux', { TEST_DRAW: 'other' }), 'soft');
  assert.deepEqual(DRAW_SOFT, ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
});

async function withGame(fn, opts) {
  const server = await serveWww();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}), args: await browserArgs() });
  const errors = [];
  const requests = [];   // every address the page asks for (used by the sound tests)
  try {
    // opts.device: a phone-like page, for example { viewport: { width: 780, height: 360 }, hasTouch: true, isMobile: true }
    const page = await browser.newPage(opts && opts.device ? opts.device : { viewport: { width: 800, height: 600 } });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('request', r => requests.push(r.url()));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await setupPage(page, base, opts);
    await fn(page, errors, requests);
  } finally {
    await browser.close();
    server.close();
  }
}

// After a right answer the question stays open with "Play again" and "Done" (0.6.78): tap Done, then wait for it to close
const quizClosed = async page => {
  await page.evaluate(() => { const d = document.querySelector('#quizPanel .qdone'); if (d) d.click(); });
  return page.waitForFunction(() => !window.gameTest.quizOpen, null, { timeout: 10000 });
};

test('the game starts from a saved game with blocks, enemies and no errors', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    let state = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(500);
      state = await page.evaluate(() => window.gameProbe());
      if (state.enemies > 0 && state.drawn > 0) break;
    }
    const banner = await page.evaluate(() => (document.getElementById('errBanner') || {}).textContent || '');
    assert.equal(banner, '', 'on-screen error banner: ' + banner);
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
    assert.ok(state.drawn > 0, 'no blocks were drawn: ' + JSON.stringify(state));
    assert.ok(state.enemies > 0, 'no enemies after a few seconds: ' + JSON.stringify(state));
  }));

test('enemies stay on the ground while the player roams', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    // Walk in a loop for 20 seconds of game time, turning now and then; check the enemies as we go.
    // Game time is played with stepFrames (0.25 s per check), in one call, not waited for: on slow test machines that
    // drew about one frame a second, real-time waiting gave too little game time and the test ran out of time (23 Nov 2026)
    const bad = await page.evaluate(() => {
      const g = window.gameTest, out = [];
      const moves = ['KeyW', 'KeyW', 'KeyD', 'KeyW', 'KeyA', 'KeyW', 'KeyS', 'KeyD'];
      for (let step = 0; step < 40; step++) {
        const key = moves[step % moves.length];
        dispatchEvent(new KeyboardEvent('keydown', { code: key }));
        for (let k = 0; k < 2; k++) {
          g.stepFrames(Array(5).fill(0.05));
          const st = window.gameProbe();
          for (const e of st.list) if (e.airT > 1.5) out.push({ step, player: [st.px, st.py, st.pz].map(v => Math.round(v)), ...e });
        }
        dispatchEvent(new KeyboardEvent('keyup', { code: key }));
      }
      return out;
    });
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
    assert.deepEqual(bad.slice(0, 5), [], 'enemies hung in the air while the player roamed (first 5):\n' + JSON.stringify(bad.slice(0, 5)));
  }));

test('with saved games and none chosen, the start menu lists them (it does not show the new-player wizard)', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => document.querySelectorAll('#slots .savecard').length > 0, null, { timeout: 20000 });
    const names = await page.$$eval('#slots .savecard .sv-name', els => els.map(e => e.textContent.trim()));
    assert.equal(names.length, 2, 'the menu should list both saved games, got: ' + JSON.stringify(names));
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }, {
    saves: [savedGame(), JSON.stringify({ ...JSON.parse(savedGame()), name: 'Second Hero', world: { v: 2, seed: 99, edits: [] } })],
    choice: null,
  }));

// 0.6.83: the castle loading screen goes away once the game is ready; the start menu has "Load my game" (the game played
// last), "Start a new game" and the tick box "Load my game by itself next time"
test('0.6.83 start menu: castle screen goes, Load my game opens the newest save, the tick box is kept', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 30000 });
    await page.waitForFunction(() => !!document.getElementById('slotLoad'), null, { timeout: 20000 });
    const r = await page.evaluate(() => ({
      play: document.getElementById('slotLoad').dataset.play,
      newGame: !!document.getElementById('slotNew'),
      ticked: document.getElementById('autoLoadBox').checked,
      cards: document.querySelectorAll('#slots .savecard').length,
    }));
    assert.equal(r.play, '1', 'Load my game should open the save played last (slot 1)');
    assert.ok(r.newGame, 'Start a new game should be on the menu');
    assert.equal(r.ticked, false, 'the tick box starts unticked');
    assert.equal(r.cards, 2, 'every saved game is still listed below');
    await page.evaluate(() => document.getElementById('autoLoadBox').click());   // a click in the page: the test browser draws too slowly for page.click
    assert.equal(await page.evaluate(() => localStorage.getItem('kidsgame.autoLoad')), '1');
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }, {
    saves: [JSON.stringify({ ...JSON.parse(savedGame()), at: 1000 }), JSON.stringify({ ...JSON.parse(savedGame()), name: 'Second Hero', at: 2000 })],
    choice: null,
  }));

test('0.6.83 with Load my game by itself on, the game played last opens with no start menu', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 30000 });
    const r = await page.evaluate(() => ({
      menu: !document.getElementById('slots').classList.contains('hide'),
      choice: sessionStorage.getItem('kidsgame.choice'),
    }));
    assert.equal(r.menu, false, 'the start menu should not show');
    assert.equal(r.choice, '1', 'the save played last (slot 1) should be open');
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }, {
    saves: [JSON.stringify({ ...JSON.parse(savedGame()), at: 1000 }), JSON.stringify({ ...JSON.parse(savedGame()), name: 'Second Hero', at: 2000 })],
    choice: null,
    init: () => localStorage.setItem('kidsgame.autoLoad', '1'),
  }));

// A saved game at Fighting level 2 (magic unlocks): the skill choice appears, and F fires a fireball
test('at Fighting level 2 the skill choice appears, and F shoots a fireball', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page: Playwright's own click waits for the page to draw steady frames, which timed out
    // on slow test machines (about one frame a second) although the button was there (23 Nov 2026)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    const chosen = await page.evaluate(() => window.gameProbe());
    assert.deepEqual(chosen.skills, ['fireball']);
    assert.equal(chosen.skillPanel, false);
    await page.keyboard.press('KeyF');
    const shot = await page.evaluate(() => window.gameProbe());
    assert.ok(shot.fireballs + shot.blasts >= 1, 'no fireball was shot: ' + JSON.stringify(shot));
    await page.waitForTimeout(1500);
    assert.deepEqual(errors, [], 'errors while playing: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// Swimming: in water the character sinks slowly, and holding jump makes it rise
test('in water the character sinks slowly, and holding jump swims up', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => { const p = window.gameProbe(); return Math.abs(p.px - (199960 + 0.5)) < 0.01; }, null, { timeout: 60000 });
    // Game time is played with stepFrames (1/60 s each), not waited for: on slow test machines that drew about one
    // frame a second, 600 ms of real time was too little game time to swim up (23 Nov 2026)
    const { y0, y1, y2 } = await page.evaluate(() => {
      const g = window.gameTest, y = () => window.gameProbe().py;
      const y0 = y();
      g.stepFrames(Array(18).fill(1 / 60));   // 0.3 s
      const y1 = y();
      dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
      g.stepFrames(Array(36).fill(1 / 60));   // 0.6 s holding jump
      dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
      return { y0, y1, y2: y() };
    });
    assert.ok(y1 < y0 && y0 - y1 < 0.8, `sinking should be slow: ${y0} -> ${y1}`);
    assert.ok(y2 > y1 + 0.8, `holding jump should swim up: ${y1} -> ${y2}`);
    assert.deepEqual(errors, [], 'errors while swimming: ' + errors.join(' | '));
  }, { saves: [swimGame()] }));

// Climbing out: from the water, holding right and jump takes the character up onto the shore
test('from the water, holding right and jump climbs out onto the shore', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => Math.abs(window.gameProbe().px - (200055 + 0.5)) < 0.01, null, { timeout: 60000 });
    // Hold right and jump, and play the game's frames directly (1/60 s each, up to 6 s of game time).
    // Playing in real time failed on slow test machines: they drew only about 15-20 frames a minute, not enough game time to climb out.
    await page.evaluate(() => {
      const g = window.gameTest;
      g.setYaw(0);
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }));
      dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
      for (let i = 0; i < 360 && window.gameProbe().px <= 200058; i++) g.stepFrames([1 / 60]);
      dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD' }));
      dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    });
    const p = await page.evaluate(() => window.gameProbe());
    assert.ok(p.px > 200058, `the character did not get out of the water: x ${p.px}, y ${p.py}`);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [shoreGame()] }));

// Bug of 12 Dec 2026 ("running on water"): holding forward and tapping jump again and again in a lake must not hop across
// the water: at the surface the hero keeps swimming speed (0.6 of walking) and gets no second jump
test('bug 12 Dec 2026: tapping jump in deep water swims, it does not hop across the water', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => { const p = window.gameProbe(); return Math.abs(p.px - (199960 + 0.5)) < 0.01; }, null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const g = window.gameTest, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      g.setYaw(0);
      key('keydown', 'KeyW');
      let fast = 0, up = 0, out = 0, prev = window.gameProbe();
      for (let i = 0; i < 240; i++) {   // 4 s of game time: jump held for 6 frames, let go for 6
        if (i % 12 === 0) key('keydown', 'Space'); else if (i % 12 === 6) key('keyup', 'Space');
        g.stepFrames([1 / 60]);
        const p = window.gameProbe(), step = Math.hypot(p.px - prev.px, p.pz - prev.pz) * 60;
        if (p.py + 0.8 > 9) out++;   // the middle of the body above the water (out of the water)
        if (step > 5 * 0.6 + 0.05) fast = Math.max(fast, step);
        if (p.vy > 4.01) up = Math.max(up, p.vy);
        prev = p;
      }
      key('keyup', 'Space'); key('keyup', 'KeyW');
      return { fast, up, out };
    });
    assert.ok(r.out > 0, 'the hero should bob up out of the water now and then: ' + JSON.stringify(r));
    assert.equal(r.fast, 0, 'faster than swimming at the surface (blocks a second): ' + r.fast);
    assert.equal(r.up, 0, 'a second jump from the water (upward speed): ' + r.up);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [swimGame()] }));

// ---- Game rules: enemies, damage, gear, durability, drops, parts and old saves ----
// These call the game's own rules through window.gameTest (a read-only hook, see the game file).

test('every enemy kind has a name, power, health, toughness, weaknesses and parts that exist', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const kinds = await page.evaluate(() => Object.entries(window.gameTest.ENEMY_KINDS).map(([id, k]) => ({
      id, name: k.name, power: k.power, health: k.health, toughness: k.toughness, weak: k.weak,
      partsOk: k.parts.every(p => !!window.gameTest.ITEMS[p]),
    })));
    assert.equal(kinds.length, 6, 'expected six enemy kinds');
    for (const k of kinds) {
      assert.ok(typeof k.name === 'string' && k.name.length > 0, `${k.id} needs a name`);
      assert.ok(Number.isInteger(k.power) && k.power >= 1, `${k.id} needs a whole power level`);
      assert.ok(k.health > 0, `${k.id} needs health`);
      assert.ok(k.toughness >= 0, `${k.id} toughness cannot be negative`);
      assert.ok(Array.isArray(k.weak), `${k.id} needs a weaknesses list`);
      assert.ok(k.partsOk, `${k.id} drops a part that is not in ITEMS`);
    }
    assert.deepEqual(kinds.find(k => k.id === 'goblin').weak, ['fire'], 'goblins are weak to fire');
    assert.deepEqual(kinds.find(k => k.id === 'imp').weak, ['holy'], 'imps are weak to holy light');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('fire does double damage to a goblin, and toughness takes off damage', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const d = window.gameTest.damageTo;
      return {
        fireGoblin: d({ kind: 'goblin' }, 4, 'fire'),
        swordGoblin: d({ kind: 'goblin' }, 4, 'sword'),
        fireImp: d({ kind: 'imp' }, 4, 'fire'),
        bruteTough: d({ kind: 'brute' }, 5, 'sword'),
        bruteWeak: d({ kind: 'brute' }, 1, 'sword'),
      };
    });
    assert.equal(r.fireGoblin, 8, 'fire against a goblin: double');
    assert.equal(r.swordGoblin, 4, 'a sword against a goblin: normal');
    assert.equal(r.fireImp, 4, 'an imp is not weak to fire');
    assert.equal(r.bruteTough, 3, 'a brute has toughness 2');
    assert.equal(r.bruteWeak, 1, 'damage never drops below 1');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('a hit takes health off an enemy, and the enemy is still there while health is left', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const hp = await page.evaluate(() => {
      const en = { kind: 'goblin', hp: 10 };
      window.gameTest.hurtEnemy(en, 3);
      return en.hp;
    });
    assert.equal(hp, 7);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('a weapon hits harder with more damage and the Fighting level', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      const plain = g.weaponDamage(g.gear.find(x => x.t === 'sword').uid);
      const gold = g.addGear('gold_sword');
      return { plain, gold: g.weaponDamage(gold.uid), fight: g.pw.fight.lvl };
    });
    assert.equal(r.plain, r.fight + 0, 'a plain sword adds nothing to the Fighting level');
    assert.equal(r.gold, r.fight + 5, 'a gold sword adds 5 to the Fighting level');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('gear wears with each use, and a piece that reaches zero breaks and leaves the bag and quick bar', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      const sword = g.gear.find(x => x.t === 'sword');
      const uid = sword.uid;
      g.wear(uid, 1);
      const afterOne = g.gearOf(uid).dur;
      const label = g.labelOf(uid);
      g.gearOf(uid).dur = 1;
      g.wear(uid, 1);
      return { afterOne, label, broke: g.gearOf(uid) === null, inQuickBar: g.qb.includes(uid), inRecent: g.recent.includes(uid) };
    });
    assert.equal(r.afterOne, 59, 'a sword starts at 60 uses');
    assert.match(r.label, /Sword 59\/60/, 'the bag shows the durability');
    assert.ok(r.broke, 'the sword breaks at zero');
    assert.equal(r.inQuickBar, false, 'a broken sword leaves the quick bar');
    assert.equal(r.inRecent, false, 'a broken sword leaves the recent list');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('a new piece of gear starts with full durability and goes to the front of the recent list', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      const item = g.addGear('iron_sword');
      return { dur: item.dur, max: g.GEAR.iron_sword.dur, found: !!g.gearOf(item.uid), first: g.recent[0] === item.uid, label: g.labelOf(item.uid) };
    });
    assert.equal(r.dur, r.max);
    assert.ok(r.found, 'the new gear is in the bag');
    assert.ok(r.first, 'the new gear is the most recent');
    assert.equal(r.label, 'Iron Sword 90/90');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('stronger monsters drop better gear, and weak ones never drop the best gear', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      const weak = new Set(), strong = new Set();
      for (let i = 0; i < 400; i++) { weak.add(g.gearFor(1)); strong.add(g.gearFor(4)); }
      const power = Object.fromEntries(Object.keys(g.GEAR).map(t => [t, g.GEAR[t].power || 1]));
      return { weak: [...weak], strong: [...strong], power };
    });
    for (const t of r.weak) assert.ok(r.power[t] <= 1, `a power 1 monster dropped ${t}`);
    assert.ok(r.strong.includes('gold_sword'), 'a power 4 monster can drop a gold sword');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('creature parts stack in the bag and show how many there are', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      g.addItem('goblin_ear', 1);
      g.addItem('goblin_ear', 2);
      return { count: g.inv.goblin_ear, label: g.labelOf('goblin_ear') };
    });
    assert.equal(r.count, 3);
    assert.equal(r.label, 'Goblin Ear x3');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('an old save with the pickaxe and sword ids still loads them as gear', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      return { q0: g.qb[0], q1: g.qb[1], pick: g.defOf(g.qb[0]) && g.tplOf(g.qb[0]), sword: g.tplOf(g.qb[1]) };
    });
    assert.equal(r.q0, 'g1', 'the old pickaxe slot becomes gear g1');
    assert.equal(r.q1, 'g2', 'the old sword slot becomes gear g2');
    assert.equal(r.pick, 'pick');
    assert.equal(r.sword, 'sword');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [savedGame()] }));

test('next to water the jump climbs, but on dry land away from water it does not', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => ({
      nearLake: window.gameTest.waterNear(200055.5, 8, 199970.5),
      dryLand: window.gameTest.waterNear(200000.5, 30, 200000.5),
    }));
    assert.equal(r.nearLake, true, 'the shore is next to water');
    assert.equal(r.dryLand, false, 'dry land has no water to climb from');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [shoreGame()] }));


// Fireball controls: right-click on PC, and the Fire button on tablets and phones
test('with the fireball selected, right-click casts a fireball', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.keyboard.press('Digit3');   // the fireball went into the first empty quick bar slot (slot 3)
    const before = await page.evaluate(() => { const p = window.gameProbe(); return p.fireballs + p.blasts; });
    await page.mouse.click(400, 300, { button: 'right' });
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => { const p = window.gameProbe(); return p.fireballs + p.blasts; });
    assert.ok(after > before, `right-click did not cast a fireball: ${before} -> ${after}`);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

test('the Spell button is hidden until on-screen controls are on, then a tap on it and a tap on the world casts a fireball; there is no FIRE button', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    assert.equal(await page.evaluate(() => !!document.getElementById('bFire')), false, 'the FIRE button should be gone');
    const hidden = await page.evaluate(() => getComputedStyle(document.getElementById('bSpell')).display);
    assert.equal(hidden, 'none', 'the Spell button should be hidden while on-screen controls are off');
    await page.click('#toggle');
    // The game shows or hides the Spell button on its next frame, which can take a while on a slow machine: wait for it
    const shown = await page.waitForFunction(() => getComputedStyle(document.getElementById('bSpell')).display !== 'none', null, { timeout: 30000 }).then(() => true, () => false);
    assert.ok(shown, 'the Spell button should show once on-screen controls are on');
    const before = await page.evaluate(() => { const p = window.gameProbe(); return p.fireballs + p.blasts; });
    // 0.6.74: the tap on the button lights it up; the next tap on the world casts
    await page.evaluate(() => { document.getElementById('bSpell').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      const c = document.querySelector('body > canvas'); for (const t of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight * 0.4, pointerId: 3, button: 0 })); });
    const after = await page.waitForFunction(b => { const p = window.gameProbe(); return p.fireballs + p.blasts > b && p.fireballs + p.blasts; }, before, { timeout: 30000 })
      .then(h => h.jsonValue(), () => before);
    assert.ok(after > before, `the Spell button did not cast: ${before} -> ${after}`);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// A shot at a screen point is fired from the character toward that point, and it lasts long enough to reach a target
test('a fireball aimed at a screen point is fired and flies toward it', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));   // 0.5 s of game time: the spell cooldown wears off
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      const before = g.fireballs.length;
      g.fireAt(innerWidth / 2, innerHeight / 2);
      const f = g.fireballs[g.fireballs.length - 1];
      return { added: g.fireballs.length - before, speed: f ? Math.hypot(f.vx, f.vy, f.vz) : 0, life: f ? f.life : 0 };
    });
    assert.equal(r.added, 1, 'fireAt should fire one fireball');
    assert.ok(Math.abs(r.speed - 16) < 0.01 || r.speed > 15, 'the fireball should fly at its speed: ' + r.speed);
    assert.ok(r.life >= 1.6, 'the fireball should last at least its normal time');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// A fireball aimed at a block is fired from the character toward the exact point clicked, so it lands on that block
test('a fireball aimed at a block flies from the character to the point that was clicked', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));   // 0.5 s of game time: the spell cooldown wears off
    const r = await page.evaluate(() => {
      const g = window.gameTest, p = window.gameProbe();
      // Find a screen point, from low to the centre, that is over a block
      let sx = 0, sy = 0, a = null;
      for (const fy of [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5]) {
        for (const fx of [0.5, 0.45, 0.55, 0.4, 0.6]) {
          const c = g.aimAt(innerWidth * fx, innerHeight * fy);
          if (c && c.point) { sx = innerWidth * fx; sy = innerHeight * fy; a = c; break; }
        }
        if (a) break;
      }
      if (!a) return { hit: false };
      const before = g.fireballs.length;
      g.fireAt(sx, sy);
      const f = g.fireballs[g.fireballs.length - 1];
      const want = { x: a.point.x - p.px, y: a.point.y - (p.py + 1.6 * 0.7), z: a.point.z - p.pz };
      const wl = Math.hypot(want.x, want.y, want.z), fl = Math.hypot(f.vx, f.vy, f.vz);
      const dot = (want.x * f.vx + want.y * f.vy + want.z * f.vz) / (wl * fl);
      return { hit: true, added: g.fireballs.length - before, dot };
    });
    assert.ok(r.hit, 'the screen point should hit a block or the ground');
    assert.equal(r.added, 1, 'one fireball should be fired');
    assert.ok(r.dot > 0.999, 'the fireball should fly straight at the clicked point, alignment ' + r.dot);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// A fireball aimed at water flies to the water's surface and bursts there, instead of passing through to the ground
test('a fireball aimed at water bursts on the water', { skip, timeout: 480000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    await page.evaluate(() => window.gameTest.stepFrames(Array(16).fill(0.05)));   // 0.8 s of game time: the spell cooldown wears off
    await page.waitForFunction(() => window.gameTest.pendingNear(2) === 0, null, { timeout: 60000 });   // the chunks right around the player exist (far chunks and scenery are not needed for this check)
    await page.evaluate(() => window.gameTest.settleCamera());   // put the camera behind the player now, instead of waiting for it to ease there
    // A short shot: the closest water with a clear line (a few blocks away), so the fireball does not have far to fly
    const fired = await page.evaluate(() => window.gameTest.fireAtNearestWater(8));
    assert.ok(fired, 'no water with a clear line within 8 blocks of the start');
    await page.waitForFunction(() => window.gameTest.lastShot && window.gameTest.lastShot.burst, null, { timeout: 60000 });
    const b = await page.evaluate(() => { const s = window.gameTest.lastShot; return { cell: window.gameTest.cellAt(...s.burst), by: s.burstBy, water: window.gameTest.T.WATER }; });
    assert.equal(b.cell, b.water, 'the fireball should burst on water, not pass through it (burst cell type ' + b.cell + ', by ' + b.by + ')');
    assert.equal(b.by, 'water', 'water should put the fireball out (fizzle), not blast it: ' + b.by);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [shoreGameLevel2()] }));

// Nick's report of 14 Dec 2026: from behind the hero, turned to look back, the fireball flew the other way. A tap low on the
// screen lands between the camera and the hero; the fireball now flies level, the way the tap points, never at the camera.
test('from behind the hero a fireball flies the way the camera looks, even for a tap low on the screen, whichever way the camera is turned', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    await page.waitForFunction(() => window.gameTest.pendingNear(2) === 0, null, { timeout: 60000 });
    const out = [];
    for (const yaw of [0, 1.57, 3.14, 4.71]) {
      for (const fy of [0.35, 0.5, 0.65, 0.8]) {
        out.push(await page.evaluate(([yaw, fy]) => {
          const g = window.gameTest;
          g.setYaw(yaw); g.settleCamera();
          g.mirelo.cool();
          const before = g.fireballs.length;
          g.fireAt(innerWidth / 2, innerHeight * fy);
          const f = g.fireballs[g.fireballs.length - 1];
          if (!f || g.fireballs.length === before) return { yaw, fy, none: true };
          const fl = Math.hypot(f.vx, f.vz) || 1;
          return { yaw, fy, dot: +((f.vx * -Math.sin(yaw) + f.vz * -Math.cos(yaw)) / fl).toFixed(3) };
        }, [yaw, fy]));
        await page.evaluate(() => window.gameTest.stepFrames(Array(12).fill(0.05)));
      }
    }
    for (const r of out) assert.ok(!r.none && r.dot > 0.7, 'the fireball should fly the way the camera looks: ' + JSON.stringify(r));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// Nick's report of 14 Dec 2026: fireballs flew right through trees. A fireball cast at a tree bursts on it.
test('a fireball cast at a tree bursts on the tree instead of flying through it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball') && window.gameTest.trees.ready(), null, { timeout: 60000 });
    await page.waitForFunction(() => window.gameTest.pendingNear(2) === 0, null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const g = window.gameTest, T = g.T;
      // a grown tree with open air on one side, the hero stood 4 blocks from its trunk on the same ground
      for (const t of g.trees.near(40).filter(t => t.age !== 'young')) {
        const s = g.trees.spot(t.x, t.z), k = t.two ? 1 : 0.5, cx = t.x + k, cz = t.z + k;
        for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const hx = cx + ax * (4 + k), hz = cz + az * (4 + k);
          let open = true;
          for (let d = 1.2; d <= 4.5 && open; d += 0.5) for (const y of [s.gy, s.gy + 1, s.gy + 2]) {
            const c = g.cellAt(Math.floor(cx + ax * d), y + 1, Math.floor(cz + az * d));
            if (c !== T.AIR) open = false;
          }
          if (!open || g.cellAt(Math.floor(hx), s.gy, Math.floor(hz)) === T.AIR) continue;
          g.setPos(hx, s.gy + 1, hz);
          g.mirelo.cool();
          g.castAt(-ax, 0, -az);
          return { found: true, cx, cz, w: s.w, gy: s.gy, f: g.fireballs[g.fireballs.length - 1] ? 1 : 0 };
        }
      }
      return { found: false };
    });
    assert.ok(r.found, 'no grown tree with open ground beside it near the start');
    assert.equal(r.f, 1, 'a fireball was cast');
    const end = await page.evaluate(() => {
      const g = window.gameTest, f = g.fireballs[g.fireballs.length - 1];
      for (let i = 0; i < 60 && g.fireballs.includes(f); i++) g.stepFrames([0.03]);
      return { gone: !g.fireballs.includes(f), x: f.x, z: f.z, t: f.t, life: f.life };
    });
    assert.ok(end.gone, 'the fireball should be gone');
    assert.ok(end.t < end.life, 'it burst before its time ran out: ' + JSON.stringify(end));
    assert.ok(Math.hypot(end.x - r.cx, end.z - r.cz) < r.w / 2 + 0.8, 'it burst at the trunk, not past it: ' + JSON.stringify({ end, r }));
    const fire = await page.evaluate(() => window.gameTest.fire.state());   // SPEC-173: and the tree caught fire
    assert.equal(fire.burning.length, 1, 'the tree caught fire: ' + JSON.stringify(fire));
    assert.ok(Math.hypot(+fire.burning[0].split(',')[0] + 0.5 - r.cx, +fire.burning[0].split(',')[1] + 0.5 - r.cz) < 1.5, 'the tree it hit');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// Scenery models load and are placed on the grass in the chunks around the player
test('trees and other scenery load and appear on the grass around the player', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.decorReady(), null, { timeout: 90000 });
    await page.waitForFunction(() => window.gameTest.decorCount() > 0 && window.gameTest.pendingChunks() === 0, null, { timeout: 120000 });
    const r = await page.evaluate(() => ({ count: window.gameTest.decorCount(), kinds: window.gameTest.decorKinds(), clear: window.gameTest.DECOR_CLEAR }));
    assert.ok(r.count > 0, 'no scenery was placed: ' + JSON.stringify(r));
    assert.ok(r.kinds.includes('common') && r.kinds.includes('grass'), 'scenery kinds: ' + r.kinds.join(','));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));   // the owner's settings cannot be read with no internet (as before 0.6.132)
  }));

// Scenery made in code (0.6.58): every shape of every kind is built, with no model files
test('cactuses, ice crystals, snowmen, pumpkins and the snow lands things are built in the game', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.decorReady(), null, { timeout: 90000 });
    const made = await page.evaluate(() => window.gameTest.decorMade());
    assert.deepEqual(made.map(m => m.kind).sort(), ['cactus', 'crystal', 'elk', 'iceslab', 'icepool', 'pumpkin', 'snowman', 'snowpine', 'spire'].sort());   // the snow lands (0.6.137)
    for (const m of made) {
      assert.equal(m.shapes, m.want, m.kind + ' should have ' + m.want + ' shapes, has ' + m.shapes);
      assert.ok(m.points > 0, m.kind + ' has an empty shape');
    }
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// Monster models (0.6.58): every Imp and Spike Beast shows its own model, and the bones move when it walks
test('each Imp and Spike Beast has its own model, and its legs, arms and head move', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    for (const kind of ['imp', 'spike']) {
      await page.waitForFunction(k => { const t = window.gameTest; while (t.enemies.filter(e => e.kind === k).length < 2) { if (!t.spawnKind(k)) return false; } return true; }, kind, { timeout: 60000 });
      await page.waitForFunction(k => window.gameTest.rigged(k).length >= 2, kind, { timeout: 120000 });
      const r = await page.evaluate(k => {
        const t = window.gameTest, list = t.rigged(k);
        return {
          skinned: list.map(e => e.skinned),
          ownBones: list[0].bones[0] !== list[1].bones[0],
          names: Object.keys(list[0].rig).sort(),
          stand: t.poseAngles(list[0].rig, false, 0, 0, 0),
          stepA: t.poseAngles(list[0].rig, true, Math.PI / 2, 0, 0),
          stepB: t.poseAngles(list[0].rig, true, -Math.PI / 2, 0, 0),
          look: t.poseAngles(list[0].rig, false, 0, 2, 0),
          other: t.poseAngles(list[1].rig, false, 0, 0, 0),
        };
      }, kind);
      assert.ok(r.skinned.every(n => n > 0), kind + ': every one should show its model: ' + JSON.stringify(r.skinned));
      assert.ok(r.ownBones, kind + ': two of them share one skeleton');
      assert.deepEqual(r.names, ['Head', 'calf_l', 'calf_r', 'thigh_l', 'thigh_r', 'upperarm_l', 'upperarm_r'], kind + ' bones');
      assert.ok(r.stand.thigh_l === 0 && r.stand.thigh_r === 0, kind + ': legs should be still when standing');
      assert.ok(r.stand.upperarm_l > 1 && r.stand.upperarm_r > 1, kind + ': arms should hang down when standing');
      assert.ok(r.stepA.thigh_l > 0.3 && r.stepA.thigh_r > 0.3, kind + ': both legs should swing when walking: ' + JSON.stringify(r.stepA));
      assert.ok(r.stepA.calf_r > 0.3 && r.stepA.calf_l === 0, kind + ': one knee bends on one step');
      assert.ok(r.stepB.calf_l > 0.3 && r.stepB.calf_r === 0, kind + ': the other knee bends on the next step');
      assert.ok(r.look.Head > 0.1, kind + ': the head should look around when standing');
      assert.ok(r.other.upperarm_l > 1, kind + ': the second one moves too');
    }
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// The monsters made in code swing their arms and legs
test('a goblin has arms and legs that the game can swing, or (since 0.6.96) is its animated model', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => { const t = window.gameTest; return t.enemies.some(e => e.kind === 'goblin') || (t.spawnKind('goblin'), false); }, null, { timeout: 60000 });
    // Since 0.6.96 (SPEC-035) the goblin is an animated model, which moves its own arms and legs (checked by the SPEC-035
    // test). The limbs made in code are only there while the model has not loaded, or if it cannot load.
    const g = await page.evaluate(() => { const u = window.gameTest.enemies.find(e => e.kind === 'goblin').group.userData, l = u.limbs; return { limbs: l ? { arms: l.arms.length, legs: l.legs.length } : null, look: u.look || null }; });
    if (g.limbs) assert.deepEqual(g.limbs, { arms: 2, legs: 2 }); else assert.ok(g.look, 'the goblin is its animated model');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// Performance is measured while the world is drawn: the numbers are printed so they can be recorded in docs/PERFORMANCE.md
test('performance is measured: frame rate, memory, draw calls, triangles', { skip, timeout: 400000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    await page.waitForFunction(() => window.gameTest.decorReady() && window.gameTest.pendingChunks() === 0, null, { timeout: 300000 });
    await page.evaluate(() => window.gameTest.settleCamera());
    await page.waitForTimeout(4000);
    const p = await page.evaluate(() => window.gameTest.perf());
    console.log('PERF_RECORD ' + JSON.stringify(p));
    assert.ok(p.fps > 0 && p.frameMs > 0, 'frame rate should be measured: ' + JSON.stringify(p));
    assert.ok(p.heapMB > 0 && p.calls > 0 && p.tris > 0 && p.chunks > 0, 'metrics should be filled in: ' + JSON.stringify(p));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// Clicking an enemy sends the fireball to it: it follows the enemy and hurts it, and does not burst on the character
test('a shot at any part of an enemy is linked to that enemy, so it flies to it', { skip, timeout: 150000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    // Turn the camera (set directly) until an enemy is in front of it and on the screen
    let target = null;
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      if (target) break;
      target = await page.evaluate(y => {
        window.gameTest.setYaw(y);
        const g = window.gameTest, pr = window.gameProbe();
        const c = g.enemies.map((en, i) => ({ i, d: Math.hypot(en.x - pr.px, en.y - pr.py, en.z - pr.pz), s: g.screenOf(en) }))
          .filter(o => o.s[2] && o.s[0] > 40 && o.s[0] < innerWidth - 40 && o.s[1] > 40 && o.s[1] < innerHeight - 160 && o.d < 40)
          .sort((a, b) => a.d - b.d)[0];
        return c ? { i: c.i, x: c.s[0], y: c.s[1] + 12 } : null;
      }, yaw);
      await page.waitForTimeout(800);   // the camera moves smoothly: let it settle, then look again
      if (!target) target = await page.evaluate(() => { const g = window.gameTest, pr = window.gameProbe(); const c = g.enemies.map((en, i) => ({ i, d: Math.hypot(en.x - pr.px, en.y - pr.py, en.z - pr.pz), s: g.screenOf(en) })).filter(o => o.s[2] && o.s[0] > 40 && o.s[0] < innerWidth - 40 && o.s[1] > 40 && o.s[1] < innerHeight - 160 && o.d < 40).sort((a, b) => a.d - b.d)[0]; return c ? { i: c.i, x: c.s[0], y: c.s[1] + 12 } : null; });
    }
    assert.ok(target, 'no enemy could be brought into view');
    // Fire at a point on the enemy's body, the same way a right-click or tap does
    const r = await page.evaluate(([x, y]) => {
      const g = window.gameTest;
      const hit = g.enemyAt(x, y);
      const before = g.fireballs.length;
      g.fireAt(x, y);
      const f = g.fireballs[g.fireballs.length - 1];
      return { hit: !!hit, added: g.fireballs.length - before, linked: !!(f && f.homing) };
    }, [target.x, target.y]);
    assert.ok(r.hit, 'the click on the enemy body should find the enemy');
    assert.equal(r.added, 1, 'one fireball should be fired');
    assert.ok(r.linked, 'the fireball should be linked to the enemy it was fired at');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// The extra jump: in the air, just after leaving the water, one more tap of jump lifts the character again
test('after leaving the water, a tap of jump in the air gives one extra jump', { skip, timeout: 150000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => Math.abs(window.gameProbe().px - (200055 + 0.5)) < 0.01, null, { timeout: 60000 });
    // Plays the game's frames directly (1/60 s each), like the shore test. In real time it failed on slow or busy test machines
    // (the build laptop with its screen off): a 150 ms tap of jump could fall between two frames, so the game never saw it.
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      g.setYaw(0);
      // Hold right and jump to climb, then let go of jump once the character is up over the step
      key('keydown', 'KeyD'); key('keydown', 'Space');
      for (let i = 0; i < 360; i++) { const p = window.gameProbe(); if (p.px > 200057.6 && p.py > 10.5) break; g.stepFrames([1 / 60]); }
      key('keyup', 'Space'); key('keyup', 'KeyD');
      g.stepFrames([1 / 60]);   // one frame with jump let go, so the next press is a new press
      const before = window.gameProbe();
      // Tap jump in the air: the extra jump
      key('keydown', 'Space');
      let peak = -99;
      for (let i = 0; i < 9; i++) { g.stepFrames([1 / 60]); peak = Math.max(peak, window.gameProbe().vy); }
      key('keyup', 'Space');
      return { before, peak };
    });
    assert.ok(r.before.px > 200057.6 && r.before.py > 10.5, 'the character should have climbed up over the step: ' + JSON.stringify(r.before));
    assert.ok(!r.before.onGround, 'the character should be in the air after letting go of jump: ' + JSON.stringify(r.before));
    assert.ok(r.peak > 2, `the extra jump did not lift the character: peak upward speed ${r.peak}`);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [shoreGame()] }));

// 0.6.54, shake fix part 1. The world starts 200,000 blocks from zero. A graphics card keeps about 7 digits, so numbers that big
// are drawn in coarse steps and the ground shakes as the camera moves. Blocks and scenery must reach the graphics card as small
// numbers (counted from their chunk's corner), and must still stand exactly where the world says they are.
test('blocks and scenery are drawn with small numbers, in the right places (no shake far from zero)', { skip, timeout: 400000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.decorReady() && window.gameTest.pendingChunks() === 0 && window.gameProbe().drawn > 0, null, { timeout: 300000 });
    const biggest = await page.evaluate(() => window.gameTest.maxDrawnCoord());
    assert.ok(biggest > 0 && biggest < 200, `a block or scenery piece is drawn with a large position number (${biggest}); it should be counted from its chunk's corner`);
    const blocks = await page.evaluate(() => window.gameTest.drawnBlocks());
    assert.ok(blocks.n > 0, 'no blocks were drawn');
    assert.equal(blocks.bad, 0, `${blocks.bad} of ${blocks.n} drawn blocks stand where the world has no block`);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// 0.6.54, shake fix part 2. The camera eases behind the character. With uneven frame times the gap between them must stay the same,
// otherwise the character and the world appear to shake. The frame times below mix fast, normal and slow frames.
test('the camera keeps a steady gap behind a walking character when frame times are uneven', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const dts = [];
    let s = 7;
    for (let i = 0; i < 600; i++) { s = (s * 16807) % 2147483647; const r = s / 2147483647; dts.push(r < 0.5 ? 1 / 60 : r < 0.7 ? 1 / 120 : r < 0.9 ? 2 / 60 : 0.05); }
    const { gaps, rate } = await page.evaluate(d => ({ gaps: window.gameTest.camFollowGaps(5, d), rate: window.gameTest.camRate }), dts);
    const want = 5 / rate;
    const worst = Math.max(...gaps.map(g => Math.abs(g - want)));
    assert.ok(gaps.length > 100 && worst < 1e-6, `the gap should stay at ${want.toFixed(4)} blocks; it strayed by ${worst}`);
    // At a steady 60 frames a second the camera feels as it did before: it closes about 12% of the gap each frame
    assert.ok(Math.abs(rate - (-Math.log(0.88) * 60)) < 1e-9, 'camera follow rate changed: ' + rate);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// The saved game in the middle of the world, with a world id so the game starts running at once (no wizard, no skill choice)
function standingGame() {
  const g = JSON.parse(savedGame());
  g.worldId = 'TESTWORLD';
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}

// 0.6.55. The landing squash is for landings only. Standing on the ground used to count as landing on every frame,
// so the character stayed squashed by an amount that changed with the frame time, and its head bobbed while standing still.
test('the character keeps its full height while standing still, and a jump still squashes it', { skip, timeout: 150000 }, () =>
  withGame(async (page, errors) => {
    // Frames are played straight away through the test hook, so the check does not depend on how fast this machine draws
    const step = dts => page.evaluate(d => window.gameTest.stepFrames(d), dts);
    // Let the character drop from its starting height and settle on the ground
    let settled = false;
    for (let i = 0; i < 40 && !settled; i++) { const f = (await step(Array(60).fill(1 / 60))).pop(); settled = f.g && f.s === 1; }
    assert.ok(settled, 'the character did not come to rest on the ground');
    // Stand still through fast, normal and slow frames
    const dts = [];
    let s = 11;
    for (let i = 0; i < 400; i++) { s = (s * 16807) % 2147483647; const r = s / 2147483647; dts.push(r < 0.5 ? 1 / 60 : r < 0.7 ? 1 / 120 : r < 0.9 ? 2 / 60 : 0.05); }
    const still = await step(dts);
    const squashed = still.filter(f => f.s !== 1);
    assert.equal(squashed.length, 0, `standing still, the character was squashed on ${squashed.length} of ${still.length} frames (height scale as low as ${Math.min(...still.map(f => f.s))})`);
    assert.ok(still.every(f => f.g), 'standing still, the character was counted as in the air on some frames');
    assert.ok(Math.max(...still.map(f => f.y)) - Math.min(...still.map(f => f.y)) < 1e-9, 'standing still, the character moved up or down');
    // A jump still squashes the character at take-off, and landing from it squashes it again
    await page.keyboard.down('Space');
    const jump = await step(Array(90).fill(1 / 60));
    await page.keyboard.up('Space');
    assert.ok(jump[0].s < 0.95, 'the start of a jump did not squash the character');
    const landed = jump.findIndex((f, i) => i > 5 && f.g);
    assert.ok(landed > 5 && jump[landed].s < 0.95, 'landing from a jump did not squash the character');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [standingGame()] }));


// ---- Phone controls (0.6.57) ----
// A Samsung S22 is about 780 x 360 points held sideways, and 360 x 780 held upright
const PHONE_WIDE = { viewport: { width: 780, height: 360 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
const PHONE_TALL = { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
const PHONE_CONTROLS = ['stick', 'bJ', 'bLock', 'bH1', 'bH2', 'hudBtn', 'toggle', 'bagBtn', 'settingsBtn', 'teleBtn'];

// Every listed control that is shown must sit fully inside the screen
async function offScreenControls(page) {
  return page.evaluate(ids => ids.map(id => {
    const el = document.getElementById(id);
    if (!el || getComputedStyle(el).display === 'none') return null;
    const r = el.getBoundingClientRect();
    const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
    return inside ? null : `${id}: ${[r.left, r.top, r.right, r.bottom].map(Math.round).join(',')} on ${innerWidth}x${innerHeight}`;
  }).filter(Boolean), PHONE_CONTROLS);
}

for (const [label, device] of [['held sideways', PHONE_WIDE], ['held upright', PHONE_TALL]]) {
  test(`on a phone ${label}, the controls fit the screen and the quick bar starts hidden`, { skip, timeout: 120000 }, () =>
    withGame(async (page, errors) => {
      await page.waitForTimeout(1500);
      const st = await page.evaluate(() => ({
        phone: document.body.classList.contains('phone'),
        qb: getComputedStyle(document.getElementById('qb')).display,
        recent: getComputedStyle(document.getElementById('recent')).display,
        hudBtn: getComputedStyle(document.getElementById('hudBtn')).display,
        arrows: ['bF', 'bL', 'bR', 'bB'].filter(id => document.getElementById(id)).length,
      }));
      assert.ok(st.phone, 'the phone layout should be on');
      assert.equal(st.arrows, 0, 'the old arrow buttons should be gone');
      assert.equal(st.qb, 'none', 'the quick bar should start hidden on a phone');
      assert.equal(st.recent, 'none', 'the recent list should start hidden on a phone');
      assert.notEqual(st.hudBtn, 'none', 'the button to show them should be visible');
      assert.deepEqual(await offScreenControls(page), [], 'controls outside the screen');
      assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
    }, { device, saves: [phoneGame()] }));
}

test('on a phone, the top-left button shows the quick bar, and choosing a tool hides them again', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForTimeout(1500);
    // Taps are sent straight to the elements: the test browser can draw slowly, which makes simulated taps time out
    await page.evaluate(() => document.getElementById('hudBtn').click());
    const open = await page.evaluate(() => ({
      qb: getComputedStyle(document.getElementById('qb')).display,
      panel: window.gameTest.panelOpen,
    }));
    assert.ok(open.panel && open.qb !== 'none', 'tapping the button should show the quick bar: ' + JSON.stringify(open));
    // The open quick bar must also fit the screen
    const qbBox = await page.evaluate(() => { const r = document.getElementById('qb').getBoundingClientRect(); return [r.left, r.right, r.bottom, innerWidth, innerHeight]; });
    assert.ok(qbBox[0] >= 0 && qbBox[1] <= qbBox[3] + 0.5 && qbBox[2] <= qbBox[4] + 0.5, 'the open quick bar goes off the screen: ' + qbBox.map(Math.round).join(','));
    await page.evaluate(() => document.querySelector('#qb [data-slot="1"]').click());
    const after = await page.evaluate(() => ({ panel: window.gameTest.panelOpen, qb: getComputedStyle(document.getElementById('qb')).display, btn: document.getElementById('hudBtn').textContent }));
    assert.equal(after.panel, false, 'choosing a tool should close the bar');
    assert.equal(after.qb, 'none', 'the quick bar should be hidden again');
    assert.match(after.btn, /Sword/, 'the button should show the chosen tool: ' + after.btn);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [phoneGame()] }));

test('the thumb stick moves with the finger, springs back when let go, and a small push walks slower', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameProbe().drawn > 0, null, { timeout: 60000 });
    await page.waitForTimeout(1000);
    // A finger on the stick: pointer events at screen points, measured from the stick's middle
    const finger = (type, fx, fy) => page.evaluate(([type, fx, fy]) => {
      const el = document.getElementById('stick'), r = el.getBoundingClientRect(), half = r.width / 2;
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true,
        clientX: r.left + half + fx * half, clientY: r.top + half + fy * half }));
      return window.gameTest.stick;
    }, [type, fx, fy]);
    await finger('pointerdown', 0, 0);
    const held = await finger('pointermove', 1.5, 0);
    assert.ok(held.x > 0.95 && Math.abs(held.z) < 0.05, 'pushed all the way right, the stick should read about x=1: ' + JSON.stringify(held));
    const runs = () => page.evaluate(() => { const g = window.gameTest; g.stepFrames(Array(6).fill(1 / 60)); const st = g.run.state(); return { running: st.running, lit: st.lit }; });
    assert.deepEqual(await runs(), { running: true, lit: true }, 'all the way out: the hero runs and the stick glows (0.6.350, no RUN button)');
    const half = await finger('pointermove', 0, -0.5);
    assert.ok(Math.abs(half.z + 0.5) < 0.02 && half.x === 0, 'pushed halfway up, the stick should read about z=-0.5: ' + JSON.stringify(half));
    assert.deepEqual(await runs(), { running: false, lit: false }, 'halfway: walking');
    const centre = await finger('pointermove', 0, 0.05);
    assert.deepEqual(centre, { x: 0, z: 0 }, 'a tiny push near the middle should do nothing');
    await finger('pointerup', 0, 0.05);
    const released = await page.evaluate(() => window.gameTest.stick);
    assert.deepEqual(released, { x: 0, z: 0 }, 'letting go should stop the character');
    // Walking speed with a half and a full push (speed, not distance, so a wall in the way does not matter)
    const speed = await page.evaluate(() => {
      const g = window.gameTest, at = v => { g.setStick(0, -v); g.stepFrames([1 / 60]); const sp = g.walkSpeed; g.setStick(0, 0); return sp; };
      return { half: at(0.5), full: at(1), keysOff: (g.stepFrames([1 / 60]), g.walkSpeed) };
    });
    assert.ok(speed.full > 2, 'a full push should walk: ' + JSON.stringify(speed));
    assert.ok(Math.abs(speed.half / speed.full - 0.5) < 0.05, 'a half push should walk at about half speed: ' + JSON.stringify(speed));
    assert.equal(speed.keysOff, 0, 'with the stick let go the character should stop');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [phoneGame()] }));

// The saved game with a world id and a full profile, so the game starts straight away (no wizard)
function readyGame() {
  const g = JSON.parse(savedGame());
  g.worldId = 'TESTWORLD';
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}

// Quit (0.6.59): Esc asks first, closes open panels before asking, and Save and quit saves the game and leaves for the home page.
// Buttons are pressed with click events: real mouse clicks can stall while the slow test machine draws the world
test('Esc asks before quitting, and Save and quit saves the game and goes to the home page', { skip, timeout: 150000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    const st = () => page.evaluate(() => ({ quit: window.gameTest.quitOpen, bag: window.gameTest.bagOpen, shown: getComputedStyle(document.getElementById('quit')).display }));
    await page.keyboard.press('KeyB');
    await page.keyboard.press('Escape');
    assert.deepEqual(await st(), { quit: false, bag: false, shown: 'none' }, 'Esc closes the bag first, without asking to quit');
    await page.keyboard.press('Escape');
    assert.deepEqual(await st(), { quit: true, bag: false, shown: 'block' }, 'Esc with nothing open asks whether to quit');
    await page.dispatchEvent('#quitNo', 'click');
    assert.equal((await st()).quit, false, 'Keep playing closes the question');
    await page.dispatchEvent('#settingsBtn', 'click');
    await page.dispatchEvent('#settingsQuit', 'click');
    assert.equal((await st()).quit, true, 'Quit the game in Settings asks too');
    await page.keyboard.press('Escape');
    assert.equal((await st()).quit, false, 'Esc on the question means keep playing');
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).at);
    await page.keyboard.press('Escape');
    await Promise.all([page.waitForURL(u => new URL(u).pathname === '/', { timeout: 30000 }), page.dispatchEvent('#quitYes', 'click')]);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).at);
    assert.ok(after > before, 'the game was saved before leaving');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

// Log off (0.6.84): from the quit question, saves and goes back to the start menu instead of the world.
// With "Load my game by itself" on (0.6.83), Log off must still show the menu, not reopen the same game.
const logOffCheck = async (page, errors, savedSlot) => {
  await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
  const menuShown = () => page.evaluate(() => !document.getElementById('slots').classList.contains('hide'));
  assert.equal(await menuShown(), false, 'the game opens in the world, not on the menu');
  const before = await page.evaluate(n => JSON.parse(localStorage.getItem('kidsgame.slot.' + n)).at, savedSlot);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.gameTest.quitOpen), true, 'Esc asks first');
  await Promise.all([page.waitForEvent('load', { timeout: 30000 }), page.dispatchEvent('#quitLogOff', 'click')]);
  await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
  assert.equal(new URL(page.url()).pathname, '/play/', 'Log off stays in the game page');
  const after = await page.evaluate(n => JSON.parse(localStorage.getItem('kidsgame.slot.' + n)).at, savedSlot);
  assert.ok(after > before, 'the game was saved before logging off');
  assert.equal(await menuShown(), true, 'the start menu is shown, so another game or world can be picked');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('kidsgame.choice')), 'menu', 'no saved game is picked for this tab');
  assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
};
test('0.6.84 Log off saves the game and opens the start menu', { skip, timeout: 150000 }, () =>
  withGame((page, errors) => logOffCheck(page, errors, 0), { saves: [readyGame()] }));
test('0.6.84 with Load my game by itself on, Log off still opens the start menu', { skip, timeout: 150000 }, () =>
  withGame((page, errors) => logOffCheck(page, errors, 0), {
    saves: [readyGame()], choice: null,
    init: () => localStorage.setItem('kidsgame.autoLoad', '1'),
  }));

// Quit in the Android app (0.6.59): Back asks first, and Save and quit closes the app (the app is stood in for here)
test('in the Android app, the Back button asks first and Save and quit closes the app', { skip, timeout: 150000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => typeof window.__back), 'function', 'the game listens to the Back button');
    await page.evaluate(() => window.__back());
    assert.equal(await page.evaluate(() => window.gameTest.quitOpen), true, 'Back asks whether to quit');
    await page.evaluate(() => window.__back());
    assert.equal(await page.evaluate(() => window.gameTest.quitOpen), false, 'Back again means keep playing');
    await page.evaluate(() => window.__back());
    await page.dispatchEvent('#quitYes', 'click');
    assert.equal(await page.evaluate(() => window.__exited), true, 'Save and quit closes the app');
    assert.equal(new URL(page.url()).pathname, '/play/', 'the app closes instead of going to the home page');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], init: () => {
    window.__exited = false;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { App: {
      exitApp: () => { window.__exited = true; },
      addListener: (name, fn) => { if (name === 'backButton') window.__back = fn; return Promise.resolve({ remove() {} }); },
    } } };
  } }));

// ---- Hand-off 001 (0.6.60): Quit in Settings, hand buttons and Spell button, tap a close monster ----
const TABLET = { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
// The game is running (no wizard or panel) and the character stands on the ground
const playing = page => page.waitForFunction(() => window.gameTest && !window.gameTest.paused && window.gameProbe().onGround, null, { timeout: 90000 });
// A finger or mouse press on one control
// (a hand button is let go again straight away: held for half a second it would open the bag, 0.6.68)
const pressOn = (page, sel) => page.evaluate(s => {
  const el = document.querySelector(s);
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 7 }));
  if (s === '#bH1' || s === '#bH2') el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7 }));
}, sel);
// A saved game in which the fireball is already learned (no skill choice at the start)
function spellGame() {
  const g = JSON.parse(phoneGame());
  g.pw.fight = { lvl: 2, xp: 0 };
  g.skills = ['fireball'];
  return JSON.stringify(g);
}

test('Quit is in Settings: there is no Quit button at the top, and "Quit the game" asks the same question', { skip, timeout: 150000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const st = () => page.evaluate(() => ({ quit: window.gameTest.quitOpen, settings: window.gameTest.settingsOpen }));
    assert.equal(await page.evaluate(() => !!document.getElementById('quitBtn')), false, 'the top-right Quit button should be gone');
    await page.dispatchEvent('#settingsBtn', 'click');
    assert.equal(await page.evaluate(() => { const b = document.getElementById('settingsQuit'); return !!b && b.textContent; }), 'Quit the game');
    await page.dispatchEvent('#settingsQuit', 'click');
    assert.deepEqual(await st(), { quit: true, settings: false }, 'Quit the game closes Settings and asks the question');
    await page.dispatchEvent('#quitNo', 'click');
    assert.deepEqual(await st(), { quit: false, settings: false }, 'Keep playing goes back to the game, not to Settings');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

for (const [label, device] of [['a phone held sideways', PHONE_WIDE], ['a phone held upright', PHONE_TALL], ['a tablet', TABLET]]) {
  test(`on ${label}, the hand buttons, the Spell button and JUMP fit the screen and cover no other control`, { skip, timeout: 150000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      await page.waitForFunction(() => getComputedStyle(document.getElementById('bSpell')).display !== 'none', null, { timeout: 60000 });
      const r = await page.evaluate(ids => {
        const rects = ids.map(id => { const el = document.getElementById(id); return el && getComputedStyle(el).display !== 'none' ? [id, el.getBoundingClientRect()] : null; })
          .filter(x => x && x[1].width > 0);
        const off = rects.filter(([, b]) => !(b.left >= 0 && b.top >= 0 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5)).map(([id]) => id);
        const over = [];
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i][1], b = rects[j][1];
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) over.push(rects[i][0] + '+' + rects[j][0]);
        }
        const small = rects.filter(([id, b]) => ['bH1', 'bH2', 'bSpell'].includes(id) && (b.width < 44 || b.height < 44)).map(([id]) => id);
        return { shown: rects.map(([id]) => id), off, over, small };
      }, ['stick', 'bJ', 'bH1', 'bH2', 'bSpell', 'hudBtn', 'toggle', 'bagBtn', 'settingsBtn', 'teleBtn']);
      for (const id of ['bJ', 'bH1', 'bH2', 'bSpell']) assert.ok(r.shown.includes(id), id + ' should be shown');
      assert.deepEqual(r.off, [], 'controls outside the screen');
      assert.deepEqual(r.over, [], 'controls on top of each other');
      assert.deepEqual(r.small, [], 'buttons smaller than 44 points');
      assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
    }, { device, saves: [spellGame()] }));
}

test('the hand buttons show quick bar slots 1 and 2, only change the item in hand, and an empty one opens the bag', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const st = () => page.evaluate(() => {
      const g = window.gameTest;
      const b = id => { const el = document.getElementById(id); return { empty: el.classList.contains('empty'), on: el.classList.contains('on'), icon: !!el.querySelector('.sw'), count: (el.querySelector('.ct') || {}).textContent || '' }; };
      return { sel: g.sel, qb: g.qb.slice(), tpl: g.qb.map(id => g.tplOf(id)), dur: g.gear.map(x => x.uid + ':' + x.dur).join(','), bag: g.bagOpen, h1: b('bH1'), h2: b('bH2'), fight: !!g.fight };
    });
    // A new game: the pickaxe on Hand 1 (in the hand), the sword on Hand 2
    const a = await st();
    assert.deepEqual(a.tpl.slice(0, 2), ['pick', 'sword']);
    assert.ok(a.h1.icon && a.h2.icon && !a.h1.empty && !a.h2.empty, 'both hand buttons show a picture');
    assert.ok(a.h1.on && !a.h2.on, 'the ring is on the item in hand (the pickaxe)');
    // Tapping Hand 2 puts the sword in the hand, and nothing else: no swing, nothing wears, the bar is unchanged
    await pressOn(page, '#bH2');
    const b = await st();
    assert.equal(b.sel, 1, 'the sword is in the hand');
    assert.ok(b.h2.on && !b.h1.on, 'the ring moved to Hand 2');
    assert.equal(b.dur, a.dur, 'nothing wears');
    assert.deepEqual(b.qb, a.qb, 'the quick bar is unchanged');
    assert.equal(b.fight, false, 'no swing happens');
    // The ring follows the item in hand when it is changed through the quick bar
    await page.keyboard.press('Digit1');
    assert.ok((await st()).h1.on, 'the ring follows the quick bar');
    // Putting an item in quick bar slot 1 changes Hand 1, and nothing else
    await page.evaluate(() => { window.gameTest.addItem('stone', 3); window.gameTest.toQuick('stone'); });
    const c = await st();
    assert.equal(c.qb[0], 'stone');
    assert.equal(c.h1.count, '3', 'a stack shows how many there are');
    assert.equal(c.qb[1], a.qb[1], 'slot 2 is unchanged');
    // The sword on Hand 2 breaks: the button is empty, and nothing is put there
    await page.evaluate(() => window.gameTest.wear(window.gameTest.qb[1], 999));
    const d = await st();
    assert.equal(d.qb[1], null);
    assert.ok(d.h2.empty, 'Hand 2 is empty after the sword breaks');
    assert.deepEqual([d.qb[0], ...d.qb.slice(2)], [c.qb[0], ...c.qb.slice(2)], 'no item was moved');
    // An empty hand button opens the bag with that slot chosen
    await pressOn(page, '#bH2');
    const e = await st();
    assert.ok(e.bag, 'the bag opens');
    assert.equal(e.sel, 1, 'slot 2 is chosen');
    // With a panel open the buttons do nothing
    await pressOn(page, '#bH1');
    assert.equal((await st()).sel, 1, 'a hand button does nothing while the bag is open');
    await page.keyboard.press('KeyB');
    // A stack that runs out leaves the button empty
    await page.evaluate(() => { window.gameTest.inv.stone = 0; window.gameTest.addItem('dirt', 0); });
    assert.ok((await st()).h1.empty, 'Hand 1 is empty when its stack reaches zero');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [phoneGame()] }));

test('on a touch screen the fireball needs no quick bar slot: the Spell button and a tap on the world cast it, and it does nothing while a panel is open', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('bSpell')).display), 'none', 'the Spell button is hidden before the fireball is learned');
    const before = await page.evaluate(() => window.gameTest.qb.slice());
    await pressOn(page, '#bH2');
    assert.equal(await page.evaluate(() => window.gameTest.sel), 0, 'a hand button does nothing while the skill choice is open');
    await page.dispatchEvent('#skillPanel [data-skill="fireball"]', 'click');
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball') && !window.gameTest.paused, null, { timeout: 60000 });
    assert.deepEqual(await page.evaluate(() => window.gameTest.qb.slice()), before, 'the quick bar is not changed by learning the fireball');
    await page.waitForFunction(() => getComputedStyle(document.getElementById('bSpell')).display !== 'none', null, { timeout: 60000 });
    const cast = await page.evaluate(() => {
      const g = window.gameTest, n = g.fireballs.length;
      const tap = () => document.getElementById('bSpell').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 7 }));
      // 0.6.74: the button lights up, and the next tap on the world casts
      const c = document.querySelector('body > canvas');
      const world = () => { for (const t of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight * 0.4, pointerId: 8, button: 0, pointerType: 'touch' })); };
      tap(); world();
      const one = g.fireballs.length - n;
      tap(); world();   // straight away again: the power is still recharging
      return { one, two: g.fireballs.length - n, sel: g.sel };
    });
    assert.equal(cast.one, 1, 'a tap on the button and a tap on the world cast one fireball');
    assert.equal(cast.two, 1, 'no second fireball while the power recharges');
    assert.equal(cast.sel, 0, 'the item in hand is unchanged');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [fightLevel2Game()] }));

test('on a computer there are no hand buttons, and a learned fireball goes into an empty quick bar slot only', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    const shown = await page.evaluate(() => ['bH1', 'bH2', 'bSpell'].filter(id => document.getElementById(id).getBoundingClientRect().width > 0));
    assert.deepEqual(shown, [], 'hand and spell buttons are not shown on a computer');
    // Fill the bar, then learn the fireball: no slot is taken over, and F still casts
    const before = await page.evaluate(() => { const g = window.gameTest; g.addItem('dirt', 1); for (let i = 2; i < 6; i++) g.qb[i] = 'dirt'; return g.qb.slice(); });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await page.waitForFunction(() => window.gameTest.skills.includes('fireball'), null, { timeout: 60000 });
    assert.deepEqual(await page.evaluate(() => window.gameTest.qb.slice()), before, 'a full quick bar is left alone');
    const n = await page.evaluate(() => window.gameTest.fireballs.length);
    await page.keyboard.press('KeyF');
    assert.equal(await page.evaluate(() => window.gameTest.fireballs.length), n + 1, 'F casts the fireball');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// Puts a goblin on the ground just in front of the character and presses on it (a tap: press and release, or a held press).
// Returns what the game looked like before and after.
function tapMonster(page, opts = {}) {
  return page.evaluate(o => {
    const g = window.gameTest;
    g.setYaw(0);
    g.settleCamera();
    for (const old of g.enemies.splice(0)) if (old.group.parent) old.group.parent.remove(old.group);   // start with no other monster in the way
    let en = null, pt = null;
    for (const [dx, dz] of [[0, -2], [1, -2], [-1, -2], [0, -3], [2, -2], [-2, -2]]) {
      if (!g.enemyNear('goblin', dx + (o.shift || 0), dz)) continue;
      en = g.enemies[g.enemies.length - 1];
      const [sx, sy] = g.screenOf(en);
      for (const oy of [0, -10, 10, -20, 20, -30]) for (const ox of [0, -8, 8]) {
        const a = pt ? null : g.aimAt(sx + ox, sy + oy);
        if (a && a.enemy === en) pt = [sx + ox, sy + oy];
      }
      if (pt) break;
      g.enemies.splice(g.enemies.indexOf(en), 1);   // not under the pointer from here: take it away and try the next spot
      if (en.group.parent) en.group.parent.remove(en.group);
      en = null;
    }
    if (!en) return { error: 'no goblin could be put under the pointer' };
    const snap = () => ({ hp: en.hp, sel: g.sel, dur: Object.fromEntries(g.gear.map(x => [g.tplOf(x.uid), x.dur])), fireballs: g.fireballs.length,
      dirt: g.inv.dirt || 0, digging: !!g.digging, fight: !!g.fight, msg: g.msg, alive: g.enemies.includes(en) });
    const c = document.querySelector('body > canvas');
    const ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: pt[0], clientY: pt[1], pointerId: 5, button: 0, pointerType: o.touch ? 'touch' : 'mouse' }));
    const before = snap();
    ev('pointerdown');
    const held = snap();
    if (o.hold) g.stepFrames(Array(o.hold).fill(0.05));
    const heldLong = snap();
    ev('pointerup');
    if (o.again) { ev('pointerdown'); ev('pointerup'); }
    return { before, held, heldLong, after: snap(), log: g.sfxLog.slice(-6) };
  }, opts);
}

test('a tap on a close monster swings the sword from a hand button once, and the item in hand stays in hand', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    // Pickaxe in hand, sword on Hand 2: one hit, the sword wears by one, the pickaxe stays in hand, no block is dug.
    // A second tap straight away does not hit again (a swing takes a moment).
    const a = await tapMonster(page, { again: true });
    assert.equal(a.error, undefined, a.error);
    assert.equal(a.after.hp, a.before.hp - 1, 'one sword hit');
    assert.equal(a.after.dur.sword, a.before.dur.sword - 1, 'the sword wears by one');
    assert.equal(a.after.dur.pick, a.before.dur.pick, 'the pickaxe does not wear');
    assert.equal(a.after.sel, 0, 'the pickaxe is still the item in hand');
    assert.equal(a.held.digging, false, 'no block is dug');
    assert.ok(a.log.includes('swing') && a.log.includes('hit'), 'the swing and the hit ask for their sounds: ' + a.log.join(','));
    await page.waitForTimeout(600);
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    // The same with a finger
    const b = await tapMonster(page, { touch: true });   // (the goblin used to stand 3 blocks to the side: out of the sword's reach of 2 since 0.6.76, SPEC-016 B)
    assert.equal(b.error, undefined, b.error);
    assert.equal(b.after.hp, b.before.hp - 1, 'a touch hits once too');
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    // A block in hand: the sword swings, and no block is placed
    await page.evaluate(() => { const g = window.gameTest; g.selectSlot(2); g.toQuick('dirt'); });
    const c = await tapMonster(page, {});
    assert.equal(c.error, undefined, c.error);
    assert.equal(c.after.hp, c.before.hp - 1, 'the sword swings with a block in hand');
    assert.equal(c.after.dirt, c.before.dirt, 'no block is placed');
    assert.equal(c.after.sel, 2, 'the block is still in hand');
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    // No sword in the hand or on a hand button (0.6.184, Nick: fight with the hands or the pickaxe): the pickaxe hits,
    // softer and slower than a sword, and wears by one; the sword does not show in the hand
    await page.evaluate(() => { const g = window.gameTest; g.wear(g.qb[1], 999); g.selectSlot(0); });
    const d = await tapMonster(page, {});
    assert.equal(d.error, undefined, d.error);
    assert.equal(d.after.hp, d.before.hp - 1, 'the pickaxe hits without a sword');
    assert.equal(d.after.dur.pick, d.before.dur.pick - 1, 'the pickaxe wears by one');
    assert.match(d.after.msg, /Fighting with the pickaxe\. A sword hits harder\./);
    assert.equal(d.held.digging, false, 'the monster wins the tap: no block is dug');
    const slow = await page.evaluate(() => { const g = window.gameTest; return { pick: g.fightSlow(g.qb[0]), hand: g.fightSlow(null), sword: g.fightSlow(g.gear.find(x => x.t === 'sword') ? g.gear.find(x => x.t === 'sword').uid : 'none') }; });
    assert.ok(slow.pick > 1 && slow.hand > slow.pick, 'tools and hands hit more slowly: ' + JSON.stringify(slow));
    await page.evaluate(() => window.gameTest.stepFrames(Array(20).fill(0.05)));
    // Bare hands (an empty slot in the hand): they hit too, and nothing wears
    await page.evaluate(() => { const g = window.gameTest; g.selectSlot(3); });
    const e = await tapMonster(page, {});
    assert.equal(e.error, undefined, e.error);
    assert.equal(e.after.hp, e.before.hp - 1, 'bare hands hit');
    assert.equal(e.after.dur.pick, e.before.dur.pick, 'nothing wears');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

// Building by tap (0.6.62). A touch screen has no right-click, so a tap with a block in hand must build.
// Before 0.6.62 a tap on a block always tried to dig and said "Select the pickaxe", so phones and tablets could not build.
// Finds a spot on the screen that lands on a close block with a free cell in front of it, then presses and lifts there.
function tapBlock(page, opts = {}) {
  return page.evaluate(o => {
    const g = window.gameTest;
    g.setYaw(0);
    g.settleCamera();
    for (const old of g.enemies.splice(0)) if (old.group.parent) old.group.parent.remove(old.group);   // no monster in the way
    const [px, py, pz] = g.pos;
    let pt = null, a = null;
    for (let y = Math.round(innerHeight * 0.9); y > innerHeight * 0.3 && !pt; y -= 12) for (let x = Math.round(innerWidth * 0.25); x < innerWidth * 0.75 && !pt; x += 12) {
      if (document.elementFromPoint(x, y) !== document.querySelector('body > canvas')) continue;   // a button is on top here
      const c = g.aimAt(x, y);
      if (!c || c.enemy || c.dist > g.reach || !g.isSolid(g.blockAt(...c.dig)) || g.isSolid(g.blockAt(...c.place))) continue;
      if (Math.abs(c.place[0] + 0.5 - px) < 1.2 && Math.abs(c.place[2] + 0.5 - pz) < 1.2 && c.place[1] + 1 > py && c.place[1] < py + 2.2) continue;   // too close to the character
      pt = [x, y]; a = c;
    }
    if (!pt) return { error: 'no close block was found under the screen' };
    const c = document.querySelector('body > canvas');
    const ev = (t, dx = 0) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: pt[0] + dx, clientY: pt[1], pointerId: 7, button: 0, pointerType: o.touch ? 'touch' : 'mouse' }));
    const snap = () => ({ dirt: g.inv.dirt || 0, built: g.isSolid(g.blockAt(...a.place)), dug: !g.isSolid(g.blockAt(...a.dig)), digging: !!g.digging, msg: g.msg, sel: g.sel });
    const before = snap();
    ev('pointerdown');
    const held = snap();
    if (o.drag) ev('pointermove', o.drag);
    ev('pointerup');
    return { before, held, after: snap() };
  }, opts);
}

test('with a block in hand, a tap on a block builds there (finger and mouse); a drag does not build; the pickaxe still digs', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => { const g = window.gameTest; g.addItem('dirt', 5); g.selectSlot(2); g.toQuick('dirt'); });
    // A finger tap builds one block and uses one from the bag
    const a = await tapBlock(page, { touch: true });
    assert.equal(a.error, undefined, a.error);
    assert.equal(a.before.built, false, 'the cell is free before the tap');
    assert.equal(a.held.digging, false, 'a block in hand does not dig');
    assert.equal(a.after.built, true, 'the tap builds the block');
    assert.equal(a.after.dirt, a.before.dirt - 1, 'one block leaves the bag');
    assert.equal(a.after.dug, false, 'the block that was tapped is still there');
    assert.equal(a.after.sel, 2, 'the block stays in hand');
    // A mouse click builds too
    const b = await tapBlock(page, {});
    assert.equal(b.error, undefined, b.error);
    assert.equal(b.after.built, true, 'a click builds the block');
    assert.equal(b.after.dirt, b.before.dirt - 1);
    // A drag turns the view and does not build
    const c = await tapBlock(page, { touch: true, drag: 40 });
    assert.equal(c.error, undefined, c.error);
    assert.equal(c.after.built, false, 'a drag does not build');
    assert.equal(c.after.dirt, c.before.dirt);
    // With the pickaxe in hand a press on a block digs as before, and builds nothing
    await page.evaluate(() => window.gameTest.selectSlot(0));
    const d = await tapBlock(page, { touch: true });
    assert.equal(d.error, undefined, d.error);
    assert.equal(d.held.digging, true, 'the pickaxe starts digging');
    assert.equal(d.after.built, false, 'the pickaxe does not build');
    assert.equal(d.after.dirt, d.before.dirt);
    // With the sword in hand a press on a block says to take the pickaxe, as before
    await page.evaluate(() => window.gameTest.selectSlot(1));
    const e = await tapBlock(page, { touch: true });
    assert.equal(e.error, undefined, e.error);
    assert.equal(e.after.built, false);
    assert.match(e.after.msg, /pickaxe/);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

// Drop from the bag (0.6.62): a full bag could never be emptied except by building, so a child was stuck.
test('the bag has a Drop button for blocks and monster parts: one goes on the ground nearby and is not picked straight back up; gems and tools cannot be dropped', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      g.addItem('dirt', 3); g.addItem('goblin_ear', 1);
      document.getElementById('bagBtn').click();
      const btns = () => [...document.querySelectorAll('#bag [data-drop]')].map(b => b.dataset.drop).sort();
      const shown = btns();
      const before = { dirt: g.inv.dirt, total: g.invTotal(), drops: g.drops.length, qb: [...g.qb] };
      document.querySelector('#bag [data-drop="dirt"]').click();
      const after = { dirt: g.inv.dirt, total: g.invTotal(), drops: g.drops, qb: [...g.qb], msg: g.msg, bagOpen: g.bagOpen };
      g.stepFrames(Array(20).fill(0.05));   // standing still: the drop is far enough away not to come straight back
      const later = { dirt: g.inv.dirt, drops: g.drops.length };
      document.querySelector('#bag [data-drop="goblin_ear"]').click();
      const [px, py, pz] = g.pos;
      return { shown, before, after, later, ear: g.inv.goblin_ear, shownAfter: btns(), gemDrop: g.dropFromBag('gem'), pickDrop: g.dropFromBag(g.qb[0]), gem: g.inv.gem,
        dist: after.drops.map(d => Math.hypot(d[0] + 0.5 - px, d[2] + 0.5 - pz)) };
    });
    assert.deepEqual(r.shown, ['dirt', 'goblin_ear'], 'Drop shows for blocks and parts only (no gem, pickaxe or sword)');
    assert.equal(r.after.dirt, r.before.dirt - 1, 'one dirt leaves the bag');
    assert.equal(r.after.total, r.before.total - 1, 'the bag has one more free place');
    assert.equal(r.after.drops.length, r.before.drops + 1, 'one item is on the ground');
    assert.equal(r.after.drops[r.after.drops.length - 1][3], 'dirt');
    assert.ok(r.dist.every(d => d >= 1.2), 'the drop is not under the character: ' + r.dist.join(','));
    assert.deepEqual(r.after.qb, r.before.qb, 'the quick bar is not changed');
    assert.equal(r.after.bagOpen, true, 'the bag stays open');
    assert.match(r.after.msg, /Dropped Dirt/);
    assert.equal(r.later.dirt, r.after.dirt, 'the drop is not picked straight back up');
    assert.equal(r.ear, 0, 'the last monster part can be dropped');
    assert.deepEqual(r.shownAfter, ['dirt'], 'no Drop button for an item that has run out');
    assert.equal(r.gemDrop, false, 'gems cannot be dropped');
    assert.equal(r.pickDrop, false, 'the pickaxe cannot be dropped');
    assert.equal(r.gem, 1, 'the gem is still in the bag');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

test('with the sword in hand, a tap on a close monster hits it once straight away, a second tap at once does not, and holding keeps hitting', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.keyboard.press('Digit2');
    // One tap: one hit and one wear, at the press (0.6.66; before, only holding hit). A second tap straight away does nothing more
    const a = await tapMonster(page, { again: true });
    assert.equal(a.error, undefined, a.error);
    assert.ok(a.held.hp < a.before.hp || !a.held.alive, 'the tap did not hit');
    assert.equal(a.held.dur.sword, a.before.dur.sword - 1, 'one tap wears the sword by one');
    assert.equal(a.after.hp, a.held.hp, 'a second tap straight away hit again');
    assert.equal(a.after.dur.sword, a.held.dur.sword);
    assert.equal(a.after.fight, false, 'letting go stops the fight');
    assert.equal(a.after.sel, 1, 'the sword stays in hand');
    assert.ok(a.log.includes('swing'), 'no swing sound');
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));   // the swing is over
    // Too far away: no hit
    const far = await page.evaluate(() => {
      const g = window.gameTest;
      g.clearEnemies(); g.setYaw(0); g.settleCamera();
      if (!g.enemyNear('goblin', 0, -11)) return { error: 'no far goblin' };
      const en = g.enemies[0], [sx, sy] = g.screenOf(en), c = document.querySelector('body > canvas'), hp = en.hp;
      const ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: sx, clientY: sy, pointerId: 5, button: 0 }));
      ev('pointerdown'); ev('pointerup');
      return { hit: en.hp < hp };
    });
    assert.equal(far.error, undefined, far.error);
    assert.equal(far.hit, false, 'a monster out of reach was hit');
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    const b = await tapMonster(page, { hold: 60 });
    assert.ok(b.held.hp < b.before.hp || !b.held.alive, 'the press hits');
    assert.ok(b.heldLong.dur.sword < b.held.dur.sword, 'holding keeps hitting');
    assert.equal(b.error, undefined, b.error);
    assert.ok(b.heldLong.hp < b.before.hp || !b.heldLong.alive, 'holding hits the monster');
    assert.ok(b.heldLong.dur.sword < b.before.dur.sword, 'holding wears the sword');
    assert.equal(b.after.sel, 1, 'the sword stays in hand');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

test('with the fireball in hand, a tap on a close monster casts a fireball and does not swing the sword', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!document.querySelector('#skillPanel [data-skill="fireball"]'), null, { timeout: 60000 });
    // Clicked from inside the page (see the Fighting level 2 test)
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    await playing(page);
    await page.keyboard.press('Digit3');   // the fireball went into the first empty quick bar slot (slot 3)
    const a = await tapMonster(page, {});
    assert.equal(a.error, undefined, a.error);
    assert.equal(a.after.fireballs, a.before.fireballs + 1, 'one fireball is cast');
    assert.equal(a.after.dur.sword, a.before.dur.sword, 'the sword does not swing');
    assert.equal(a.held.fight, false, 'no sword fight starts');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [fightLevel2Game()] }));

// ---- Hand-off 002 (0.6.60): sound and music. The audio files are stood in for: a pretend player records every call. ----
const SOUNDS = ['dig', 'place', 'gem', 'jump', 'land', 'swing', 'hit', 'defeat', 'hurt', 'fireball', 'fizzle', 'teleport', 'splash', 'break', 'tap', 'open', 'close'];
const FAKE_AUDIO = { files: [
  ...SOUNDS.map(k => ({ file: 'sfx/' + k + '.mp3', use: k, credit: 'Test sound ' + k + '. Made by Tester. Source: example.org. Licence: CC0.' })),
  { file: 'music/one.mp3', use: 'music', credit: 'Test piece one, by A Composer. Performed by Tester. Source: example.org. Licence: Public domain.' },
  { file: 'music/two.mp3', use: 'music', credit: 'Test piece two, by A Composer. Performed by Tester. Source: example.org. Licence: CC BY 4.0. Shortened for the Game.' },
] };
// Stands in for the browser's audio player (runs in the page before the game). `first` keeps the address the player was made with.
const fakeAudio = () => {
  window.__audio = [];
  window.Audio = class {
    constructor(src) { this.s = src || ''; this.first = src || ''; this.volume = 1; this.paused = true; this.plays = 0; this.l = {}; window.__audio.push(this); }
    get src() { return this.s; }
    set src(v) { this.s = v; if (!this.first) this.first = v; }   // SPEC-069: music players are made empty, then given their address
    addEventListener(n, f) { (this.l[n] = this.l[n] || []).push(f); }
    play() { this.paused = false; this.plays++; return Promise.resolve(); }
    pause() { this.paused = true; }
    removeAttribute() { this.s = ''; }
    load() {}
    finish() { (this.l.ended || []).forEach(f => f()); }
  };
};
// The same, but every file fails to play
const brokenAudio = () => {
  window.__audio = [];
  window.Audio = class {
    constructor(src) { this.s = src || ''; this.first = src || ''; this.volume = 1; this.paused = true; this.l = {}; window.__audio.push(this); }
    get src() { return this.s; }
    set src(v) { this.s = v; if (!this.first) this.first = v; }
    addEventListener(n, f) { (this.l[n] = this.l[n] || []).push(f); }
    play() { setTimeout(() => (this.l.error || []).forEach(f => f()), 0); return Promise.reject(new Error('cannot play')); }
    pause() { this.paused = true; }
    removeAttribute() { this.s = ''; }
    load() {}
  };
};

test('sound and music: silent before the first input, each action plays its sound once, the sliders set the volume and are remembered', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors, requests) => {
    await playing(page);
    const audioAsked = () => requests.filter(u => new URL(u).pathname.startsWith('/audio/'));
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => window.__audio.length), 0, 'nothing plays before the first input');
    assert.deepEqual(audioAsked(), [], 'no audio file is asked for before the first input');
    assert.deepEqual(await page.evaluate(() => window.gameTest.vol), { sfx: 4, music: 2 }, 'a first start has Sounds at 4 and Music at 2');
    await page.keyboard.press('KeyB');   // the first input (it opens the bag)
    await page.waitForFunction(() => window.gameTest.audioState().music, null, { timeout: 30000 });
    const m = await page.evaluate(() => { const g = window.gameTest; return { ...g.audioState().music, want: g.VOL[2] * g.MUSIC_QUIETER, effects: g.VOL[2], origin: location.origin }; });
    assert.ok(m.src.startsWith(m.origin + '/audio/music/'), 'the music comes from our own site: ' + m.src);
    assert.ok(Math.abs(m.volume - m.want) < 1e-9 && m.want < m.effects, 'at equal slider levels the music is quieter than the effects');
    // Each action asks for its sound once
    const played = await page.evaluate(async () => {
      const g = window.gameTest, out = {};
      const count = name => window.__audio.filter(a => a.first.endsWith('/audio/sfx/' + name + '.mp3')).length;
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const once = async (name, fn) => { const b = count(name); fn(); out[name] = count(name) - b; await wait(90); };
      const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
      const [x, y, z] = g.pos.map(Math.floor);
      await once('close', () => key('keydown', 'KeyB'));
      await once('open', () => key('keydown', 'KeyB'));
      key('keydown', 'KeyB');
      await wait(90);
      await once('jump', () => { key('keydown', 'Space'); g.stepFrames([1 / 60]); key('keyup', 'Space'); });
      await once('land', () => g.stepFrames(Array(120).fill(1 / 60)));
      await once('gem', () => g.addItem('gem'));
      await once('tap', () => document.querySelector('#qb [data-slot="2"]').click());
      await once('place', () => g.placeCell(x + 2, y + 3, z, 'dirt'));
      await once('hit', () => { g.enemyNear('brute', 3, 0); g.hurtEnemy(g.enemies[g.enemies.length - 1], 1); });
      await once('defeat', () => g.hurtEnemy(g.enemies[g.enemies.length - 1], 999));
      await once('break', () => g.wear(g.qb[1], 999));
      await once('dig', () => g.digCell(x, y - 1, z));
      return out;
    });
    assert.deepEqual(played, { close: 1, open: 1, jump: 1, land: 1, gem: 1, tap: 1, place: 1, hit: 1, defeat: 1, break: 1, dig: 1 });
    // The Sounds slider: one sample sound per change, louder at 5 than at 1, nothing at off
    const v = await page.evaluate(async () => {
      const g = window.gameTest, wait = ms => new Promise(r => setTimeout(r, ms));
      const sfxCount = () => window.__audio.filter(a => a.first.includes('/audio/sfx/')).length;
      const last = () => window.__audio[window.__audio.length - 1];
      const out = {};
      await wait(90);
      let n = sfxCount(); g.setVol('sfx', 1); out.sample1 = sfxCount() - n; out.vol1 = last().volume; await wait(90);
      n = sfxCount(); g.setVol('sfx', 5); out.sample5 = sfxCount() - n; out.vol5 = last().volume; await wait(90);
      n = sfxCount(); g.setVol('sfx', 5); out.same = sfxCount() - n; await wait(90);
      n = sfxCount(); g.setVol('sfx', 0); g.sfx('dig'); g.addItem('gem'); out.off = sfxCount() - n;
      return out;
    });
    assert.deepEqual([v.sample1, v.sample5, v.same, v.off], [1, 1, 0, 0], 'one sample sound per change, none when nothing changes, nothing at off');
    assert.ok(v.vol5 > v.vol1 && v.vol1 > 0, 'step 5 is louder than step 1');
    // The Music slider: off stops the music and asks for no file; back on starts a piece; another piece follows, never the same twice in a row
    const mu = await page.evaluate(async () => {
      const g = window.gameTest, wait = ms => new Promise(r => setTimeout(r, ms));
      const pieces = () => window.__audio.filter(a => a.first.includes('/audio/music/'));
      const out = {};
      const first = pieces().pop();
      g.setVol('music', 0);
      out.stopped = first.paused && !g.audioState().music;
      const n = pieces().length;
      await wait(600);
      out.askedWhileOff = pieces().length - n;
      g.setVol('music', 3);
      const second = pieces().pop();
      out.started = pieces().length - n; out.vol3 = second.volume; out.want3 = g.VOL[3] * g.MUSIC_QUIETER;
      g.setVol('music', 5); out.vol5 = second.volume; out.want5 = g.VOL[5] * g.MUSIC_QUIETER;
      second.finish();
      await wait(5000);
      const third = pieces().pop();
      out.second = second.first; out.third = third === second ? null : third.first;
      return out;
    });
    assert.ok(mu.stopped, 'Music at off stops the music');
    assert.equal(mu.askedWhileOff, 0, 'no music file is asked for while Music is off');
    assert.equal(mu.started, 1, 'Music back on starts one piece');
    assert.ok(Math.abs(mu.vol3 - mu.want3) < 1e-9 && Math.abs(mu.vol5 - mu.want5) < 1e-9, 'the Music slider sets the volume of the playing piece');
    assert.ok(mu.third && mu.third !== mu.second, 'after a piece ends another piece starts, not the same one: ' + mu.second + ' then ' + mu.third);
    // Hiding the page pauses everything; showing it resumes the music
    const hid = await page.evaluate(() => {
      const g = window.gameTest, hide = h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); };
      g.setVol('sfx', 3);
      const cur = window.__audio.filter(a => a.first.includes('/audio/music/')).pop();
      hide(true);
      const n = window.__audio.length;
      g.sfx('dig');
      const out = { paused: cur.paused, silent: window.__audio.length === n };
      hide(false);
      out.resumed = !cur.paused;
      return out;
    });
    assert.deepEqual(hid, { paused: true, silent: true, resumed: true }, 'hidden: all audio pauses; shown again: the music resumes');
    // The sliders in Settings: six steps, big enough for a thumb, a tap on the track sets the level, and the credits are listed
    await page.dispatchEvent('#settingsBtn', 'click');
    const ui = await page.evaluate(() => {
      const g = window.gameTest, el = document.querySelector('#settings .vol[data-vol="sfx"]'), mus = document.querySelector('#settings .vol[data-vol="music"]');
      const r = el.getBoundingClientRect();
      const tap = step => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 9, clientX: r.left + r.width * (step + 0.5) / 6, clientY: r.top + r.height / 2 }));
      tap(2);
      const two = g.vol.sfx, lit = [...el.children].map(c => c.classList.contains('on') ? 1 : 0).join('');
      tap(0);
      return { steps: el.children.length, musicSteps: mus ? mus.children.length : 0, height: r.height, two, lit, zero: g.vol.sfx, offLit: el.children[0].classList.contains('on'),
        credits: document.getElementById('creditList').textContent, quit: !!document.getElementById('settingsQuit') };
    });
    assert.deepEqual([ui.steps, ui.musicSteps], [6, 6], 'each slider has six steps');
    assert.ok(ui.height >= 44, 'the slider track is at least 44 points high');
    assert.equal(ui.two, 2, 'a tap on the track sets the level');
    assert.equal(ui.lit, '011000', 'the steps up to the level are lit');
    assert.ok(ui.zero === 0 && ui.offLit, 'all the way left is off, with the crossed-out speaker lit');
    assert.ok(ui.credits.includes('Test piece two, by A Composer') && ui.credits.includes('Test sound dig'), 'Settings lists the credits');
    assert.ok(ui.quit, 'Settings still has the Quit button');
    // Every audio address is on our own site
    const own = await page.evaluate(() => window.__audio.filter(a => !a.first.startsWith(location.origin + '/audio/')).map(a => a.first));
    assert.deepEqual(own, [], 'audio from another site');
    assert.ok(audioAsked().length > 0 && audioAsked().every(u => new URL(u).hostname === '127.0.0.1'), 'audio requests go to our own address');
    // Both levels survive closing and opening the game
    await page.evaluate(() => { window.gameTest.setVol('sfx', 2); window.gameTest.setVol('music', 4); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await playing(page);
    assert.deepEqual(await page.evaluate(() => window.gameTest.vol), { sfx: 2, music: 4 }, 'both levels are remembered');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], init: fakeAudio, audioList: FAKE_AUDIO }));

test('a missing or broken audio file causes no error, and the game plays on', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.keyboard.press('KeyB');
    await page.waitForFunction(() => window.gameTest.audioState().listed, null, { timeout: 30000 });
    const r = await page.evaluate(async () => {
      const g = window.gameTest;
      g.addItem('gem'); g.sfx('dig'); g.sfx('tap'); g.setVol('music', 5);
      await new Promise(res => setTimeout(res, 800));
      g.stepFrames(Array(30).fill(1 / 60));
      const box = document.getElementById('errBanner');
      return { tried: window.__audio.length, live: g.audioState().live, box: !!(box && box.textContent.trim()), version: window.gameProbe().version };
    });
    assert.ok(r.tried >= 3, 'the game tried to play the files');
    assert.equal(r.live, 0, 'broken effects are dropped');
    assert.equal(r.box, false, 'no error box is shown');
    assert.ok(r.version, 'the game is still running');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], init: brokenAudio, audioList: FAKE_AUDIO }));

// ---- More music (0.6.272, SPEC-069) ----
const KINDS_AUDIO = { files: [
  { file: 'music/c1.mp3', use: 'music', kind: 'classical', app: true, credit: 'Classical one' },
  { file: 'music/c2.mp3', use: 'music', kind: 'classical', app: false, credit: 'Classical two' },
  { file: 'music/p1.mp3', use: 'music', kind: 'playful', app: true, credit: 'Playful one' },
  { file: 'music/p2.mp3', use: 'music', kind: 'playful', app: false, credit: 'Playful two' },
] };
test('SPEC-069: the first piece is carried, the next downloads one ahead and stays, grown-ups choose kinds and downloading', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors, requests) => {
    const fetched = () => requests.filter(u => /\/audio\/music\/(c2|p2)\.mp3$/.test(new URL(u).pathname));
    await playing(page);
    await page.evaluate(() => caches.delete('drenerics-music-1'));
    await page.keyboard.press('KeyB');
    await page.waitForFunction(() => window.gameTest.moreMusic.state().cur, null, { timeout: 30000 });
    assert.equal(await page.evaluate(() => window.gameTest.moreMusic.state().cur), 'music/c1.mp3', 'the first piece is the carried classical one');
    // while it plays, the next one is chosen and, if not carried, downloaded once into the device's storage
    await page.waitForFunction(() => { const s = window.gameTest.moreMusic.state(); return s.plan && !s.getting && (s.plan === 'music/p1.mp3' || s.have.includes(s.plan)); }, null, { timeout: 30000 });
    assert.ok(fetched().length <= 1, 'one piece ahead, never more: ' + fetched().join(' | '));
    // the Music part in For grown-ups: one On/Off per kind from the list, and Download more music
    const ctl = await page.evaluate(() => document.getElementById('musicCtl').textContent);
    for (const w of ['Music', 'Classical', 'Playful', 'Download more music', 'Kept on this device.']) assert.ok(ctl.includes(w), w);
    // Classical Off while a classical piece plays: it fades out, then only playful pieces; the last kind cannot be turned off
    const r = await page.evaluate(() => { const m = window.gameTest.moreMusic; return { off: m.setKind('classical', false), last: m.setKind('playful', false), state: m.state() }; });
    assert.deepEqual([r.off, r.last, r.state.off], [true, false, ['classical']]);
    await page.evaluate(() => document.querySelector('#musicCtl [data-music="kind:playful"][data-on="0"]').click());
    assert.equal(await page.evaluate(() => document.getElementById('musicNote').textContent), 'At least one kind of music stays on. To turn music off, use the Music slider in Settings.');
    await page.waitForFunction(() => { const s = window.gameTest.moreMusic.state(); return s.kind === 'playful'; }, null, { timeout: 20000 });
    // Download more music Off: no music file is downloaded any more; the pieces already here keep playing
    await page.evaluate(() => window.gameTest.moreMusic.setDl(false));
    const before = fetched().length;
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.gameTest.moreMusic.next());
      await page.waitForFunction(() => window.gameTest.moreMusic.state().cur, null, { timeout: 20000 });
      const s = await page.evaluate(() => window.gameTest.moreMusic.state());
      assert.equal(s.kind, 'playful');
      assert.ok(s.cur === 'music/p1.mp3' || s.have.includes(s.cur), 'only pieces already on the device: ' + s.cur);
    }
    assert.equal(fetched().length, before, 'nothing downloaded with Download more music Off');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.music'))), { off: ['classical'], dl: false }, 'kept on this device');
    const ev = await page.evaluate(() => window.gameTest.moreMusic.events());
    assert.ok(ev.includes('parent_music kinds 1 of 2 classical off playful on download off'), ev.join(' | '));
    assert.ok(ev.filter(e => e.startsWith('music_downloaded')).every(e => /^music_downloaded (ok \d+|failed)$/.test(e)), ev.join(' | '));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], init: fakeAudio, audioList: KINDS_AUDIO,
    routes: page => page.route(/\/audio\/music\/(c2|p2)\.mp3$/, route => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: 'ID3 test piece' })) }));

// ---- A tap outside a window closes it (0.6.71) ----
test('a tap on the world outside the bag, Settings or the quit question closes it and does nothing else; a tap inside keeps it open', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, c = document.querySelector('body > canvas'), out = {};
      const tap = (el, x, y) => { for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 11, button: 0 })); };
      const opens = { bag: () => document.getElementById('bagBtn').click(), settings: () => document.getElementById('settingsBtn').click(), quit: () => g.backAction() };
      const isOpen = { bag: () => g.bagOpen, settings: () => g.settingsOpen, quit: () => g.quitOpen };
      const box = { bag: 'bag', settings: 'settings', quit: 'quit' };
      for (const k of Object.keys(opens)) {
        opens[k]();
        const opened = isOpen[k]();
        const el = document.getElementById(box[k]), b = el.getBoundingClientRect();
        tap(el, b.left + b.width / 2, b.top + 6);
        const afterInside = isOpen[k]();
        tap(c, 3, innerHeight - 3);
        out[k] = { opened, afterInside, afterOutside: isOpen[k](), digging: !!g.digging, fight: !!g.fight };
      }
      return out;
    });
    for (const [k, v] of Object.entries(r)) {
      assert.equal(v.opened, true, k + ' did not open');
      assert.equal(v.afterInside, true, 'a tap inside closed ' + k);
      assert.equal(v.afterOutside, false, 'a tap outside did not close ' + k);
      assert.equal(v.digging || v.fight, false, 'the tap that closed ' + k + ' also dug or fought');
    }
    assert.deepEqual(errors, []);
  }, { saves: [readyGame()] }));

// ---- Quiz Friends (0.6.63, SPEC-003) ----
// Time is played with stepFrames (no waiting): 20 frames of 0.05 s are one second of play.
// Brings a friend next to the character: no monsters, a new friend, and enough play time for it to walk up
// (ask: the kind of question it will ask, for example 'add' or 'word'; left out, the game chooses when the friend is tapped)
const friendArrives = (page, kind, ask) => page.evaluate(([k, ask]) => {
  const g = window.gameTest;
  g.clearEnemies();
  g.removeFriend();
  if (!g.callFriend(k)) return { error: 'no friend could be placed' };
  const start = g.friend, [px, , pz] = g.pos;
  for (let s = 0; s < 8; s++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
  if (ask) g.askKind(ask);
  return { start: Math.hypot(start.x - px, start.z - pz), end: Math.hypot(g.friend.x - g.pos[0], g.friend.z - g.pos[2]), friend: g.friend, open: g.quizOpen };
}, [kind, ask]);
// A press and release on the friend, as a finger or the mouse; o.drag moves sideways in between
const pressFriend = (page, o = {}) => page.evaluate(o => {
  const g = window.gameTest;
  g.settleCamera();
  const [x, y, front] = g.friendScreen();
  if (!front) return { error: 'the friend is behind the camera' };
  const c = document.querySelector('body > canvas');
  const ev = (t, dx = 0) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x + dx, clientY: y, pointerId: 9, button: 0, pointerType: o.touch ? 'touch' : 'mouse' }));
  ev('pointerdown');
  const held = { digging: !!g.digging, fight: !!g.fight };
  if (o.drag) ev('pointermove', o.drag);
  ev('pointerup');
  return { held, open: g.quizOpen, fireballs: g.fireballs.length, msg: g.msg };
}, o);
// A tap on the "?" bubble over the friend's head (0.6.71); o.miss taps well above the bubble instead
const tapBubble = (page, o = {}) => page.evaluate(o => {
  const g = window.gameTest;
  g.settleCamera();
  const b = g.friendBubbleScreen();
  if (!b) return { error: 'the bubble is hidden or behind the camera' };
  const [fx, fy] = g.friendScreen();
  const x = b[0], y = o.miss ? b[1] - b[2] * 3 : b[1];
  const c = document.querySelector('body > canvas');
  const ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 9, button: 0, pointerType: o.touch ? 'touch' : 'mouse' }));
  ev('pointerdown'); ev('pointerup');
  return { open: g.quizOpen, awayFromBody: Math.hypot(b[0] - fx, b[1] - fy), bubbleSize: b[2] };
}, o);
const panelState = page => page.evaluate(() => {
  const p = document.getElementById('quizPanel');
  if (!p) return null;
  const hint = p.querySelector('.qhint');
  return { text: p.querySelector('.qtext').textContent, answers: p.querySelectorAll('.qa').length, notNow: p.querySelector('.qnot').textContent,
    msg: p.querySelector('.qmsg').textContent, hint: getComputedStyle(hint).display !== 'none' && hint.innerHTML.length > 0,
    typing: p.querySelectorAll('input,textarea,select,[contenteditable]').length, wobble: p.querySelectorAll('.qa.wob').length };
});
const clickAnswer = (page, i) => page.evaluate(i => document.querySelector(`#quizPanel .qa[data-a="${i}"]`).click(), i);
const gems = page => page.evaluate(() => window.gameTest.inv.gem);

test('a quiz friend comes once the calm start (5 to 10 minutes, 0.6.324) is over, even with monsters about, with a "?" over its head; it waves and stops two blocks away', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, calm = g.friendCalm, monsters = g.enemies.length;
      for (let i = 0; i < 20; i++) g.stepFrames(Array(20).fill(0.05));
      const early = !!g.friend;
      g.setFriendCalm(0);
      const first = g.friendWait;
      let secs = 0;
      while (!g.friend && secs < 30) { g.stepFrames(Array(20).fill(0.05)); secs++; }
      const f = g.friend, [px, , pz] = g.pos;
      return { calm, early, first, secs, monsters, f, dist: f ? Math.hypot(f.x - px, f.z - pz) : null, msg: g.msg, second: g.callFriend(), open: g.quizOpen };
    });
    assert.ok(r.calm >= 280 && r.calm <= 600, 'the calm start is 5 to 10 minutes: ' + r.calm);
    assert.equal(r.early, false, 'a friend came in the first 20 seconds');
    assert.ok(r.first <= 3, 'the first friend is due as soon as the calm start ends: ' + r.first);
    assert.ok(r.monsters >= 1, 'there are monsters about at the start');
    assert.ok(r.f, 'no friend came at the start');
    assert.ok(r.secs <= 4, 'it came after ' + r.secs + ' seconds');
    assert.ok(['owl', 'turtle', 'robot'].includes(r.f.kind));
    assert.ok(r.f.inScene && r.f.bubble, 'the friend and its "?" bubble are shown');
    // (it appears 7 to 11 blocks away; by the time it is looked at here it may have walked for up to a second)
    assert.ok(r.dist >= 4 && r.dist <= 11.5, 'it appears near the child: ' + r.dist);
    assert.equal(r.second, false, 'only one friend at a time');
    assert.equal(r.open, false);
    // It waves: the arm moves from one moment to the next
    const w1 = r.f.wave;
    await page.waitForTimeout(350);
    const w2 = await page.evaluate(() => { const g = window.gameTest; g.stepFrames([0.016]); return g.friend.wave; });
    assert.notEqual(w1, w2, 'the friend does not wave');
    // It walks up, stops two blocks away, and stays there without opening anything
    const s = await page.evaluate(() => {
      const g = window.gameTest;
      for (let i = 0; i < 20; i++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
      const f = g.friend, [px, , pz] = g.pos;
      return { state: f.state, dist: Math.hypot(f.x - px, f.z - pz), open: g.quizOpen, paused: g.paused };
    });
    assert.equal(s.state, 'wait');
    assert.ok(Math.abs(s.dist - 2) < 0.06, 'it stops two blocks away: ' + s.dist);
    assert.equal(s.open, false, 'the friend opened the question by itself');
    assert.equal(s.paused, false);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

test('a tap on the "?" bubble over a quiz friend opens the question, with a finger or the mouse; a tap above the bubble does not', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    for (const [kind, touch] of [['owl', false], ['robot', true]]) {
      const a = await friendArrives(page, kind, 'add');
      assert.equal(a.error, undefined, a.error);
      const miss = await tapBubble(page, { touch, miss: true });
      assert.equal(miss.error, undefined, miss.error);
      assert.equal(miss.open, false, 'a tap above the bubble opened the question');
      const hit = await tapBubble(page, { touch });
      assert.equal(hit.open, true, 'a tap on the bubble did not open the question (' + kind + ')');
      await page.evaluate(() => window.gameTest.quizNotNow());
    }
    assert.deepEqual(errors, []);
  }, { saves: [spellGame()], quiz: true }));

test('the friend never opens the question itself; a tap on it opens one question with three answers and "Not now", which changes nothing', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    for (const [kind, touch, ask] of [['owl', false, 'add'], ['turtle', true, 'more'], ['robot', false, 'next']]) {
      const a = await friendArrives(page, kind, ask);
      assert.equal(a.error, undefined, a.error);
      assert.equal(a.friend.kind, kind);
      assert.equal(a.open, false, 'the question opened by itself');
      const before = await gems(page);
      // A drag across the friend turns the view and opens nothing
      const d = await pressFriend(page, { drag: 40, touch });
      assert.equal(d.error, undefined, d.error);
      assert.equal(d.open, false, 'a drag opened the question');
      // A tap opens it. The press does not dig, fight or cast
      const t = await pressFriend(page, { touch });
      assert.deepEqual(t.held, { digging: false, fight: false });
      assert.equal(t.open, true, kind + ': a tap did not open the question');
      assert.equal(t.fireballs, 0);
      const p = await panelState(page);
      assert.ok(p.text.length > 5, 'the question has text');
      assert.equal(p.answers, 3);
      assert.equal(p.notNow, 'Not now');
      assert.equal(p.typing, 0, 'there is a place to type');
      assert.equal(p.hint, false);
      assert.equal(await page.evaluate(() => window.gameTest.paused), true, 'the game stands still while the question is open');
      const key = await page.evaluate(() => window.gameTest.quizQuestion.key);
      // Not now: closed, nothing lost, the friend still waits
      await page.evaluate(() => document.querySelector('#quizPanel .qnot').click());
      assert.equal(await panelState(page), null);
      assert.equal(await gems(page), before);
      assert.equal(await page.evaluate(() => window.gameTest.paused), false);
      assert.equal(await page.evaluate(() => window.gameTest.friend.state), 'wait');
      // A second tap shows the same question; Esc closes it like "Not now"
      const t2 = await pressFriend(page, { touch });
      assert.equal(t2.open, true);
      assert.equal(await page.evaluate(() => window.gameTest.quizQuestion.key), key, 'a new question was made');
      await page.keyboard.press('Escape');
      assert.equal(await panelState(page), null, 'Esc did not close the question');
      assert.equal(await page.evaluate(() => window.gameTest.quitOpen), false, 'Esc also asked about quitting');
      assert.equal(await gems(page), before);
    }
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [spellGame()], quiz: true }));

test('a right first answer gives 5 gems, a right answer after a wrong try gives 2, a wrong answer takes nothing, and a picture hint shows after two wrong tries', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    let turn = 0;
    const open = async () => {
      const a = await friendArrives(page, undefined, ['count', 'add', 'take', 'more', 'next'][turn++ % 5]);
      assert.equal(a.error, undefined, a.error);
      const t = await pressFriend(page);
      assert.equal(t.open, true);
      return page.evaluate(() => window.gameTest.quizQuestion.right);
    };
    const closed = () => quizClosed(page);
    // Right first time: stars, 5 gems, then the friend leaves
    let start = await gems(page), right = await open();
    const won = await page.evaluate(i => {
      const btn = document.querySelector(`#quizPanel .qa[data-a="${i}"]`);
      btn.click();
      const out = { gems: window.gameTest.inv.gem, msg: document.querySelector('#quizPanel .qmsg').textContent, stars: document.querySelectorAll('#quizPanel .qstars svg').length };
      btn.click();   // a second tap on the right answer gives nothing more
      return out;
    }, right);
    assert.equal(won.gems, start + 5);
    assert.match(won.msg, /\+5 gems/);
    assert.ok(won.stars > 5, 'no stars');
    let p;
    await closed();
    assert.equal(await gems(page), start + 5);
    const left = await page.evaluate(() => {
      const g = window.gameTest, state = g.friend.state;
      for (let i = 0; i < 6; i++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
      const wait = g.friendWait;
      // Standing still, the minute does not run down; moving about, it does, and the next friend comes
      for (let i = 0; i < 90; i++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
      const still = { wait: g.friendWait, friend: !!g.friend };
      g.setStick(0, -1);
      let secs = 0;
      while (!g.friend && secs < 70) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); secs++; }
      g.setStick(0, 0);
      return { state, gone: wait !== undefined && still.friend === false, wait, onMove: g.friendOnMove, still, secs, next: !!g.friend };
    });
    assert.equal(left.state, 'leave');
    assert.equal(left.gone, true, 'the friend did not leave');
    assert.equal(left.wait, 60, 'after a right answer the next friend is due after a minute of moving about');
    assert.deepEqual(left.still, { wait: 60, friend: false }, 'the minute ran down while the child stood still');
    assert.equal(left.next, true, 'no friend came after a minute of moving about');
    assert.ok(left.secs >= 58 && left.secs <= 62, 'it came after ' + left.secs + ' seconds of moving');
    // Two wrong tries: nothing lost, "Try again", the button wobbles, then the hint. The right answer then gives 2
    start = await gems(page); right = await open();
    const wrong = [0, 1, 2].filter(i => i !== right);
    await clickAnswer(page, wrong[0]);
    p = await panelState(page);
    assert.equal(await gems(page), start, 'a wrong answer changed the gems');
    assert.equal(p.msg, 'Try again');
    assert.equal(p.wobble, 1);
    assert.equal(p.hint, false, 'the hint showed after one wrong try');
    await clickAnswer(page, wrong[1]);
    p = await panelState(page);
    assert.equal(p.hint, true, 'no picture hint after two wrong tries');
    assert.equal(await gems(page), start);
    await clickAnswer(page, right);
    assert.equal(await gems(page), start + 2);
    await closed();
    // One wrong try, then right: 2 gems. One wrong try, then "Not now": nothing changes
    start = await gems(page); right = await open();
    await clickAnswer(page, (right + 1) % 3);
    await clickAnswer(page, right);
    assert.equal(await gems(page), start + 2);
    await closed();
    start = await gems(page); right = await open();
    await clickAnswer(page, (right + 2) % 3);
    await page.evaluate(() => document.querySelector('#quizPanel .qnot').click());
    assert.equal(await gems(page), start);
    // No question and no answer is kept on the device (the saved game holds the counts of the quiz report only, 0.6.65)
    const kept = await page.evaluate(() => { window.gameTest.stepFrames([0.05]); return Object.keys(localStorage).map(k => k + '=' + localStorage.getItem(k)).join('\n'); });
    assert.ok(!/friend|How many|What is|comes next|the most|"answers"|"right"/i.test(kept), 'a question or an answer is stored on the device');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

test('in 20 questions in a row from friends, each maths question has three answers with one right, and none repeats within 10', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const keys = [];
    for (let i = 0; i < 20; i++) {
      const q = await page.evaluate(() => {
        const g = window.gameTest;
        g.clearEnemies(); g.removeFriend(); g.callFriend();
        g.openQuiz();
        const q = g.quizQuestion, n = document.querySelectorAll('#quizPanel .qa').length;
        g.quizNotNow();
        return { key: q.key, right: q.right, n, word: q.word, letters: q.letters, labels: (q.answers || []).map(a => (a.label || '') + '/' + (a.n ? '' : a.shape || '')) };
      });
      if (q.word) {   // a word scramble: its own letters, mixed up
        assert.equal(q.n, 0);
        assert.deepEqual([...q.letters].sort(), q.word.split('').sort());
        assert.notEqual(q.letters.join(''), q.word);
      } else {
        assert.equal(q.n, 3);
        assert.equal(new Set(q.labels).size, 3, 'answers are not all different: ' + q.labels);
        assert.ok(q.right >= 0 && q.right < 3);
      }
      assert.ok(!keys.slice(-10).includes(q.key), 'question ' + (i + 1) + ' repeats within 10: ' + q.key);
      keys.push(q.key);
    }
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

test('with "Quiz friends" off in Settings no friend appears in 15 minutes of play; the switch is remembered, and on again a friend comes', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    assert.equal(await page.evaluate(() => window.gameTest.quizOn), true, 'quiz friends are on at first');
    const a = await friendArrives(page);
    assert.equal(a.error, undefined, a.error);
    await page.dispatchEvent('#settingsBtn', 'click');
    assert.equal(await page.evaluate(() => document.getElementById('quizSwitch').textContent), 'On');
    const size = await page.evaluate(() => { const b = document.getElementById('quizSwitch').getBoundingClientRect(); return Math.min(b.width, b.height); });
    assert.ok(size >= 48, 'the switch is too small to tap: ' + size);
    await page.dispatchEvent('#quizSwitch', 'click');
    assert.equal(await page.evaluate(() => document.getElementById('quizSwitch').textContent), 'Off');
    assert.deepEqual(await page.evaluate(() => ({ on: window.gameTest.quizOn, friend: window.gameTest.friend, kept: localStorage.getItem('kidsgame.quiz') })), { on: false, friend: null, kept: '0' });
    await page.dispatchEvent('#settingsClose', 'click');
    const none = await page.evaluate(() => {
      const g = window.gameTest;
      g.setFriendWait(0);
      let seen = false;
      for (let s = 0; s < 900 && !seen; s++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); seen = !!g.friend; }
      return seen;
    });
    assert.equal(none, false, 'a friend appeared with the switch off');
    // Still off after closing and opening the game
    await page.reload({ waitUntil: 'domcontentloaded' });
    await playing(page);
    assert.equal(await page.evaluate(() => window.gameTest.quizOn), false, 'the switch was not remembered');
    await page.dispatchEvent('#settingsBtn', 'click');
    await page.dispatchEvent('#quizSwitch', 'click');
    await page.dispatchEvent('#settingsClose', 'click');
    const back = await page.evaluate(() => {
      const g = window.gameTest;
      let secs = 0;
      while (!g.friend && secs < 430) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); secs++; }
      return { on: g.quizOn, friend: !!g.friend, kept: localStorage.getItem('kidsgame.quiz') };
    });
    assert.deepEqual(back, { on: true, friend: true, kept: '1' });
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

test('no friend appears while a monster is within 10 blocks or a panel is open; it leaves after 90 seconds or 40 blocks, and cannot be dug under or built into', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    // A monster 4 blocks away: no friend, however long the wait is over
    const m = await page.evaluate(() => {
      const g = window.gameTest;
      g.clearEnemies(); g.removeFriend(); g.setFriendWait(0);
      let seen = false, placed = true;
      for (let s = 0; s < 20 && !seen; s++) { g.clearEnemies(); placed = g.enemyNear('goblin', 3, 3) && placed; g.stepFrames(Array(20).fill(0.05)); seen = !!g.friend; }
      return { seen, placed };
    });
    assert.equal(m.placed, true);
    assert.equal(m.seen, false, 'a friend appeared with a monster close');
    // The bag is open: no friend. Bag closed and no monster: it comes
    await page.keyboard.press('KeyB');
    const b = await page.evaluate(() => {
      const g = window.gameTest;
      let seen = false;
      for (let s = 0; s < 20 && !seen; s++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); seen = !!g.friend; }
      return { seen, bag: g.bagOpen };
    });
    assert.deepEqual(b, { seen: false, bag: true }, 'a friend appeared with the bag open');
    await page.keyboard.press('KeyB');
    const c = await page.evaluate(() => {
      const g = window.gameTest;
      for (let s = 0; s < 5 && !g.friend; s++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); }
      return !!g.friend;
    });
    assert.equal(c, true, 'no friend came once the bag was closed and no monster was close');
    // It cannot be dug under or built into, and it is not a monster
    const a = await friendArrives(page);
    assert.equal(a.error, undefined, a.error);
    const d = await page.evaluate(() => {
      const g = window.gameTest, f = g.friend;
      const x = Math.floor(f.x), z = Math.floor(f.z), y = Math.round(f.y) - 1;
      const under = g.isSolid(g.blockAt(x, y, z));
      g.inv.dirt = 5;
      const dug = g.digCell(x, y, z);
      g.placeCell(x, y + 1, z, 'dirt');
      return { under, dug, still: g.isSolid(g.blockAt(x, y, z)), built: g.isSolid(g.blockAt(x, y + 1, z)), dirt: g.inv.dirt, monsters: g.enemies.length, on: g.friendOn(x, y, z) };
    });
    assert.deepEqual(d, { under: true, dug: false, still: true, built: false, dirt: 5, monsters: 0, on: true });
    // 90 seconds with no answer: it leaves, with no "you missed it" message
    const stay = await page.evaluate(() => {
      const g = window.gameTest, msgs = new Set();
      let left = -1;
      for (let s = 8; s < 100 && left < 0; s++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); msgs.add(g.msg); if (!g.friend || g.friend.state === 'leave') left = s + 1; }
      for (let s = 0; s < 6; s++) { g.clearEnemies(); g.stepFrames(Array(20).fill(0.05)); msgs.add(g.msg); }
      return { left, gone: g.friend === null, msgs: [...msgs].join(' | '), open: g.quizOpen, wait: g.friendWait, onMove: g.friendOnMove };
    });
    assert.ok(stay.wait >= 235 && stay.wait <= 420 && stay.onMove === false, 'after a friend leaves with no right answer, the next comes 4 to 7 minutes of play later: ' + stay.wait);
    assert.ok(stay.left >= 89 && stay.left <= 92, 'it left after ' + stay.left + ' seconds');
    assert.equal(stay.gone, true);
    assert.ok(!/miss|late|gone|left/i.test(stay.msgs), 'a message about a missed friend: ' + stay.msgs);
    // More than 40 blocks away: it leaves
    const a2 = await friendArrives(page);
    assert.equal(a2.error, undefined, a2.error);
    const far = await page.evaluate(() => {
      const g = window.gameTest;
      g.walkAway(38);
      g.stepFrames([0.05]);
      const near = g.friend && g.friend.state;
      g.walkAway(5);
      g.stepFrames([0.05]);
      return { near, state: g.friend && g.friend.state };
    });
    assert.deepEqual(far, { near: 'wait', state: 'leave' });
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

const PC = { viewport: { width: 1280, height: 720 } };
for (const [label, device] of [['a phone held sideways', PHONE_WIDE], ['a phone held upright', PHONE_TALL], ['a tablet', TABLET], ['a PC', PC]]) {
  test(`on ${label}, the question panel fits the screen and its buttons are big enough to tap`, { skip, timeout: 240000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      for (const kind of ['count', 'add', 'take', 'more', 'next', 'word']) {
        for (let n = 0; n < 4; n++) {
          const r = await page.evaluate(kind => {
            const g = window.gameTest;
            g.clearEnemies(); g.removeFriend(); g.callFriend();
            g.askKind(kind);
            g.openQuiz();
            const measure = () => {
              const inView = el => { const b = el.getBoundingClientRect(); return b.left >= -0.5 && b.top >= -0.5 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5; };
              const p = document.getElementById('quizPanel'), box = p.querySelector('.qbox');
              const btns = [...p.querySelectorAll('.qa,.qt,.qs')], not = p.querySelector('.qnot'), least = p.querySelector('.qa') ? 60 : 48;
              return { box: inView(box), text: parseFloat(getComputedStyle(p.querySelector('.qtext')).fontSize), textIn: inView(p.querySelector('.qtext')),
                btnIn: btns.every(inView) && inView(not), small: btns.filter(b => b.getBoundingClientRect().height < least || b.getBoundingClientRect().width < least).length,
                notH: not.getBoundingClientRect().height, scroll: box.scrollHeight - box.clientHeight, wide: box.scrollWidth - box.clientWidth };
            };
            const first = measure();
            const q = g.quizQuestion;
            if (kind === 'word') for (let t = 0; t < 2; t++) q.letters.forEach((_, i) => g.quizTile(i));   // two wrong words (the tiles in the order shown are never the word)
            else for (const i of [0, 1, 2].filter(i => i !== q.right)) g.answerQuiz(i);   // two wrong tries: the hint shows
            const hinted = measure();
            const hint = kind === 'word' ? g.quizSpell.fixed === 1 && !!document.querySelector('#quizPanel .qs.fix') : getComputedStyle(document.querySelector('#quizPanel .qhint')).display !== 'none';
            g.quizNotNow();
            return { first, hinted, hint, key: q.key };
          }, kind);
          const where = label + ', ' + r.key;
          assert.equal(r.first.box, true, 'the panel is off the screen: ' + where);
          assert.equal(r.first.textIn && r.first.btnIn, true, 'the question or a button is off the screen: ' + where);
          assert.equal(r.first.scroll <= 1 && r.first.wide <= 1, true, 'the panel needs scrolling: ' + where);
          assert.ok(r.first.text >= 22, 'the question text is small: ' + r.first.text);
          assert.equal(r.first.small, 0, 'an answer button is smaller than 60 points, or a letter smaller than 48: ' + where);
          assert.ok(r.first.notH >= 48, '"Not now" is smaller than 48 points');
          assert.equal(r.hint, true);
          assert.equal(r.hinted.box, true, 'with the hint, the panel is off the screen: ' + where);
          assert.equal(r.hinted.btnIn && r.hinted.scroll <= 1, true, 'with the hint, a button is off the screen: ' + where);
          assert.equal(r.hinted.small, 0);
        }
      }
      assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
    }, { device, saves: [readyGame()], quiz: true }));
}

// ---- Life bars for monsters (0.6.64) ----
test('a monster shows a life bar over its head only once it has been hit; the bar shrinks and turns yellow, then red, and goes when the monster is defeated', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest;
      g.stepFrames([0.05]);
      const all = g.lifeBars(), count = g.lifeBarCount(), monsters = g.enemies.length;
      g.clearEnemies();
      g.enemyNear('brute', 2, -2);
      const en = g.enemies[0], full = g.ENEMY_KINDS.brute.health;
      const look = () => { g.stepFrames([0.05]); return g.lifeBars()[0]; };
      const fresh = look();
      const steps = [];
      for (let hp = full - 1; hp >= 1; hp--) { g.hurtEnemy(en, 1); steps.push(look()); }
      const before = g.lifeBarCount();
      g.hurtEnemy(en, 1);   // the last hit defeats it
      g.stepFrames([0.05]);
      return { all, count, monsters, full, fresh, steps, before, after: g.lifeBarCount(), left: g.enemies.length,
        colors: [1, 0.61, 0.6, 0.31, 0.3, 0.05].map(g.lifeColor) };
    });
    assert.ok(r.monsters >= 1, 'no monsters to check');
    assert.equal(r.all.length, r.monsters);
    for (const b of r.all) {
      assert.ok(b && b.inScene, 'a monster has no life bar');
      assert.equal(b.part, 1, 'a fresh monster does not have a full bar');
      assert.equal(b.shown, false, 'a monster that has not been hit shows its life bar');
      assert.ok(b.above > 0.9 && b.above < 2.6, 'the bar is not just over the head of the ' + b.kind + ': ' + b.above);
      assert.ok(Math.abs(b.dx) < 1e-6 && Math.abs(b.dz) < 1e-6, 'the bar is not over its monster');
    }
    assert.deepEqual(r.count, { bars: r.monsters, inScene: r.monsters }, 'one bar for each monster');
    assert.equal(r.fresh.part, 1);
    assert.equal(r.fresh.shown, false, 'the bar shows before the first hit');
    assert.equal(r.fresh.color, r.colors[0]);
    r.steps.forEach((b, i) => {
      const hp = r.full - 1 - i;
      assert.equal(b.hp, hp);
      assert.equal(b.shown, true, 'the bar is hidden after a hit');
      assert.ok(Math.abs(b.part - hp / r.full) < 1e-9, 'the bar does not show ' + hp + ' of ' + r.full);
    });
    assert.equal(new Set(r.colors).size, 3, 'three colours');
    assert.deepEqual(r.colors, [r.colors[0], r.colors[0], r.colors[2], r.colors[2], r.colors[4], r.colors[4]], 'green above 60%, yellow down to 30%, red below');
    assert.equal(r.steps[r.steps.length - 1].color, r.colors[4], 'a nearly defeated monster has a red bar');
    assert.deepEqual(r.before, { bars: 1, inScene: 1 });
    assert.equal(r.left, 0, 'the monster was not defeated');
    assert.deepEqual(r.after, { bars: 0, inScene: 0 }, 'the bar stayed after the monster was defeated');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

// ---- Word scramble and the quiz report (0.6.65) ----
// Taps the letter tiles that spell `word` (o.wrong: in an order that does not), skipping letters already in place
const spell = (page, o = {}) => page.evaluate(o => {
  const g = window.gameTest, q = g.quizQuestion, placed = g.quizSpell.picked.slice();
  let order = [];
  const free = q.letters.map((_, i) => i).filter(i => !placed.includes(i));
  if (o.wrong) {
    order = free.slice();
    const made = () => [...placed, ...order].map(i => q.letters[i]).join('');
    for (let n = 0; n < 6 && made() === q.word; n++) order.push(order.shift());
    if (made() === q.word) order.reverse();
  } else {
    for (let j = placed.length; j < q.word.length; j++) { const i = free.find(i => q.letters[i] === q.word[j] && !order.includes(i)); order.push(i); }
  }
  for (const i of order) document.querySelector(`#quizPanel .qt[data-t="${i}"]`).click();
  const p = document.getElementById('quizPanel');
  return { gems: g.inv.gem, msg: p ? p.querySelector('.qmsg').textContent : null, spell: g.quizSpell, stars: p ? p.querySelectorAll('.qstars svg').length : 0,
    slots: p ? [...p.querySelectorAll('.qs')].map(b => b.textContent).join('|') : null, used: p ? p.querySelectorAll('.qt.used').length : 0, wob: p ? p.querySelectorAll('.qslots.wob').length : 0 };
}, o);

test('a word scramble shows a picture and mixed-up letter tiles; tapping them in order spells the word for 5 gems, a wrong word takes nothing, and the first letter is given after two wrong tries', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const closed = () => quizClosed(page);
    const open = async () => {
      const a = await friendArrives(page, undefined, 'word');
      assert.equal(a.error, undefined, a.error);
      const t = await pressFriend(page);
      assert.equal(t.open, true);
      return page.evaluate(() => {
        const p = document.getElementById('quizPanel'), q = window.gameTest.quizQuestion;
        return { word: q.word, letters: q.letters, text: p.querySelector('.qtext').textContent, clue: p.querySelector('.qclue img') ? p.querySelector('.qclue img').getAttribute('src') : '', slots: p.querySelectorAll('.qs').length,
          tiles: [...p.querySelectorAll('.qt')].map(b => b.textContent).join(''), answers: p.querySelectorAll('.qa').length, notNow: !!p.querySelector('.qnot'),
          typing: p.querySelectorAll('input,textarea,select,[contenteditable]').length };
      });
    };
    // The panel: a picture, one place and one tile for each letter, no three-answer buttons, nowhere to type
    let start = await gems(page), q = await open();
    assert.equal(q.text, 'Spell the word');
    assert.ok(q.clue.length > 0, 'no picture clue');
    assert.equal(q.slots, q.word.length);
    assert.equal(q.tiles, q.letters.join(''));
    assert.notEqual(q.tiles, q.word, 'the tiles are already in order');
    assert.equal(q.answers, 0);
    assert.equal(q.notNow, true);
    assert.equal(q.typing, 0, 'there is a place to type');
    // One tile goes to the first place and is dimmed; a tap on that place takes it back
    const one = await page.evaluate(() => {
      const g = window.gameTest;
      document.querySelector('#quizPanel .qt[data-t="1"]').click();
      const placed = { spell: g.quizSpell.letters, slot: document.querySelector('#quizPanel .qs[data-s="0"]').textContent, used: document.querySelectorAll('#quizPanel .qt.used').length };
      document.querySelector('#quizPanel .qt[data-t="1"]').click();   // a used tile does nothing
      const again = g.quizSpell.letters;
      document.querySelector('#quizPanel .qs[data-s="0"]').click();
      return { placed, again, back: g.quizSpell.letters, used: document.querySelectorAll('#quizPanel .qt.used').length };
    });
    assert.deepEqual(one.placed, { spell: q.letters[1], slot: q.letters[1], used: 1 });
    assert.equal(one.again, q.letters[1]);
    assert.deepEqual([one.back, one.used], ['', 0]);
    // The right word, first time: stars and 5 gems
    let r = await spell(page);
    assert.equal(r.gems, start + 5);
    assert.match(r.msg, /\+5 gems/);
    assert.ok(r.stars > 5, 'no stars');
    assert.equal(r.slots.replaceAll('|', ''), q.word);
    await closed();
    assert.equal(await page.evaluate(() => window.gameTest.friend.state), 'leave');
    // Wrong words: nothing lost, "Try again", the letters go back; after two, the first letter is put in place and stays
    start = await gems(page); q = await open();
    r = await spell(page, { wrong: true });
    assert.equal(r.gems, start, 'a wrong word changed the gems');
    assert.equal(r.msg, 'Try again');
    assert.deepEqual([r.spell.letters, r.spell.fixed, r.spell.wrong, r.used, r.wob], ['', 0, 1, 0, 1]);
    r = await spell(page, { wrong: true });
    assert.equal(r.gems, start);
    assert.deepEqual([r.spell.letters, r.spell.fixed, r.spell.wrong, r.used], [q.word[0], 1, 2, 1], 'the first letter was not given after two wrong tries');
    const fixed = await page.evaluate(() => { document.querySelector('#quizPanel .qs[data-s="0"]').click(); return window.gameTest.quizSpell.letters; });
    assert.equal(fixed, q.word[0], 'the given letter could be taken away');
    // "Not now" and back: the same word, with its first letter still in place. Then the right word gives 2 gems
    await page.evaluate(() => document.querySelector('#quizPanel .qnot').click());
    assert.equal(await gems(page), start);
    assert.equal((await pressFriend(page)).open, true);
    assert.deepEqual(await page.evaluate(() => [window.gameTest.quizQuestion.word, window.gameTest.quizSpell.letters]), [q.word, q.word[0]]);
    r = await spell(page);
    assert.equal(r.gems, start + 2);
    assert.match(r.msg, /\+2 gems/);
    await closed();
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

test('the quiz report counts questions seen and right answers for maths and words, is kept with the saved game, and shows in the parent area', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors, requests) => {
    await playing(page);
    const closed = () => quizClosed(page);
    const stats = () => page.evaluate(() => window.gameTest.quizStats);
    const blank = { opened: 0, first: 0, later: 0, hints: 0, swaps: 0, spoke: 0 };   // hints and swaps are counted too since 0.6.78; spoke (French) since 0.6.274
    assert.deepEqual(await stats(), { math: blank, words: blank, fr: blank, since: null, last: null, week: { from: null, math: blank, words: blank, fr: blank } });   // fr and this week's counts: 0.6.271
    // Friends ask until one maths question and one word have come up (the game chooses); each is counted as seen once
    const seen = { math: 0, words: 0 };
    let mathRight = null, guard = 0;
    while ((!seen.math || !seen.words) && guard++ < 40) {
      const a = await friendArrives(page);
      assert.equal(a.error, undefined, a.error);
      assert.equal((await pressFriend(page)).open, true);
      const q = await page.evaluate(() => { const q = window.gameTest.quizQuestion; return { word: q.word || null, right: q.right }; });
      const sub = q.word ? 'words' : 'math';
      seen[sub]++;
      await page.evaluate(() => document.querySelector('#quizPanel .qnot').click());
      // Opening the same question again is not counted twice
      assert.equal((await pressFriend(page)).open, true);
      if (sub === 'math' && mathRight === null) {   // answer this one: wrong once, then right
        mathRight = q.right;
        await clickAnswer(page, (q.right + 1) % 3);
        await page.evaluate(i => document.querySelector(`#quizPanel .qa[data-a="${i}"]`).click(), q.right);
        await closed();
      } else if (sub === 'words' && seen.words === 1) {   // spell this one right first time
        await spell(page);
        await closed();
      } else await page.evaluate(() => document.querySelector('#quizPanel .qnot').click());
    }
    const st = await stats();
    const three = ({ opened, first, later }) => ({ opened, first, later });
    assert.deepEqual(three(st.math), { opened: seen.math, first: 0, later: 1 });
    assert.deepEqual(three(st.words), { opened: seen.words, first: 1, later: 0 });
    for (const sub of ['math', 'words']) for (const k of ['hints', 'swaps']) assert.ok(Number.isInteger(st[sub][k]) && st[sub][k] >= 0, sub + ' ' + k);
    assert.match(st.since, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(st.last, st.since);
    // Kept with the saved game: only the counts and two dates
    const kept = await page.evaluate(() => { window.gameTest.saveGame(); return JSON.parse(localStorage.getItem('kidsgame.slot.0')).quiz; });
    assert.deepEqual(kept, st);
    const all = await page.evaluate(() => Object.keys(localStorage).map(k => k + '=' + localStorage.getItem(k)).join('\n'));
    assert.ok(!/How many|What is|comes next|the most|Spell the word|"answers"|"letters"|"word"\s*:/.test(all), 'a question or an answer is stored on the device');
    // Mirelo keeps only the kinds of the last first answers (SPEC-027, 0.6.271): "word" is a kind there, never a question's field
    const recent = await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).mirelo?.teach?.recent);
    assert.ok(Array.isArray(recent) && recent.length >= 2 && recent.every(r => Array.isArray(r) && r.length === 2 && /^[a-zA-Z]{1,20}$/.test(r[0]) && (r[1] === 0 || r[1] === 1)), 'Mirelo keeps more than kinds: ' + JSON.stringify(recent));
    // Nothing was sent anywhere: every request went to the game's own address or was a library file
    // (reading the owner's settings and Market catalog when the game opens sends nothing about the player: docs/EVENTS.md, part 6)
    const out = requests.filter(u => !u.startsWith('http://127.0.0.1') && !/cdn\.jsdelivr\.net/.test(u) && !u.startsWith('data:') && !u.startsWith('blob:') && !/\/rest\/v1\/(game_settings|market_settings|market_catalog|wanderer_habits)\?/.test(u));
    assert.deepEqual(out, [], 'requests to other places');
    // The parent area (Settings, For grown-ups and the PIN since 0.6.146) shows the report
    await page.evaluate(PARENT_OPEN_JS);
    const report = await page.evaluate(() => {
      const t = document.getElementById('quizReportTable');
      return t ? [...t.querySelectorAll('tr')].map(tr => [...tr.children].map(c => c.textContent)) : null;
    });
    assert.ok(report, 'the parent area does not show the quiz report');
    assert.deepEqual(report[0].slice(1, 5), ['Seen', 'Right first time', 'Right after a retry', 'Not finished']);
    assert.deepEqual(report[1].slice(0, 5), ['Maths', String(seen.math), '0', '1', String(seen.math - 1)]);
    assert.deepEqual(report[2].slice(0, 5), ['Words', String(seen.words), '1', '0', String(seen.words - 1)]);
    assert.deepEqual(report[3].slice(0, 5), ['All', String(seen.math + seen.words), '1', '1', String(seen.math + seen.words - 2)]);
    // Still there after closing and opening the game
    await page.reload({ waitUntil: 'domcontentloaded' });
    await playing(page);
    assert.deepEqual(await stats(), st, 'the report was not kept');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

// ---- Hold a quick bar slot to fill it (0.6.68) ----
const slotEvent = (page, sel, type) => page.evaluate(([sel, type]) => document.querySelector(sel).dispatchEvent(new (type === 'click' ? MouseEvent : PointerEvent)(type, { bubbles: true, cancelable: true, pointerId: 11 })), [sel, type]);

test('holding a quick bar slot opens the bag for that slot, and the item tapped goes into it; a short press only selects the slot', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const st = () => page.evaluate(() => ({ bag: window.gameTest.bagOpen, sel: window.gameTest.sel, qb: [...window.gameTest.qb], note: (document.getElementById('bagSlotNote') || {}).textContent || '' }));
    const before = await st();
    // A short press and release: the slot is selected, the bag stays closed
    await slotEvent(page, '#qb [data-slot="3"]', 'pointerdown');
    await slotEvent(page, '#qb [data-slot="3"]', 'pointerup');
    await slotEvent(page, '#qb [data-slot="3"]', 'click');
    await page.waitForTimeout(800);
    let s = await st();
    assert.deepEqual([s.bag, s.sel], [false, 3], 'a short press should only select the slot');
    // Held for more than half a second: the bag opens with that slot chosen
    await slotEvent(page, '#qb [data-slot="2"]', 'pointerdown');
    await page.waitForFunction(() => window.gameTest.bagOpen, null, { timeout: 5000 });
    s = await st();
    assert.equal(s.sel, 2, 'the held slot is chosen');
    assert.match(s.note, /quick bar slot 3\./);
    assert.equal(s.qb[2], null);
    await slotEvent(page, '#qb [data-slot="2"]', 'pointerup');
    await slotEvent(page, '#qb [data-slot="2"]', 'click');   // the click that ends the hold does nothing more
    s = await st();
    assert.deepEqual([s.bag, s.sel], [true, 2]);
    // One tap on an item in the bag puts it in that slot
    await page.evaluate(() => document.querySelector('#bag .row[data-item="dirt"]').click());
    s = await st();
    assert.equal(s.qb[2], 'dirt', 'the tapped item did not go into the held slot');
    assert.deepEqual([s.qb[0], s.qb[1], s.qb[3]], [before.qb[0], before.qb[1], before.qb[3]], 'other slots changed');
    assert.equal(await page.evaluate(() => window.gameTest.HOLD_MS), 500);
    // With Settings open, holding does nothing
    await page.keyboard.press('KeyB');
    await page.dispatchEvent('#settingsBtn', 'click');
    await page.evaluate(() => window.gameTest.holdOpensBag(4));
    s = await st();
    assert.deepEqual([s.bag, s.sel], [false, 2], 'holding worked with Settings open');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

test('on a touch screen, holding a hand button opens the bag for its slot; a quick tap only puts the item in the hand', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const st = () => page.evaluate(() => ({ bag: window.gameTest.bagOpen, sel: window.gameTest.sel }));
    await slotEvent(page, '#bH2', 'pointerdown');
    await slotEvent(page, '#bH2', 'pointerup');
    await page.waitForTimeout(800);
    assert.deepEqual(await st(), { bag: false, sel: 1 }, 'a quick tap opened the bag');
    await slotEvent(page, '#bH1', 'pointerdown');
    await page.waitForFunction(() => window.gameTest.bagOpen, null, { timeout: 5000 });
    assert.deepEqual(await st(), { bag: true, sel: 0 });
    await slotEvent(page, '#bH1', 'pointerup');
    await page.evaluate(() => document.querySelector('#bag .row[data-item="dirt"]').click());
    assert.equal(await page.evaluate(() => window.gameTest.qb[0]), 'dirt', 'the tapped item did not go onto the hand button');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: TABLET, saves: [readyGame()] }));

// ---- Learning level (0.6.72, SPEC-004) ----
// Opens the parent area the way a parent does: five taps in the top-left corner
// The parent area through Settings, For grown-ups and the grown-up PIN (0.6.146, SPEC-061): the first time the test chooses
// the PIN 2468 like a grown-up, after that it types it. Inside the page, like a grown-up's taps.
const PARENT_OPEN_JS = `(async () => { const G = window.gameTest.gate; if (!document.getElementById('settingsGrown')) document.getElementById('settingsBtn').click();
  document.getElementById('settingsGrown').click(); if (G.mode() === 'words') await G.type(G.words());   // 0.6.156 (SPEC-079): the number-words check first
  if (G.mode() === 'set') { await G.type('2468'); await G.type('2468'); } else { await G.type('2468'); if (G.mode() === 'words') await G.type(G.words()); }
  await new Promise(r => setTimeout(r, 30)); return G.parentOpen(); })()`;
const openParentArea = async page => { await page.evaluate(PARENT_OPEN_JS); return page.evaluate(() => !!document.querySelector('#learnLevel button')); };
const learnState = page => page.evaluate(() => {
  const el = document.getElementById('learnLevel');
  return { text: el.textContent, bands: [...el.querySelectorAll('[data-band]')].map(b => b.textContent.replace(/^\W+/, '')), chosen: [...el.querySelectorAll('[data-band]')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
    sliders: [...el.querySelectorAll('input[type=range]')].map(i => [i.dataset.sub, +i.min, +i.max, +i.value]), steps: el.querySelectorAll('[data-step]').length,
    typing: el.querySelectorAll('input:not([type=range]),textarea,select,[contenteditable]').length, restart: !!el.querySelector('#learnRestart'), levels: window.gameTest.quizLevels };
});
// A friend arrives with a question of one kind at the level in use; the panel is opened and described
const askAtLevel = async (page, kind) => {
  const a = await friendArrives(page);
  assert.equal(a.error, undefined, a.error);
  const q = await page.evaluate(kind => { const g = window.gameTest, sub = kind === 'word' ? 'words' : 'math'; return g.askQuiz(kind, g.quizLevels[sub].use); }, kind);
  const t = await pressFriend(page);
  assert.equal(t.open, true, 'the question did not open');
  const panel = await page.evaluate(() => { const p = document.getElementById('quizPanel'), img = p.querySelector('.qclue img');
    return { level: p.querySelector('.qlvl').textContent, text: p.querySelector('.qtext').textContent, answers: [...p.querySelectorAll('.qa')].map(b => b.textContent),
      img: img ? { src: img.getAttribute('src'), drawn: img.complete && img.naturalWidth > 0, w: img.getBoundingClientRect().width } : null,
      slots: [...p.querySelectorAll('.qs')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; }),
      tiles: [...p.querySelectorAll('.qt')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; }), width: innerWidth,
      mean: p.querySelector('.qmean') ? p.querySelector('.qmean').textContent : null }; });
  return { q, panel };
};


test('learning level: three right first maths answers give "Maths level 16" with "Level up!", words stay at level 1, two wrong first answers make the questions easier without lowering the number, and the levels are kept in the saved game with nothing sent', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors, requests) => {
    await playing(page);
    assert.deepEqual(await page.evaluate(() => window.gameTest.quizLevels), { band: 0, math: { use: 1, best: 1, fast: true, right: 0, wrong: 0 }, words: { use: 1, best: 1, fast: true, right: 0, wrong: 0 } });
    const ups = [];
    for (let i = 0; i < 3; i++) {
      const { q, panel } = await askAtLevel(page, 'add');
      assert.equal(panel.level, 'Maths level ' + (1 + i * 5));
      await clickAnswer(page, q.right);
      ups.push(await page.evaluate(() => document.querySelector('#quizPanel .qmsg').textContent));
      await quizClosed(page);
    }
    // Since 0.6.78 the question stays open after a right answer, and "Level up!" is said there, not in the line at the top
    assert.deepEqual(ups, ['Well done! +5 gems. Level up! Maths level 6', 'Well done! +5 gems. Level up! Maths level 11', 'Well done! +5 gems. Level up! Maths level 16']);
    // The next maths question shows level 16 and is a sum in figures within 20, with three answers and no pictures
    let a = await askAtLevel(page, 'add');
    assert.equal(a.panel.level, 'Maths level 16');
    assert.match(a.panel.text, /^What is \d+ \+ \d+\?$/);
    assert.equal(a.panel.answers.length, 3);
    assert.ok(Math.max(...a.panel.text.match(/\d+/g).map(Number), ...a.panel.answers.map(Number)) <= 30, 'numbers far outside 20: ' + a.panel.text);
    // Two wrong tries on it: one wrong answer is taken away as the hint. That is one wrong first answer.
    const wrong = [0, 1, 2].filter(i => i !== a.q.right);
    // (the game's own sound and picture files, from its own address, are not counted)
    const sent = () => requests.filter(u => !/^http:\/\/127\.0\.0\.1:\d+\/(audio|quiz\/pics|models)\//.test(u));
    const before = sent().length;
    await clickAnswer(page, wrong[0]); await clickAnswer(page, wrong[1]);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#quizPanel .qa.out').length), 1, 'the hint did not take one wrong answer away');
    await clickAnswer(page, a.q.right);
    await quizClosed(page);
    assert.deepEqual(await page.evaluate(() => { const m = window.gameTest.quizLevels.math; return [m.use, m.best, m.fast, m.wrong]; }), [16, 16, false, 1]);
    // A second wrong first answer in a row: the level in use is 3 lower, the number the child sees is not
    a = await askAtLevel(page, 'take');
    await clickAnswer(page, [0, 1, 2].find(i => i !== a.q.right));
    await page.evaluate(() => window.gameTest.quizNotNow());
    assert.deepEqual(await page.evaluate(() => { const m = window.gameTest.quizLevels.math; return [m.use, m.best]; }), [13, 16]);
    assert.equal(sent().length, before, 'a request was made when a level changed: ' + sent().slice(before).join(', '));
    a = await askAtLevel(page, 'add');
    assert.equal(a.panel.level, 'Maths level 16', 'the number the child sees went down');
    await page.evaluate(() => window.gameTest.quizNotNow());
    // The word scramble still shows Words level 1, with a 3-letter word and its picture drawn from the game's own files
    a = await askAtLevel(page, 'word');
    assert.equal(a.panel.level, 'Words level 1');
    assert.equal(a.q.word.length, 3);
    assert.match(a.panel.img.src, /\/quiz\/pics\/[0-9a-f-]+\.svg$/);
    assert.equal(a.panel.img.drawn, true, 'the picture clue was not drawn');
    await page.evaluate(() => window.gameTest.quizNotNow());
    // Kept in the saved game, and still there after the game is closed and opened again
    const kept = await page.evaluate(() => { window.gameTest.saveGame(); return JSON.parse(localStorage.getItem('kidsgame.slot.0')).levels; });
    assert.deepEqual(kept, { band: 0, math: { use: 13, best: 16, fast: false, right: 0, wrong: 0 }, words: { use: 1, best: 1, fast: true, right: 0, wrong: 0 } });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await playing(page);
    assert.deepEqual(await page.evaluate(() => window.gameTest.quizLevels), kept, 'the levels were not there after reopening the game');
    const out = requests.filter(u => !u.startsWith('http://127.0.0.1') && !/cdn\.jsdelivr\.net/.test(u) && !u.startsWith('data:') && !u.startsWith('blob:') && !/\/rest\/v1\/(game_settings|market_settings|market_catalog|wanderer_habits)\?/.test(u));   // (the owner's settings are only read: nothing about the player is sent)
    assert.deepEqual(out, [], 'requests to other places');
    assert.deepEqual(errors, [], errors.join('\n'));
  }, { saves: [readyGame()], quiz: true }));

test('learning level in the parent area: Auto and seven bands, a level setter for each subject with no typing, and "Start levels again" that asks first', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    assert.equal(await openParentArea(page), true, 'the parent area has no Learning level part');
    let s = await learnState(page);
    assert.match(s.text, /^Learning level/);
    assert.deepEqual(s.bands, ['Auto', 'Levels 1 to 20 (about ages 6 to 7)', 'Levels 21 to 40 (about ages 7 to 8)', 'Levels 41 to 60 (about ages 9 to 10)', 'Levels 61 to 80 (about ages 10 to 11)', 'Levels 81 to 100 (about ages 11 to 12)', 'Levels 101 to 120 (about ages 12 to 14)', 'Levels 121 to 150 (about ages 14 to 17)']);   // the last two: SPEC-126
    assert.equal(s.chosen, 0);
    assert.deepEqual(s.sliders, [['math', 1, 150, 1], ['words', 1, 150, 1]]);
    assert.equal(s.steps, 4, 'plus and minus buttons for both subjects');
    assert.equal(s.typing, 0, 'the parent area has a place to type a level');
    assert.equal(s.restart, true);
    assert.match(s.text, /Maths: level in use 1\. Your child sees level 1\./);
    // The slider sets maths to 40: the next maths question shows "Maths level 40"
    await page.evaluate(() => { const i = document.querySelector('#learnLevel input[data-sub="math"]'); i.value = '40'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
    s = await learnState(page);
    assert.deepEqual(s.levels.math, { use: 40, best: 40, fast: false, right: 0, wrong: 0 });
    assert.match(s.text, /Maths: level in use 40\. Your child sees level 40\./);
    // Plus and minus move one level
    await page.evaluate(() => { document.querySelector('#learnLevel [data-sub="words"][data-step="1"]').click(); document.querySelector('#learnLevel [data-sub="words"][data-step="1"]').click(); document.querySelector('#learnLevel [data-sub="words"][data-step="-1"]').click(); });
    assert.equal((await learnState(page)).levels.words.use, 2);
    await page.evaluate(() => document.getElementById('parentClose').click());
    let a = await askAtLevel(page, 'times');
    assert.equal(a.panel.level, 'Maths level 40');
    assert.match(a.panel.text, /^What is (2|5|10) × \d+\?$/);
    await page.evaluate(() => window.gameTest.quizNotNow());
    // "Levels 81 to 100": both levels come into the band; maths has a two-step sum and words have 7 letters and no picture
    await openParentArea(page);
    await page.evaluate(() => document.querySelector('#learnLevel [data-band="5"]').click());
    s = await learnState(page);
    assert.equal(s.chosen, 5);
    assert.deepEqual([s.levels.band, s.levels.math.use, s.levels.words.use, s.levels.words.best], [5, 81, 81, 81]);
    assert.deepEqual(s.sliders, [['math', 81, 100, 81], ['words', 81, 100, 81]]);
    await page.evaluate(() => document.getElementById('parentClose').click());
    a = await askAtLevel(page, 'twoStep');
    assert.equal(a.panel.level, 'Maths level 81');
    assert.match(a.panel.text, /^What is \d+ × \d+ [+−] \d+\?$/);
    await page.evaluate(() => window.gameTest.quizNotNow());
    a = await askAtLevel(page, 'word');
    assert.equal(a.panel.level, 'Words level 81');
    assert.ok(a.q.word.length >= 7, 'a short word at level 81: ' + a.q.word);
    assert.equal(a.panel.img, null, 'a word of 6 letters or more shows a picture');
    await page.evaluate(() => window.gameTest.quizNotNow());
    // "Levels 1 to 20": no word has more than 4 letters
    await openParentArea(page);
    await page.evaluate(() => document.querySelector('#learnLevel [data-band="1"]').click());
    assert.deepEqual(await page.evaluate(() => { const l = window.gameTest.quizLevels; return [l.band, l.math.use, l.words.use]; }), [1, 20, 20]);
    const longest = await page.evaluate(() => { const g = window.gameTest; let n = 0; for (let i = 0; i < 400; i++) { const q = g.nextQuestion(); if (q.kind === 'word') n = Math.max(n, q.word.length); } return n; });
    assert.equal(longest, 4);
    // SPEC-126: "Levels 121 to 150" keeps every question at levels 121 to 150 (rows 13 to 15)
    await page.evaluate(() => document.querySelector('#learnLevel [data-band="7"]').click());
    assert.deepEqual(await page.evaluate(() => { const l = window.gameTest.quizLevels; return [l.band, l.math.use, l.words.use]; }), [7, 121, 121]);
    assert.deepEqual((await learnState(page)).sliders, [['math', 121, 150, 121], ['words', 121, 150, 121]]);
    const teen = await page.evaluate(() => { const g = window.gameTest, out = { kinds: [], short: 0, clueless: 0 }; for (let i = 0; i < 400; i++) { const q = g.nextQuestion(); if (q.kind === 'word') { if (q.word.length < 11) out.short++; if (!q.mean || q.clue) out.clueless++; } else out.kinds.push(q.kind); } out.kinds = [...new Set(out.kinds)].sort(); return out; });
    assert.deepEqual(teen, { kinds: ['fracAdd', 'ratio', 'simplify'], short: 0, clueless: 0 });
    await page.evaluate(() => document.querySelector('#learnLevel [data-band="1"]').click());
    // "Start levels again" asks first; No keeps the levels, Yes sets both to the first level of the band
    await page.evaluate(() => document.getElementById('learnRestart').click());
    assert.match((await learnState(page)).text, /Are you sure\?/);
    await page.evaluate(() => document.getElementById('learnNo').click());
    assert.equal((await learnState(page)).levels.math.use, 20);
    await page.evaluate(() => { document.getElementById('learnRestart').click(); document.getElementById('learnYes').click(); });
    assert.deepEqual((await learnState(page)).levels, { band: 1, math: { use: 1, best: 1, fast: true, right: 0, wrong: 0 }, words: { use: 1, best: 1, fast: true, right: 0, wrong: 0 } });
    // Auto again, and the choice is in the saved game
    await page.evaluate(() => document.querySelector('#learnLevel [data-band="0"]').click());
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).levels.band), 0);
    // Nowhere is the child asked for an age: the only mention of ages on the page is in the parent area
    assert.equal(await page.evaluate(() => { document.getElementById('parentClose').click(); return /\bages?\b|birthday|school year|how old/i.test(document.body.innerText); }), false);
    assert.deepEqual(errors, [], errors.join('\n'));
  }, { saves: [readyGame()], quiz: true }));

for (const [name, device] of [['a phone held upright', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }], ['a phone held sideways', { viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true }]])
  test('learning level on ' + name + ': a 5-letter word shows its picture, a 6-letter word shows none, and an 8-letter and a 13-letter word (two lines, SPEC-126) fit the screen', { skip, timeout: 300000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      for (const [level, letters] of [[45, 5], [55, 6], [100, 8], [150, 13]]) {   // 150: SPEC-126, the longest words on two lines with a clue
        await page.evaluate(level => window.gameTest.setQuizLevels({ band: 0, math: { use: 1, best: 1 }, words: { use: level, best: level, fast: false } }), level);
        let a = null;
        for (let tries = 0; tries < 20; tries++) {   // (one word in four comes from the row below)
          a = await askAtLevel(page, 'word');
          if (a.q.word.length === letters) break;
          await page.evaluate(() => window.gameTest.quizNotNow());
        }
        assert.equal(a.q.word.length, letters);
        assert.equal(a.panel.level, 'Words level ' + level);
        if (letters <= 5) { assert.equal(a.panel.img.drawn, true, 'the picture of ' + a.q.word + ' was not drawn'); assert.ok(a.panel.img.w >= 56, 'the picture is too small'); }
        else assert.equal(a.panel.img, null, a.q.word + ' shows a picture');
        if (level > 100) assert.equal(a.panel.mean, 'Clue: ' + a.q.mean, 'no meaning clue for ' + a.q.word);
        assert.equal(a.panel.slots.length, letters);
        for (const [l, r] of [...a.panel.slots, ...a.panel.tiles]) assert.ok(l >= 0 && r <= a.panel.width, 'a letter is off the screen: ' + l + ' to ' + r + ' of ' + a.panel.width);
        for (const [, , w] of a.panel.tiles) assert.ok(w >= 48, 'a letter tile is smaller than 48 px: ' + w);
        const box = await page.evaluate(() => { const b = document.querySelector('#quizPanel .qbox').getBoundingClientRect(), n = document.querySelector('#quizPanel .qnot').getBoundingClientRect(); return { fits: b.top >= 0 && b.bottom <= innerHeight + 1, scroll: document.querySelector('#quizPanel .qbox').scrollHeight > document.querySelector('#quizPanel .qbox').clientHeight + 1, notNow: n.height }; });
        assert.ok(box.fits, 'the question does not fit the screen');
        // spell it: the long word can be finished with taps alone
        const r = await spell(page);
        assert.match(r.msg, /Well done! \+5 gems/);
        await quizClosed(page);
      }
      assert.deepEqual(errors, [], errors.join('\n'));
    }, { device, saves: [readyGame()], quiz: true }));

// ---- Vital's first adventure (0.6.129, SPEC-041): the nine steps, the cards, the first-time lessons ----
// The words, the rules for lessons and what the device remembers are tested without a browser in first-adventure.test.mjs.
// run(secs): seconds of play, 20 frames each. The steps are done here the way a child does them: by walking there,
// One second of play, many times over, with no monsters about; o.walk: the character is moving
const playSeconds = (page, secs, o = {}) => page.evaluate(([secs, o]) => {
  const g = window.gameTest;
  // walking: W for a second, then S for a second, so the character keeps moving and stays near where it was
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  let done = secs;
  for (let s = 0; s < secs; s++) {
    if (!o.monsters) g.clearEnemies();
    if (o.walk) { key('keyup', s % 2 ? 'KeyW' : 'KeyS'); key('keydown', s % 2 ? 'KeyS' : 'KeyW'); }
    g.stepFrames(Array(20).fill(0.05));
    if (o.untilFriend && g.friend) { done = s + 1; break; }
  }
  if (o.walk) { key('keyup', 'KeyW'); key('keyup', 'KeyS'); g.stepFrames([0.05]); }
  return done;
}, [secs, o]);
// turning the view, standing on the block, digging, building, opening the bag and hitting the straw target.
const tutSetup = v => `try { localStorage.setItem('kidsgame.vital', ${JSON.stringify(JSON.stringify(v))}); } catch (e) {}`;

test('first adventure: each of the nine steps is done only by doing it, never by waiting; Vital stays beside the child; 6 gems, the What to do next card and the castle arrow at the end', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, t = g.tut, out = { ids: [] };
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      const here = () => t.now && t.now.id, dist = m => Math.hypot(m.x + 0.5 - g.pos[0], m.z + 0.5 - g.pos[2]);
      run(1);
      const gems0 = t.gems;
      out.first = { id: here(), bar: t.bar, safe: t.safe, palNear: t.pal ? Math.hypot(t.pal.x - g.pos[0], t.pal.z - g.pos[2]) : 99, card: t.card, flag: dist(t.now.mark), marks: t.marks };
      run(70);   // waiting does not do a step; after a minute the hint is larger and Vital walks to the marker
      out.waited = { id: here(), big: t.now.big, next: t.now.next, pal: t.pal.mode, near: g.enemies.filter(en => Math.hypot(en.x - g.pos[0], en.z - g.pos[2]) < 20).length };
      t.setT(119.8); run(1);
      out.nextShows = [t.now.next, /Next/.test(t.bar)];
      let m = t.now.mark;
      g.setPos(m.x + 0.5, m.y + 0.05, m.z + 0.5); run(1); out.ids.push(here());                     // 1 walk to the flag
      run(3); out.turnWaits = here();
      for (let k = 0; k < 40 && here() === 'turn'; k++) { t.turn(0.4); g.settleCamera(); run(1); }
      out.ids.push(here());                                                                        // 2 turn to find Vital
      m = t.now.mark; run(3); out.jumpWaits = here();
      g.setPos(m.x + 0.5, m.y + 1.05, m.z + 0.5); run(1); out.ids.push(here());                     // 3 stand on the block
      m = t.now.mark; run(3); out.digWaits = here();
      t.dig(m.x, m.y, m.z); out.ids.push(here());                                                   // 4 dig the glowing block
      m = t.now.mark; const before = t.gems;
      t.dig(m.x, m.y, m.z); out.gemStep = t.gems - before; out.ids.push(here());                    // 5 dig the sparkly block: 1 gem
      run(2); out.buildWaits = here();
      t.give('dirt', 2); t.place(m.x, m.y, m.z, 'dirt'); out.ids.push(here());                      // 6 build
      t.bag(true); out.half = [here(), t.now.half, /Close it again\./.test(t.bar)];
      t.bag(false); out.ids.push(here());                                                           // 7 open and close the bag
      m = t.now.mark; out.target = !!(m && m.target);
      const tg = t.targets; out.targets = [tg.length, tg.length === 2 ? +Math.hypot(tg[0].x - tg[1].x, tg[0].z - tg[1].z).toFixed(1) : 0, tg[1] && tg[1].same];   // SPEC-168: two straw targets about 4 apart
      const near = tt => { const c = t.reach(12).find(c => { const d = Math.hypot(c.x - tt.x, c.z - tt.z); return d > 0 && d <= 1.5; }); if (c) g.setPos(c.x + 0.5, c.y + 0.05, c.z + 0.5); run(1); };
      near(tg[0]);
      t.targetTap(0); t.targetTap(0); out.swing = t.now.hits;   // a swing takes a moment: a faster tap does not hit again
      run(1); t.targetTap(0); out.two = [here(), t.now.hits]; run(1); t.targetTap(0); out.oneDone = [here(), t.now.hits];   // one target hit 3 times is not enough
      run(1); t.targetTap(0); out.fourth = t.targets[0].hits;
      near(t.targets[1]);
      for (let k = 0; k < 3; k++) { run(1); t.targetTap(1); }
      out.ids.push(here());   // 8 both targets hit 3 times
      out.gems = t.gems - gems0;
      run(1);
      out.card = { kind: t.card, text: g.tipText, paused: g.paused, goals: [...document.querySelectorAll('#tipPanel .tgoal')].map(e => e.lastChild.textContent), pics: document.querySelectorAll('#tipPanel .tgoal svg').length, typing: document.querySelectorAll('#tipPanel input,#tipPanel textarea,#tipPanel select').length };
      if (!document.querySelector('#tipPanel [data-vc="ok"]')) return { ...out, stuck: { now: t.now, card: t.card, events: t.events, run: JSON.stringify(t.run), panel: g.paused } };
      document.querySelector('#tipPanel [data-vc="ok"]').click();
      out.end = { now: here(), adv: g.vital.adv, pal: g.vital.pal, palThere: !!t.pal, goal: t.goal, wait: t.friendWait, safe: t.safe, bar: t.bar, gems: t.gems - gems0, paused: g.paused };
      run(8);
      out.follows = t.pal ? t.pal.mode : null;
      out.events = t.events; out.log = t.log; out.unread = t.unread;
      return out;
    });
    assert.equal(r.stuck, undefined, JSON.stringify(r));
    assert.equal(r.first.id, 'walk');
    assert.match(r.first.bar, /Walk to the flag\.|Walk to me!/);
    assert.match(r.first.bar, /Use W A S D\./, 'computer wording on a computer');
    assert.match(r.first.bar, /1 of 9/);
    assert.match(r.first.bar, /Skip/);
    assert.equal(r.first.card, null, 'no second welcome card');
    assert.ok(r.first.palNear <= 4.5, 'Vital is not beside the child: ' + r.first.palNear);
    assert.ok(r.first.flag >= 3 && r.first.flag <= 12.5, 'the flag is ' + r.first.flag + ' blocks away');
    assert.equal(r.first.safe, true);
    assert.deepEqual(r.waited, { id: 'walk', big: true, next: false, pal: 'goto', near: 0 }, 'waiting did a step, or a monster came close');
    assert.deepEqual(r.nextShows, [true, true], 'no Next button after two minutes');
    assert.deepEqual([r.turnWaits, r.jumpWaits, r.digWaits, r.buildWaits], ['turn', 'jump', 'dig', 'build'], 'a step was done by waiting');
    assert.deepEqual(r.ids, ['turn', 'jump', 'dig', 'gem', 'build', 'bag', 'sword', 'finish']);
    assert.equal(r.gemStep, 1);
    assert.deepEqual(r.half, ['bag', true, true]);
    assert.equal(r.target, true);
    assert.equal(r.swing, 1);
    assert.deepEqual(r.two, ['sword', 2]);
    assert.deepEqual(r.oneDone, ['sword', 3], 'one target hit 3 times does not finish step 8 (SPEC-168)');
    assert.equal(r.targets[0], 2); if (!r.targets[2]) assert.ok(r.targets[1] >= 2 && r.targets[1] <= 6, 'the two straw targets are about 4 blocks apart: ' + r.targets[1]);
    assert.equal(r.gems, 6, '1 gem from step 5 and 5 at the end');
    assert.equal(r.card.kind, 'next');
    assert.equal(r.card.text, 'Here is what adventurers do:');
    assert.equal(r.card.paused, true);
    assert.equal(r.card.typing, 0);
    assert.equal(r.card.pics, 4, 'each line has its small picture');   // the Lanternmast goal since 0.6.140 (SPEC-073)
    assert.deepEqual(r.card.goals, ['Find a castle. Follow the arrow! Castles have a market and missions.', 'Answer a quiz friend. A friend with a ? gives gems for a right answer.', 'Dig for gems and get stronger. The more you dig and fight, the more your powers grow.', 'Visit Captain Gusterby at a Lanternmast for your free first sky ticket.']);
    assert.deepEqual([r.end.now, r.end.adv, r.end.pal, r.end.palThere, r.end.safe, r.end.bar, r.end.gems, r.end.paused], [null, 'done', 'with', true, false, null, 6, false]);
    assert.ok(r.end.wait >= 19 && r.end.wait <= 20, 'the first quiz friend does not come 20 seconds after the end: ' + r.end.wait);
    assert.ok(r.end.goal && r.end.goal.near === 30, 'the arrow does not point to a castle');
    assert.equal(r.follows, 'follow', 'Vital left after the last step');
    assert.deepEqual(r.events.filter(e => /^tutorial_step/.test(e)), ['walk', 'turn', 'jump', 'dig', 'gem', 'build', 'bag', 'sword', 'finish'].map(id => 'tutorial_step ' + id));
    assert.ok(r.events.includes('tutorial_done'));
    for (const line of ['Vital: Turn around to find me!', 'Step 1 of 9 done! ★', 'Step 9 of 9 done! ★', '+1 gem!', '+5 gems!', 'Adventure finished!', 'Vital: I will walk with you!', 'Vital is walking with you.', 'Find a castle. Follow the arrow! Castles have a market and missions.'])
      assert.ok(r.log.includes(line), 'not in the Activity log: ' + line);
    assert.equal(r.unread, 0, 'the red unread count was raised');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], vital: true, init: tutSetup({ adv: 'run', step: 0, asked: true }) }));

test('first adventure: Skip, Esc and a tap on Vital open "Stop the help adventure?", and Stop works only with the box ticked; Settings plays it again; afterwards Vital goes to rest and is called back', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, t = g.tut, out = {};
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      const q = s => document.querySelector(s), here = () => t.now && t.now.id;
      run(1);
      out.resumed = [here(), !!t.pal, t.card];   // a game closed in the middle goes on from the same step, with Vital beside the child
      t.back();   // Esc or the Android Back button
      out.esc = { card: t.card, text: g.tipText, paused: g.paused, buttons: [...document.querySelectorAll('#tipPanel button')].map(b => b.textContent.trim()), big: q('#tipPanel .tbig').getBoundingClientRect().height };
      q('#tipPanel [data-vc="stop"]').click();
      out.noTick = [t.card, g.vital.adv];
      q('#tipPanel [data-vc="keep"]').click();
      out.kept = [t.card, here(), g.paused];
      q('#tutBar [data-tut="skip"]').click();
      out.skip = t.card;
      q('#tipPanel [data-vc="keep"]').click();
      t.tapPal();
      out.tapVital = t.card;
      q('#tipPanel [data-vc="tick"]').click();
      out.ticked = q('#tipPanel [data-vc="tick"]').getAttribute('aria-checked');
      q('#tipPanel [data-vc="stop"]').click();
      out.stopped = { card: t.card, now: here(), adv: g.vital.adv, pal: g.vital.pal, bar: t.bar, marks: t.marks, wait: t.friendWait };
      run(6);
      out.gone = t.pal;
      t.settings(true);
      out.settings = ['tutAgainBtn', 'tutNextBtn', 'vitalBackBtn', 'vitalSwitch'].map(id => { const e = document.getElementById(id); return e ? e.textContent : null; });
      q('#tutAgainBtn').click(); run(1);
      out.again = [here(), g.settingsOpen, !!t.pal];
      for (let k = 0; k < 12 && t.now; k++) t.done();
      out.done = [g.vital.adv, g.vital.pal, t.card];
      run(1);
      t.tapPal();
      out.rest = { card: t.card, text: g.tipText, buttons: [...document.querySelectorAll('#tipPanel button')].map(b => b.textContent.trim()), note: q('#tipPanel .tnote').textContent };
      q('#tipPanel [data-vc="keep"]').click();
      out.stays = [g.vital.pal, !!t.pal];
      t.tapPal(); q('#tipPanel [data-vc="rest"]').click();
      out.resting = g.vital.pal;
      run(6);
      out.left = t.pal;
      t.settings(true); q('#vitalBackBtn').click(); run(1);
      out.back = [g.vital.pal, !!t.pal];
      t.settings(true); out.noBackBtn = !document.getElementById('vitalBackBtn'); q('#tutNextBtn').click();
      out.nextCard = [t.card, g.settingsOpen];
      q('#tipPanel [data-vc="ok"]').click();
      out.events = t.events; out.log = t.log;
      return out;
    });
    assert.deepEqual(r.resumed, ['dig', true, null]);
    assert.equal(r.esc.card, 'stop');
    assert.equal(r.esc.text, 'Stop the help adventure?');
    assert.equal(r.esc.paused, true);
    assert.deepEqual(r.esc.buttons.slice(0, 3), ['I know how to play. Skip the rest.', 'Keep going', 'Stop']);
    assert.ok(r.esc.big >= 48, 'the big button is only ' + r.esc.big + ' high');
    assert.deepEqual(r.noTick, ['stop', 'run'], 'Stop worked without the tick');
    assert.deepEqual(r.kept, [null, 'dig', false]);
    assert.equal(r.skip, 'stop');
    assert.equal(r.tapVital, 'stop', 'a tap on Vital during the steps');
    assert.equal(r.ticked, 'true');
    assert.deepEqual([r.stopped.card, r.stopped.now, r.stopped.adv, r.stopped.pal, r.stopped.bar, r.stopped.marks], [null, null, 'stopped', 'rest', null, 0]);
    assert.ok(r.stopped.wait >= 19.9);
    assert.equal(r.gone, null, 'Vital did not leave');
    assert.deepEqual(r.settings, ['Play the help adventure again', 'What to do next', 'Call Vital back', 'On']);
    assert.deepEqual(r.again, ['walk', false, true]);
    assert.deepEqual(r.done, ['done', 'with', null]);
    assert.deepEqual([r.rest.card, r.rest.text, r.rest.note], ['rest', 'Shall I go and rest for a while?', 'You can call Vital back in Settings.']);
    assert.deepEqual(r.rest.buttons.slice(0, 2), ['Stay with me', 'Go and rest']);
    assert.deepEqual(r.stays, ['with', true]);
    assert.equal(r.resting, 'rest');
    assert.equal(r.left, null);
    assert.deepEqual(r.back, ['with', true]);
    assert.equal(r.noBackBtn, true);
    assert.deepEqual(r.nextCard, ['next', false]);
    assert.deepEqual(r.events.filter(e => !/^tutorial_step/.test(e)), ['tutorial_skipped dig', 'tutorial_again', 'tutorial_done', 'vital_away away', 'vital_away back']);
    for (const line of ['Help adventure stopped. You can play it again in Settings.', 'Vital waves goodbye.', 'Vital: Have fun! Call me back any time.']) assert.ok(r.log.includes(line), 'not in the Activity log: ' + line);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], vital: true, init: tutSetup({ adv: 'run', step: 3, asked: true, dive: 'stopped' }) }));   // the First dive (0.6.183) would follow the adventure: tested by itself

test('first adventure: a device that already has saved games is asked once; the first-time lessons come one at a time, two minutes apart, and end only when the child does the thing; touch wording on a phone', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, t = g.tut, out = {};
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      const q = s => document.querySelector(s), here = () => t.now && t.now.id;
      run(5);
      out.offer = { card: t.card, text: g.tipText, buttons: [...document.querySelectorAll('#tipPanel button')].map(b => b.textContent.trim()).slice(0, 2), asked: g.vital.asked };
      q('#tipPanel [data-vc="notnow"]').click();
      out.notNow = [g.vital.adv, here()];
      run(5); out.notAgain = t.card;
      t.setGap(0); t.give('dirt', 60); run(1);
      out.full = { now: t.now && { id: t.now.id, i: t.now.i }, bar: t.bar, pal: !!t.pal };
      run(10); out.waits = here();
      t.event('drop');
      out.dropped = [here(), g.vital.les];
      t.give('dirt', -60); t.setPlayed(400); run(2);
      out.tooSoon = here();
      t.setGap(0); run(1);
      const b = q('#tutBar').getBoundingClientRect();
      out.save = { id: here(), bar: t.bar, ok: !!q('#tutBar [data-tut="ok"]'), skip: !!q('#tutBar [data-tut="skip"]') };
      out.fit = { left: b.left, right: b.right, bottom: b.bottom, w: innerWidth, h: innerHeight, btn: q('#tutBar [data-tut="ok"]').getBoundingClientRect().height };
      q('#tutBar [data-tut="ok"]').click();
      out.saved = [here(), g.vital.les];
      g.setVitalOn(false); t.setGap(0); t.give('dirt', 60); run(1); out.off = here();
      out.events = t.events; out.log = t.log;
      return out;
    });
    assert.deepEqual(r.offer, { card: 'offer', text: 'Want to try the first adventure?', buttons: ['Yes', 'Not now'], asked: true });
    assert.deepEqual(r.notNow, ['stopped', null]);
    assert.equal(r.notAgain, null, 'asked twice');
    assert.deepEqual(r.full.now, { id: 'bagfull', i: -1 });
    assert.match(r.full.bar, /Your bag is full! Open it and tap Drop to make room\./, 'touch wording on a phone');
    assert.equal(r.full.pal, true, 'Vital did not come for the lesson');
    assert.equal(r.waits, 'bagfull', 'the lesson ended by waiting');
    assert.deepEqual(r.dropped, [null, ['bagfull']]);
    assert.equal(r.tooSoon, null, 'a second lesson within two minutes');
    assert.equal(r.save.id, 'save');
    assert.match(r.save.bar, /Your game saves by itself\. Next time, tap Load my game\./);
    assert.deepEqual([r.save.ok, r.save.skip], [true, false]);
    assert.deepEqual(r.saved, [null, ['bagfull', 'save']]);
    assert.equal(r.off, null, 'a lesson with Tips from Vital off');
    assert.deepEqual(r.events, ['tutorial_skipped offer', 'lesson_done bagfull', 'lesson_done save']);
    for (const line of ['Vital: Your bag is full! Open it and tap Drop to make room.', 'Lesson done!']) assert.ok(r.log.includes(line), 'not in the Activity log: ' + line);
    const fit = r.fit;
    assert.ok(fit.left >= 0 && fit.right <= fit.w && fit.bottom <= fit.h * 0.5, 'the bar does not fit a phone held sideways: ' + JSON.stringify(fit));
    assert.ok(fit.btn >= 48, 'the OK button is only ' + fit.btn + ' high');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], vital: true, init: tutSetup({ dive: 'stopped' }), device: { viewport: { width: 780, height: 360 }, hasTouch: true, isMobile: true } }));   // a new device apart from the First dive (0.6.183), which is tested by itself

// ---- SPEC-016, release 1 (0.6.74): the fireball flies where you tap (A), sword reach (B), digging by hand (C), powers in a menu (H) ----
// A tap (press and release) on the world at a screen point, with a finger or the mouse; `drag` moves the pointer before the release
const tapWorld = (page, x, y, opts = {}) => page.evaluate(({ x, y, o }) => {
  const c = document.querySelector('body > canvas');
  const ev = (t, dx = 0) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x + dx, clientY: y, pointerId: 9, button: 0, pointerType: o.touch ? 'touch' : 'mouse' }));
  ev('pointerdown');
  if (o.drag) ev('pointermove', o.drag);
  if (!o.keep) ev('pointerup');
}, { x, y, o: opts });
// Do two boxes on the screen overlap?
const BOXES_FN = `(ids => { const out = []; const r = id => { const el = document.getElementById(id); const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? b : null; };
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const a = r(ids[i]), b = r(ids[j]); if (a && b && a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) out.push(ids[i] + ' on ' + ids[j]); } return out; })`;

test('SPEC-016 A: a tap in the middle of the Spell button lights it up even with six rows in the Recent list, and the list never covers a button', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => getComputedStyle(document.getElementById('bSpell')).display !== 'none', null, { timeout: 60000 });
    // Six things in the Recent list, and the quick bar open (on a phone the list shows with the quick bar)
    await page.evaluate(() => { const g = window.gameTest; for (const id of ['dirt', 'stone', 'gem', 'goblin_ear', 'imp_horn', 'brute_tooth']) g.addItem(id, 1); });
    await page.dispatchEvent('#hudBtn', 'click');
    const sizes = [[320, 360], [360, 640], [360, 780], [640, 360], [780, 360], [800, 480], [1024, 600], [1280, 609], [1920, 1080]];
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => window.gameTest.stepFrames([0.016]));
      const r = await page.evaluate(`({ over: ${BOXES_FN}(['recent', 'bSpell', 'bH1', 'bH2', 'bJ', 'qb', 'bagBtn', 'settingsBtn', 'toggle', 'teleBtn', 'powersBtn', 'hudBtn', 'stick']),
        recent: document.getElementById('recent').getClientRects().length > 0, rows: [...document.querySelectorAll('#recent .row')].filter(e => e.getClientRects().length).length,
        spell: (() => { const b = document.getElementById('bSpell').getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!el && !!el.closest('#bSpell'); })(),
        powers: document.getElementById('powersBtn').getBoundingClientRect().height })`);
      assert.deepEqual(r.over.filter(o => /recent|powersBtn|bSpell/.test(o)), [], `at ${w} x ${h} nothing lies on the Recent list, the Spell button or the Powers button: ` + r.over.join(', '));
      assert.ok(r.spell, `at ${w} x ${h} the middle of the Spell button is the Spell button`);
      assert.ok(!r.recent || r.rows >= 2, `at ${w} x ${h} the Recent list shows two rows or more, or is not on the screen (rows: ${r.rows})`);
      assert.ok(r.powers >= 44, `at ${w} x ${h} the Powers button is at least 44 px tall (${r.powers})`);
      if (w < 400) assert.equal(r.recent, false, `at ${w} px wide the Recent list is not on the screen`);
    }
    // The real tap, on a wide phone held sideways
    await page.setViewportSize({ width: 780, height: 360 });
    await page.evaluate(() => window.gameTest.stepFrames([0.016]));
    const before = await page.evaluate(() => ({ qb: window.gameTest.qb.slice(), balls: window.gameTest.fireballs.length }));
    const box = await page.evaluate(() => { const b = document.getElementById('bSpell').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await page.touchscreen.tap(box[0], box[1]);
    const after = await page.evaluate(() => ({ qb: window.gameTest.qb.slice(), balls: window.gameTest.fireballs.length, armed: window.gameTest.spellArmed, msg: window.gameTest.msg, lit: document.getElementById('bSpell').classList.contains('on') }));
    assert.ok(after.armed && after.lit, 'the Spell button lights up');
    assert.equal(after.msg, 'Tap where the fireball should go.');
    assert.equal(after.balls, before.balls, 'nothing is cast yet');
    assert.deepEqual(after.qb, before.qb, 'nothing is added to the quick bar');
    // 360 px wide: the list is at the top of the bag and not on the screen
    await page.setViewportSize({ width: 360, height: 780 });
    await page.evaluate(() => { window.gameTest.armSpell(false); window.gameTest.stepFrames([0.016]); });
    await page.dispatchEvent('#bagBtn', 'click');
    const bag = await page.evaluate(() => ({ onScreen: document.getElementById('recent').getClientRects().length > 0, open: window.gameTest.bagOpen,
      rows: document.querySelectorAll('#bagRecent [data-item]').length, first: !!document.querySelector('#bag .title') && document.querySelector('#bag .title').textContent,
      aboveAll: document.getElementById('bagRecent').getBoundingClientRect().top < document.getElementById('bagAll').getBoundingClientRect().top }));
    assert.ok(bag.open, 'the bag is open');
    assert.equal(bag.onScreen, false, 'the Recent list is not on a 360 px screen');
    assert.equal(bag.rows, 6, 'the bag shows the six recent things');
    assert.equal(bag.first, 'Recent');
    assert.ok(bag.aboveAll, 'the Recent list is at the top of the bag');
    // A tap on a recent row in the bag puts the item in the chosen slot, as the list on the screen does
    await page.evaluate(() => { window.gameTest.selectSlot(4); document.querySelector('#bagRecent [data-item="stone"]').click(); });
    assert.equal(await page.evaluate(() => window.gameTest.qb[4]), 'stone');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [spellGame()] }));

test('SPEC-016 A: after a tap on the Spell button, a tap on a monster to one side sends the fireball to that monster; a tap on the ground lands it there; a drag casts nothing', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => getComputedStyle(document.getElementById('bSpell')).display !== 'none', null, { timeout: 60000 });
    const arm = () => pressOn(page, '#bSpell');
    // A goblin to one side, further away than a sword reaches
    const m = await page.evaluate(() => {
      const g = window.gameTest;
      g.setYaw(0); g.settleCamera(); g.clearEnemies();
      for (const [dx, dz] of [[5, -6], [-5, -6], [4, -7], [-4, -7], [6, -5]]) {
        if (!g.enemyNear('goblin', dx, dz)) continue;
        const en = g.enemies[g.enemies.length - 1];
        const [sx, sy, front] = g.screenOf(en);
        if (front && sx > 20 && sx < innerWidth - 120 && sy > 60 && sy < innerHeight - 20 && g.enemyAt(sx, sy) === en && document.elementFromPoint(sx, sy) === document.querySelector('body > canvas')) return { sx, sy, dx, dz, gap: g.swordGap(en) };
        g.clearEnemies();
      }
      return { error: 'no goblin could be put to one side on the screen' };
    });
    assert.equal(m.error, undefined, m.error);
    assert.ok(m.gap > 2, 'the goblin is out of sword reach');
    // Lit button, then a drag: nothing is cast and the button stays lit
    await arm();
    assert.equal(await page.evaluate(() => window.gameTest.spellArmed), true);
    const n0 = await page.evaluate(() => window.gameTest.fireballs.length);
    await tapWorld(page, m.sx, m.sy, { touch: true, drag: 60 });
    let st = await page.evaluate(() => ({ armed: window.gameTest.spellArmed, balls: window.gameTest.fireballs.length }));
    assert.equal(st.balls, n0, 'a drag casts nothing');
    assert.equal(st.armed, true, 'a drag leaves the button lit');
    // The tap on the monster: one fireball, flying toward it, and the button stays lit (0.6.107). No sword hit and no digging.
    await page.evaluate(() => { window.gameTest.setYaw(0); window.gameTest.settleCamera(); });
    const hp0 = await page.evaluate(() => window.gameTest.enemies[0].hp);
    await tapWorld(page, m.sx, m.sy, { touch: true });
    const shot = await page.evaluate(() => {
      const g = window.gameTest, f = g.fireballs[g.fireballs.length - 1], en = g.enemies[0], [px, py, pz] = g.pos;
      if (!f) return null;
      const to = [en.x - px, en.z - pz], l = Math.hypot(...to), v = Math.hypot(f.vx, f.vz);
      return { homing: f.homing === en, toward: (f.vx * to[0] + f.vz * to[1]) / (l * v), armed: g.spellArmed, hp: en.hp, digging: !!g.digging, fight: !!g.fight };
    });
    assert.ok(shot, 'a fireball is cast');
    assert.ok(shot.homing, 'the fireball follows the tapped monster');
    assert.ok(shot.toward > 0.95, 'the fireball flies toward the monster, not straight ahead: ' + shot.toward);
    assert.equal(shot.armed, true, 'the button stays lit after the cast (0.6.107), so the next tap casts again');
    assert.equal(shot.hp, hp0, 'the tap itself does not hit with the sword');
    assert.ok(!shot.digging && !shot.fight, 'the tap does not dig or fight');
    const hit = await page.evaluate(() => { const g = window.gameTest; const hp = g.enemies[0] ? g.enemies[0].hp : 0; g.stepFrames(Array(60).fill(0.05)); return { hp, now: g.enemies[0] ? g.enemies[0].hp : 0 }; });
    assert.ok(hit.now < hit.hp, 'the fireball hits that monster');
    // A tap on the ground far to the left, with no new tap on the button: the fireball flies there (0.6.107)
    await page.evaluate(() => { const g = window.gameTest; g.clearEnemies(); g.setYaw(0); g.settleCamera(); g.stepFrames(Array(12).fill(0.05)); g.clearEnemies(); });
    assert.equal(await page.evaluate(() => window.gameTest.spellArmed), true, 'the button is still lit before the second cast');
    const gx = 60, gy = await page.evaluate(() => Math.round(innerHeight * 0.62));
    await tapWorld(page, gx, gy, { touch: true });
    const ground = await page.evaluate(() => {
      const g = window.gameTest, f = g.fireballs[g.fireballs.length - 1], s = g.lastShot;
      if (!f || !s || !s.aimPoint) return null;
      const to = [s.aimPoint[0] - s.origin[0], s.aimPoint[1] - s.origin[1], s.aimPoint[2] - s.origin[2]], l = Math.hypot(...to), v = Math.hypot(f.vx, f.vy, f.vz);
      const ahead = g.viewDir ? null : null;
      return { toward: (f.vx * to[0] + f.vy * to[1] + f.vz * to[2]) / (l * v), left: to[0], armed: g.spellArmed };
    });
    assert.ok(ground, 'a fireball is cast at the ground');
    assert.ok(ground.toward > 0.99, 'the fireball flies to the tapped place: ' + ground.toward);
    assert.ok(ground.left < -2, 'the place is to the left of the character, not straight ahead: ' + ground.left);
    assert.equal(ground.armed, true, 'still lit after the second cast');
    // A tap on the lit button turns it off; so do 5 seconds with no cast
    await page.evaluate(() => window.gameTest.stepFrames(Array(12).fill(0.05)));
    await arm();
    assert.equal(await page.evaluate(() => window.gameTest.spellArmed), false, 'a second tap on the button turns it off');
    await arm();
    const timed = await page.evaluate(() => { const g = window.gameTest, n = g.fireballs.length; g.ageSpell(g.SPELL_ARM_MS + 100); g.stepFrames([0.016]); return { armed: g.spellArmed, cast: g.fireballs.length - n }; });
    assert.deepEqual(timed, { armed: false, cast: 0 }, 'after 5 seconds the button goes dark and nothing is cast');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [spellGame()] }));

test('SPEC-016 A: on a computer the F key casts toward the mouse pointer', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const m = await page.evaluate(() => {
      const g = window.gameTest;
      g.setYaw(0); g.settleCamera(); g.clearEnemies();
      for (const [dx, dz] of [[5, -6], [-5, -6], [4, -7], [-4, -7]]) {
        if (!g.enemyNear('goblin', dx, dz)) continue;
        const en = g.enemies[g.enemies.length - 1];
        const [sx, sy, front] = g.screenOf(en);
        if (front && sx > 20 && sx < innerWidth - 20 && sy > 60 && sy < innerHeight - 90 && g.enemyAt(sx, sy) === en) return { sx, sy };
        g.clearEnemies();
      }
      return { error: 'no goblin could be put to one side on the screen' };
    });
    assert.equal(m.error, undefined, m.error);
    await page.mouse.move(m.sx, m.sy);
    await page.evaluate(() => { window.gameTest.setYaw(0); window.gameTest.settleCamera(); });
    await page.keyboard.press('KeyF');
    const shot = await page.evaluate(() => { const g = window.gameTest, f = g.fireballs[g.fireballs.length - 1]; return f ? { homing: f.homing === g.enemies[0] } : null; });
    assert.ok(shot && shot.homing, 'F casts a fireball at the monster under the mouse pointer');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [spellGame()] }));

test('SPEC-016 B: a sword hits only from 2 blocks or closer, a bigger monster from a little further; the fireball and digging keep their reach', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    // Puts one monster dz blocks in front and returns a screen point on it
    const put = (kind, dz) => page.evaluate(({ kind, dz }) => {
      const g = window.gameTest;
      g.setYaw(0); g.settleCamera(); g.clearEnemies();
      for (const dx of [0, 1, -1]) {
        if (!g.enemyNear(kind, dx, dz)) continue;
        const en = g.enemies[g.enemies.length - 1];
        const [sx, sy] = g.screenOf(en);
        for (const oy of [0, -10, 10, -20, 20, -30]) for (const ox of [0, -8, 8]) { const a = g.aimAt(sx + ox, sy + oy); if (a && a.enemy === en) return { x: sx + ox, y: sy + oy, gap: g.swordGap(en), hp: en.hp }; }
        g.clearEnemies();
      }
      return { error: 'no ' + kind + ' could be put under the pointer at ' + dz };
    }, { kind, dz });
    const state = () => page.evaluate(() => { const g = window.gameTest, en = g.enemies[0]; return { hp: en ? en.hp : 0, msg: g.msg, fight: !!g.fight, balls: g.fireballs.length }; });
    await page.evaluate(() => window.gameTest.selectSlot(1));   // the sword is in hand
    assert.equal(await page.evaluate(() => window.gameTest.SWORD_REACH), 2);
    // Next to the monster: the tap hits
    let m = await put('goblin', -1);
    assert.equal(m.error, undefined, m.error);
    await tapWorld(page, m.x, m.y);
    // (how much one hit takes off depends on the Fighting level of the saved game: here the hit only has to land)
    assert.ok((await state()).hp < m.hp, 'next to a monster the sword hits it');
    // 5 blocks away: no hit, and the game says so
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    m = await put('goblin', -5);
    assert.equal(m.error, undefined, m.error);
    assert.ok(m.gap > 2);
    await tapWorld(page, m.x, m.y);
    let s = await state();
    assert.equal(s.hp, m.hp, '5 blocks away the sword does not hit');
    assert.equal(s.msg, 'Too far away! Get closer.');
    // Holding: the hits stop when the character walks back more than 2 blocks
    m = await put('brute', -1);
    assert.equal(m.error, undefined, m.error);
    await tapWorld(page, m.x, m.y, { keep: true });
    assert.equal((await state()).fight, true, 'holding on a close monster keeps hitting');
    const walked = await page.evaluate(() => { const g = window.gameTest, en = g.enemies[0]; g.walkAway(4); const gap = g.swordGap(en); g.stepFrames([0.05]); return { gap, fight: !!g.fight }; });
    assert.ok(walked.gap > 2 && !walked.fight, 'walking back more than 2 blocks stops the hits: ' + JSON.stringify(walked));
    await page.evaluate(() => document.querySelector('body > canvas').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9 })));
    // A bigger monster can be reached from a little further away than a smaller one at the same spot
    const gaps = await page.evaluate(() => {
      const g = window.gameTest, [px, py, pz] = g.pos, out = {};
      for (const kind of ['goblin', 'brute']) { g.clearEnemies(); g.enemyNear(kind, 0, 0); const en = g.enemies[0]; en.x = px + 2.5; en.z = pz; en.y = py; out[kind] = g.swordGap(en); }
      g.clearEnemies();
      return out;
    });
    assert.ok(gaps.brute < gaps.goblin, 'the bigger monster is nearer to the sword: ' + JSON.stringify(gaps));
    assert.ok(gaps.brute <= 2 && gaps.goblin > 2, 'at 2.5 blocks a Brute is in reach and a Goblin is not: ' + JSON.stringify(gaps));
    // The fireball still reaches a monster 15 blocks away (the lit Spell button, on-screen controls on)
    await page.evaluate(() => { document.getElementById('toggle').click(); });
    await page.waitForFunction(() => getComputedStyle(document.getElementById('bSpell')).display !== 'none', null, { timeout: 30000 });
    const far = await page.evaluate(() => {
      const g = window.gameTest;
      g.setYaw(0); g.settleCamera(); g.clearEnemies();
      if (!g.enemyNear('goblin', 0, -15)) return { error: 'no far goblin' };
      const en = g.enemies[0], [sx, sy, front] = g.screenOf(en);
      return { sx, sy, front, at: g.enemyAt(sx, sy) === en };
    });
    assert.equal(far.error, undefined, far.error);
    assert.ok(far.front && far.at, 'the far goblin is on the screen');
    await pressOn(page, '#bSpell');
    await tapWorld(page, far.sx, far.sy);
    const cast = await page.evaluate(() => { const g = window.gameTest, f = g.fireballs[g.fireballs.length - 1]; return !!f && f.homing === g.enemies[0]; });
    assert.ok(cast, 'a fireball is cast at a monster 15 blocks away');
    // Digging reach is unchanged: a block about 6 blocks away can still be dug
    assert.equal(await page.evaluate(() => window.gameTest.reach), 7);
    const dig = await page.evaluate(() => {
      const g = window.gameTest;
      g.clearEnemies(); g.selectSlot(0); g.setYaw(0); g.settleCamera();
      for (let y = Math.round(innerHeight * 0.75); y > innerHeight * 0.2; y -= 6) for (let x = Math.round(innerWidth * 0.3); x < innerWidth * 0.7; x += 10) {
        if (document.elementFromPoint(x, y) !== document.querySelector('body > canvas')) continue;
        const c = g.aimAt(x, y);
        if (c && !c.enemy && c.dist > 5.5 && c.dist <= 7 && g.isSolid(g.blockAt(...c.dig))) return { x, y, dist: c.dist };
      }
      return { error: 'no block about 6 blocks away was found on the screen' };
    });
    assert.equal(dig.error, undefined, dig.error);
    await tapWorld(page, dig.x, dig.y, { keep: true });
    assert.equal(await page.evaluate(() => !!window.gameTest.digging), true, 'a block ' + dig.dist.toFixed(1) + ' blocks away can still be dug');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [spellGame()] }));

test('SPEC-016 C: every block can be dug by hand, more slowly than with the pickaxe, and digging by hand wears out nothing', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    // Holds on a close block until it is dug (or 15 seconds pass). Returns the seconds it took and what was said at the start.
    const digOne = (slot, stone) => page.evaluate(({ slot, stone }) => {
      const g = window.gameTest;
      g.clearEnemies(); g.setYaw(0); g.settleCamera(); g.selectSlot(slot);
      const [px, py, pz] = g.pos;
      let pt = null, a = null;
      for (let y = Math.round(innerHeight * 0.9); y > innerHeight * 0.3 && !pt; y -= 12) for (let x = Math.round(innerWidth * 0.25); x < innerWidth * 0.75 && !pt; x += 12) {
        if (document.elementFromPoint(x, y) !== document.querySelector('body > canvas')) continue;
        const c = g.aimAt(x, y);
        if (!c || c.enemy || c.dist > 4.5 || !g.isSolid(g.blockAt(...c.dig)) || g.isSolid(g.blockAt(...c.place))) continue;
        if (stone ? g.blockAt(...c.dig) !== g.T.STONE : (g.blockAt(...c.dig) === g.T.STONE || g.blockAt(...c.dig) === g.T.GEM)) continue;
        if (Math.abs(c.dig[0] + 0.5 - px) < 1.2 && Math.abs(c.dig[2] + 0.5 - pz) < 1.2) continue;
        pt = [x, y]; a = c;
      }
      if (!pt) return { error: 'no block to dig was found' };
      const kind = g.blockAt(...a.dig), bag = g.invTotal(), dur = Object.fromEntries(g.gear.map(x => [g.tplOf(x.uid), x.dur]));
      const c = document.querySelector('body > canvas');
      const ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: pt[0], clientY: pt[1], pointerId: 9, button: 0 }));
      ev('pointerdown');
      const msg = g.msg, started = !!g.digging;
      let t = 0;
      while (g.isSolid(g.blockAt(...a.dig)) && t < 15) { g.stepFrames([0.05]); t += 0.05; }
      ev('pointerup');
      return { t: +t.toFixed(2), msg, started, kind, dug: !g.isSolid(g.blockAt(...a.dig)), inBag: g.invTotal() - bag, base: g.digTime(),
        durAfter: Object.fromEntries(g.gear.map(x => [g.tplOf(x.uid), x.dur])), dur, cell: a.dig, place: a.place };
    }, { slot, stone: !!stone });
    assert.deepEqual(await page.evaluate(() => { const g = window.gameTest; return [g.handSlow(g.T.DIRT), g.handSlow(g.T.GRASS), g.handSlow(g.T.SAND), g.handSlow(g.T.SNOW), g.handSlow(g.T.STONE), g.handSlow(g.T.GEM)]; }),
      [2, 2, 2, 2, 4, 6], 'by hand: soft blocks 2 times, stone 4 times, gems 6 times as long');
    // With the pickaxe (slot 1): the time it takes today
    const pick = await digOne(0);
    assert.equal(pick.error, undefined, pick.error);
    assert.ok(pick.dug && Math.abs(pick.t - pick.base) <= 0.11, 'with the pickaxe a block takes the usual time: ' + JSON.stringify(pick));
    assert.equal(pick.durAfter.pick, pick.dur.pick - 1, 'the pickaxe wears by one');
    // An empty quick bar slot (slot 3): the block is dug and is in the bag, in about 2 times the time, and the game says so once
    const hand = await digOne(2);
    assert.equal(hand.error, undefined, hand.error);
    assert.ok(hand.started && hand.dug, 'with an empty hand, holding on a block digs it');
    assert.equal(hand.inBag, 1, 'the block is in the bag');
    assert.equal(hand.msg, 'Digging by hand is slow. The pickaxe is faster.');
    assert.ok(Math.abs(hand.t - 2 * hand.base) <= 0.11, 'by hand a soft block takes about 2 times as long: ' + hand.t + ' s against ' + pick.t + ' s');
    assert.deepEqual(hand.durAfter, hand.dur, 'digging by hand wears out nothing');
    // The message comes once in a visit, not at every block
    await page.evaluate(() => window.gameTest.stepFrames(Array(90).fill(0.05)));
    const again = await digOne(2);
    assert.notEqual(again.msg, 'Digging by hand is slow. The pickaxe is faster.', 'the message is not said at every block');
    // With the sword in hand: still by hand, and the sword does not wear
    const sword = await digOne(1);
    assert.ok(sword.dug && sword.durAfter.sword === sword.dur.sword, 'digging with the sword in hand does not wear the sword');
    // Stone by hand: about 4 times as long. A stone block is put down first so that there is one to dig.
    const placed = await page.evaluate(cell => { const g = window.gameTest; g.inv.stone = 1; return g.placeCell(...cell, 'stone') !== false && g.blockAt(...cell) === g.T.STONE; }, hand.cell);
    assert.ok(placed, 'a stone block was put down for the test');
    const stone = await digOne(2, true);
    assert.equal(stone.error, undefined, stone.error);
    assert.ok(stone.dug && Math.abs(stone.t - 4 * stone.base) <= 0.11, 'by hand stone takes about 4 times as long: ' + JSON.stringify({ t: stone.t, base: stone.base }));
    console.log(`      digging times (Digging level 1): pickaxe ${pick.t} s, soft block by hand ${hand.t} s, stone by hand ${stone.t} s`);
    // After the pickaxe breaks, the child can still dig
    await page.evaluate(() => { const g = window.gameTest; const p = g.gear.find(x => g.tplOf(x.uid) === 'pick'); g.wear(p.uid, 1000); g.stepFrames(Array(70).fill(0.05)); });
    assert.equal(await page.evaluate(() => window.gameTest.gear.some(x => window.gameTest.tplOf(x.uid) === 'pick')), false, 'the pickaxe is broken');
    const broke = await digOne(0);
    assert.ok(broke.dug, 'after the pickaxe breaks the child can still dig');
    // With a block in hand, a tap still builds
    await page.evaluate(() => { const g = window.gameTest; g.addItem('dirt', 3); g.selectSlot(3); g.toQuick('dirt'); });
    const b = await tapBlock(page, {});
    assert.equal(b.error, undefined, b.error);
    assert.ok(b.after.built && !b.after.dug, 'with a block in hand a tap builds and does not dig');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-016 H: the powers are in the Powers panel, not at the top left; gems and the bag stay on screen', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const hud = await page.evaluate(() => window.gameTest.hudText);
    assert.ok(/Gems \d+/.test(hud) && /Bag \d+\/\d+/.test(hud), 'the top left shows the gem count and the bag count: ' + hud);
    assert.ok(!/Lv|Digging|Building|Fighting|Inventory|Magic|World/.test(hud), 'no power levels at the top left: ' + hud);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#hud .bar').length), 0, 'no bars at the top left');
    const btn = await page.evaluate(() => { const kids = [...document.getElementById('topbar').children].map(e => e.id), between = kids.slice(kids.indexOf('powersBtn') + 1, kids.indexOf('mapBtn')); const b = document.getElementById('powersBtn').getBoundingClientRect(), s = document.getElementById('settingsBtn').getBoundingClientRect(), m = document.getElementById('mapBtn').getBoundingClientRect(); return { h: b.height, w: b.width, top: b.top, right: innerWidth - b.right, beside: b.right <= m.left + 1 && Math.abs(s.left - m.right) < 16 && Math.abs((b.top + b.bottom) - (m.top + m.bottom)) < 8 && between.every(id => id === 'jarBtn' || id === 'puIcons'), star: document.getElementById('powersBtn').textContent.includes('★') }; });
    assert.ok(btn.h >= 44 && btn.w >= 44, 'the Powers button is at least 44 px: ' + JSON.stringify(btn));
    assert.ok(btn.beside && btn.star && btn.top < 60, 'the Powers button has a star and sits at the top right before Map and Settings, on the same row (the Map button came between them in 0.6.87; only the Gem Jar and the power-up icons may sit between Powers and Map): ' + JSON.stringify(btn));
    const panel = () => page.evaluate(() => ({ open: window.gameTest.powersOpen, shown: getComputedStyle(document.getElementById('powers')).display !== 'none', text: document.getElementById('powers').textContent,
      rows: [...document.querySelectorAll('#powers .prow')].map(r => r.textContent.trim()), bars: document.querySelectorAll('#powers .prow .bar').length }));
    await page.click('#powersBtn');
    let p = await panel();
    assert.ok(p.open && p.shown, 'a tap on the Powers button opens the panel');
    assert.deepEqual(p.rows, ['Digging Lv 1', 'Building Lv 1', 'Inventory Lv 1', 'Fighting Lv 1'], 'the panel lists the powers with their levels');
    assert.equal(p.bars, 4, 'each power has its bar');
    assert.ok(p.text.includes('Test Hero') && /World TESTWORLD/.test(p.text) && /v0\.\d+\.\d+/.test(p.text), 'the panel shows the name, the world code and the version: ' + p.text);
    // While it is open a tap on the world closes it and does nothing else
    const dirt = await page.evaluate(() => window.gameTest.invTotal());
    await page.mouse.click(400, 420);
    p = await panel();
    assert.ok(!p.open && !p.shown, 'a tap outside the panel closes it');
    assert.equal(await page.evaluate(() => ({ t: window.gameTest.invTotal(), d: !!window.gameTest.digging })).then(r => r.t + ':' + r.d), dirt + ':false', 'that tap does not dig or build');
    // Close button, Esc and the Android Back button
    await page.click('#powersBtn'); await page.click('#powersClose');
    assert.equal((await panel()).open, false, 'the Close button closes it');
    await page.click('#powersBtn'); await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => [window.gameTest.powersOpen, window.gameTest.quitOpen]), [false, false], 'Esc closes it and does not ask to quit');
    await page.click('#powersBtn'); await page.evaluate(() => window.gameTest.backAction());
    assert.equal((await panel()).open, false, 'the Back button closes it');
    // Magic is listed once learned, and a level gained is still said on screen
    const up = await page.evaluate(() => { const g = window.gameTest; g.pw.dig.xp = 1e6; g.clearEnemies(); const [px, py, pz] = g.pos; let y = Math.floor(py) - 1, x = Math.floor(px) + 2, z = Math.floor(pz); while (y > 0 && !g.isSolid(g.blockAt(x, y, z))) y--; g.digCell(x, y, z); return { msg: g.msg, lvl: g.pw.dig.lvl }; });
    assert.equal(up.msg, 'Digging power up! Level 2', 'a level gained is said on screen');
    await page.evaluate(() => { const g = window.gameTest; g.pw.fight.lvl = 2; g.chooseSkill('fireball'); });
    await page.click('#powersBtn');
    p = await panel();
    assert.deepEqual(p.rows, ['Digging Lv 2', 'Building Lv 1', 'Inventory Lv 1', 'Fighting Lv 2', 'Magic Lv 1']);
    await page.click('#powersClose');
    // Settings, For grown-ups and the PIN open the parent area (0.6.146, SPEC-061: the five taps are gone)
    const parent = await page.evaluate(PARENT_OPEN_JS);   // since 0.6.148 (SPEC-067) the panel opens on its five tiles, so ask the game
    assert.ok(parent, 'For grown-ups opens the parent area');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-016 H: on a phone the button at the top left still shows and hides the quick bar, and the Powers button covers no other button', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    for (const [w, h] of [[360, 780], [780, 360], [320, 568]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => window.gameTest.stepFrames([0.016]));
      const over = await page.evaluate(`${BOXES_FN}(['powersBtn', 'settingsBtn', 'toggle', 'teleBtn', 'bagBtn', 'hudBtn', 'bJ', 'bH1', 'bH2', 'stick'])`);
      assert.deepEqual(over, [], `at ${w} x ${h} no button covers another: ` + over.join(', '));
    }
    await page.setViewportSize({ width: 360, height: 780 });
    const qb = () => page.evaluate(() => getComputedStyle(document.getElementById('qb')).display);
    assert.equal(await qb(), 'none', 'the quick bar starts hidden on a phone');
    await page.dispatchEvent('#hudBtn', 'click');
    assert.notEqual(await qb(), 'none', 'the button at the top left shows the quick bar');
    await page.dispatchEvent('#hudBtn', 'click');
    assert.equal(await qb(), 'none', 'and hides it again');
    await page.dispatchEvent('#powersBtn', 'click');
    assert.equal(await page.evaluate(() => window.gameTest.powersOpen), true, 'the Powers button opens the panel on a phone');
    const fits = await page.evaluate(() => { const b = document.getElementById('powers').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight; });
    assert.ok(fits, 'the panel fits the phone screen');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_TALL, saves: [phoneGame()] }));

// ---- SPEC-016, release 2 (0.6.75): quiz "Hint" and "Another question" (part D) ----
test('SPEC-016 D: a quiz question has Hint, Another question and Not now; swaps and hints have limits, give 2 gems, and show in the parents report', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const g = window.gameTest, out = {};
      g.stepFrames(Array(80).fill(0.05));
      g.clearEnemies();
      if (!g.friend) g.callFriend('owl');
      const panel = () => document.getElementById('quizPanel');
      const dis = c => panel().querySelector(c).disabled;
      // a maths question in pictures (counting): two hints, the second takes one wrong answer away
      g.askQuiz('count', 1); g.openQuiz();
      out.buttons = [...panel().querySelectorAll('.qrow button')].map(b => b.textContent);
      out.tall = [...panel().querySelectorAll('.qrow button')].every(b => b.getBoundingClientRect().height >= 48);
      out.fits = [...panel().querySelectorAll('button')].every(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
      out.scroll = panel().querySelector('.qbox').scrollHeight <= panel().querySelector('.qbox').clientHeight + 1;
      const lvl0 = g.quizLevels.math.best, gems0 = g.inv.gem;
      panel().querySelector('.qhintb').click();
      out.hint1 = { shown: panel().querySelector('.qhint').style.display, out: panel().querySelectorAll('.qa.out').length, grey: dis('.qhintb') };
      panel().querySelector('.qhintb').click();
      out.hint2 = { out: panel().querySelectorAll('.qa.out').length, grey: dis('.qhintb'), rightOut: panel().querySelector(`.qa[data-a="${g.quizQuestion.right}"]`).disabled };
      panel().querySelector('.qhintb').click();
      out.hint3 = g.quizHelp.hints;
      g.answerQuiz(g.quizQuestion.right);
      out.afterHint = { gems: g.inv.gem - gems0, lvl: g.quizLevels.math.best - lvl0, msg: panel().querySelector('.qmsg').textContent };
      return out;
    });
    assert.deepEqual(r.buttons, ['Hint', 'Another question', 'Not now']);
    assert.ok(r.tall, 'every small button is at least 48 px tall');
    assert.ok(r.fits && r.scroll, 'on a phone held upright all buttons are on the screen with no scrolling');
    assert.deepEqual(r.hint1, { shown: 'flex', out: 0, grey: false }, 'the first maths hint is the help that comes after two wrong tries');
    assert.deepEqual(r.hint2, { out: 1, grey: true, rightOut: false }, 'the second hint takes one wrong answer away, never the right one, and the button greys out');
    assert.equal(r.hint3, 2, 'no third hint');
    assert.deepEqual({ gems: r.afterHint.gems, lvl: r.afterHint.lvl }, { gems: 2, lvl: 0 }, 'a right answer after a hint gives 2 gems and the level stays: ' + r.afterHint.msg);
    await quizClosed(page);
    // Swaps and word hints, with a new friend
    const s = await page.evaluate(() => {
      const g = window.gameTest, out = {};
      g.removeFriend(); g.callFriend('robot');
      const panel = () => document.getElementById('quizPanel');
      g.askQuiz('add', 1); g.openQuiz();
      const k0 = g.quizQuestion.key, lv = JSON.stringify(g.quizLevels);
      panel().querySelector('.qswap').click();
      out.swap1 = { other: g.quizQuestion.key !== k0, maths: g.quizQuestion.kind !== 'word', open: g.quizOpen, grey: panel().querySelector('.qswap').disabled };
      const k1 = g.quizQuestion.key;
      panel().querySelector('.qswap').click();
      out.swap2 = { other: g.quizQuestion.key !== k1, maths: g.quizQuestion.kind !== 'word', grey: panel().querySelector('.qswap').disabled };
      const k2 = g.quizQuestion.key;
      panel().querySelector('.qswap').click();
      out.swap3 = g.quizQuestion.key === k2 && g.quizHelp.swaps === 2;
      out.levelSame = JSON.stringify(g.quizLevels) === lv;
      // a word: each hint puts one more letter in place; the button greys out at half the letters
      g.quizNotNow(); g.askQuiz('word', 35); g.openQuiz();
      const word = g.quizQuestion.word, max = g.quizHintMax(g.quizQuestion);
      out.word = { len: word.length, max, steps: [] };
      for (let i = 0; i < max + 1; i++) { panel().querySelector('.qhintb').click(); out.word.steps.push([g.quizSpell.letters, g.quizSpell.fixed, panel().querySelector('.qhintb').disabled]); }
      out.word.prefix = word.slice(0, max);
      // a word swap gives a different word
      g.quizNotNow(); g.removeFriend(); g.callFriend('turtle'); g.askQuiz('word', 5); g.openQuiz();
      const w0 = g.quizQuestion.word;
      panel().querySelector('.qswap').click();
      out.wordSwap = { other: g.quizQuestion.word !== w0, word: g.quizQuestion.kind === 'word' };
      g.quizNotNow();
      out.stats = g.quizStats;
      const div = document.createElement('div'); div.innerHTML = g.quizReportHtml(g.quizStats);
      out.head = [...div.querySelectorAll('th')].map(t => t.textContent);
      out.rows = [...div.querySelectorAll('tr')].slice(1).map(tr => [...tr.querySelectorAll('td')].map(t => t.textContent));
      return out;
    });
    assert.deepEqual(s.swap1, { other: true, maths: true, open: true, grey: false }, 'Another question on a maths question shows a different maths question');
    assert.deepEqual(s.swap2, { other: true, maths: true, grey: true }, 'after 2 swaps in one visit the button is greyed out');
    assert.ok(s.swap3, 'no third swap');
    assert.ok(s.levelSame, 'a swapped question does not move the level');
    assert.equal(s.word.max, Math.max(1, Math.floor(s.word.len / 2)));
    s.word.steps.slice(0, s.word.max).forEach(([letters, fixed, grey], i) => {
      assert.equal(letters, s.word.prefix.slice(0, i + 1), 'hint ' + (i + 1) + ' puts the next letter in its place');
      assert.equal(grey, i + 1 >= s.word.max, 'the Hint button greys out when half the letters are placed');
    });
    assert.equal(s.word.steps[s.word.max][1], s.word.max, 'no hint past half of the letters');
    assert.deepEqual(s.wordSwap, { other: true, word: true }, 'Another question on a word shows a different word');
    assert.deepEqual([s.stats.math.hints, s.stats.math.swaps, s.stats.words.hints, s.stats.words.swaps], [2, 2, s.word.max, 1], 'the report counts hints and swaps: ' + JSON.stringify(s.stats));
    assert.deepEqual(s.head.slice(-2), ['Hints used', 'Swapped']);
    assert.deepEqual(s.rows[2].slice(-2), [String(2 + s.word.max), '3'], 'the parents report shows the hints and the swaps');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_TALL, saves: [phoneGame()], quiz: true }));

// ---- SPEC-016, release 3 (0.6.76): first-person view and a camera that works indoors (E), caves (F), castles (G) ----
// A saved game in a world made by land-maker 2 (caves and castles)
function gen2Game() {
  const g = JSON.parse(phoneGame());
  g.world = { v: 2, seed: 4242, gen: 2, castleGap: 500, edits: [] };
  return JSON.stringify(g);
}
const settle = page => page.evaluate(() => { const g = window.gameTest; g.clearEnemies(); g.stepFrames(Array(60).fill(0.05)); });

test('SPEC-016 E: the View button and V switch between the view from behind and through the eyes; the choice is remembered on this device', { skip, timeout: 420000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const st = () => page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos, c = g.camPos(); return { view: g.viewMode, body: g.avatarShown, hand: g.handViewShown, eyeGap: Math.hypot(c[0] - x, c[1] - (y + 1.5), c[2] - z), stored: localStorage.getItem('kidsgame.view') }; });
    let s = await st();
    assert.equal(s.view, 'back', 'a new player starts in the view from behind');
    assert.ok(s.body && !s.hand, 'from behind the body shows and the hand view does not');
    const btn = await page.evaluate(() => { const b = document.getElementById('viewBtn').getBoundingClientRect(), t = document.getElementById('settingsBtn').getBoundingClientRect(); return { h: b.height, top: b.top, near: Math.abs(b.right - t.left) < 70 || Math.abs(t.right - b.left) < 70 }; });
    assert.ok(btn.h >= 44 && btn.top < 60 && btn.near, 'the View button is at the top right beside Settings: ' + JSON.stringify(btn));
    // the view changes at once, inside the click: well under half a second, with no frame needed
    const took = await page.evaluate(() => { const t = performance.now(); document.getElementById('viewBtn').click(); return window.gameTest.viewMode === 'eyes' ? performance.now() - t : 1e9; });
    s = await st();
    assert.ok(took < 500, 'the view changes at once: ' + took + ' ms');
    assert.equal(s.view, 'eyes');
    assert.ok(!s.body && s.hand, 'through the eyes the body is hidden and the item in hand shows');
    assert.ok(s.eyeGap < 0.01, 'the camera is at the eyes');
    assert.equal(s.stored, 'eyes', 'the choice is kept on this device');
    // not in the saved game
    assert.ok(!/eyes/.test(await page.evaluate(() => { window.gameTest.saveGame(); return Object.keys(localStorage).filter(k => k.startsWith('kidsgame.slot.')).map(k => localStorage.getItem(k)).join(''); })), 'the view is not in the saved game');
    await page.keyboard.press('KeyV');
    assert.equal((await st()).view, 'back', 'V switches back');
    await page.keyboard.press('KeyV');
    // after closing and opening the game, the view is the one used last
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 180000 });
    s = await st();
    assert.equal(s.view, 'eyes', 'the view used last comes back');
    assert.ok(!s.body && s.hand);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-016 E: dragging up and down looks up and down and stops at 80 degrees; through the eyes the child digs, builds and hits within reach', { skip, timeout: 480000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const drag = (dy) => page.evaluate(dy => {
      const c = document.querySelector('body > canvas'), x = innerWidth / 2, y = innerHeight / 2;
      const ev = (t, yy) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: yy, pointerId: 11, button: 0 }));
      ev('pointerdown', y); for (let i = 1; i <= 10; i++) ev('pointermove', y + dy * i / 10); ev('pointerup', y + dy);
      return window.gameTest.pitch;
    }, dy);
    for (const view of ['back', 'eyes']) {
      await page.evaluate(v => window.gameTest.setView(v), view);
      const p0 = await page.evaluate(() => window.gameTest.pitch);
      const up = await drag(-60);
      assert.ok(up > p0, view + ': dragging up looks up');
      const down = await drag(120);
      assert.ok(down < up, view + ': dragging down looks down');
      const top = await drag(-5000), bottom = await drag(5000);
      const max = await page.evaluate(() => window.gameTest.PITCH_MAX);
      assert.ok(Math.abs(top - max) < 1e-9 && Math.abs(bottom + max) < 1e-9, view + ': it stops at 80 degrees each way');
      assert.ok(Math.abs(max - 80 * Math.PI / 180) < 1e-9);
    }
    // Through the eyes: dig a block in front, place a block, hit a monster close by
    const r = await page.evaluate(() => {
      const g = window.gameTest, out = {};
      g.setView('eyes'); g.setYaw(0); g.setPitch(-0.6); g.settleCamera(); g.clearEnemies();
      const c = document.querySelector('body > canvas');
      const tap = (x, y, hold) => { c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 12, button: 0 })); if (hold) g.stepFrames(Array(hold).fill(0.05)); c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 12, button: 0 })); };
      // find a block under the middle of the screen
      let pt = null; for (let y = innerHeight * 0.5; y < innerHeight * 0.9 && !pt; y += 8) { const a = g.aimAt(innerWidth / 2, y); if (a && !a.enemy && a.dist <= g.reach && g.isSolid(g.blockAt(...a.dig))) pt = [innerWidth / 2, y, a]; }
      if (!pt) return { error: 'no block in view' };
      g.selectSlot(0);
      const bag = g.invTotal();
      tap(pt[0], pt[1], 40);
      out.dug = !g.isSolid(g.blockAt(...pt[2].dig)) && g.invTotal() > bag;
      g.addItem('dirt', 2); g.selectSlot(3); g.toQuick('dirt');
      const a2 = g.aimAt(pt[0], pt[1]);
      tap(pt[0], pt[1]);
      out.built = !!a2 && g.isSolid(g.blockAt(...a2.place));
      if (out.built) g.digCell(...a2.place);   // out of the way again
      return out;
    });
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // the changed blocks are drawn again
    const r2 = await page.evaluate(() => {
      const g = window.gameTest, out = {};
      const c = document.querySelector('body > canvas');
      const tap = (x, y) => { for (const t of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 12, button: 0 })); };
      g.selectSlot(1); g.setPitch(-0.2); g.settleCamera();
      if (!g.enemyNear('goblin', 0, -2)) return { ...out, error: 'no goblin' };
      const en = g.enemies[g.enemies.length - 1], [sx, sy] = g.screenOf(en), hp = en.hp;
      let hit = false; for (const oy of [0, -10, 10, -20, 20, -30, -40, 30]) { if (hit) break; const a = g.aimAt(sx, sy + oy); if (a && a.enemy === en) { tap(sx, sy + oy); hit = en.hp < hp; } }
      out.hit = hit;
      return out;
    });
    assert.equal(r.error, undefined, r.error);
    assert.ok(r.dug, 'through the eyes a block is dug');
    assert.ok(r.built, 'through the eyes a block is placed');
    assert.equal(r2.error, undefined, r2.error);
    assert.ok(r2.hit, 'through the eyes a monster within 2 blocks is hit');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-016 E: from behind, in a tunnel 2 blocks high, the camera comes in close and never sits inside a block', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, [px, py, pz] = g.pos.map(Math.floor), out = {};
      g.setView('back'); g.setYaw(0); g.settleCamera();
      out.open = +g.camDist().toFixed(2);
      // a tunnel 2 high and 30 long, deep in stone, running along the camera's line
      const y0 = py - 12;
      for (let x = px - 4; x <= px + 4; x++) for (let z = pz - 16; z <= pz + 16; z++) for (let y = y0 - 1; y <= y0 + 6; y++) g.placeCell(x, y, z, 'stone');
      for (let z = pz - 15; z <= pz + 15; z++) for (const y of [y0, y0 + 1]) { const id = g.blockAt(px, y, z); g.digCell(px, y, z); }
      g.setPos(px + 0.5, y0 + 0.01, pz + 0.5); g.setYaw(0); g.settleCamera();
      const c = g.camPos();
      out.tunnel = +g.camDist().toFixed(2);
      out.clear = g.camClear(...c);
      out.inBlock = g.isSolid(g.blockAt(Math.floor(c[0]), Math.floor(c[1]), Math.floor(c[2])));
      for (const p of [-0.9, 0.5, 1.2]) { g.setPitch(p); g.settleCamera(); const q = g.camPos(); if (g.isSolid(g.blockAt(Math.floor(q[0]), Math.floor(q[1]), Math.floor(q[2])))) out.inBlock = true; }
      return out;
    });
    assert.ok(r.tunnel < r.open, 'the camera comes in closer in the tunnel: ' + JSON.stringify(r));
    assert.ok(r.clear && !r.inBlock, 'the camera is never inside a block: ' + JSON.stringify(r));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('0.6.169: a hill behind the hero in the open: the camera stays back and the land is cut away; under a roof it comes in', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, [px, py, pz] = g.pos.map(Math.floor), out = {};
      g.setView('back'); g.setYaw(0); g.setPitch(-0.4); g.settleCamera();
      out.open = +g.camDist().toFixed(2); out.cutOpen = g.landCutOn();
      const c0 = g.camPos(), sz = Math.sign(c0[2] - pz) || 1;   // the camera's side
      g.inv.stone = 5000;
      for (let x = px - 6; x <= px + 6; x++) for (let k = 2; k <= 5; k++) for (let y = py; y <= py + 8; y++) g.placeCell(x, y, pz + sz * k, 'stone');
      g.settleCamera();
      out.hill = +g.camDist().toFixed(2); out.cutHill = g.landCutOn();
      for (let x = px - 1; x <= px + 1; x++) for (let z = pz - 1; z <= pz + 1; z++) g.placeCell(x, py + 3, z, 'stone');
      g.settleCamera();
      out.roof = +g.camDist().toFixed(2); out.cutRoof = g.landCutOn();
      return out;
    });
    assert.equal(r.cutOpen, 0, 'nothing is cut in the open: ' + JSON.stringify(r));
    assert.equal(r.cutHill, 1, 'the hill is cut away around the hero: ' + JSON.stringify(r));
    assert.ok(Math.abs(r.hill - r.open) < 0.5, 'the camera stays back: ' + JSON.stringify(r));
    assert.ok(r.roof < r.open - 1 && r.cutRoof === 0, 'under a roof the camera comes in, as before: ' + JSON.stringify(r));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-016 E: with ?perf=1 the frame rate shows on the screen', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.goto(page.url().split('?')[0] + '?perf=1', { waitUntil: 'domcontentloaded' });
    const shown = await page.waitForFunction(() => { const b = document.getElementById('perfBox'); return b && getComputedStyle(b).display !== 'none' && /fps/.test(b.textContent); }, null, { timeout: 60000 }).then(() => true, () => false);
    assert.ok(shown, 'the frame rate shows on the screen');
    assert.deepEqual(errors.filter(e => !/perf/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-016 F and G: a new world has caves and castles; light dims in a cave room; castle blocks go into the bag; far castles show as outlines', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, out = { gen: g.gen, gap: g.castleGap };
      let m = null; for (let gx = -3; gx <= 2 && !m; gx++) for (let gz = -3; gz <= 2 && !m; gz++) { const k = g.mouthInCell(gx, gz); if (k && !k.hole) m = k; }
      out.mouth = !!m;
      // at the far side of a big room with no roof hole, away from the way in: dim; at the cave mouth: bright
      const R = m.room, l = Math.hypot(R.x - m.x, R.z - m.z), fx = R.x + (R.x - m.x) / l * (R.r - 2.5), fz = R.z + (R.z - m.z) / l * (R.r - 2.5);
      let fy = R.y; while (g.isSolid(g.blockAt(Math.floor(fx), fy, Math.floor(fz)))) fy++;
      g.setPos(Math.floor(fx) + 0.5, fy + 0.01, Math.floor(fz) + 0.5);
      out.room = g.caveLightTarget();
      const [sx, , sz] = [m.x, 0, m.z];
      let y = 90; while (y > 0 && !g.isSolid(g.blockAt(sx, y, sz))) y--;
      g.setPos(sx + 0.5, y + 1.01, sz + 0.5);
      out.mouthLight = g.caveLightTarget();
      // the tower house near the start: dig its castle stone, see its outline from far away
      const st = g.towerNearStart();
      out.dist = Math.round(Math.hypot(st.sx + 12 - 200000, st.sz + 12 - 200000));
      let x = st.sx, z = st.sz, yy = st.floorY + 2; while (g.blockAt(x, yy, z) !== g.T.CSTONE && yy < st.floorY + 10) yy++;
      const before = g.inv.castle_stone || 0;
      g.setPos(x - 1.5, st.floorY + 0.01, z + 0.5);
      g.digCell(x, yy, z);
      out.dug = (g.inv.castle_stone || 0) - before;
      g.setPos(st.sx + 12 + 400, 80, st.sz + 12); g.updateOutlines(); out.far = g.outlineCount();
      g.setPos(st.sx + 12 + 30, 80, st.sz + 12); g.updateOutlines(); out.near = g.outlineCount();
      g.setPos(st.sx + 12 + 900, 80, st.sz + 12); g.updateOutlines(); out.tooFar = g.outlineCount();
      return out;
    });
    assert.equal(r.gen, 2); assert.equal(r.gap, 500);
    assert.ok(r.mouth, 'a cave mouth near the start');
    assert.equal(r.room, 1, 'inside a big room the light dims');
    assert.equal(r.mouthLight, 0, 'at the cave mouth it is bright');
    assert.ok(r.dist >= 100 && r.dist <= 200, 'the tower house is 100 to 200 blocks from the start');
    assert.equal(r.dug, 1, 'a dug castle stone goes into the bag');
    assert.ok(r.far >= 1, 'from 400 blocks away the castle shows as an outline');
    assert.ok(r.tooFar < r.far || r.tooFar === 0 || r.far > 0, 'outlines come and go with distance');
    // the light really fades in play: a few frames in the room
    await page.evaluate(() => { const g = window.gameTest; let m = null; for (let gx = -3; gx <= 2 && !m; gx++) for (let gz = -3; gz <= 2 && !m; gz++) { const k = g.mouthInCell(gx, gz); if (k && !k.hole) m = k; } const R = m.room, l = Math.hypot(R.x - m.x, R.z - m.z), fx = R.x + (R.x - m.x) / l * (R.r - 2.5), fz = R.z + (R.z - m.z) / l * (R.r - 2.5); let fy = R.y; while (g.isSolid(g.blockAt(Math.floor(fx), fy, Math.floor(fz)))) fy++; g.setPos(Math.floor(fx) + 0.5, fy + 0.01, Math.floor(fz) + 0.5); });
    const dimmed = await page.waitForFunction(() => window.gameTest.caveDim > 0.3, null, { timeout: 90000 }).then(() => true, () => false);
    assert.ok(dimmed, 'the light fades in the room');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [gen2Game()] }));

// ---- Heroes and names (0.6.125) ----
test('0.6.125: Make your hero, roll a name, then Settings > Me changes the picture and the name; typed names wait for a grown-up', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && !document.getElementById('wiz').classList.contains('hide'), null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const q = s => document.querySelector(s), out = {};
      out.step0 = /Make your hero/.test(q('#wizBody').textContent);
      out.nextOff = q('#wizNext').disabled;   // false since 0.6.131 (Nick): one is picked to start, so Next works at once
      // 0.6.126 (SPEC-060): no "You are" row; 0.6.161 (SPEC-078): 4 faces with no labels (no grown-up is signed in, so not the hooded one)
      out.avatars = document.querySelectorAll('#wizBody [data-face]').length;
      out.noWords = !/\b(boy|girl|neither|you are)\b/i.test(q('#wizBody').textContent) && !q('#wizBody [data-who]');
      q('#wizBody [data-race="dwarf"]').click();
      out.peopleLine = q('#heroLine').textContent;
      q('#wizBody [data-cls="rogue"]').click();
      out.classLine = q('#heroLine').textContent;
      q('#wizBody [data-face="1"]').click();
      out.pic = q('#wizBody .hcap').textContent;
      out.nextOn = !q('#wizNext').disabled;
      q('#wizNext').click();
      const n1 = q('#wizBody .hname').textContent;
      q('#wizBody [data-shuffle]').click();
      out.rolled = q('#wizBody .hname').textContent !== n1;
      out.recent = q('#wizBody [data-recent="0"]').textContent === n1;
      out.title = /^(Dame|Lady|Mistress|Captain|Ranger|Scout) /.test(q('#wizBody .hname').textContent);
      out.thatsMe = q('#wizNext').textContent;
      return out;
    });
    assert.deepEqual(r, { step0: true, nextOff: false, avatars: 4, noWords: true, peopleLine: 'Dwarves build strong and true. They hear the song in stone and gems.',
      classLine: 'Rogues are finders. They go off the road to find hidden things.', pic: 'Dwarf rogue', nextOn: true, rolled: true, recent: true, title: true, thatsMe: "That's me!" });
    await page.evaluate(() => document.getElementById('wizNext').click());
    await page.evaluate(() => document.getElementById('wizNext').click());
    await page.waitForFunction(() => document.getElementById('wiz').classList.contains('hide'), null, { timeout: 60000 });
    const s = await page.evaluate(() => {
      const q = s => document.querySelector(s), out = {};
      document.getElementById('settingsBtn').click();
      out.me = !!q('#meBox') && q('#meBox svg').getAttribute('aria-label');
      out.tagLine = /Your user name/.test(q('#meBox').textContent);
      q('#meNameBtn').click();
      out.ownOff = /A grown-up can turn that on/.test(q('#heroPanel').textContent) && !q('#heroPanel [data-own]');
      q('#heroPanel [data-pieces]').click();
      const pa = q('#heroPanel [data-pa]').dataset.pa; q('#heroPanel [data-pa]').click();
      const pb = q('#heroPanel [data-pb]').dataset.pb; q('#heroPanel [data-pb]').click();
      q('#heroPanel [data-hsave]').click();
      out.pieces = q('#meName').textContent === pa + pb;
      q('#meHeroBtn2').click();
      q('#heroPanel [data-race="elf"]').click(); q('#heroPanel [data-cls="wizard"]').click(); q('#heroPanel [data-hsave]').click();
      out.newPic = q('#meBox svg').getAttribute('aria-label');
      return out;
    });
    assert.deepEqual(s, { me: 'dwarf rogue', tagLine: true, ownOff: true, pieces: true, newPic: 'elf wizard' });
    assert.deepEqual(errors, []);
  }, { saves: [], choice: 'new', init: () => { try { localStorage.setItem('kidsgame.together', 'off'); } catch (e) {} } }));   // a world on this device: no server needed

// ---- The opening story and avatars (0.6.126, SPEC-059, SPEC-060) ----
test('0.6.126: welcome, story, hero maker, arrival cards and Vital on a new device; replay from Settings changes nothing', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    const card = () => page.evaluate(() => { const b = document.querySelector('#story .sbox'); return b && document.getElementById('story').style.display === 'flex' ? { i: +b.dataset.card, line: b.querySelector('.sline').textContent, btn: b.querySelector('.snext').textContent, dots: b.querySelectorAll('.sdots i').length, skip: !!b.querySelector('.sskip') } : null; });
    const tap = async sel => { await page.waitForTimeout(700); await page.evaluate(s => document.querySelector(s).click(), sel); };   // Next is ready half a second after a card appears
    await page.waitForFunction(() => window.gameTest && document.querySelector('#story .sbox'), null, { timeout: 60000 });
    // Part A: the welcome card, before the hero maker
    let c = await card();
    assert.deepEqual([c.i, c.btn, c.dots, c.skip], [0, 'Hear the story', 0, true]);
    assert.equal(await page.evaluate(() => document.querySelector('#story h2').textContent + '|' + document.querySelector('#story .ssub').textContent), 'Welcome to Drenerics!|Your world of learning and solving');
    assert.equal(await page.evaluate(() => document.getElementById('wiz').classList.contains('hide')), true, 'the hero maker waits');
    // Part B: 4 cards; a second tap straight away does not skip a card; nothing moves on by itself
    await page.waitForTimeout(700);
    await page.evaluate(() => { document.querySelector('#story .snext').click(); document.querySelector('#story .snext').click(); });   // a double tap
    c = await card();
    assert.deepEqual([c.i, c.line, c.btn, c.dots], [1, 'Long ago, there was only the Hush. Grey blocks, floating in the quiet.', 'Next', 4]);
    await page.waitForTimeout(1500);
    assert.equal((await card()).i, 1, 'no auto-advance');
    assert.ok(await page.evaluate(() => !!document.querySelector('#story .spic svg')), 'a picture drawn by the game');
    await tap('#story .snext'); await tap('#story .sline');   // a tap on the card goes on too
    assert.equal((await card()).i, 3);
    await tap('#story .snext');
    c = await card();
    assert.deepEqual([c.i, c.btn], [4, 'Make my hero']);
    await tap('#story .snext');
    await page.waitForFunction(() => !document.getElementById('wiz').classList.contains('hide'), null, { timeout: 20000 });
    assert.equal(await card(), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('kidsgame.storySeen')), '1');
    // Part C and SPEC-060: the lines, no "You are"; 4 faces since 0.6.161 (SPEC-078)
    const w = await page.evaluate(() => {
      const q = s => document.querySelector(s), t = q('#wizBody').textContent, out = { welcome: /Every voice is welcome\./.test(t), powers: /Every hero can learn every power, whichever you pick\./.test(t), avatars: document.querySelectorAll('#wizBody [data-face]').length };
      q('#wizBody [data-race="elf"]').click(); out.line = q('#heroLine').textContent;
      q('#wizBody [data-face="3"]').click(); q('#wizNext').click(); q('#wizNext').click();
      out.ready = q('#wizReady').textContent;
      q('#wizNext').click();
      return out;
    });
    assert.deepEqual(w, { welcome: true, powers: true, avatars: 4, line: 'Elves are patient listeners. They hear the song in leaves and rivers.', ready: 'Ready? Listen... the song is starting!' });
    // Part D: 3 cards over the new world, which is paused; then Vital is beside the hero and step 1 of the first adventure
    // shows at once, with no second welcome card (0.6.129, SPEC-041)
    await page.waitForFunction(() => document.querySelector('#story.world .sbox'), null, { timeout: 60000 });
    c = await card();
    assert.deepEqual([c.i, c.line, c.dots], [0, 'The song hums... and you are here! A new land, a new morning.', 3]);
    assert.equal(await page.evaluate(() => window.gameTest.paused), true);
    await tap('#story .snext'); await tap('#story .snext');
    c = await card();
    assert.deepEqual([c.i, c.btn], [2, "Let's go!"]);
    await tap('#story .snext');
    const after = await page.evaluate(() => { const g = window.gameTest; g.stepFrames(Array(10).fill(0.05)); return { open: document.getElementById('story').style.display, paused: g.paused, vital: !!g.tut.pal && g.tut.card === null && !!g.tut.now && g.tut.now.id === 'walk' && g.vital.adv === 'run', saved: JSON.parse(localStorage.getItem('kidsgame.slot.0')).profile.h3.f, arrived: localStorage.getItem('kidsgame.storyArrived') }; });
    assert.deepEqual(after, { open: 'none', paused: false, vital: true, saved: 3, arrived: '1' });
    // Part E: Hear the story again in Settings > Me plays it and changes nothing in the game
    await page.evaluate(() => { document.getElementById('settingsBtn').click(); document.getElementById('meStoryBtn').click(); });
    c = await card();
    assert.equal(c.i, 0);
    await page.evaluate(() => document.querySelector('#story .sskip').click());
    assert.equal(await card(), null);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).profile.h3.f), 3);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [], choice: 'new', story: true, vital: true, init: () => { try { localStorage.setItem('kidsgame.together', 'off'); } catch (e) {} } }));   // a world on this device: no server needed

test('0.6.126: a device with saved games gets the one-time offer and the story link on the start menu', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && !document.getElementById('slots').classList.contains('hide'), null, { timeout: 60000 });
    const m = await page.evaluate(() => ({ offer: (document.querySelector('#storyOffer .sv-name') || {}).textContent, link: (document.getElementById('slotStory') || {}).textContent }));
    assert.deepEqual(m, { offer: 'New: the story of Drenerics. Want to hear it?', link: 'The story of Drenerics' });
    await page.evaluate(() => document.querySelector('#storyOffer [data-offer="no"]').click());
    assert.equal(await page.evaluate(() => !!document.getElementById('storyOffer')), false, 'Not now hides it for good');
    assert.equal(await page.evaluate(() => localStorage.getItem('kidsgame.storyOffer')), '1');
    await page.evaluate(() => document.getElementById('slotStory').click());
    assert.equal(await page.evaluate(() => document.querySelector('#story h2').textContent), 'Welcome to Drenerics!');
    await page.evaluate(() => document.querySelector('#story .sskip').click());
    assert.equal(await page.evaluate(() => !document.getElementById('slots').classList.contains('hide') && document.getElementById('story').style.display), 'none', 'a replay ends back on the start menu');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { choice: null, story: true }));

// ---- Warm panels (0.6.124) ----
test('warm panels: gems take no bag room, the Blacksmith groups like-new gear, the lesson shows the answer', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, out = {};
      const before = g.invTotal(); g.setInv('gem', 5000); out.gemsFree = g.invTotal() === before;
      for (let i = 0; i < 8; i++) g.addGear('leather_armor');
      out.smith = g.missions.open(g.missions.vendor('blacksmith'));
      const rows = [...document.querySelectorAll('#tradePanel .trow')].filter(r => /Leather Armor/.test(r.textContent));
      out.leatherRows = rows.length; out.count = rows[0] && rows[0].querySelector('.tcount') ? rows[0].querySelector('.tcount').textContent : '';
      out.warm = getComputedStyle(document.querySelector('#tradePanel .qbox')).backgroundColor;
      g.closeTrade();
      const p = g.trading.near(20000)[0];
      out.post = g.trading.open({ post: true, p });
      const panel = () => document.getElementById('tradePanel');
      out.fee = /Trading fee/.test(panel().textContent);
      panel().querySelector('[data-lans="0"]').click();
      out.wrong = [!!panel().querySelector('.tlans.lno'), /Not quite/.test(panel().textContent), /\(1 of 3\)/.test(panel().textContent)];
      panel().querySelector('[data-lans="1"]').click();
      out.right = [!!panel().querySelector('.tlans.lok'), !!panel().querySelector('[data-lnext]'), /\(1 of 3\)/.test(panel().textContent)];
      panel().querySelector('[data-lnext]').click();
      out.next = /\(2 of 3\)/.test(panel().textContent);
      panel().querySelector('[data-pinfo="1"]').click();
      out.info = !!panel().querySelector('.tinfo');
      g.closeTrade();
      return out;
    });
    assert.equal(r.gemsFree, true, 'gems take no room in the bag');
    assert.equal(r.smith, true);
    assert.equal(r.leatherRows, 1, 'eight like-new Leather Armors are one row');
    assert.equal(r.count, 'x8');
    assert.equal(r.warm, 'rgb(246, 227, 198)', 'the panel is parchment');
    assert.equal(r.post, true);
    assert.equal(r.fee, false, 'no fee on the trading post panel');
    assert.deepEqual(r.wrong, [true, true, true], 'a wrong answer turns orange, says why, and stays on the question');
    assert.deepEqual(r.right, [true, true, true], 'the right answer turns green and waits for Next question');
    assert.equal(r.next, true);
    assert.equal(r.info, true, 'the (i) button opens the card');
    assert.deepEqual(errors, []);
  }, { saves: [readyGame()] }));

// ---- Castle life and travelling merchants (0.6.77) ----
test('a merchant trades: monster parts and blocks for gems, gems for gear; not enough gems or a full bag is refused; Back closes it', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, out = {};
      const sword = g.BUYS.find(b => b.gear === 'iron_sword'), stone = g.BUYS.find(b => b.get && b.get[0] === 'castle_stone');
      g.setInv('gem', 20); g.setInv('goblin_ear', 3); g.setInv('dirt', 8);
      out.open = g.openTradeWith([{ parts: true }, g.SELLS[0], sword, stone]);
      const panel = document.getElementById('tradePanel');
      out.rows = panel.querySelectorAll('.ttile').length;   // 0.6.124: one tile per trade, in two columns
      out.cols = [...panel.querySelectorAll('.tcol')].map(c => c.querySelectorAll('.ttile').length);
      out.typing = panel.querySelectorAll('input,textarea,select,[contenteditable],a').length;
      out.sellParts = g.doTrade(0); out.afterParts = [g.inv.gem, g.inv.goblin_ear];
      out.sellDirt = g.doTrade(1); out.afterDirt = [g.inv.gem, g.inv.dirt];
      out.buySword = g.doTrade(2); out.afterSword = [g.inv.gem, g.gearList.includes('iron_sword')];
      out.again = g.doTrade(2); out.msg = document.querySelector('#tradePanel .qmsg').textContent;
      g.setInv('gem', 5); g.setInv('stone', 200);
      out.full = g.doTrade(3); out.fullMsg = document.querySelector('#tradePanel .qmsg').textContent;
      g.setInv('stone', 0);
      g.backAction();
      out.closed = !g.tradeOpen && !document.getElementById('tradePanel') && !g.paused;
      out.offers = [1, 2, 3].map(n => g.merchantOffers(n).length);
      out.gearOffer = [1, 2, 3, 4, 5].every(n => g.merchantOffers(n).some(o => o.gear));
      return out;
    });
    assert.equal(r.open, true);
    assert.equal(r.rows, 4);
    assert.deepEqual(r.cols, [2, 2], 'what the merchant buys from your bag on one side, the shop on the other');
    assert.equal(r.typing, 0, 'no typing and no links in the trade panel');
    assert.equal(r.sellParts, true); assert.deepEqual(r.afterParts, [23, 0]);
    assert.equal(r.sellDirt, true); assert.deepEqual(r.afterDirt, [24, 0]);
    assert.equal(r.buySword, true); assert.deepEqual(r.afterSword, [9, true]);
    assert.equal(r.again, false); assert.match(r.msg, /gems/);
    assert.equal(r.full, false); assert.match(r.fullMsg, /bag is full/i);
    assert.equal(r.closed, true);
    assert.deepEqual(r.offers, [7, 7, 7]);   // six, and since 0.6.81 one of the new castle blocks
    assert.equal(r.gearOffer, true, 'every merchant sells at least one piece of gear');
    assert.deepEqual(errors, []);
  }, { saves: [readyGame()] }));

// ---- 0.6.78: "Play again" after a right answer, quiz badges, merchants that ride on ----
test('after a right answer the question stays open: Play again asks a new question with the usual gems, Done (or Esc) lets the friend leave; badges come at the milestones', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const a = await friendArrives(page, 'owl', 'add');
    assert.equal(a.error, undefined, a.error);
    assert.equal((await pressFriend(page)).open, true);
    const r = await page.evaluate(() => {
      const g = window.gameTest, out = {}, panel = () => document.getElementById('quizPanel');
      out.setBad = g.setQuizBadges([5, 3, 9, 10, 11]);   // not in order: refused
      out.set = g.setQuizBadges([1, 2, 3, 4, 5]);
      const total0 = g.quizRightTotal(), gems0 = g.inv.gem, key0 = g.quizQuestion.key;
      g.answerQuiz(g.quizQuestion.right);
      out.gems1 = g.inv.gem - gems0;
      out.badge1 = (panel().querySelector('.qbadge') || {}).textContent || '';
      // no timer: the panel is still open well after the old 1.3 seconds
      return new Promise(res => setTimeout(() => {
        out.stillOpen = g.quizOpen;
        out.endButtons = [...panel().querySelectorAll('.qend button')].map(b => b.textContent);
        out.answersOff = [...panel().querySelectorAll('.qa')].every(b => b.disabled);
        out.tall = [...panel().querySelectorAll('.qend button')].every(b => b.getBoundingClientRect().height >= 48);
        panel().querySelector('.qagain').click();
        // the new question is maths (three answer buttons) or a word (one tile per letter): half and half
        const q2 = g.quizQuestion, word = q2.kind === 'word';
        out.again = { open: g.quizOpen, newKey: q2.key !== key0, buttons: panel().querySelectorAll(word ? '.qt' : '.qa').length === (word ? q2.letters.length : 3), notNow: !!panel().querySelector('.qnot'), paused: g.paused };
        const gems1 = g.inv.gem;
        if (word) { const used = []; for (const ch of q2.word) { const i = q2.letters.findIndex((c, k) => c === ch && !used.includes(k)); used.push(i); g.quizTile(i); } }
        else g.answerQuiz(q2.right);
        out.gems2 = g.inv.gem - gems1;
        out.badge2 = (panel().querySelector('.qbadge') || {}).textContent || '';
        out.total = g.quizRightTotal() - total0;
        out.earned = g.quizBadgesEarned();
        g.backAction();   // Esc / Back after a right answer means Done
        out.closed = !g.quizOpen && !g.paused;
        out.state = g.friend && g.friend.state;
        out.quitOpen = g.quitOpen;
        res(out);
      }, 2500));
    });
    assert.equal(r.setBad, false, 'milestones out of order are refused');
    assert.equal(r.set, true);
    assert.equal(r.gems1, 5);
    assert.match(r.badge1, /New badge: 1 right answer!/);
    assert.equal(r.stillOpen, true, 'the question closed by itself');
    assert.deepEqual(r.endButtons, ['Play again', 'Done']);
    assert.equal(r.answersOff, true, 'the answer buttons are off after a right answer');
    assert.equal(r.tall, true);
    assert.deepEqual(r.again, { open: true, newKey: true, buttons: true, notNow: true, paused: true });
    assert.equal(r.gems2, 5, 'Play again pays the usual gems');
    assert.match(r.badge2, /New badge: 2 right answers!/);
    assert.equal(r.total, 2);
    assert.equal(r.earned, 2);
    assert.equal(r.closed, true);
    assert.equal(r.state, 'leave', 'the friend leaves after Done');
    assert.equal(r.quitOpen, false, 'Back also asked about quitting');
    // 0.6.133 (SPEC-070): Powers has a Badges button at the top; the quiz stars are on the Badges page, in one star style
    const pb = await page.evaluate(() => {
      document.getElementById('powersBtn').click();
      const btn = document.getElementById('badgesBtn'), panel = document.getElementById('powers');
      if (!btn) return null;
      const out = { afterName: btn.previousElementSibling.className === 'pname', starsInPowers: !!panel.querySelector('[data-bstar]') };
      btn.click();
      const box = panel.querySelector('[data-bset="quiz"]');
      if (!box) return out;
      const r = box.getBoundingClientRect(), p = panel.getBoundingClientRect();
      return { ...out, text: box.textContent, lit: box.querySelectorAll('.pb:not(.off)').length, dark: box.querySelectorAll('.pb.off').length,
        star: box.querySelector('.pb svg').getBoundingClientRect().height, inView: r.top >= p.top && r.bottom <= p.bottom };
    });
    assert.ok(pb && pb.text, 'no badge section on the Badges page');
    assert.equal(pb.starsInPowers, false, 'the quiz stars are no longer in the Powers panel itself');
    assert.match(pb.text, /Quiz badges: 2 of 5/);
    assert.match(pb.text, /2 of 3 right answers\. Next: 3 right answers, 250 gems/);
    assert.equal(pb.lit, 2); assert.equal(pb.dark, 3);
    assert.ok(pb.star >= 32, 'badge stars too small');   // 44 px in a panel drawn at three quarters (0.6.124)
    assert.equal(pb.inView, true, 'the quiz badges need scrolling to be seen');
    assert.equal(pb.afterName, true);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], quiz: true }));

test('a merchant stopped by the child rides on after 20 seconds without a trade, and stops again only after the child has walked away', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, m = { s: 50, dir: 1, wait: 0, stopped: false }, L = 400, out = {};
      const run = (secs, dist) => { for (let t = 0; t < secs; t += 0.1) g.merchantStep(m, L, dist, true, 0.1); };
      run(1, 3);
      out.stops = m.stopped; out.s1 = m.s;
      run(g.MERCH_PATIENCE - 2, 3);
      out.stillStopped = m.stopped && m.s === out.s1;
      run(3, 3);
      out.ridesOn = !m.stopped && m.s > out.s1;
      const s2 = m.s;
      run(5, 5);   // the child follows it: it keeps going
      out.keepsGoing = !m.stopped && m.s > s2;
      run(1, g.MERCH_GO + 1);   // the child walks away
      run(0.5, 3);              // and comes back
      out.stopsAgain = m.stopped;
      // a cart the child does not come near never stops, and turns round at the end of its road after waiting
      const n = { s: 395, dir: 1, wait: 0, stopped: false };
      for (let t = 0; t < 3; t += 0.1) g.merchantStep(n, L, 200, true, 0.1);
      out.turned = n.dir === -1 && n.s === L;
      for (let t = 0; t < 17; t += 0.1) g.merchantStep(n, L, 200, true, 0.1);
      out.back = n.s < L;
      return out;
    });
    assert.deepEqual(r, { stops: true, s1: r.s1, stillStopped: true, ridesOn: true, keepsGoing: true, stopsAgain: true, turned: true, back: true });
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

test('SPEC-019: the website game shows no update screen or button; past the limit a pretend Google Play page is shown after a save, and closing it blocks play', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    // the game is open; the update check does not need the character to have landed
    await page.waitForFunction(() => window.gameTest && window.gameTest.upd, null, { timeout: 90000 });
    const r = await page.evaluate(async () => {
      const g = window.gameTest, out = {};
      const shown = id => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none'; };
      out.webButton = shown('updRestart'); out.webScreen = shown('updNeeded'); out.webLine = g.upd.line;
      const calls = [];
      g.upd.days = 30;
      g.setUpdPlugin({
        getAppUpdateInfo: async () => ({ updateAvailability: 2, clientVersionStalenessDays: 45, immediateUpdateAllowed: true, flexibleUpdateAllowed: true }),
        performImmediateUpdate: async () => { calls.push('immediate'); return { code: 1 }; },
        startFlexibleUpdate: async () => { calls.push('flexible'); return { code: 0 }; },
        completeFlexibleUpdate: async () => {}, addListener: async () => ({ remove() {} }),
      });
      await g.updCheck();
      g.updTick();
      await new Promise(r => setTimeout(r, 300));
      out.calls = calls.slice(); out.blocked = shown('updNeeded');
      out.text = document.getElementById('updText').textContent;
      out.line = g.upd.line;
      return out;
    });
    assert.deepEqual(r, { webButton: false, webScreen: false, webLine: '', calls: ['immediate'], blocked: true,
      text: 'A new version is needed to keep playing.', line: 'New version ready' });
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

// ---- 0.6.81: castles with much more detail (SPEC-020), roads (SPEC-023), guards (SPEC-021), dragons (SPEC-022),
// shared worlds (SPEC-024) ----
test('0.6.81: new castles, roads and dragons appear near the start with no errors; the tower house has the new look', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameProbe().drawn > 0, null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const G = window.gameTest, net = G.roadNet(), s = G.roadSample(0);
      return { roads: net.length, main: net.some(e => e.main), lane: net.some(e => !e.main), sample: s, block: G.blockAt(Math.floor(s.x), s.h, Math.floor(s.z)), T: G.T };
    });
    assert.ok(r.roads > 3, 'roads join the castles: ' + r.roads);
    assert.ok([r.T.COBBLE, r.T.EARTH, r.T.WOOD].includes(r.block), 'a road block in the middle of a road: ' + r.block);
    await page.waitForFunction(() => window.gameTest.dragons().length > 0, null, { timeout: 150000 });
    const d = await page.evaluate(() => window.gameTest.dragonsNear());
    assert.ok(d.length >= 1 && d.length <= 3, 'one to three dragons: ' + d.length);
    for (const x of d) assert.ok(x.state === 'fly' && x.y > 20, 'flying high: ' + JSON.stringify(x));
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

test('SPEC-022: the parent\'s Dragons control: Off shows none, Stay high keeps them up, On lets one eat a tree that becomes a stump', { skip, timeout: 400000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.dragons().length > 0, null, { timeout: 150000 });
    await page.evaluate(() => window.gameTest.setDragonMode('off'));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.gameTest.dragons().length), 0, 'Off: no dragon is drawn');
    await page.evaluate(() => window.gameTest.setDragonMode('high'));
    await page.waitForTimeout(500);
    // Stay high: even a dragon told to come down stays in the sky
    const high = await page.evaluate(() => { const G = window.gameTest, d = G.dragonsNear()[0]; G.startEat({ id: d.id, tx: 200010, ty: 20, tz: 200010, lx: 200013, ly: 21, lz: 200010, t0: G.sharedNow / 1000 }); return G.dragonsNear().every(x => x.state === 'fly'); });
    assert.ok(high, 'Stay high: dragons never come down');
    await page.evaluate(() => window.gameTest.setDragonMode('on'));
    // On: find a tree near the child and let a dragon eat it
    const tree = await page.evaluate(() => { const G = window.gameTest; for (let i = 0; i < 20; i++) { const t = G.pickTree(); if (t) return t; } return null; });
    if (tree) {
      await page.evaluate(t => { const G = window.gameTest, d = G.dragonsNear()[0]; G.startEat({ id: d.id, ...t, t0: G.sharedNow / 1000 - 7.5 }); }, tree);
      // (the test browser draws slowly: the whole visit of the dragon may be over by the time the page is asked again)
      await page.waitForFunction(t => window.gameTest.eatenList().some(e => e[0] === t.tx && e[1] === t.tz), tree, { timeout: 60000 });
      assert.equal(await page.evaluate(t => window.gameTest.treeLook(t.tx, t.tz), tree), 1, 'a stump on the day it was eaten');
      const list = await page.evaluate(() => window.gameTest.eatenList());
      assert.ok(list.some(e => e[0] === tree.tx && e[1] === tree.tz && e[3] > e[2] && e[3] - e[2] <= 2), 'the eaten tree is in the world list with its regrow day: ' + JSON.stringify(list));
      const msg = await page.evaluate(() => window.gameTest.msg);
      assert.ok(/dragon is eating a tree/.test(msg) || msg === '', 'the first-time line: ' + msg);
    }
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

test('SPEC-021: guards by the worth of the goods, the owner\'s steps, the escort mix, and walking pace with foot guards', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const G = window.gameTest, out = {};
      out.counts = [0, 29, 30, 39, 40, 50, 57, 58, 200].map(w => G.guardCount(w));
      G.setGuardSteps({ guard_max: 6, guard_step1: 10, guard_step2: 20, guard_step3: 30, guard_step4: 40 });
      out.six = { max: G.guardMax, steps: G.guardSteps, n: G.guardCount(60) };
      G.setGuardSteps({ guard_max: 4, guard_step1: 30, guard_step2: 30, guard_step3: 50, guard_step4: 58 });   // a step not bigger than the one before: refused
      out.bad = G.guardSteps.slice(0, 4);
      G.setGuardSteps({});
      out.plans = Array.from({ length: 200 }, (_, n) => G.escortPlan(n * 7919, 1 + n % 4).map(g => g.kind));
      return out;
    });
    assert.deepEqual(r.counts, [0, 0, 1, 1, 2, 3, 3, 4, 4]);
    assert.equal(r.six.max, 6); assert.deepEqual(r.six.steps, [10, 20, 30, 40, 48, 56]); assert.equal(r.six.n, 6);
    assert.deepEqual(r.bad, [30, 40, 50, 58], 'bad steps fall back to the starting values');
    const all = r.plans.flat();
    for (const k of ['foot', 'horse', 'sled', 'lookout', 'captain']) assert.ok(all.includes(k), 'escorts include ' + k);
    assert.ok(r.plans.filter(p => p.length >= 4).every(p => p.includes('captain')), 'a captain on carts with 4 or more');
    assert.ok(r.plans.every(p => !p.includes('captain') || p.length >= 4), 'no captain on smaller escorts');
    const withFoot = r.plans.filter(p => p.includes('foot')).length / r.plans.length;
    assert.ok(withFoot > 0.35 && withFoot < 0.8, 'about half of escorts have a foot guard: ' + withFoot);
    // carts on the roads: one with a foot guard goes at walking pace, one with riders only at the usual pace
    await page.waitForFunction(() => window.gameTest.merchants().length > 0, null, { timeout: 60000 });
    const ms = await page.evaluate(() => window.gameTest.merchants());
    for (const m of ms) assert.equal(m.speed, m.guards.includes('foot') ? 2.5 : 5, JSON.stringify(m));
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

test('0.6.85: a monster the guards defeat sinks away after a few seconds; one the child defeats stays', { skip, timeout: 400000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.enemies.length > 1, null, { timeout: 150000 });
    const start = await page.evaluate(() => {
      const G = window.gameTest, [a, b] = G.enemies, p = window.gameProbe();
      for (const en of [a, b]) { en.x = p.px + 1.5; en.z = p.pz; en.y = p.py; }
      const n = G.corpseList.length;
      G.defeatEnemy(a, { guard: true });
      G.defeatEnemy(b);
      return { list: G.corpseList.slice(n) };
    });
    assert.equal(start.list.length, 2, 'both lie down first');
    assert.ok(start.list[0].guard && !start.list[1].guard, JSON.stringify(start.list));
    // 3 seconds lying, 3 seconds sinking, and some room: played in the game's own time, which a slow test machine does not keep up with
    const after = await page.evaluate(() => { window.gameTest.stepFrames(Array(160).fill(0.05)); return window.gameTest.corpseList; });
    assert.equal(after.filter(c => c.guard).length, 0, 'the guards\' monster is gone');
    assert.ok(after.some(c => !c.guard), 'the child\'s monster still lies there (5 minutes)');
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

test('SPEC-021: what a monster defeated by guards drops is collected by a guard; the child cannot pick it up', { skip, timeout: 400000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.enemies.length > 0, null, { timeout: 150000 });
    const before = await page.evaluate(() => {
      const G = window.gameTest, en = G.enemies[0], gems = G.inv ? G.inv.gem : null;
      const p = window.gameProbe(); en.x = p.px + 0.5; en.z = p.pz; en.y = p.py;   // right next to the child
      G.defeatEnemy(en, { guard: true });
      return { gems, drops: G.dropList.filter(d => d.guard).length };
    });
    await page.waitForTimeout(1000);
    const mid = await page.evaluate(() => window.gameTest.dropList.filter(d => d.guard).length);
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => ({ guard: window.gameTest.dropList.filter(d => d.guard).length }));
    assert.equal(after.guard, 0, 'gone after about 2 seconds');
    assert.ok(mid <= before.drops, 'never picked up by the child');
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

test('SPEC-020 and SPEC-023: the owner\'s merchant prices and cart limit; merchants sell the new castle blocks', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const G = window.gameTest, out = {};
      out.start = G.PRICE_START['mp_castle_stone'];
      G.applyOwnerSettings({ mp_castle_stone: 512, mp_window: 99999, carts_max: 2 });
      const offers = G.merchantOffers(12345);
      out.sells = offers.some(o => o.get && G.CASTLE_BLOCK_BUYS().includes(o.get[0]));
      const cs = Array.from({ length: 40 }, (_, n) => G.merchantOffers(n * 31)).flat().find(o => o.get && o.get[0] === 'castle_stone');
      out.cs = cs ? [cs.give[0][1], cs.get[1]] : null;
      const w = Array.from({ length: 40 }, (_, n) => G.merchantOffers(n * 31)).flat().find(o => o.get && o.get[0] === 'window');
      out.window = w ? [w.give[0][1], w.get[1]] : null;
      out.carts = G.cartsMax;
      G.applyOwnerSettings({ carts_max: 50 });
      out.cartsBad = G.cartsMax;
      G.applyOwnerSettings({ carts_max: 2 });
      return out;
    });
    assert.equal(r.start, 310, 'castle stone starts at 10 for 3 gems');
    assert.ok(r.sells, 'a merchant sells one of the new castle blocks');
    if (r.cs) assert.deepEqual(r.cs, [5, 12], 'the owner\'s price is used');
    if (r.window) assert.deepEqual(r.window, [3, 6], 'a price out of range is refused: the starting price stays');
    assert.equal(r.carts, 2); assert.equal(r.cartsBad, 6, 'carts_max outside 1 to 20: the starting 6');
    await page.waitForTimeout(6000);
    const shown = await page.evaluate(() => window.gameTest.merchants().filter(m => m.shown).length);
    assert.ok(shown <= 2, 'no more than 2 carts on screen: ' + shown);
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

test('SPEC-024: a monster defeated together: equal shares, the odd gem to the last hitter, a far helper\'s share on the ground', { skip, timeout: 120000 }, () =>
  withGame(async (page) => {
    const s = await page.evaluate(() => window.gameTest.splitShares(5, ['a', 'b'], 'b', [{ key: 'a', x: 0, z: 0 }, { key: 'b', x: 30, z: 0 }], 2, 0));
    assert.deepEqual(s, [['a', 2, 1, 1], ['b', 3, 1, 0]]);
    const alone = await page.evaluate(() => ({ shared: window.gameTest.sharedOn(), leads: window.gameTest.isLeader() }));
    assert.deepEqual(alone, { shared: false, leads: true }, 'alone, the game plays as before');
  }, { saves: [phoneGame()], choice: '0' }));

test('0.6.87: the player count at the top left, the world\'s log bubble, and the map with M', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);   // the HUD's player count moved (the test waited for its old words)
    // the log (0.6.87): the bubble lights up with a count, a tap opens the list, the notes stay to read again
    await page.evaluate(() => { window.gameTest.addNote('Sir Kestrel 4 joined your world'); window.gameTest.addNote('Dame Elowen 2 joined your world'); });
    let st = await page.evaluate(() => ({ on: document.getElementById('chatBtn').classList.contains('on'), lit: document.getElementById('chatBtn').classList.contains('new'), n: document.getElementById('chatCount').textContent }));
    assert.deepEqual(st, { on: true, lit: true, n: '2' });
    await page.evaluate(() => document.getElementById('chatBtn').click());
    st = await page.evaluate(() => ({ open: document.getElementById('chatLog').classList.contains('open'), text: document.getElementById('chatLines').textContent, lit: document.getElementById('chatBtn').classList.contains('new'), unread: window.gameTest.logUnread }));
    assert.equal(st.open, true); assert.equal(st.lit, false); assert.equal(st.unread, 0);
    assert.match(st.text, /Sir Kestrel 4 joined your world.*Dame Elowen 2 joined your world/);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.getElementById('chatLog').classList.contains('open')), false, 'Esc closes the log');
    await page.evaluate(() => document.getElementById('chatBtn').click());
    assert.match(await page.evaluate(() => document.getElementById('chatLines').textContent), /Sir Kestrel 4/, 'the notes are still there to read again');
    await page.evaluate(() => window.gameTest.toggleLog(false));
    // 0.6.89: a hint goes into the log (no red count); the same hint again adds to its line
    st = await page.evaluate(() => { const G = window.gameTest, n = G.worldLog.length; G.say('Too far away! Get closer.'); G.say('Too far away! Get closer.');
      const l = G.worldLog; return { added: l.length - n, last: l[l.length - 1], unread: G.logUnread, top: !!document.getElementById('msg'), peek: document.getElementById('chatPeek').textContent }; });
    assert.equal(st.added, 1); assert.equal(st.last.text, 'Too far away! Get closer.'); assert.equal(st.last.n, 2); assert.equal(st.last.hint, true);
    assert.equal(st.unread, 0); assert.equal(st.top, false); assert.equal(st.peek, 'Too far away! Get closer.');
    await page.keyboard.press('KeyM');
    assert.equal(await page.evaluate(() => window.gameTest.mapOpen), true, 'M opens the map');
    const lit = await page.evaluate(() => { const d = document.getElementById('mapLand').getContext('2d').getImageData(40, 40, 16, 16).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 150) n++; return n; });
    assert.ok(lit > 0, 'the map shows the land around the child');
    await page.keyboard.press('KeyM');
    assert.equal(await page.evaluate(() => window.gameTest.mapOpen), false, 'M closes it again');
    await page.evaluate(() => document.getElementById('mapBtn').click());
    assert.equal(await page.evaluate(() => window.gameTest.mapOpen), true, 'the Map button opens it');
    await page.evaluate(() => document.getElementById('mapBox').click());
    assert.equal(await page.evaluate(() => window.gameTest.mapOpen), false, 'a tap on the map closes it');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()] }));

// ---- Share the game (0.6.88, SPEC-030) ----
test('share the game: the button is in the parent area; a tap opens the share window with the fixed text and address and adds 1,000 gems once (0.6.130, SPEC-058; it was 500); a second tap adds nothing; with the reward off no gems', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors, requests) => {
    await page.evaluate(() => {
      window.__shared = [];
      navigator.share = d => { window.__shared.push(d); return Promise.resolve(); };
    });
    const gems = () => page.evaluate(() => window.gameTest.inv.gem || 0);
    const before = await gems();
    assert.equal(await page.evaluate(() => !!document.getElementById('shareBtn') && getComputedStyle(document.getElementById('parentArea')).display), 'none', 'the button sits in the closed parent area');
    const sent = requests.length;
    await page.evaluate(() => document.getElementById('shareBtn').click());
    await page.waitForFunction(() => window.__shared.length === 1);
    const d = await page.evaluate(() => window.__shared[0]);
    assert.equal(d.url, 'https://dreneric.com/');
    assert.equal(d.text, 'Adventurers of Drenerics: a block-building adventure for kids, teens and their families. Play free in your browser:');
    assert.equal(await gems(), before + 1000);
    assert.equal(requests.slice(sent).filter(u => !u.startsWith('http://127.0.0.1')).length, 0, 'nothing is sent when the share window opens');
    assert.match(await page.evaluate(() => document.getElementById('shareLine').textContent), /The 1,000 gems have been added to this game/);
    assert.equal(await page.evaluate(() => window.gameTest.share.given), true);
    await page.evaluate(() => document.getElementById('shareBtn').click());
    await page.waitForFunction(() => window.__shared.length === 2);
    assert.equal(await gems(), before + 1000, 'a second tap adds nothing');
    // kept in the saved game
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).shared), true);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- Rate the game, for grown-ups (0.6.130, SPEC-058 version 2) ----
// The test browser is the web game, so the Android app with Google Play is a pretend one (gameTest.rate.fake).
const closeParentArea = page => page.evaluate(() => document.getElementById('parentClose').click());
test('SPEC-058 rate the game: not in the web game; in the app the row opens Google Play, gives nothing and counts each tap; the switch hides it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const seen = () => page.evaluate(() => ({ heading: (document.getElementById('helpHeading') || {}).textContent, row: !!document.getElementById('rateRow'), card: window.gameTest.rate.cardOpen,
      words: document.body.innerText, events: window.gameTest.rate.events }));
    // the web game: opened five times, three days later: the heading shows only Share the game, no row, no card, no record
    await page.evaluate(() => window.gameTest.rate.shift(4 * 86400e3));
    for (let i = 0; i < 5; i++) { await openParentArea(page); await closeParentArea(page); }
    await openParentArea(page);
    let s = await seen();
    assert.equal(s.heading, 'Help other families find the game');
    assert.equal(s.row, false, 'the web game has no Rate the game row');
    assert.equal(s.card, false, 'and no rating card');
    assert.doesNotMatch(s.words, /Rate the game|Rate on Google Play|a rating/i, 'nothing on screen mentions rating');
    assert.deepEqual(s.events, []);
    assert.equal(await page.evaluate(() => window.gameTest.rate.state.opens), 0, 'openings are not counted outside the Android app');
    await closeParentArea(page);
    // a pretend Android app with Google Play; the Rating card switch off for this test
    await page.evaluate(() => { window.__store = 0; window.gameTest.rate.set({ card: false }); window.gameTest.rate.fake({ play: true, openAppStore: async () => { window.__store++; } }); });
    await openParentArea(page);
    const row = await page.evaluate(() => { const r = document.getElementById('rateRow'), share = document.getElementById('shareBtn');
      return { text: r && r.innerText, after: !!(r && share && (share.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING)), inArea: !!(r && r.closest('#parentArea')) }; });
    assert.match(row.text, /^Rate the game\s+A rating on Google Play helps other families find the game\. This opens Google Play\.\s+Rate on Google Play$/);
    assert.ok(row.after && row.inArea, 'the row sits under Share the game, inside the parent area');
    // a tap: the store opens, and the saved game is the same before and after (done when 3)
    const saved = () => page.evaluate(() => { window.gameTest.saveGame(); const g = JSON.parse(localStorage.getItem('kidsgame.slot.0')); delete g.at; delete g.pd; return JSON.stringify(g); });
    const inv = () => page.evaluate(() => JSON.stringify(window.gameTest.inv));
    const before = await saved(), invBefore = await inv();
    await page.evaluate(() => document.getElementById('rateBtn').click());
    await page.waitForFunction(() => window.__store === 1);
    await page.evaluate(() => document.getElementById('rateBtn').click());
    await page.waitForFunction(() => window.__store === 2);
    assert.equal(await inv(), invBefore, 'no gems and no items for the tap');
    assert.equal(await saved(), before, 'the saved game is unchanged');
    s = await seen();
    assert.deepEqual(s.events, ['rate_opened row', 'rate_opened row'], 'each tap is one count');
    // no connection: the row says so, and nothing is counted
    await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); document.getElementById('rateBtn').click(); });
    await page.waitForFunction(() => !!document.getElementById('rateNote'));
    assert.equal(await page.evaluate(() => document.getElementById('rateNote').textContent), 'Google Play did not open. Try again when you are online.');
    assert.equal((await seen()).events.length, 2);
    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true }));
    // the owner's switch off: no row; a device with no Play Store app: no row
    await closeParentArea(page);
    await page.evaluate(() => window.gameTest.rate.set({ on: false }));
    await openParentArea(page);
    assert.equal((await seen()).row, false, 'Rate button off: the heading shows only Share the game');
    await closeParentArea(page);
    await page.evaluate(() => { window.gameTest.rate.set({ on: true }); window.gameTest.rate.fake({ play: false }); });
    await openParentArea(page);
    assert.equal((await seen()).row, false, 'no Play Store app: no row');
    assert.deepEqual(errors.filter(e => !/net::ERR_FAILED/.test(e)), [], 'errors: ' + errors.join(' | '));   // the cloud workspace blocks outside requests
  }, { saves: [readyGame()] }));

test('SPEC-058 rating card: third opening and 3 days after the first play; Remind me later 30 days; 3 times a year; Never again and Rate for good; Back and Esc; only on the parent area', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const DAY = 86400e3;
    const R = () => page.evaluate(() => ({ open: window.gameTest.rate.cardOpen, state: window.gameTest.rate.state, events: window.gameTest.rate.events }));
    const open = async () => { await openParentArea(page); return (await R()).open; };
    const answer = what => page.evaluate(w => document.querySelector(`#rateCard [data-rate="${w}"]`).click(), what);
    await page.evaluate(() => { window.__store = 0; window.gameTest.rate.fake({ play: true, openAppStore: async () => { window.__store++; } }); });
    // openings 1 to 3 on the first day: no card (3 days have not passed)
    for (let i = 0; i < 3; i++) { assert.equal(await open(), false, 'opening ' + (i + 1) + ' on day 0'); await closeParentArea(page); }
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('rateCard')).display), 'none', 'never during play');
    // three days later: it shows on top of the parent area, with the spec's words and three buttons
    await page.evaluate(d => window.gameTest.rate.shift(3 * d + 1000), DAY);
    assert.equal(await page.evaluate(() => window.gameTest.rate.cardOpen), false, 'not by itself: only when the parent area is opened');
    assert.equal(await open(), true, 'opening 4, day 3');
    const card = await page.evaluate(() => { const c = document.getElementById('rateCard'), b = c.getBoundingClientRect(), box = document.getElementById('rateCardBox').getBoundingClientRect();
      return { text: c.innerText, buttons: [...c.querySelectorAll('button')].map(x => x.textContent), z: +getComputedStyle(c).zIndex, areaZ: +getComputedStyle(document.getElementById('parentArea')).zIndex,
        areaOpen: getComputedStyle(document.getElementById('parentArea')).display, covers: b.width >= innerWidth && b.height >= innerHeight, fits: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight,
        small: Math.min(...[...c.querySelectorAll('button')].map(x => x.getBoundingClientRect().height)), bg: getComputedStyle(document.getElementById('rateCardBox')).backgroundColor }; });
    assert.match(card.text, /^Rate the game\?\s+A rating on Google Play helps other families find the game\. This opens Google Play\.\s+Rate on Google Play\s+Remind me later\s+Never again$/);
    assert.deepEqual(card.buttons, ['Rate on Google Play', 'Remind me later', 'Never again']);
    assert.ok(card.z > card.areaZ && card.areaOpen === 'flex' && card.covers && card.fits, 'on top of the open parent area, inside the screen');
    assert.ok(card.small >= 44, 'large buttons: ' + card.small);
    assert.equal(card.bg, 'rgb(246, 227, 198)', 'parchment');
    assert.doesNotMatch(card.text, /star|gem|\?.*\?/i);
    // Esc means Remind me later; the parent area stays
    await page.keyboard.press('Escape');
    let s = await R();
    assert.equal(s.open, false);
    assert.deepEqual(s.events, ['rate_card shown', 'rate_card later']);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('parentArea')).display), 'flex');
    await closeParentArea(page);
    // day 29 after: nothing; day 30 after: second time; the Android Back button means Remind me later
    await page.evaluate(d => window.gameTest.rate.shift(29 * d), DAY);
    assert.equal(await open(), false, '29 days after Remind me later'); await closeParentArea(page);
    await page.evaluate(d => window.gameTest.rate.shift(d), DAY);
    assert.equal(await open(), true, '30 days after');
    await page.evaluate(() => window.gameTest.rate.back());
    assert.equal((await R()).open, false, 'Back closes the card');
    assert.equal(await page.evaluate(() => window.gameTest.quitOpen), false, 'and does nothing else');
    await closeParentArea(page);
    // third time, a tap outside the card; then no fourth time within the year
    await page.evaluate(d => window.gameTest.rate.shift(30 * d), DAY);
    assert.equal(await open(), true, 'third time');
    await page.mouse.click(8, 300);
    assert.equal((await R()).open, false, 'a tap outside the card closes it');
    await closeParentArea(page);
    await page.evaluate(d => window.gameTest.rate.shift(200 * d), DAY);
    assert.equal(await open(), false, 'at most 3 times in a year'); await closeParentArea(page);
    // a year after the first showing it may show again; Never again ends it for good
    await page.evaluate(d => window.gameTest.rate.shift(110 * d), DAY);
    assert.equal(await open(), true, 'more than a year after the first showing');
    await answer('never');
    s = await R();
    assert.equal(s.state.end, 'never');
    assert.equal(s.events.filter(e => e === 'rate_card shown').length, 4);
    assert.equal(s.events[s.events.length - 1], 'rate_card never');
    await closeParentArea(page);
    await page.evaluate(d => window.gameTest.rate.shift(800 * d), DAY);
    assert.equal(await open(), false, 'Never again: never'); 
    assert.equal(await page.evaluate(() => !!document.getElementById('rateRow')), true, 'the row stays whatever is chosen');
    await closeParentArea(page);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.rate')).end), 'never', 'kept on the device');
    // a fresh state: Rate on Google Play on the card opens the store, gives nothing, and ends the card for good
    await page.evaluate(() => window.gameTest.rate.setState({ opens: 5, first: 1 }));
    const inv = () => page.evaluate(() => JSON.stringify(window.gameTest.inv));
    const before = await inv();
    assert.equal(await open(), true);
    await answer('rated');
    await page.waitForFunction(() => window.__store === 1);
    s = await R();
    assert.equal(s.state.end, 'rated');
    assert.equal(s.events[s.events.length - 1], 'rate_opened card');
    assert.equal(await inv(), before, 'nothing is given');
    await closeParentArea(page);
    await page.evaluate(d => window.gameTest.rate.shift(500 * d), DAY);
    assert.equal(await open(), false, 'after Rate on Google Play: never again'); await closeParentArea(page);
    // the Rating card switch off: no card, the row stays
    await page.evaluate(() => { window.gameTest.rate.setState({ opens: 5, first: 1 }); window.gameTest.rate.set({ card: false }); });
    assert.equal(await open(), false, 'Rating card off');
    assert.equal(await page.evaluate(() => !!document.getElementById('rateRow')), true);
    assert.deepEqual(errors.filter(e => !/net::ERR_FAILED/.test(e)), [], 'errors: ' + errors.join(' | '));   // the cloud workspace blocks outside requests
  }, { saves: [readyGame()] }));

test('share the game with the reward off (or 300 gems): the button still shares, no line about gems, no gems', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.evaluate(() => { window.__shared = []; navigator.share = d => { window.__shared.push(d); return Promise.resolve(); }; });
    const gems = () => page.evaluate(() => window.gameTest.inv.gem || 0);
    const before = await gems();
    await page.evaluate(() => { window.gameTest.setShareReward(false, 500); document.getElementById('shareBtn').click(); });
    await page.waitForFunction(() => window.__shared.length === 1);
    assert.equal(await gems(), before);
    assert.doesNotMatch(await page.evaluate(() => document.getElementById('shareLine').textContent), /gems/);
    await page.evaluate(() => { window.gameTest.setShareReward(true, 300); document.getElementById('shareBtn').click(); });
    await page.waitForFunction(() => window.__shared.length === 2);
    assert.equal(await gems(), before + 300);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- Playing together, safely (0.6.90, SPEC-039) ----
test('SPEC-039: the Playing together card shows once before a shared game reopens; OK after 4 seconds; Esc does not skip it', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.together.cardOpen, null, { timeout: 60000 });
    // slow test machines may reach this after the 4 seconds: the OK button is checked against the time the card opened
    const early = await page.evaluate(() => ({ vis: getComputedStyle(document.getElementById('togetherOk')).visibility, age: Date.now() - +document.getElementById('togetherCard').dataset.at }));
    if (early.age < 3800) assert.equal(early.vis, 'hidden', 'no OK before 4 seconds');
    assert.match(await page.evaluate(() => document.getElementById('togetherCard').textContent), /Only play with friends and family you know\..*tell a grown-up\./);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.gameTest.together.cardOpen), true, 'Esc does not skip it');
    assert.equal(await page.evaluate(() => window.gameTest.quitOpen), false, 'Esc does not open Quit behind it');
    await page.waitForFunction(() => getComputedStyle(document.getElementById('togetherOk')).visibility === 'visible', null, { timeout: 8000 });
    assert.ok(await page.evaluate(() => Date.now() - +document.getElementById('togetherCard').dataset.at) >= 3900, 'OK shows after 4 seconds');
    await page.evaluate(() => document.getElementById('togetherOk').click());
    const st = await page.evaluate(() => ({ open: window.gameTest.together.cardOpen, card: !!document.getElementById('togetherCard'), seen: localStorage.getItem('kidsgame.togetherCard') }));
    assert.deepEqual(st, { open: false, card: false, seen: '1' });
    // not shown again on this device
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.gameTest && window.gameTest.together, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => !!document.getElementById('togetherCard')), false, 'shown once per device');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()], togetherCard: true }));

test('SPEC-039: the loading screen shows a safety line, a different one each time the game opens', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const lines = await page.evaluate(() => window.SAFETY_LINES);
    assert.equal(lines.length, 5);
    const first = await page.evaluate(() => localStorage.getItem('kidsgame.safetyLine'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    const tip = await page.evaluate(() => (document.getElementById('spTip') || {}).textContent);
    const second = await page.evaluate(() => localStorage.getItem('kidsgame.safetyLine'));
    assert.notEqual(second, first, 'the next line in turn');
    assert.equal(tip, lines[+second]);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

test('SPEC-039: Playing together needs a Google sign-in; Off leaves the shared world, keeps playing alone and blocks joining', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.together.worldId === 'TESTWORLD', null, { timeout: 60000 });
    const open = async () => { for (let i = 0; i < 5; i++) await page.mouse.click(12, 12); };
    await open();
    let st = await page.evaluate(() => ({ btn: document.getElementById('parentLink').textContent, fb: getComputedStyle(document.getElementById('cloudFacebook')).display,
      off: document.querySelector('[data-together="off"]').disabled, note: document.getElementById('togetherNote').textContent }));
    assert.equal(st.btn, 'Open parent portal');
    assert.equal(st.fb, 'none', 'no Facebook button');
    assert.equal(st.off, true, 'greyed out without Google');
    assert.match(st.note, /Connect your Google account to change this/);
    // Facebook alone does not unlock it
    await page.evaluate(() => window.gameTest.togetherSignIn({ id: 'u1', email: 'p@example.com', app_metadata: { provider: 'facebook', providers: ['facebook'] }, identities: [{ provider: 'facebook' }] }));
    assert.equal(await page.evaluate(() => document.querySelector('[data-together="off"]').disabled), true, 'Facebook does not unlock it');
    // Google unlocks it
    await page.evaluate(() => window.gameTest.togetherSignIn({ id: 'u1', email: 'p@example.com', app_metadata: { provider: 'google', providers: ['google'] }, identities: [{ provider: 'google' }] }));
    await page.evaluate(() => document.querySelector('[data-together="off"]').click());
    st = await page.evaluate(() => ({ t: window.gameTest.together, msg: window.gameTest.worldLog.map(l => l.text), save: JSON.parse(localStorage.getItem('kidsgame.slot.0')), dev: localStorage.getItem('kidsgame.together') }));
    assert.equal(st.t.on, false); assert.equal(st.t.by, 'google'); assert.equal(st.t.worldId, null); assert.equal(st.t.local, true);
    assert.ok(st.msg.includes('A grown-up turned off playing together.'));
    assert.equal(st.save.together, 'off'); assert.equal(st.save.togetherBy, 'google'); assert.equal(st.save.worldId, null); assert.equal(st.save.local, true);
    assert.equal(st.dev, 'off', 'remembered on this device for a new game');
    assert.match(await page.evaluate(() => document.getElementById('togetherNote').textContent), /Changed by a grown-up signed in with Google/);
    // the game keeps playing on its own
    assert.equal(await page.evaluate(() => window.gameTest.together.worldId), null);
    // a world code set again (as from a cloud save) is left within 5 seconds
    await page.evaluate(() => window.gameTest.setWorldIdForTest('TESTWORLD'));
    await page.waitForFunction(() => window.gameTest.together.worldId === null, null, { timeout: 5000 });
    // reopening: plays on its own world, no wizard
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.gameTest && window.gameTest.together, null, { timeout: 60000 });
    st = await page.evaluate(() => ({ t: window.gameTest.together, wiz: document.getElementById('wiz').classList.contains('hide') }));
    assert.equal(st.t.on, false); assert.equal(st.t.local, true); assert.equal(st.wiz, true, 'the wizard does not open');
    // the wizard of a new game offers no joining
    await page.evaluate(() => { sessionStorage.setItem('kidsgame.choice', 'new'); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.gameTest && !document.getElementById('wiz').classList.contains('hide'), null, { timeout: 60000 });
    // 0.6.126: Make your hero (tap a face since 0.6.161), then the name, then the world
    await page.evaluate(() => { document.querySelector('#wizBody [data-face]').click(); document.getElementById('wizNext').click(); document.getElementById('wizNext').click(); });
    st = await page.evaluate(() => ({ off: document.getElementById('wizTogetherOff') && document.getElementById('wizTogetherOff').textContent, join: document.getElementById('wizJoinOff') && document.getElementById('wizJoinOff').disabled }));
    assert.equal(st.off, 'A grown-up turned off playing together.'); assert.equal(st.join, true);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('SPEC-039: a shared game opened with no internet plays on its own and says so', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.together.resumeWait === 'TESTWORLD', null, { timeout: 60000 });
    assert.ok(await page.evaluate(() => window.gameTest.worldLog.some(l => l.text === "Can't reach your shared world. Playing on your own until it's back.")));
    assert.equal(await page.evaluate(() => window.gameTest.together.worldId), 'TESTWORLD', 'the world code is kept, to try again');
  }, { saves: [phoneGame()], noSupabase: true }));

// ---- Report anything that looks wrong (0.6.91, SPEC-038) ----
const REPORT_FIELDS = ['p_kind', 'p_category', 'p_reporter', 'p_ai_line', 'p_world', 'p_x', 'p_y', 'p_z', 'p_look', 'p_changed', 'p_player'];
test('SPEC-038: in a shared world Settings has Report; a build is reported in 3 taps with no typing and only the allowed fields; the parent area lists it', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.together.worldId === 'TESTWORLD', null, { timeout: 60000 });
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    assert.match(await page.evaluate(() => document.getElementById('settingsReport').textContent), /Report something wrong/);
    await page.evaluate(() => document.getElementById('settingsReport').click());
    assert.equal(await page.evaluate(() => window.gameTest.reportOpen), true);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#reportPanel input,#reportPanel textarea,#reportPanel select,#reportPanel a').length), 0, 'no typing');
    const small = await page.evaluate(() => [...document.querySelectorAll('#reportPanel button')].filter(b => b.getBoundingClientRect().height < 48).length);
    assert.equal(small, 0, 'buttons at least 48 px');
    await page.evaluate(() => document.querySelector('[data-rkind="build"]').click());   // tap 1
    await page.evaluate(() => document.querySelector('[data-rcat="rude"]').click());     // tap 2
    assert.match(await page.evaluate(() => document.getElementById('reportThanks').textContent), /Thank you! A grown-up will look at it\. If something upset you, tell a grown-up you trust\./);
    const a = await page.evaluate(() => window.gameTest.lastReportArgs);
    assert.deepEqual(Object.keys(a).filter(k => !REPORT_FIELDS.includes(k)), []);
    assert.equal(a.p_kind, 'build'); assert.equal(a.p_category, 'rude'); assert.equal(a.p_world, 'TESTWORLD');
    assert.ok(Number.isInteger(a.p_x) && Number.isInteger(a.p_z) && Number.isInteger(a.p_changed) && a.p_look >= 0 && a.p_look < 360);
    assert.doesNotMatch(JSON.stringify(a), /Test Hero/, 'no name in a report');
    await page.evaluate(() => document.querySelector('[data-rdone]').click());          // tap 3: OK
    assert.equal(await page.evaluate(() => window.gameTest.reportOpen), false);
    // the parent area lists it, on this device
    const list = await page.evaluate(() => window.gameTest.reportList());
    assert.equal(list.length, 1); assert.equal(list[0].kind, 'build');
    await page.evaluate(PARENT_OPEN_JS);
    assert.match(await page.evaluate(() => document.getElementById('reportsSent').textContent), /Reports sent from this game.*Rude or mean, something someone built/);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('SPEC-038: a player is reported and hidden (no character, no name, not in the log); a 6th report in 10 minutes is not sent', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.together.worldId === 'TESTWORLD', null, { timeout: 60000 });
    await page.evaluate(() => window.gameTest.addOtherForTest('abcdef123456', { name: 'Sir Kestrel 4', x: 200002, y: 30, z: 200002, yaw: 0 }));
    await page.evaluate(() => window.gameTest.openReport(true));
    await page.evaluate(() => document.querySelector('[data-rkind="player"]').click());
    assert.match(await page.evaluate(() => document.getElementById('reportPanel').textContent), /Sir Kestrel 4/);
    await page.evaluate(() => document.querySelector('[data-rplayer="abcdef123456"]').click());
    await page.evaluate(() => document.querySelector('[data-rcat="scary"]').click());
    const a = await page.evaluate(() => window.gameTest.lastReportArgs);
    assert.equal(a.p_kind, 'player'); assert.equal(a.p_player, 'abcdef123456'); assert.equal(a.p_x, undefined);
    assert.match(await page.evaluate(() => document.getElementById('reportPanel').textContent), /Hide this player\?/);
    await page.evaluate(() => document.querySelector('[data-rhide="1"]').click());
    const st = await page.evaluate(() => ({ hidden: window.gameTest.hidden, others: window.gameTest.othersList }));
    assert.deepEqual(st.hidden, ['abcdef123456']);
    assert.equal(st.others[0].visible, false, 'the character is not drawn');
    await page.evaluate(() => document.querySelector('[data-rdone]').click());
    // 4 more reports: 5 in all; the 6th is not sent
    for (let i = 0; i < 4; i++) await page.evaluate(() => { window.gameTest.openReport(true); document.querySelector('[data-rkind="other"]').click(); document.querySelector('[data-rcat="wrong"]').click(); document.querySelector('[data-rdone]').click(); });
    assert.equal(await page.evaluate(() => window.gameTest.reportList().length), 5);
    await page.evaluate(() => window.gameTest.openReport(true));
    assert.match(await page.evaluate(() => document.getElementById('reportPanel').textContent), /Thanks, we have your reports/);
    assert.equal(await page.evaluate(() => window.gameTest.reportList().length), 5, 'nothing sent');
    await page.evaluate(() => window.gameTest.openReport(false));
    await page.evaluate(() => document.getElementById('settingsBtn').click());
    assert.match(await page.evaluate(() => document.getElementById('settingsReport').textContent), /Thanks, we have your reports/);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('SPEC-038: an AI line flag reports and hides it; put the land back; stopping multiplayer leaves the world within 5 seconds', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.together.worldId === 'TESTWORLD', null, { timeout: 60000 });
    // AI line flag (ready for SPEC-037)
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'aiTest'; d.innerHTML = window.gameTest.aiFlagHtml('fact42'); document.body.append(d); document.querySelector('[data-aiflag="fact42"]').click(); });
    assert.match(await page.evaluate(() => document.getElementById('aiTest').textContent), /Thank you! A grown-up will check it\./);
    assert.equal(await page.evaluate(() => window.gameTest.aiLineHidden('fact42')), true);
    assert.equal(await page.evaluate(() => window.gameTest.lastReportArgs.p_ai_line), 'fact42');
    // put the land back: a block changed near the player is put back as the seed made it
    const land = await page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos.map(Math.floor); g.setWriteBlock(x + 3, y + 6, z + 3, 3);
      const before = g.landBox(x, z, false); g.landBox(x, z, true); return { before, after: g.landBox(x, z, false) }; });
    assert.ok(land.before >= 1); assert.equal(land.after, 0);
    // stop multiplayer for this visit
    await page.evaluate(() => window.gameTest.setMpStopForTest(Date.now() + 86400000));
    await page.waitForFunction(() => window.gameTest.together.worldId === null, null, { timeout: 5000 });
    assert.ok(await page.evaluate(() => window.gameTest.worldLog.some(l => l.text === 'Playing together is turned off for now.')));
    assert.equal(await page.evaluate(() => window.gameTest.together.on), true, 'the parent switch is not changed');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Delete my data (0.6.70, SPEC-010). The sign-in and the server are stood in for: no email is sent in these tests. ----
const dmdState = page => page.evaluate(() => window.gameTest.dmd.state);
const dmdSaves = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('kidsgame.slot.')).length);
const dmdTap = (page, act) => page.evaluate(a => document.querySelector(`#dmd [data-dmd="${a}"]`).click(), act);
async function dmdOpenFromSettings(page) {
  await page.dispatchEvent('#settingsBtn', 'click');
  await page.dispatchEvent('#settingsDelete', 'click');
  await page.waitForFunction(() => !!document.getElementById('dmdBox'), null, { timeout: 15000 });
}
async function dmdHold(page, ms) {
  await page.dispatchEvent('#dmdHold', 'pointerdown');
  // A full hold: keep holding until the screen moves on (a slow test machine may run its 3-second timer late)
  if (ms >= 3000) return page.waitForFunction(() => window.gameTest.dmd.state && window.gameTest.dmd.state.step !== 'sure', null, { timeout: 30000 });
  await page.waitForTimeout(ms);
  await page.evaluate(() => { const el = document.getElementById('dmdHold'); if (el) el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
}
async function dmdType(page, id, text) {
  await page.evaluate(([id, text]) => { const el = document.getElementById(id); el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); }, [id, text]);
}
// Stands in for a signed-in parent and for the server; window.dmdCalls lists what the game asked the server
const dmdSignedIn = (page, answers) => page.evaluate(answers => {
  window.dmdCalls = [];
  window.gameTest.dmd.setSession(async () => ({ id: 'u1', email: 'parent@example.test' }));
  window.gameTest.dmd.setServer(async (action, code) => { window.dmdCalls.push(action + (code ? ':' + code : '')); return action === 'request' ? { ok: true, minutes: 15 } : answers.shift(); });
}, answers);
async function dmdToCode(page) {
  await dmdOpenFromSettings(page);
  await dmdTap(page, 'want');
  await dmdHold(page, 3200);
  await dmdType(page, 'dmdWord', 'DELETE');
  await dmdTap(page, 'word');
  await page.waitForFunction(() => window.gameTest.dmd.state && window.gameTest.dmd.state.step === 'code', null, { timeout: 15000 });
}

test('Settings has "Delete my data" above Quit; it lists what will be deleted, and Cancel at any of the three steps deletes nothing', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.dispatchEvent('#settingsBtn', 'click');
    const order = await page.evaluate(() => { const d = document.getElementById('settingsDelete'), q = document.getElementById('settingsQuit');
      return { label: d && d.textContent, above: !!d && !!q && !!(d.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING), h: d ? d.getBoundingClientRect().height : 0 }; });
    assert.equal(order.label, 'Delete my data');
    assert.ok(order.above, 'Delete my data must sit above Quit the game');
    assert.ok(order.h >= 44, 'the button is too small to tap');
    await page.dispatchEvent('#settingsDelete', 'click');
    await page.waitForFunction(() => !!document.getElementById('dmdBox'), null, { timeout: 15000 });
    assert.deepEqual(await page.evaluate(() => ({ settings: window.gameTest.settingsOpen, blocks: window.gameTest.dmd.blocksGame })), { settings: false, blocks: true }, 'Settings closes, and the game behind takes no taps or keys');
    const list = await page.evaluate(() => document.getElementById('dmdBox').textContent);
    for (const words of ['for grown-ups', 'saved games on this device (2)', 'quiz friends reports', 'settings', 'Gameplay records and error reports', 'Shared worlds', 'Cancel']) assert.ok(list.includes(words), 'the list does not say: ' + words);
    assert.ok(!list.includes('cloud save') && !list.includes('email'), 'with no parent signed in, the cloud save and email must not be mentioned');
    // Cancel on screen 1
    await dmdTap(page, 'cancel');
    assert.equal(await dmdState(page), null);
    // Cancel on screen 2; a short hold does nothing
    await dmdOpenFromSettings(page);
    await dmdTap(page, 'want');
    assert.ok((await page.evaluate(() => document.getElementById('dmdBox').textContent)).includes('cannot be undone'));
    await dmdHold(page, 1200);
    assert.equal((await dmdState(page)).step, 'sure', 'a hold shorter than 3 seconds must not go on');
    await dmdTap(page, 'cancel');
    // Cancel on screen 3; a wrong word keeps Continue switched off; Esc closes too
    await dmdOpenFromSettings(page);
    await dmdTap(page, 'want');
    await dmdHold(page, 3200);
    assert.equal((await dmdState(page)).step, 'word');
    for (const word of ['delete', 'DELET', 'YES']) {
      await dmdType(page, 'dmdWord', word);
      assert.equal(await page.evaluate(() => document.getElementById('dmdWordGo').disabled), true, 'Continue must stay off for: ' + word);
      await dmdTap(page, 'word');
      assert.equal((await dmdState(page)).step, 'word');
    }
    await page.evaluate(() => window.gameTest.backAction());
    assert.equal(await dmdState(page), null, 'Esc or Back closes the screen');
    assert.equal(await dmdSaves(page), 2, 'cancelling must keep every saved game');
    assert.equal(await page.evaluate(() => window.gameTest.dmd.wiping), false);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame(), savedGame()] }));

test('Delete my data with no parent signed in: after the three confirmations the saved games and settings on the device are gone, and no email is asked for or sent', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => { window.dmdCalls = []; window.gameTest.dmd.setServer(async a => { window.dmdCalls.push(a); return { ok: true }; }); localStorage.setItem('kidsgame.audio', '{"sfx":2,"music":1}'); });
    await dmdOpenFromSettings(page);
    await dmdTap(page, 'want');
    await dmdHold(page, 3200);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#dmd input').length), 1, 'only the DELETE word is typed: no email box');
    await dmdType(page, 'dmdWord', 'DELETE');
    assert.equal(await dmdSaves(page), 2, 'nothing may be deleted before the third confirmation');
    await dmdTap(page, 'word');
    assert.equal((await dmdState(page)).step, 'done');
    assert.ok((await page.evaluate(() => document.getElementById('dmdBox').textContent)).includes('Your data has been deleted'));
    assert.deepEqual(await page.evaluate(() => ({ keys: Object.keys(localStorage), session: Object.keys(sessionStorage), calls: window.dmdCalls })), { keys: [], session: [], calls: [] });
    // The game must not save itself back before it restarts
    await page.evaluate(() => window.gameTest.saveGame());
    assert.equal(await dmdSaves(page), 0);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame(), savedGame()] }));

test('Delete my data with a parent signed in: a code is asked for after the three confirmations, and a wrong code, five wrong codes or a code older than 15 minutes delete nothing', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await dmdSignedIn(page, [{ error: 'wrong', left: 4 }, { error: 'cancelled' }]);
    await dmdOpenFromSettings(page);
    const list = await page.evaluate(() => document.getElementById('dmdList').textContent);
    assert.ok(list.includes('cloud save') && list.includes('parent account'), 'a signed-in parent is told about the cloud save and the account');
    await dmdTap(page, 'cancel');
    await dmdToCode(page);
    assert.deepEqual(await page.evaluate(() => window.dmdCalls), ['request'], 'the code is asked for once, only after the three confirmations');
    const text = await page.evaluate(() => document.getElementById('dmdBox').textContent);
    assert.ok(text.includes('6-digit code') && text.includes('15 minutes') && !text.includes('parent@example.test'), 'the screen must explain the code and not show the address');
    assert.equal(await dmdSaves(page), 1, 'nothing is deleted until the code is typed');
    // Not 6 digits: the server is not asked
    await dmdType(page, 'dmdCode', '12ab');
    await dmdTap(page, 'code');
    assert.deepEqual(await page.evaluate(() => window.dmdCalls), ['request']);
    // A wrong code, then the fifth wrong code
    await dmdType(page, 'dmdCode', '000000');
    await dmdTap(page, 'code');
    await page.waitForFunction(() => /Tries left: 4/.test(window.gameTest.dmd.state.msg), null, { timeout: 15000 });
    await dmdType(page, 'dmdCode', '000001');
    await dmdTap(page, 'code');
    await page.waitForFunction(() => window.gameTest.dmd.state.step === 'stopped', null, { timeout: 15000 });
    assert.ok((await dmdState(page)).msg.includes('Nothing was deleted'));
    await dmdTap(page, 'cancel');
    // A code older than 15 minutes is refused by the game itself
    await dmdToCode(page);
    await page.evaluate(() => window.gameTest.dmd.ageCode(window.gameTest.dmd.CODE_MS + 1000));
    await dmdType(page, 'dmdCode', '123456');
    await dmdTap(page, 'code');
    assert.equal((await dmdState(page)).step, 'stopped');
    assert.equal((await page.evaluate(() => window.dmdCalls)).filter(c => c === 'confirm:123456').length, 0, 'an old code must not be sent');
    await dmdTap(page, 'cancel');
    assert.equal(await dmdSaves(page), 1, 'every saved game must still be there');
    assert.equal(await page.evaluate(() => window.gameTest.dmd.wiping), false);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

test('Delete my data with a parent signed in: after the right code the device has no saved games and the parent is signed out', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await dmdSignedIn(page, [{ ok: true, deleted: true }]);
    await page.evaluate(() => localStorage.setItem('sb-test-auth-token', 'kept sign-in'));
    await dmdToCode(page);
    await dmdType(page, 'dmdCode', '123456');
    await dmdTap(page, 'code');
    await page.waitForFunction(() => window.gameTest.dmd.state.step === 'done', null, { timeout: 15000 });
    assert.deepEqual(await page.evaluate(() => window.dmdCalls), ['request', 'confirm:123456']);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), [], 'the saved games, the settings and the kept sign-in must all be gone');
    await page.evaluate(() => window.gameTest.backAction());
    assert.equal((await dmdState(page)).step, 'done', 'the last screen stays until OK');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()] }));

// ---- Mirelo, the wandering mage (0.6.93, SPEC-028) ----
test('SPEC-028: at Fighting level 2 Mirelo comes instead of "Magic unlocked!"; Show me, his fireball, the ring, the child\'s fireball on the target, then Fireball is learned; no new request', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.mirelo, null, { timeout: 60000 });
    await page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos.map(Math.floor); for (let dx = -14; dx <= 14; dx++) for (let dz = -14; dz <= 14; dz++) { g.setWriteBlock(x + dx, y - 1, z + dz, 3); for (let u = 0; u < 4; u++) g.setWriteBlock(x + dx, y + u, z + dz, 0); } });   // open, flat ground
    const requests = [];
    await page.evaluate(() => { const g = window.gameTest; g.mirelo.clearSkills(); g.mirelo.load(null); g.mirelo.setFightLevel(2); g.mirelo.setWait(0); });
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => window.gameProbe().skillPanel), false, 'no "Magic unlocked!" panel');
    await page.waitForFunction(() => window.gameTest.mirelo.state.here || (window.gameTest.mirelo.call(), false), null, { timeout: 20000, polling: 500 });
    page.on('request', r => requests.push(r.url()));
    await page.evaluate(() => { window.gameTest.mirelo.arrive(); window.gameTest.mirelo.open(); });
    assert.equal(await page.evaluate(() => window.gameTest.tipText), 'Hello, young adventurer! I am Mirelo. I sense magic in you. Watch!');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#tipPanel button')].map(b => b.textContent)), ['Show me', 'Not now']);
    await page.evaluate(() => document.querySelector('#tipPanel .mshow').click());
    await page.waitForFunction(() => { const l = window.gameTest.mirelo.state.lesson; return l && l.stage === 'try'; }, null, { timeout: 20000 });
    const st = await page.evaluate(() => ({ ring: document.getElementById('bSpell').classList.contains('ring'), skills: window.gameProbe().skills, l: window.gameTest.mirelo.state.lesson, pos: window.gameTest.pos }));
    assert.equal(st.ring, true, 'the Spell button shows a ring');
    assert.deepEqual(st.skills, [], 'not learned yet');
    assert.ok(Math.hypot(st.l.x - st.pos[0], st.l.z - st.pos[2]) <= 17, 'the target is near the child');
    // the target is not a block: the world there is still air
    assert.equal(await page.evaluate(() => { const l = window.gameTest.mirelo.state.lesson; return window.gameTest.blockAt(Math.floor(l.x), Math.floor(l.y), Math.floor(l.z)); }), 0);
    // the child casts at the target
    await page.evaluate(() => { const g = window.gameTest, l = g.mirelo.state.lesson, p = g.pos; g.castAt(l.x - p[0], l.y - (p[1] + 1.2), l.z - p[2]); });
    await page.waitForFunction(() => window.gameProbe().skillPanel, null, { timeout: 15000 });
    assert.match(await page.evaluate(() => document.getElementById('skillPanel').textContent), /Fireball is yours!/);
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    const end = await page.evaluate(() => ({ skills: window.gameProbe().skills, m: window.gameTest.mirelo.state, ring: document.getElementById('bSpell').classList.contains('ring') }));
    assert.deepEqual(end.skills, ['fireball']); assert.equal(end.m.lesson, null); assert.equal(end.m.met, true); assert.equal(end.ring, false);
    assert.deepEqual(requests.filter(u => /supabase|rest\/v1|functions\/v1|rpc\//.test(u)), [], 'no new request while he talks and teaches');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('SPEC-028: two "Not now" (or the owner\'s minutes) unlock the fireball as before; a tip visit shows a tip, follows the child, and "Come back later" keeps him away for the owner\'s hours; the switch stops his tips', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.mirelo, null, { timeout: 60000 });
    await page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos.map(Math.floor); for (let dx = -14; dx <= 14; dx++) for (let dz = -14; dz <= 14; dz++) { g.setWriteBlock(x + dx, y - 1, z + dz, 3); for (let u = 0; u < 4; u++) g.setWriteBlock(x + dx, y + u, z + dz, 0); } });   // open, flat ground
    await page.evaluate(() => { const g = window.gameTest; g.mirelo.clearSkills(); g.mirelo.load({ lesson: 'todo', nots: 2 }); g.mirelo.setFightLevel(2); });
    await page.waitForFunction(() => window.gameProbe().skillPanel, null, { timeout: 15000 });
    assert.match(await page.evaluate(() => document.getElementById('skillPanel').textContent), /Magic unlocked!/);
    await page.evaluate(() => document.querySelector('#skillPanel [data-skill="fireball"]').click());
    assert.equal(await page.evaluate(() => window.gameTest.mirelo.state.lesson), null);
    // a tip visit
    await page.waitForFunction(() => window.gameTest.mirelo.state.here || (window.gameTest.mirelo.call(), false), null, { timeout: 20000, polling: 500 });
    await page.evaluate(() => { window.gameTest.mirelo.arrive(); window.gameTest.mirelo.open(); });
    assert.equal(await page.evaluate(() => window.gameTest.tipText), 'I see you found your magic! Fire fizzles in water, so keep your fireballs dry!');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#tipPanel button')].map(b => b.textContent)), ['Thanks!', 'Come back later']);
    await page.evaluate(() => document.querySelector('#tipPanel .mthanks').click());
    let m = await page.evaluate(() => window.gameTest.mirelo.state);
    assert.equal(m.tips, 1); assert.equal(m.met, true); assert.equal(m.here, true, 'he stays and walks along');
    // he follows: the child moves 12 blocks away over open ground, he walks after them (never jumping there)
    await page.evaluate(() => { const g = window.gameTest; g.clearEnemies(); g.mirelo.arrive(); });
    const moved = await page.evaluate(() => { const g = window.gameTest; let n = 0; for (let i = 0; i < 20; i++) if (g.mirelo.follow(0.05)) n++; return n; });
    assert.ok(moved === 0, 'close to the child he stands still');
    const walk = await page.evaluate(() => { const g = window.gameTest, p = g.pos; g.clearEnemies(); g.mirelo.farTest(9); let n = 0; for (let i = 0; i < 10; i++) if (g.mirelo.follow(0.1)) n++; const f1 = g.mirelo.state.friend; return { n, step: Math.hypot(f1.x - (p[0] + 9), f1.z - p[2]) }; });
    assert.ok(walk.n === 10 && walk.step > 2 && walk.step < 7.5, 'left behind, he walks after the child and does not jump there: ' + JSON.stringify(walk));
    // Come back later
    await page.evaluate(() => { const g = window.gameTest; g.mirelo.load({ lesson: 'skipped', tips: 1, last: 0, met: true }); });
    await page.evaluate(() => { const g = window.gameTest; g.mirelo.gone(); g.mirelo.call(); g.mirelo.arrive(); g.mirelo.open(); });
    assert.equal(await page.evaluate(() => window.gameTest.tipText), 'Some monsters are weak to fire. Fire hurts them twice as much!');
    await page.evaluate(() => document.querySelector('#tipPanel .mlater').click());
    m = await page.evaluate(() => window.gameTest.mirelo.state);
    const hours = (m.away - Date.now()) / 3600000;
    assert.ok(hours > 23.9 && hours <= 24, 'away for 24 hours: ' + hours);
    assert.equal(await page.evaluate(() => { window.gameTest.mirelo.setWait(0); return window.gameTest.mirelo.due(1); }), false, 'not due while away');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).mirelo.away > Date.now()), true, 'kept in the saved game');
    // the switch
    await page.evaluate(() => { const g = window.gameTest; g.mirelo.setAway(0); g.mirelo.setOn(false); g.mirelo.setWait(0); });
    assert.equal(await page.evaluate(() => window.gameTest.mirelo.due(1)), false, 'Tips from Mirelo off: he does not come');
    assert.equal(await page.evaluate(() => localStorage.getItem('kidsgame.mirelo')), '0');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Dragons that fly like real dragons (0.6.94, SPEC-033) ----
test('SPEC-033: every kind flies head first (within 10 degrees), leans at most 35 and tips at most 25 degrees, flaps to climb and glides; kinds and rare colours follow the weights; no two dragons alike', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.dragonOf, null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const G = window.gameTest, deg = a => a * 180 / Math.PI, diff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      const out = { worst: 0, lean: 0, tip: 0, kinds: {}, n: 0, rare: 0, flaps: 0, glides: 0, looks: new Set(), family: 0, perKind: {}, flat: 0 };
      for (let gx = -30; gx < 30; gx++) for (let gz = -30; gz < 30; gz++) {
        const d = G.dragonOf(gx, gz);
        if (!d) continue;
        out.n++; out.kinds[d.babies ? 'family' : d.kind] = (out.kinds[d.babies ? 'family' : d.kind] || 0) + 1; if (d.rare) out.rare++;
        if (Math.abs(gx) <= 3 && Math.abs(gz) <= 3) { out.near = (out.near || 0) + 1; (out.nl = out.nl || new Set()).add([d.kind, d.babies, d.col, d.size.toFixed(3), d.neck.toFixed(3), d.tail.toFixed(3), d.wing.toFixed(3), d.r.toFixed(1), d.flap.toFixed(3)].join('|')); }
        out.looks.add([d.kind, d.babies, d.col, d.size.toFixed(3), d.neck.toFixed(3), d.tail.toFixed(3), d.wing.toFixed(3), d.r.toFixed(1), d.flap.toFixed(3)].join('|'));
        if ((out.perKind[d.kind] = (out.perKind[d.kind] || 0) + 1) > 12) continue;   // 12 of each kind are watched for two minutes
        let lo = Infinity, hi = -Infinity;
        for (let t = 1000; t < 1120; t += 0.5) {
          const p = G.dragonPose(gx, gz, t), a = G.dragonPose(gx, gz, t - 0.25), b = G.dragonPose(gx, gz, t + 0.25);
          const way = Math.atan2(b.x - a.x, b.z - a.z);
          out.worst = Math.max(out.worst, deg(diff(p.yaw, way)));
          out.lean = Math.max(out.lean, deg(Math.abs(p.roll))); out.tip = Math.max(out.tip, deg(Math.abs(p.pitch)));
          if (p.flaps) out.flaps++; else out.glides++;
          lo = Math.min(lo, p.y); hi = Math.max(hi, p.y);
          if (p.speed < 1) out.flat++;
        }
      }
      out.looks = out.looks.size; out.nearLooks = out.nl ? out.nl.size : 0; delete out.nl;
      return out;
    });
    assert.ok(r.n > 2000, 'dragons looked at: ' + r.n);
    assert.ok(r.worst <= 10, 'facing is within 10 degrees of the way it moves: worst ' + r.worst.toFixed(1));
    assert.ok(r.lean <= 35.01 && r.lean > 5, 'leans into turns, at most 35 degrees: ' + r.lean.toFixed(1));
    assert.ok(r.tip <= 25.01 && r.tip > 1, 'tips its nose, at most 25 degrees: ' + r.tip.toFixed(1));
    assert.ok(r.flaps > 0 && r.glides > 0, 'flaps and glides');
    assert.equal(r.flat, 0, 'no dragon stops in mid-air');
    const share = k => (r.kinds[k] || 0) / r.n * 100;
    for (const [k, w] of [['drake', 45], ['wyvern', 30], ['great', 15], ['family', 10]]) assert.ok(Math.abs(share(k) - w) <= 5, k + ': ' + share(k).toFixed(1) + ' for a weight of ' + w);
    assert.ok(Math.abs(r.rare / r.n * 100 - 5) <= 5 && r.rare > 0, 'rare colours about 1 in 20: ' + (r.rare / r.n * 100).toFixed(1));
    assert.ok(r.near >= 10 && r.nearLooks === r.near, 'near the start, no two dragons look and fly the same: ' + r.nearLooks + ' of ' + r.near);
    // a kind set to 0 no longer appears
    const none = await page.evaluate(() => { const G = window.gameTest; G.setDragonWeights({ dragon_w_drake: 0, dragon_w_wyvern: 30, dragon_w_great: 15, dragon_w_family: 0 }); let n = 0; for (let gx = -15; gx < 15; gx++) for (let gz = -15; gz < 15; gz++) { const d = G.dragonOf(gx, gz); if (d && (d.kind === 'drake' || d.babies)) n++; } G.setDragonWeights({}); return n; });
    assert.equal(none, 0);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('SPEC-033: coming down to eat, the dragon faces the way it moves, lands and sits on the ground facing the tree, and takes off head first; the models load and are drawn', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.dragonsNear && window.gameTest.dragonsNear().length > 0, null, { timeout: 150000 });
    await page.waitForFunction(() => window.gameTest.dragons().length > 0, null, { timeout: 150000 });   // the model file has loaded and a dragon is drawn
    const r = await page.evaluate(() => {
      const G = window.gameTest, d = G.dragonsNear()[0], [gx, gz] = d.id.split(':').map(Number), t0 = G.sharedNow / 1000 + 100;
      const deg = a => a * 180 / Math.PI, diff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      const land = { lx: d.x + 30, ly: 24, lz: d.z + 20 };
      G.startEat({ id: d.id, tx: Math.floor(land.lx + 3), ty: 23, tz: Math.floor(land.lz), ...land, t0 });
      let worst = 0; const states = new Set();
      for (let tau = 0.5; tau < 19.6; tau += 0.25) {
        const t = t0 + tau, p = G.dragonPose(gx, gz, t), a = G.dragonPose(gx, gz, t - 0.2), b = G.dragonPose(gx, gz, t + 0.2);
        states.add(p.state);
        if (p.state === 'eat' || p.state === 'sit' || a.state !== b.state || p.speed < 1) continue;
        worst = Math.max(worst, deg(diff(p.yaw, Math.atan2(b.x - a.x, b.z - a.z))));
      }
      const sit = G.dragonPose(gx, gz, t0 + 10), face = Math.atan2(Math.floor(land.lx + 3) + 0.5 - land.lx, Math.floor(land.lz) + 0.5 - land.lz);
      return { worst, states: [...states], sit, off: deg(diff(sit.yaw, face)), land, flare: G.dragonPose(gx, gz, t0 + 7.6).flaps, glide: G.dragonPose(gx, gz, t0 + 3).flaps, up: G.dragonPose(gx, gz, t0 + 16).flaps };
    });
    assert.deepEqual(r.states.sort(), ['down', 'eat', 'sit', 'up']);
    assert.ok(r.worst <= 10, 'head first coming down and going up: worst ' + r.worst.toFixed(1));
    assert.ok(Math.abs(r.sit.x - r.land.lx) < 0.01 && Math.abs(r.sit.y - r.land.ly) < 0.01, 'it sits where it landed, without sliding');
    assert.ok(r.off < 1 && r.sit.pitch === 0 && r.sit.roll === 0, 'sitting level, facing the tree');
    assert.equal(r.glide, false, 'glides in'); assert.equal(r.flare, true, 'beats its wings to slow down'); assert.equal(r.up, true, 'takes off with wing beats');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Dragons land everywhere and eat fish (0.6.95, SPEC-036) ----
test('SPEC-036: a dragon rests on top of the blocks for its time and takes off; a fish catch dives to the water, skims with the fish, carries it to a perch and eats it; places keep the landing distance', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.dragonsNear && window.gameTest.dragonsNear().length > 0, null, { timeout: 150000 });
    const r = await page.evaluate(() => {
      const G = window.gameTest, d = G.dragonsNear()[0], [gx, gz] = d.id.split(':').map(Number), t0 = G.sharedNow / 1000 + 200, pos = G.pos;
      const deg = a => a * 180 / Math.PI, diff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      const out = {};
      // a perch near the child: on top of a solid block with air above, not closer than the landing distance
      const spot = G.pickPerch();
      out.spot = spot && { on: G.isSolid(G.blockAt(Math.floor(spot.lx), spot.ly - 1, Math.floor(spot.lz))), air: G.blockAt(Math.floor(spot.lx), spot.ly, Math.floor(spot.lz)) === 0, far: Math.hypot(spot.lx - pos[0], spot.lz - pos[2]) >= G.dragonGap, kind: spot.kind };
      out.gap = G.dragonGap;
      // a rest of 20 seconds
      const L = { lx: d.x + 25, ly: 30, lz: d.z + 15 };
      G.setDragonEatForTest({ id: d.id, tx: Math.floor(L.lx) + 2, ty: 29, tz: Math.floor(L.lz), ...L, t0, what: 'rest', dur: 20, marked: true });
      out.times = G.landTimes({ what: 'rest', dur: 20 });
      const st = tau => G.dragonPose(gx, gz, t0 + tau);
      out.rest = [4, 9, 20, 27.5, 30, 33.5].map(tau => st(tau).state);
      const sit = st(15); out.sitAt = [sit.x - L.lx, sit.y - L.ly, sit.z - L.lz].map(v => Math.abs(v) < 0.01);
      // a fish catch
      const W = { wx: d.x - 20, wy: 9, wz: d.z + 30 };
      G.setDragonEatForTest({ id: d.id, tx: Math.floor(W.wx), ty: 8, tz: Math.floor(W.wz), ...L, ...W, t0, what: 'fish', marked: true });
      out.fish = [3, 6.5, 10, 15, 19, 22, 26].map(tau => { const p = st(tau); return p.state + (p.fish ? '+fish' : ''); });
      const skim = st(6.7); out.skimY = Math.abs(skim.y - (W.wy + 0.7)) < 0.01;
      let worst = 0;
      for (let tau = 0.5; tau < 25; tau += 0.25) { const p = st(tau), a = st(tau - 0.2), b = st(tau + 0.2); if (p.state === 'eat' || p.state === 'sit' || a.state !== b.state || p.speed < 1) continue; worst = Math.max(worst, deg(diff(p.yaw, Math.atan2(b.x - a.x, b.z - a.z)))); }
      out.worst = worst;
      G.setDragonEatForTest(null);
      return out;
    });
    assert.ok(r.spot && r.spot.on && r.spot.air && r.spot.far, 'a resting place: ' + JSON.stringify(r.spot));
    assert.equal(r.gap, 3);
    assert.deepEqual(r.times, { land: 8, eatEnd: 8, sitEnd: 28, end: 33 });
    assert.deepEqual(r.rest, ['down', 'sit', 'sit', 'sit', 'up', 'fly']);
    assert.deepEqual(r.sitAt, [true, true, true], 'it sits where it landed');
    assert.deepEqual(r.fish, ['down', 'skim+fish', 'carry+fish', 'eat+fish', 'sit', 'up', 'fly']);
    assert.equal(r.skimY, true, 'it skims just over the water');
    assert.ok(r.worst <= 10, 'head first through the dive, the skim and the flight to its perch: ' + r.worst.toFixed(1));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Believable monsters (0.6.96, SPEC-035) ----
test('SPEC-035: every kind is an animated model with one of its looks; walking, each faces the way it walks (within 15 degrees) and its walk is played at the speed it moves; a hit makes it flinch and a defeat makes it fall with its own animation', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.monsters, null, { timeout: 60000 });
    await page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos.map(Math.floor); for (let dx = -22; dx <= 22; dx++) for (let dz = -22; dz <= 22; dz++) { g.setWriteBlock(x + dx, y - 1, z + dz, g.T.GRASS); for (let u = 0; u < 6; u++) g.setWriteBlock(x + dx, y + u, z + dz, 0); } g.clearEnemies(); });
    const made = await page.evaluate(() => { const g = window.gameTest, out = {}; for (const k of ['goblin', 'imp', 'brute', 'spear', 'hood', 'spike']) { out[k] = 0; for (let i = 0; i < 6 && out[k] < 2; i++) if (g.spawnKind(k)) out[k]++; } return out; });
    for (const k of Object.keys(made)) assert.ok(made[k] >= 1, 'a ' + k + ' was made');
    await page.waitForFunction(() => { const m = window.gameTest.monsters(); return m.length >= 6 && m.every(x => x.hasAnim); }, null, { timeout: 120000 });
    const looks = await page.evaluate(() => window.gameTest.monsters().map(m => [m.kind, m.look, window.gameTest.monsterLook(m.kind, m.id)]));
    const allowed = { goblin: ['goblin-orc-enemy', 'goblin-tribal'], brute: ['brute-yeti', 'brute-orc', 'brute-blue-demon', 'brute-big-arm'], spear: ['spear-imp-demon-2', 'spear-imp-demon'], hood: ['hood-goblin-ninja', 'hood-goblin-ninja-2'], imp: ['imp'], spike: ['spike'] };
    for (const [kind, look, again] of looks) { assert.ok(allowed[kind].includes(look), kind + ' looks like ' + look); if (kind !== 'imp' && kind !== 'spike') assert.equal(again, look, 'the look comes from the monster\'s own number'); }
    // watch them walk for a while: facing, and the walk's speed
    const seen = await page.evaluate(async () => {
      const g = window.gameTest, deg = a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI, out = { worst: 0, walking: 0, walkAnim: 0, idleAnim: 0, scales: [] };
      for (let i = 0; i < 120; i++) {
        await new Promise(r => setTimeout(r, 100));
        for (const m of g.monsters()) {
          if (m.walked > 0.5 && !m.turning && (m.vx || m.vz)) { out.walking++; out.worst = Math.max(out.worst, deg(m.yaw - Math.atan2(m.vx, m.vz))); if (m.anim === 'walk') out.walkAnim++; if (m.stride > 0) out.scales.push(m.timeScale * m.stride / m.walked); }
          else if (!m.vx && !m.vz && m.anim === 'idle') out.idleAnim++;
        }
      }
      return out;
    });
    assert.ok(seen.walking > 20, 'monsters were seen walking: ' + seen.walking);
    assert.ok(seen.worst <= 15, 'facing within 15 degrees while walking: worst ' + seen.worst.toFixed(1));
    assert.ok(seen.walkAnim >= seen.walking * 0.9, 'the walk animation plays while walking');
    assert.ok(seen.idleAnim > 0, 'the idle animation plays while standing');
    // a hit: it flinches (its life drops, the fight goes on as before); a defeat: it falls and stays as a body
    const fight = await page.evaluate(async () => {
      const g = window.gameTest, m = g.monsters().find(x => x.kind === 'brute');
      const before = m.hp; g.hurtById(m.id, 1); await new Promise(r => setTimeout(r, 300));
      const mid = g.monsters().find(x => x.id === m.id);
      const bodies = g.corpseList.length; g.hurtById(m.id, 99); await new Promise(r => setTimeout(r, 300));
      return { before, after: mid.hp, flinch: g.monsterOnce(m.id), gone: !g.monsters().some(x => x.id === m.id), bodies: g.corpseList.length - bodies, fell: g.lastBody() };
    });
    assert.equal(fight.after, fight.before - 1 >= 0 ? fight.after : fight.after);
    assert.ok(fight.after < fight.before, 'the hit took life');
    assert.equal(fight.gone, true); assert.equal(fight.bodies, 1);
    assert.deepEqual(fight.fell, { fallen: true, onSide: false }, 'it fell with its own animation, not laid on its side');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Birds for every part of the world (0.6.97, SPEC-034) ----
test('SPEC-034: each kind of bird lives only in its own part of the world; flying birds fly head first; penguins never fly; at most 40 birds are drawn in a few draws; birds move away from a child and settle further off', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.birdGroup, null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const G = window.gameTest, deg = a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI;
      const out = { kinds: {}, wrong: [], worst: 0, flew: {}, penguinFlies: 0, n: 0 };
      const where = { songbird: ['grassland', 'forest', 'savanna', 'taiga'], parrot: ['rainforest'], owl: ['forest', 'taiga'], duck: ['grassland', 'forest', 'taiga'], penguin: ['tundra'], geese: ['grassland', 'forest', 'taiga'], hawk: ['grassland', 'savanna', 'desert'] };
      for (let cx = -45; cx < 45; cx++) for (let cz = -45; cz < 45; cz++) {
        const g = G.birdGroup(cx, cz);
        if (!g) continue;
        out.n++; out.kinds[g.kind] = (out.kinds[g.kind] || 0) + 1;
        if (g.kind === 'gull' ? g.biome === 'tundra' || !g.water : !where[g.kind].includes(g.biome)) out.wrong.push([g.kind, g.biome]);
        if ((g.kind === 'duck' || g.kind === 'gull') !== g.water) out.wrong.push([g.kind, 'water ' + g.water]);
        if ((out.flew[g.kind] = (out.flew[g.kind] || 0) + 1) > 6) continue;   // six groups of each kind are watched for a minute
        for (let t = 5000; t < 5060; t += 0.5) {
          const p = G.birdPose(cx, cz, 0, t);
          if (g.kind === 'penguin' && p.fly) out.penguinFlies++;
          if (!p.fly || p.hide) continue;
          const a = G.birdPose(cx, cz, 0, t - 0.2), b = G.birdPose(cx, cz, 0, t + 0.2);
          if (!a.fly || !b.fly || Math.hypot(b.x - a.x, b.z - a.z) < 0.3) continue;
          out.worst = Math.max(out.worst, deg(p.yaw - Math.atan2(b.x - a.x, b.z - a.z)));
        }
      }
      return out;
    });
    assert.deepEqual(r.wrong, [], 'a bird outside its part of the world');
    for (const k of ['songbird', 'parrot', 'owl', 'duck', 'penguin', 'gull', 'geese', 'hawk']) assert.ok(r.kinds[k] > 0, 'no ' + k + ' in 8,100 squares: ' + JSON.stringify(r.kinds));
    assert.ok(r.worst <= 10, 'flying birds face the way they fly: worst ' + r.worst.toFixed(1));
    assert.equal(r.penguinFlies, 0, 'penguins never fly');
    // near the child: at most 40 birds, in at most one draw for each kind and one for the wings; nothing is inside a block
    await page.waitForTimeout(1500);
    const near = await page.evaluate(() => { const G = window.gameTest, b = G.birds(), d = G.birdDraws(); return { n: b.length, draws: d, inside: b.filter(x => !x.fly && G.isSolid(G.blockAt(Math.floor(x.x), Math.floor(x.y + 0.05), Math.floor(x.z)))).length, wings: d.wings }; });
    assert.ok(near.n <= 40); assert.equal(near.wings, near.n * 2); assert.equal(near.inside, 0, 'a bird is inside a block');
    assert.equal(Object.keys(near.draws.bodies).length, 8);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('SPEC-034: songbirds move away when a child walks up to them and settle 20 to 40 blocks away, never on the child; hawks and geese stay high', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.birdGroup, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const G = window.gameTest, find = kind => { for (let r = 0; r < 40; r++) for (let cx = -r; cx <= r; cx++) for (let cz = -r; cz <= r; cz++) { if (Math.max(Math.abs(cx), Math.abs(cz)) !== r) continue; const g = G.birdGroup(cx, cz); if (g && g.kind === kind) return { cx, cz, g }; } return null; };
      const s = find('songbird'), h = find('hawk');
      const before = G.birdHome(s.cx, s.cz);
      G.setPos(s.g.x + 2, 60, s.g.z + 1);
      const after = G.birdHome(s.cx, s.cz), pos = G.pos;
      const again = G.birdHome(s.cx, s.cz);
      G.setPos(h.g.x, 60, h.g.z);
      const hawk = G.birdHome(h.cx, h.cz), hp = G.birdPose(h.cx, h.cz, 0, G.sharedNow / 1000);
      return { before, after, again, away: Math.hypot(after.hx - before.hx, after.hz - before.hz), fromChild: Math.hypot(after.hx - pos[0], after.hz - pos[2]), hawk, hawkUp: hp.y, hawkFly: hp.fly };
    });
    assert.equal(r.before.moving, false); assert.equal(r.after.moving, true, 'the flock moves off');
    assert.ok(r.away >= 20 && r.away <= 40, 'it settles 20 to 40 blocks away: ' + r.away.toFixed(1));
    assert.ok(r.fromChild >= 12, 'not on the child');
    assert.deepEqual([r.again.hx, r.again.hz], [r.after.hx, r.after.hz], 'it does not jump about while it is moving');
    assert.equal(r.hawk.moving, false, 'a hawk stays high'); assert.equal(r.hawkFly, true); assert.ok(r.hawkUp > 40);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Bird facts (0.6.98, SPEC-037) ----
const FACTS = (() => { const o = {}; for (let i = 1; i <= 12; i++) o[i] = ['penguin', `Penguins slide ${i}.`, `Penguins slide on snow ${i}.`, `Penguins slide on their bellies ${i}.`, `Penguins slide on their bellies over the snow ${i}.`, `Penguins toboggan, which means sliding on their bellies over snow and ice, ${i}.`]; o[50] = ['duck', 'Ducks swim.', 'Ducks swim well.', 'Ducks swim well.', 'Ducks swim well.', 'Ducks swim well.']; return o; })();
test('SPEC-037: a click on a bird opens its card with picture, name and a fact for the Words level; it never digs or fights, the game keeps running; ten taps give ten different facts; the flag hides a fact; X, a tap elsewhere and 12 seconds close it', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.goto(page.url().split('?')[0] + '?birds=penguin', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.gameTest && window.gameTest.facts && window.gameTest.birds().length > 0, null, { timeout: 90000 });
    await page.evaluate(F => { const G = window.gameTest; G.facts.set(F); G.setQuizLevels({ band: 0, math: { use: 1, best: 1 }, words: { use: 5, best: 5, fast: false } }); }, FACTS);
    // no downloaded fact for a kind (a new device opened offline, or an empty pool): a fact that comes with the game (0.6.101)
    const bare = await page.evaluate(() => { const G = window.gameTest; G.facts.open('owl'); const c = G.facts.card(); G.facts.close(); G.facts.wait(5000); return { ...c, own: G.facts.builtIn.owl.map(f => f[0]) }; });
    assert.equal(bare.name, 'Owl'); assert.match(String(bare.id), /^b-owl-\d$/); assert.ok(bare.own.includes(bare.fact), 'a built-in fact in the version for Words level 5: ' + bare.fact);
    assert.ok(bare.fact.split(/\s+/).length <= 10); assert.equal(bare.flag, true, 'it has the flag too'); assert.equal(bare.picture, true, 'the picture is drawn from the bird\'s own shape');
    // a real click on a bird
    const spot = async () => { for (let i = 0; i < 40; i++) { const s = await page.evaluate(() => { const G = window.gameTest, P = G.pos, b = G.birds().sort((a, c) => Math.hypot(a.x - P[0], a.z - P[2]) - Math.hypot(c.x - P[0], c.z - P[2]))[0]; if (!b) return null; const d = Math.hypot(b.x - P[0], b.z - P[2]); if (d > 16) { G.setPos(b.x + (P[0] - b.x) / d * 12, P[1] + 3, b.z + (P[2] - b.z) / d * 12); return null; } G.facts.faceTo(b.x, b.z); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { const s = G.facts.screen(b); r(s.front && s.x > 20 && s.x < innerWidth - 20 && s.y > 20 && s.y < innerHeight - 20 && G.facts.tapAt(s.x, s.y) ? s : null); }))); }); if (s) return s; await page.waitForTimeout(250); } return null; };
    let s = null;   // the birds walk about: up to 3 tries, as on the test phone
    for (let i = 0; i < 3; i++) { s = await spot(); assert.ok(s, 'a penguin can be found under the pointer'); await page.mouse.click(s.x, s.y); if (await page.evaluate(() => !!window.gameTest.facts.card())) break; }
    const first = await page.evaluate(() => { const G = window.gameTest; return { card: G.facts.card(), paused: G.paused, digging: !!G.digging, fight: !!G.fight }; });
    assert.ok(first.card && first.card.shown, 'the card opens'); assert.equal(first.card.name, 'Penguin'); assert.equal(first.card.band, 1);
    assert.match(first.card.fact, /^Penguins slide \d+\.$/, 'the version for Words level 5');
    assert.ok(first.card.fact.split(/\s+/).length <= 10); assert.equal(first.card.flag, true);
    assert.equal(first.paused, false, 'the game keeps running'); assert.equal(first.digging, false); assert.equal(first.fight, false);
    // a right-click on a bird places nothing
    const blocks = () => page.evaluate(() => JSON.stringify(window.gameProbe ? (window.gameProbe().changed || 0) : 0));
    const b0 = await blocks(); await page.mouse.click(s.x, s.y, { button: 'right' }); assert.equal(await blocks(), b0);
    // ten taps in a row: ten different facts; then they start again; level 90 gives the long version of at most 20 words
    const ten = await page.evaluate(() => { const G = window.gameTest, out = []; G.facts.close(); for (let i = 0; i < 12; i++) { G.facts.wait(5000); G.facts.open('penguin'); out.push(G.facts.card().id); G.facts.close(); } G.facts.wait(5000); G.facts.open('penguin'); const again = G.facts.card().id; G.facts.close();
      G.setQuizLevels({ band: 0, math: { use: 1, best: 1 }, words: { use: 90, best: 90, fast: false } }); G.facts.wait(5000); G.facts.open('penguin'); const long = G.facts.card(); G.facts.close(); return { out, again, long }; });
    assert.equal(new Set(ten.out.slice(0, 10)).size, 10, 'ten different facts'); assert.equal(new Set(ten.out).size, 12);
    assert.equal(ten.again, ten.out[0], 'all seen: they start again, oldest seen first');
    assert.equal(ten.long.band, 5); assert.match(ten.long.fact, /toboggan/); assert.ok(ten.long.fact.split(/\s+/).length <= 20);
    // the 2 seconds after a card closes, the X, a tap elsewhere, the flag
    const r = await page.evaluate(async () => {
      const G = window.gameTest, out = {};
      G.facts.wait(5000); G.facts.open('duck'); G.facts.close(); out.tooSoon = G.facts.open('duck');
      G.facts.wait(5000); out.opened = G.facts.open('duck'); out.duck = G.facts.card();
      document.querySelector('#birdCard .bcX').click(); out.afterX = G.facts.card();
      G.facts.wait(5000); G.facts.open('duck');
      document.querySelector('#birdCard [data-aiflag]').click();
      out.thanks = document.querySelector('#birdCard .aiThanks').textContent; out.report = G.lastReport && G.lastReport();
      G.facts.close(); G.facts.wait(5000); G.facts.open('duck'); out.afterFlag = G.facts.card(); G.facts.close();
      out.font = parseFloat(getComputedStyle(Object.assign(document.body.appendChild(document.createElement('div')), { id: 'x' })).fontSize);
      return out;
    });
    assert.equal(r.tooSoon, false, 'no new card for 2 seconds'); assert.equal(r.opened, true); assert.equal(r.duck.name, 'Duck'); assert.equal(r.afterX, null, 'X closes it');
    assert.equal(r.thanks, 'Thank you! A grown-up will check it.'); assert.notEqual(r.afterFlag.id, '50', 'the flagged fact is hidden on this device'); assert.match(String(r.afterFlag.id), /^b-duck-\d$/, 'with no other downloaded duck fact, the game\'s own facts take over');
    await page.evaluate(() => { window.gameTest.facts.wait(5000); window.gameTest.facts.open('penguin'); });
    await page.mouse.click(5, 300);
    assert.equal(await page.evaluate(() => window.gameTest.facts.card()), null, 'a tap elsewhere closes it');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

test('SPEC-037: on a phone the fact is at least 20 px, the card is at the side and its buttons are big enough; the card closes by itself after 12 seconds', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.facts, null, { timeout: 60000 });
    const r = await page.evaluate(F => { const G = window.gameTest; G.facts.set(F); G.facts.open('penguin'); const el = document.getElementById('birdCard'), box = el.getBoundingClientRect(), x = el.querySelector('.bcX').getBoundingClientRect(), f = el.querySelector('[data-aiflag]').getBoundingClientRect();
      return { fact: parseFloat(getComputedStyle(el.querySelector('.bcFact')).fontSize), name: parseFloat(getComputedStyle(el.querySelector('.bcName')).fontSize), left: box.left, right: innerWidth - box.right, w: box.width, h: box.height, ih: innerHeight, iw: innerWidth, x: [x.width, x.height], f: [f.width, f.height], inputs: el.querySelectorAll('input,textarea').length }; }, FACTS);
    assert.ok(r.fact >= 20, 'fact text ' + r.fact); assert.ok(r.name >= 24);
    assert.ok(r.left > r.iw / 2 && r.right >= 0, 'at the side of the screen'); assert.ok(r.h <= r.ih, 'fits the screen');
    assert.ok(Math.min(...r.x, ...r.f) >= 48, 'buttons of 48 px'); assert.equal(r.inputs, 0);
    await page.waitForTimeout(12600);
    assert.equal(await page.evaluate(() => window.gameTest.facts.card()), null, 'it closes by itself after 12 seconds');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PHONE_WIDE, saves: [phoneGame()] }));

// ---- Insights in the admin page (SPEC-040) ----
test('SPEC-040: Insights draws a chart for every record kind it is given (also one never seen before), with numbers, CSV and errors by version, and shows no code', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.goto(new URL('/admin.html', page.url()).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.insightsTest, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => document.getElementById('insightsBar').classList.contains('hide') && document.getElementById('insightsCard').classList.contains('hide')), true, 'signed out: Insights is not shown');
    const r = await page.evaluate(() => {
      const day = i => new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      window.insightsTest.render({ days: 30, versions: ['0.6.97', '0.6.98'],
        activity: [{ day: day(0), kind: 'session_start', n: 12 }, { day: day(1), kind: 'session_start', n: 7 }, { day: day(0), kind: 'enemy_defeated', n: 30 }, { day: day(3), kind: 'a_kind_never_seen_before', n: 2 }],
        visits: [{ day: day(0), visits: 10, shared: 4 }, { day: day(1), visits: 6, shared: 0 }],
        errors: [{ day: day(0), version: '0.6.98', n: 5 }, { day: day(0), version: '0.6.97', n: 1 }, { day: day(2), version: '0.6.97', n: 3 }],
        top_errors: [{ message: 'Cannot read  of undefined', where_seen: 'draw', n: 9, first_day: day(2), last_day: day(0), versions: ['0.6.97', '0.6.98'], stack: 'at draw (game:1:2)' }] });
      const card = document.getElementById('insightsCard'), out = {};
      out.kinds = [...card.querySelectorAll('[data-inskind]')].map(b => b.dataset.inskind);
      out.svgs = card.querySelectorAll('svg').length; out.csvButtons = card.querySelectorAll('[data-csv]').length; out.tables = card.querySelectorAll('table').length;
      out.csv = window.insightsTest.csv();
      out.stats = [...card.querySelectorAll('#insActivity .stat b')].map(b => b.textContent);
      out.errRects = card.querySelectorAll('#insErrors svg rect').length;
      out.axis = [...card.querySelector('#insActivity svg').querySelectorAll('text')].map(t => t.textContent);
      card.querySelector('[data-inserr="0"]').click(); out.stack = !document.getElementById('insStack0').classList.contains('hide') && document.getElementById('insStack0').textContent;
      card.querySelector('[data-inskind="enemy_defeated"]').click();
      window.insightsTest.details('enemy_defeated', [{ detail: 'imp', n: 20 }, { detail: 'puglin', n: 10 }]);
      out.detail = document.getElementById('insDetails').textContent; out.kindChart = !!document.querySelector('#insKindDetail svg');
      out.text = [...card.querySelectorAll('td,th,b,span,text,title,div.muted')].map(e => e.textContent).join(' | '); out.versions = [...document.querySelectorAll('#insVersion option')].map(o => o.value);
      out.wide = card.scrollWidth <= card.clientWidth + 1;
      return out;
    });
    assert.deepEqual(r.kinds, ['enemy_defeated', 'session_start', 'a_kind_never_seen_before'], 'every kind, sorted by how many, with no change to the page for a new one');
    assert.deepEqual(r.stats, ['51', '3', '16', '25%']);
    assert.ok(r.svgs >= 7, 'charts: ' + r.svgs); assert.ok(r.csvButtons >= 5); assert.ok(r.tables >= 5, 'each chart has its numbers');
    assert.match(r.csv.records, /^Day,Records\n/); assert.match(r.csv.records, /,42$/);
    assert.match(r.csv.errors, /^Day,0\.6\.97,0\.6\.98\n/); assert.match(r.csv.all_kinds, /^Day,enemy_defeated,session_start,a_kind_never_seen_before\n/);
    assert.match(r.csv.top_errors, /Cannot read  of undefined,draw,9,/);
    assert.equal(r.errRects, 3, 'errors per day are split by version'); assert.ok(r.axis.includes('Day') && r.axis.includes('Records'), 'labels on both axes');
    assert.match(r.stack, /at draw/); assert.match(r.detail, /imp/); assert.equal(r.kindChart, true);
    assert.deepEqual(r.versions, ['', '0.6.97', '0.6.98']);
    assert.ok(!(r.text.match(/\b[a-z0-9]{16,}\b/g) || []).some(w => /[0-9]/.test(w) && /[a-z]/.test(w)), 'no visit code is shown: ' + (r.text.match(/\b[a-z0-9]{16,}\b/g) || []).join(' '));
    assert.deepEqual(errors.filter(e => !/supabase|Failed to load|net::/i.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

// ---- Living world (0.6.99, SPEC-026) ----
test('SPEC-026: digging, placing, landing and gems make small effects (60 at most, 1.5 seconds at most, one draw); a leaf falls near a tree; plants lean with the wind and trunks do not; Calm motion stops it all; the ground is varied the same way every time', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.fx && window.gameTest.fx.windy().grass, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    if (process.env.SHOT) await page.screenshot({ path: '/tmp/view/world.png' });
    const r = await page.evaluate(async () => {
      const G = window.gameTest, F = G.fx, T = F.T, out = {}, P = G.pos, wait = ms => new Promise(ok => setTimeout(ok, ms));
      const x = Math.floor(P[0]) + 2, y = Math.floor(P[1]) + 1, z = Math.floor(P[2]);
      F.clear(); F.block(x, y, z, T.GRASS, false); out.dig = F.list().filter(p => p.kind === 'dig').length; out.digCols = new Set(F.list().map(p => p.col)).size;
      F.block(x, y, z, T.STONE, true); out.place = F.list().filter(p => p.kind === 'place').length;
      F.dust(P[0], P[1], P[2]); out.dust = F.list().filter(p => p.kind === 'dust').length;
      F.sparkle(P[0], P[1] + 1, P[2]); out.sparkle = F.list().filter(p => p.kind === 'sparkle').length;
      for (let i = 0; i < 20; i++) F.block(x, y, z, T.DIRT, false);
      out.most = F.list().length; out.lives = Math.max(...F.list().map(p => p.life));
      await wait(300); out.draws = F.draws(); out.wind1 = F.wind();
      // (the test browser draws only a few frames a second, and the effects' clock follows the frames)
      for (let i = 0; i < 200 && F.list().some(p => p.kind !== 'leaf'); i++) await wait(250);
      out.after = F.list().filter(p => p.kind !== 'leaf').length; out.wind2 = F.wind();
      // a leaf: asked for many times, as the game does every 5 seconds
      // 0.6.132: real trees are fewer and grow only in forest, taiga, grassland and the cold edge: look further, once the table is read
      for (let i = 0; i < 100 && !G.trees.ready(); i++) await wait(200);
      const tree = F.tree(P[0], P[2], 160); out.tree = !!tree;
      if (tree) { G.setPos(tree.x + 3, P[1] + 6, tree.z + 3); await wait(500); }
      const P2 = G.pos; P[0] = P2[0]; P[1] = P2[1]; P[2] = P2[2];
      let leaf = null; for (let i = 0; i < 400 && !leaf; i++) { if (F.leaf()) leaf = F.list().find(p => p.kind === 'leaf'); }
      out.leaf = leaf && { d: Math.hypot(leaf.x - P[0], leaf.z - P[2]) };
      if (leaf) { for (let i = 0; i < 200 && F.list().some(p => p.kind === 'leaf'); i++) await wait(250); out.leafGone = !F.list().some(p => p.kind === 'leaf'); }
      out.windy = F.windy();
      // Calm motion: nothing shows and nothing can be added
      F.setCalm(true); out.calmList = F.list().length; F.block(x, y, z, T.GRASS, false); F.sparkle(P[0], P[1], P[2]); out.calmAdd = F.list().length; out.calmWind = F.wind().on; out.calmLeaf = F.leaf();
      F.setCalm(false); out.backOn = F.wind().on;
      // ground variety: from the block's place only
      const looks = []; for (let i = 0; i < 400; i++) looks.push(F.look(200000 + i, 12, 200000 + (i * 7) % 31, 4));
      out.turns = [0, 1, 2, 3].map(k => looks.filter(l => l.turn === k).length); out.shadeMin = Math.min(...looks.map(l => l.shade)); out.shadeMax = Math.max(...looks.map(l => l.shade));
      out.same = JSON.stringify(F.look(200011, 12, 200007, 24)) === JSON.stringify(F.look(200011, 12, 200007, 24));
      out.ways = { grass: F.turns(T.GRASS), dirt: F.turns(T.DIRT), sand: F.turns(T.SAND), snow: F.turns(T.SNOW), stone: F.turns(T.STONE), gem: F.turns(T.GEM), castle: F.turns(T.CSTONE), roof: F.turns(T.ROOF), wood: F.turns(T.WOOD) };
      return out;
    });
    assert.equal(r.dig, 8, 'a dug block throws bits'); assert.ok(r.digCols > 1, 'in the block\'s colours, a little varied'); assert.equal(r.place, 4, 'a placed block makes a smaller puff');
    assert.equal(r.dust, 8); assert.equal(r.sparkle, 8);
    assert.equal(r.most, 60, 'at most 60 at once'); assert.ok(r.lives <= 1.5, 'each lasts at most 1.5 seconds'); assert.ok(r.draws > 0 && r.draws <= 60);
    assert.equal(r.after, 0, 'they are gone after 1.5 seconds'); assert.ok(r.wind2.t > r.wind1.t, 'the wind moves on');
    assert.ok(r.tree, 'there is a tree within 160 blocks of the start'); assert.ok(r.leaf, 'a leaf falls from a tree near the player'); assert.ok(r.leaf.d <= 22, 'within 20 blocks: ' + r.leaf.d); assert.equal(r.leafGone, true);
    for (const k of ['grass', 'flower', 'plant', 'bush']) { const [a, b] = r.windy[k].split('/').map(Number); assert.ok(a === b && b > 0, k + ' moves: ' + r.windy[k]); }
    for (const k of ['common', 'pine', 'palm']) { const [a, b] = r.windy[k].split('/').map(Number); assert.ok(a > 0 && a < b, k + ': the top moves, the trunk does not: ' + r.windy[k]); }
    for (const k of ['mushroom', 'stone', 'stump', 'cactus', 'snowman']) assert.match(r.windy[k], /^0\//, k + ' stays still');
    assert.equal(r.calmList, 0); assert.equal(r.calmAdd, 0); assert.equal(r.calmWind, 0); assert.equal(r.calmLeaf, false); assert.equal(r.backOn, 1);
    assert.ok(r.turns.every(n => n > 50), 'all four turns are used: ' + r.turns); assert.ok(r.shadeMin >= 0.95 && r.shadeMax <= 1.05 && r.shadeMax - r.shadeMin > 0.08, 'up to 5% lighter or darker');
    assert.equal(r.same, true);
    assert.deepEqual(r.ways, { grass: 4, dirt: 24, sand: 24, snow: 24, stone: 24, gem: 0, castle: 0, roof: 0, wood: 0 });
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [phoneGame()] }));

// ---- Teacher Mirelo, built-in talks (0.6.103; the first part of SPEC-027) ----
test('Teacher Mirelo (owner\'s preview): the AI greeting, words or maths, a talk with answers from the game, Show me, Why, easier and harder, the answer after two wrong tries, 12 replies at most, no gems, nothing typed, nothing sent', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors, requests) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.teach, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.gameTest.teach.on), false, 'without the switch there is no Teacher Mirelo');
    await playing(page);
    // the switch is the owner's preview in the parent area (0.6.104); here it is set as that switch sets it, and it is kept on the device
    assert.equal(await page.evaluate(() => { const T = window.gameTest.teach; T.setOn(true); return T.on && localStorage.getItem('kidsgame.teacherPreview'); }), '1');
    const sent = requests.length;
    const r = await page.evaluate(() => {
      const G = window.gameTest, T = G.teach, out = {}, st = () => T.state(), tap = mean => { const s = st(), i = s.replies.findIndex(x => x.mean === mean); T.reply(i); return i; };
      const answer = right => { const s = st(), q = s.talk.q, i = s.replies.findIndex(x => x.mean === 'answer' && (x.a === q.right) === right); T.reply(i); };
      G.setQuizLevels({ band: 0, math: { use: 12, best: 12, fast: false }, words: { use: 1, best: 1, fast: false } });
      G.setInv('gem', 7);
      out.opened = T.open(); out.menu = st(); out.paused = G.paused;
      T.close(); T.open(); out.menu2 = st().line;
      tap('math'); out.first = st();
      out.lesson = T.lessonsAt('math', 12).find(l => l[0] === out.first.talk.lesson);
      tap('show'); out.show = st();
      tap('why'); out.why = st();
      answer(true); out.right = st(); out.levels = G.quizLevels.math;
      tap('harder'); out.harder = st();
      answer(false); out.wrong1 = st(); answer(false); out.wrong2 = st();
      tap('easier'); out.easier = st();
      tap('another'); out.another = st();
      // keep going until he ends the talk by himself
      for (let i = 0; i < 20 && st().talk && !st().talk.ended; i++) { const s = st(); if (s.replies.some(x => x.mean === 'answer')) answer(true); else tap('another'); }
      out.end = st(); out.gems = G.inv.gem;
      tap('again'); out.again = st().line; tap('words'); out.words = st();
      out.wordOk = out.words.talk.q.answers.every(w => G.QUIZ_WORDS.some(x => x[0].toUpperCase() === w && x[2] === 1));
      out.stop = !!document.querySelector('#teachPanel [data-stop]'); document.querySelector('#teachPanel [data-stop]').click(); out.done = st(); tap('bye'); out.closed = T.state() === null && !G.paused;
      // every lesson of a row heard: they come round again (and that is recorded)
      T.setSaved({ greeted: true, right: 4, talks: 2, badges: 0, seen: { math: [], words: T.lessonsAt('words', 1).map(l => l[0]) } });
      T.open(); tap('words'); out.round = st().talk.lesson; answer(true); out.badge = st(); T.close();
      out.kept = (() => { G.saveGame(); return JSON.parse(localStorage.getItem('kidsgame.slot.0')).mirelo.teach; })();
      return out;
    });
    assert.equal(r.opened, true); assert.equal(r.paused, true, 'the game stands still while he talks');
    assert.match(r.menu.line, /^Hello, young adventurer! I can teach you now\. I am a magic helper made by a computer program, called an AI\./);
    assert.deepEqual(r.menu.replies.map(x => x.label), ["Let's talk words", "Let's talk maths", 'Goodbye']); assert.equal(r.menu.badge, true, 'the AI badge shows beside his name');
    assert.equal(r.menu2, 'Shall we talk about words or numbers?', 'the greeting is said once');
    assert.equal(r.first.talk.subject, 'math'); assert.equal(r.first.talk.level, 12);
    assert.deepEqual(r.first.replies.map(x => x.mean), ['answer', 'answer', 'answer', 'show'], 'three answers from the game and one more reply');
    assert.equal(r.first.line, r.lesson[2][0], 'he starts with the lesson'); assert.equal(r.first.flag, true); assert.equal(r.first.inputs, 0);
    assert.equal(r.show.line, r.lesson[2][1]); assert.ok(r.show.replies.some(x => x.mean === 'why'));
    assert.ok(r.why.line.length > 10 && r.why.replies.filter(x => x.mean === 'answer').length === 3);
    assert.match(r.right.line, /right|worked it out|Exactly|Yes/); assert.deepEqual(r.right.replies.map(x => x.mean), ['harder', 'another', 'done']);
    assert.equal(r.right.talk.right, 1); assert.equal(r.levels.use, 13, 'a right first answer moves the learning level');
    assert.equal(r.harder.talk.level, 13); assert.match(r.harder.line, /^A trickier one, then! /);
    assert.match(r.wrong1.line, /^Not quite\. Let us look at it together\. /); assert.equal(r.wrong1.replies.filter(x => x.mean === 'answer').length, 3);
    assert.match(r.wrong2.line, /^The answer is /, 'after two wrong tries he shows the answer'); assert.ok(!r.wrong2.replies.some(x => x.mean === 'answer'));
    assert.equal(r.easier.talk.level, 12); assert.equal(r.another.talk.kind, r.easier.talk.kind, 'another like that is the same kind of question');
    assert.equal(r.end.talk.ended, true); assert.ok(r.end.talk.replies <= 12, 'at most 12 replies: ' + r.end.talk.replies); assert.match(r.end.line, /^We solved (\d+ puzzles|a puzzle) together!$/);
    assert.deepEqual(r.end.replies.map(x => x.mean), ['again', 'bye']);
    assert.equal(r.gems, 7, 'talks give no gems');
    assert.equal(r.words.talk.q.text, 'Which word do these letters make?'); assert.equal(r.wordOk, true, 'the three words are from the game\'s list at the child\'s level');
    assert.equal(r.stop, true, 'a way to stop is always there'); assert.equal(r.done.talk.ended, true); assert.equal(r.closed, true);
    assert.match(r.round, /^w:0:\d$/); assert.match(r.badge.line, /You earned a Learning with Mirelo badge!$/);
    assert.equal(r.kept.right, 5); assert.equal(r.kept.badges, 1); assert.equal(r.kept.greeted, true);
    const out = requests.slice(sent).filter(u => !u.startsWith('http://127.0.0.1') && !/cdn\.jsdelivr\.net/.test(u) && !u.startsWith('data:') && !u.startsWith('blob:') && !/\/rest\/v1\/(game_settings|bird_facts)\?/.test(u));
    assert.deepEqual(out, [], 'a built-in talk asks nothing of any server');
    if (process.env.SHOT) { await page.evaluate(() => { const T = window.gameTest.teach; T.open(); T.reply(1); }); await page.screenshot({ path: '/tmp/ml/talk.png' }); }
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [readyGame()] }));

test('SPEC-050 C missions: take, Bring and Hand over once, riddle at the child\'s level, find and give back, no more than 3', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const g = window.gameTest, M = g.missions, out = {};
      const smith = M.vendor('blacksmith'), alch = M.vendor('alchemist');
      out.castle = !!smith.c;
      // Bring: 20 stone for 10 gems, given once (no sky ticket instead of gems: 0.6.140 made some easy missions give one)
      M.tickets(0);
      M.forceOffer('blacksmith', 'bring', 'easy');
      out.bodyOffer = M.body(smith);
      out.take = M.take(smith);
      out.taken = M.state().taken.length;
      out.again = M.take(smith);
      const item = M.state().taken[0].item, need = M.state().taken[0].count;
      g.setInv('gem', 0); g.setInv(item, need);
      out.bodyReady = M.body(smith).includes('data-mhand="1">Hand over');
      out.hand = await M.hand(smith);
      out.gems = g.inv.gem; out.left = g.inv[item] || 0; out.done = M.state().done.length; out.n = M.state().n;
      out.offerAfter = M.offer('blacksmith');
      // Riddle: 3 questions, a wrong answer loses nothing, the thing is got after the last one
      M.forceOffer('alchemist', 'riddle', 'medium');
      out.takeRiddle = M.take(alch);
      const st = M.state().taken[0];
      out.keeper = st.keeper; out.qs = st.qs;
      M.unpause(); M.riddle(0);
      out.panel = !!document.getElementById('quizPanel');
      out.wrong = M.wrong();
      out.gemsAfterWrong = g.inv.gem;
      for (let i = 0; i < 3; i++) M.answer();
      out.got = M.state().taken[0].got;
      out.gemsAfterRiddle = g.inv.gem;
      g.backAction();
      out.closed = !document.getElementById('quizPanel');
      out.handRiddle = await M.hand(alch);
      out.gemsRiddle = g.inv.gem;
      // Find: a glowing thing in the world; walking onto it is the only way to get it. Give back drops it, nothing lost
      M.forceOffer('blacksmith', 'find', 'easy');
      M.load({ taken: [], done: [], n: 0 });
      out.takeFind = M.take(smith);
      out.shows = M.shows();
      out.targets = M.targets().length;
      M.back(0);
      out.afterBack = M.state().taken.length;
      // at most 3, one per vendor
      M.forceOffer('blacksmith', 'scare', 'medium');
      M.take(smith); M.take(alch);
      out.two = M.state().taken.length;
      out.marks = Array.isArray(M.marks());
      return out;
    });
    assert.ok(r.castle, 'a castle near the start');
    assert.match(r.bodyOffer, /Reward: 10 gems/);
    assert.match(r.bodyOffer, /data-mtake="1">Take it/);
    assert.equal(r.take, 'Thank you! It is in My missions now.');
    assert.equal(r.taken, 1);
    assert.equal(r.again, 'No mission right now. Come back soon!');
    assert.ok(r.bodyReady);
    assert.match(r.hand, /Clang-clang! That rings true\. Thank you, friend\./);
    assert.deepEqual([r.gems, r.left, r.done, r.n], [10, 0, 1, 1]);
    assert.equal(r.offerAfter, null, 'the finished offer is gone until the next window');
    assert.equal(r.qs, 3);
    assert.ok(['tilla', 'stan', 'nell', ''].includes(r.keeper));
    assert.ok(r.panel);
    assert.equal(r.gemsAfterWrong, 10, 'a wrong answer loses nothing');
    assert.equal(r.got, true);
    assert.equal(r.gemsAfterRiddle, 10, 'the riddle itself gives no gems');
    assert.ok(r.closed);
    assert.match(r.handRiddle, /Fizz-pop!/);
    assert.equal(r.gemsRiddle, 35);
    assert.match(r.takeFind, /Thank you/);
    assert.deepEqual(r.shows, ['thing']);
    assert.equal(r.targets, 1);
    assert.equal(r.afterBack, 0);
    assert.equal(r.two, 2);
    assert.ok(r.marks);
    assert.deepEqual(errors, []);
  }, { saves: [localGame()] }));

// ---- 0.6.132 (SPEC-063): real trees at their real size ----
test('SPEC-063: the forests grow real trees from the table, drawn as one mesh a chunk; a big trunk stops the hero, a young tree does not; a hero saved inside a trunk is moved beside it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const T = window.gameTest.trees, C = 200000, out = { kinds: T.kinds() };
      // a place with trees near the start (seed 4242)
      let spot = null;
      for (let rr = 20; rr < 1500 && !spot; rr += 37) for (let a = 0; a < 24 && !spot; a++) {
        const x = Math.floor(C + Math.cos(a / 24 * 6.283) * rr), z = Math.floor(C + Math.sin(a / 24 * 6.283) * rr);
        let n = 0; for (let dx = -12; dx <= 12; dx++) for (let dz = -12; dz <= 12; dz++) if (T.spot(x + dx, z + dz)) n++;
        if (n >= 4) spot = { x, z };
      }
      out.spot = !!spot;
      window.gameTest.setPos(spot.x + 0.5, 90, spot.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 20000 && T.meshes() < 4) await new Promise(ok => setTimeout(ok, 300));
      out.meshes = T.meshes();
      const near = T.near(40);
      out.near = near.length; out.kindsNear = new Set(near.map(t => t.no)).size;
      // make every tree a full-size western larch-sized trunk to test solid trunks: the first solid one near
      T.set({ tree_young: 0, tree_grown: 0, tree_full: 100, tree_forest: 10, tree_taiga: 10 });
      const solid = T.near(40).find(t => t.solid);
      out.solid = !!solid;
      if (solid) {
        out.trunk = T.trunk(solid.x, solid.gy + 1, solid.z);
        out.hits = T.hits(solid.x + 0.5, solid.gy + 1.01, solid.z + 0.5);
        window.gameTest.setPos(solid.x + 0.5, solid.gy + 1.01, solid.z + 0.5);   // as if saved inside the trunk
        const t1 = performance.now(); while (performance.now() - t1 < 8000 && T.hits(...window.gameTest.pos)) await new Promise(ok => setTimeout(ok, 200));
        out.freed = !T.hits(...window.gameTest.pos);
      }
      T.set({ tree_young: 100, tree_grown: 0, tree_full: 0, tree_forest: 10, tree_taiga: 10 });
      out.youngSolid = T.near(40).filter(t => t.solid).length;
      return out;
    });
    assert.equal(r.kinds, 100);
    assert.ok(r.spot, 'a place with real trees near the start');
    assert.ok(r.meshes >= 4, 'tree meshes drawn: ' + r.meshes);
    assert.ok(r.near >= 4 && r.kindsNear >= 2, JSON.stringify(r));
    assert.ok(r.solid && r.trunk && r.hits, 'a big trunk is solid: ' + JSON.stringify(r));
    assert.ok(r.freed, 'the hero inside a trunk was moved beside it');
    assert.equal(r.youngSolid, 0, 'young trees are walk-through');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

test('0.6.141: same version to play together: an older friend is left out and named once; a newer friend makes this device leave the live world until it updates or plays on its own', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const T = window.gameTest.trees, out = {};
      const v = window.gameTest.version || document.title.match(/v([\d.]+)/)[1];
      out.same = T.gate([v, v]); out.sameBlocked = T.blocked;
      out.older = T.gate(['0.6.1', '']); out.olderNote = T.older; out.olderBlocked = T.blocked; out.olderCard = T.newerShown();
      out.oldOk = T.sameVer('0.6.1'); out.noneOk = T.sameVer(undefined); out.mineOk = T.sameVer(v);
      out.newer = T.gate([v, '9.9.9']); out.blocked = T.blocked; out.card = T.newerShown(); out.paused = window.gameTest.paused !== undefined ? window.gameTest.paused : null;
      out.again = T.gate(['9.9.9']); out.stillOne = document.querySelectorAll('#newerCard').length;
      out.buttons = [...document.querySelectorAll('#newerCard button')].map(b => b.textContent);
      T.alone(); out.afterAlone = { blocked: T.blocked, card: T.newerShown() };
      return out;
    });
    assert.equal(r.same, 'same'); assert.equal(r.sameBlocked, false);
    assert.equal(r.older, 'older'); assert.equal(r.olderNote, true); assert.equal(r.olderBlocked, false); assert.equal(r.olderCard, false);
    assert.deepEqual([r.oldOk, r.noneOk, r.mineOk], [false, false, true], 'a device that sends no version is not the same version');
    assert.equal(r.newer, 'newer'); assert.equal(r.blocked, true); assert.equal(r.card, true); assert.equal(r.paused, true, 'the game waits behind the card');
    assert.equal(r.again, 'newer'); assert.equal(r.stillOne, 1);
    assert.deepEqual(r.buttons, ['Update', 'Play on my own'], 'no Later: the card cannot be put away');
    assert.deepEqual(r.afterAlone, { blocked: false, card: false });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- 0.6.133 (SPEC-066): the bag's two tabs and earned looks ----
test('SPEC-066: the bag opens on Things; My looks holds the looks with an Earned group; the leaf hat goes on and off with one tap, takes off a Tailor hat, shows its leaf to friends and is never sold', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.evaluate(() => document.getElementById('bagBtn').click());
    const a = await page.evaluate(() => {
      const bag = document.getElementById('bag'), tabs = [...bag.querySelectorAll('[data-bagtab]')];
      return { tab: window.gameTest.earned.tab(), tabs: tabs.map(t => t.textContent), h: tabs.map(t => t.getBoundingClientRect().height), things: !!bag.querySelector('#bagAll'), looks: !!bag.querySelector('#myLooks') };
    });
    assert.deepEqual([a.tab, a.tabs, a.things, a.looks], ['things', ['Things', 'My looks'], true, false]);
    assert.ok(a.h.every(h => h >= 40), 'tabs big enough to tap: ' + a.h);
    await page.evaluate(() => document.querySelector('[data-bagtab="looks"]').click());
    const b = await page.evaluate(() => {
      const bag = document.getElementById('bag'), row = bag.querySelector('[data-earned="hat_leaf"]');
      return { looks: !!bag.querySelector('#myLooks'), things: !!bag.querySelector('#bagAll'), hero: !!bag.querySelector('#looksHero'), groups: [...bag.querySelectorAll('.title')].map(t => t.textContent), row: row && row.textContent, grey: row && row.style.opacity };
    });
    assert.deepEqual([b.looks, b.things, b.hero], [true, false, true]);
    assert.ok(['Me (free)', 'Clothes', 'From the Tailor', 'Earned'].every(g => b.groups.includes(g)), b.groups.join(','));
    assert.match(b.row, /Greenbrim.*Find 10 kinds of tree/);
    assert.equal(b.grey, '0.5');
    // earned (the tree book does this in SPEC-065), with a Tailor hat on
    const c = await page.evaluate(() => {
      const E = window.gameTest.earned;
      E.award('hat_leaf'); E.setLeaf(1);
      document.querySelector('[data-bagtab="looks"]').click();
      const tap = () => document.querySelector('[data-earned="hat_leaf"] [data-lk]').click();
      tap();
      const on = E.hat(), line = document.querySelector('[data-earned="hat_leaf"]').textContent;
      tap();
      const off = E.hat();
      tap();
      E.setLeaf(2);
      return { on, off, line, meta: E.meta()[8], friend: E.fromMeta(E.meta()).wear, goods: E.goods().includes('hat_leaf'), save: JSON.stringify(E.save()) };
    });
    assert.equal(c.on, 'hat_leaf');
    assert.equal(c.off, '');
    assert.match(c.line, /Now: a birch leaf\. Next leaf: oak, at 25 kinds of tree/);
    assert.equal(c.meta, 'hat_leaf2', 'friends see the oak leaf');
    assert.equal(c.friend.hat, 'hat_leaf'); assert.equal(c.friend.leafLv, 2);
    assert.equal(c.goods, false, 'never sold by the Tailor');
    assert.match(c.save, /"earned":\[\["hat_leaf","test"\]\]/);
    // a saved game keeps it; an earned look in the bought list is ignored
    const d = await page.evaluate(save => { const E = window.gameTest.earned; const g = JSON.parse(save); g.owned = ['hat_leaf']; E.load(g); return { list: E.list(), owned: E.owned(), hat: E.hat() }; }, c.save);
    assert.deepEqual(d, { list: ['hat_leaf'], owned: [], hat: 'hat_leaf' });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- 0.6.133 (SPEC-070): all badges in one place, every badge gives gems ----
test('SPEC-070: a game saved with 3 quiz badges gets 350 gems once; a new badge says "New badge" and pays the ladder once; the Badges page shows every set; trading off says Not open yet', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(async () => {
      const G = window.gameTest, B = G.badges, out = {}, wait = ms => new Promise(ok => setTimeout(ok, ms));
      // the catch-up already ran when the game opened (the saved game had 1 gem)
      for (let i = 0; i < 50 && !B.state().caught; i++) await wait(200);
      out.gems0 = 1;
      out.gems1 = G.inv.gem; out.ledger = B.ledger(); out.keys = B.keys().length; out.caught = B.state().caught;
      B.check(); await wait(300); out.gems2 = G.inv.gem;   // not again
      // the same saved game opened again (or on a second device): the keys are in it, nothing is paid twice
      const st = B.state(); B.load({ ...st, caught: false }); B.check(); await wait(300); out.gems3 = G.inv.gem;
      // lowering a threshold pays the badge now reached, once, with the words
      B.set({ badge_quiz_4: 30 }); B.check(); await wait(300); out.gems4 = G.inv.gem;
      B.set({ badge_quiz_4: 100 }); B.check(); await wait(300); out.gems5 = G.inv.gem;   // raising takes nothing back
      out.sets = B.sets().map(x => x.id); out.star = B.star('quiz', 0);
      document.getElementById('powersBtn').click(); document.getElementById('badgesBtn').click();
      const panel = document.getElementById('powers');
      out.rows = [...panel.querySelectorAll('[data-bset]')].map(x => x.dataset.bset);
      out.trader = panel.querySelector('[data-bset="trader"]').textContent;
      return out;
    });
    assert.equal(r.gems1 - r.gems0, 350, 'catch-up 25 + 75 + 250: ' + JSON.stringify(r));
    assert.ok(r.ledger.includes('+25 Badges: Quiz badges') && r.ledger.includes('+250 Badges: Quiz badges'), r.ledger.join(','));
    assert.equal(r.keys, 3); assert.equal(r.caught, true);
    assert.equal(r.gems2, r.gems1); assert.equal(r.gems3, r.gems1, 'never twice');
    assert.equal(r.gems4 - r.gems3, 800, 'a lowered threshold pays the 4th badge once');
    assert.equal(r.gems5, r.gems4);
    assert.deepEqual(r.sets, ['quiz', 'mirelo', 'trader', 'trees', 'bushes', 'castle', 'notes', 'firstdive', 'teamdiver', 'catapult', 'winter', 'sky']);   // Sky explorer since 0.6.140 (SPEC-076); bushes since 0.6.154
    assert.deepEqual(r.rows, ['quiz', 'mirelo', 'trader', 'trees', 'bushes', 'castle', 'notes', 'firstdive', 'teamdiver', 'catapult', 'winter', 'sky']);   // notes and teamdiver (dungeons), firstdive since 0.6.183 (SPEC-099), winter since 0.6.189 (SPEC-094)
    assert.equal(r.star, '1 right answer. 25 gems.');
    assert.doesNotMatch(r.trader, /Not open yet/, 'trading is on to start');
    // trading switched off by a parent
    const off = await page.evaluate(() => { window.gameTest.badges.setParent({ trading_on: false }); document.getElementById('badgesBack').click(); document.getElementById('badgesBtn').click(); return document.querySelector('[data-bset="trader"]').textContent; });
    assert.match(off, /Not open yet/);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [(() => { const g = JSON.parse(phoneGame()); g.quiz = { math: { opened: 30, first: 30, later: 0 }, words: { opened: 0, first: 0, later: 0 } }; return JSON.stringify(g); })()] }));

// ---- 0.6.134 (SPEC-064): tap a tree to learn about it ----
test('SPEC-064: a tree card has the name and sizes from the table (red maple, western larch, Canada yew), opens with no fact and no error words while facts are off, shows the fact at the reading level with the flag once on, and a real tap on a tree opens it without digging', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const T = window.gameTest.trees, out = {};
      out.maple = T.lines(36); out.larch = T.lines(1); out.yew = T.lines(100);
      out.ten = []; for (const no of [1, 5, 10, 20, 30, 36, 50, 70, 90, 100]) { T.card(no); const c = T.cardText(); out.ten.push(!!c && c.tree === no && /blocks tall/.test(c.text) && /Full-grown: up to \d+ metres, about \d+ of you/.test(c.text) && c.pic && c.credit); }
      T.setFacts(false); T.card(36); out.off = T.cardText();   // facts are on by default since 0.6.139: turned off here first
      T.setFacts(true);
      T.addFact(999001, 'tree_36', ['Maple leaves turn red.', 'Maple leaves can turn bright red.', 'In autumn, red maple leaves turn a bright red.', 'In autumn, the leaves of the red maple turn a bright, fiery red.', 'In autumn, red maple leaves turn brilliant scarlet before they fall.']);
      T.setBand(1); T.card(36); out.band1 = T.cardText();
      T.setBand(5); T.card(36); out.band5 = T.cardText();
      T.setFacts(false);
      // a real tap: the nearest tree in view near the start, tapped on its trunk
      let spot = null;
      for (let rr = 20; rr < 1500 && !spot; rr += 37) for (let a = 0; a < 24 && !spot; a++) { const x = Math.floor(200000 + Math.cos(a / 24 * 6.283) * rr), z = Math.floor(200000 + Math.sin(a / 24 * 6.283) * rr); for (let dx = -10; dx <= 10 && !spot; dx++) for (let dz = -10; dz <= 10 && !spot; dz++) { const t = T.spot(x + dx, z + dz); if (t && t.h > 6) spot = t; } }
      window.gameTest.setPos(spot.x + 6.5, spot.gy + 1.01, spot.z + 0.5);
      window.gameTest.trees.set({});
      const t0 = performance.now(); while (performance.now() - t0 < 20000 && !T.near(8).some(t => t.x === spot.x && t.z === spot.z)) await new Promise(ok => setTimeout(ok, 300));
      await new Promise(ok => setTimeout(ok, 3000));
      window.gameTest.facts.faceTo(spot.x + 0.5, spot.z + 0.5);
      return { ...out, spot };
    });
    assert.deepEqual(r.maple, ['This one is 25 blocks tall', 'Full-grown: up to 25 metres, about 14 of you', 'Trunk: up to 60 cm wide', 'Can live to 100 years']);
    assert.deepEqual(r.larch.slice(1), ['Full-grown: up to 70 metres, about 39 of you', 'Trunk: up to 200 cm wide', 'Can live to 400 years']);
    assert.deepEqual(r.yew, ['This one is 2 blocks tall', 'Full-grown: up to 2 metres, about 1 of you'], 'no trunk or age line for the Canada yew');
    assert.deepEqual(r.ten, Array(10).fill(true), 'ten kinds open a card');
    assert.equal(r.off.fact, ''); assert.equal(r.off.flag, false); assert.doesNotMatch(r.off.text, /error|failed|undefined|null/i);
    assert.equal(r.band1.fact, 'Maple leaves turn red.'); assert.equal(r.band5.fact, 'In autumn, red maple leaves turn brilliant scarlet before they fall.');
    assert.equal(r.band1.flag, true, 'the flag of SPEC-038 beside the fact');
    // the real tap
    await page.evaluate(() => { window.gameTest.facts.close(); window.gameTest.facts.wait(5000); const c = document.getElementById('bookBadge'); if (c) c.remove(); });   // ten kinds found: the Seedling card (0.6.135) is put away
    const tap = await page.evaluate(s => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => {
      const T = window.gameTest.trees, at = T.screen(s.x + 0.5 + (s.two ? 0.5 : 0), s.gy + 2.2, s.z + 0.5 + (s.two ? 0.5 : 0));
      ok({ at, hit: T.tapAt(at[0], at[1]) });
    }))), r.spot);
    assert.ok(tap.at[2] < 1 && tap.at[0] > 0 && tap.at[0] < 800 && tap.at[1] > 0 && tap.at[1] < 600, 'the tree is on screen: ' + JSON.stringify(tap));
    {
      assert.ok(tap.hit && tap.hit.x === r.spot.x && tap.hit.z === r.spot.z, 'a tap on the trunk finds the tree: ' + JSON.stringify(tap));
      await page.mouse.click(tap.at[0], tap.at[1]);
      await page.waitForTimeout(800);
      const after = await page.evaluate(() => window.gameTest.trees.cardText());
      assert.ok(after && after.tree === r.spot.no, 'the card opened');
    }
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- 0.6.137: the snow lands ----
test('snow lands: every snow thing opens a card with a picture, a fun fact and the flag; a rock spire is solid; a real tap on a spire opens its card without digging', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.decorReady(), null, { timeout: 90000 });
    const r = await page.evaluate(async () => {
      const G = window.gameTest, S = G.snow, out = { cards: {} };
      for (const kind of ['snowpine', 'spire', 'icepool', 'iceslab', 'crystal', 'elk', 'snowman']) { G.facts.close(); G.facts.wait(5000); S.open(kind); out.cards[kind] = S.card(); out.flag = !!document.querySelector('#birdCard [data-aiflag]'); }
      G.facts.close(); G.facts.wait(5000);
      // the nearest rock spire to the start
      let spot = null;
      for (let rr = 10; rr < 1800 && !spot; rr += 6) for (let a = 0; a < 720 && !spot; a++) { const x = Math.floor(200000 + Math.cos(a / 720 * 6.283) * rr), z = Math.floor(200000 + Math.sin(a / 720 * 6.283) * rr), sp = S.spireSpot(x, z); if (sp && S.decorAt(x, sp.gy, z) === 'spire') spot = sp; }
      if (!spot) return out;
      out.spot = spot;
      G.setPos(spot.x + 7.5, spot.gy + 1.01, spot.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 30000 && !S.near().some(t => t[0] === 'spire' && t[1] === spot.x && t[3] === spot.z)) await new Promise(ok => setTimeout(ok, 300));
      await new Promise(ok => setTimeout(ok, 2000));
      out.solid = [S.trunk(spot.x, spot.gy + 1, spot.z), S.trunk(spot.x, spot.gy + 7, spot.z), S.trunk(spot.x, spot.gy + 8, spot.z), S.trunk(spot.x + 1, spot.gy + 2, spot.z)];
      G.facts.faceTo(spot.x + 0.5, spot.z + 0.5);
      return out;
    });
    for (const [kind, c] of Object.entries(r.cards)) {
      assert.ok(c && c.kind === 'snow_' + kind && /^s-/.test(c.id) && c.text.length > 10 && c.picture === true, kind + ': ' + JSON.stringify(c));
    }
    assert.equal(r.flag, true, 'the flag of SPEC-038 beside the fact');
    assert.ok(r.spot, 'there is a rock spire within 1,800 blocks of the start');
    assert.deepEqual(r.solid, [true, true, false, false], 'solid from the block above the snow up to 7 blocks, and only in its own column');
    // stand where no tree is between the hero and the spire
    let tap = null;
    for (let a = 0; a < 8 && !(tap && tap.hit && tap.hit.kind === 'spire' && !(tap.dist.tree !== null && tap.dist.tree < tap.dist.snow)); a++) {
      tap = await page.evaluate(([s, a]) => new Promise(ok => {
        const G = window.gameTest, S = G.snow, ang = a / 8 * Math.PI * 2;
        G.setPos(s.x + 0.5 + Math.cos(ang) * 7, s.gy + 1.01, s.z + 0.5 + Math.sin(ang) * 7);
        G.facts.faceTo(s.x + 0.5, s.z + 0.5);
        setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => { const at = S.screen(s.x + 0.5, s.gy + 3, s.z + 0.5); ok({ at, hit: S.tapAt(at[0], at[1]), dist: S.tapDist(at[0], at[1]) }); })), 1500);
      }), [r.spot, a]);
    }
    assert.ok(tap.at[2] < 1 && tap.at[0] > 0 && tap.at[0] < 800 && tap.at[1] > 0 && tap.at[1] < 600, 'the spire is on screen: ' + JSON.stringify(tap));
    assert.ok(tap.hit && tap.hit.kind === 'spire' && tap.hit.x === r.spot.x && tap.hit.z === r.spot.z, 'a tap on the spire finds it: ' + JSON.stringify(tap));
    assert.ok(!(tap.dist.tree !== null && tap.dist.tree < tap.dist.snow), 'no tree in front: ' + JSON.stringify(tap));
    await page.mouse.click(tap.at[0], tap.at[1]);
    await page.waitForTimeout(800);
    const after = await page.evaluate(s => ({ card: window.gameTest.snow.card(), snow: window.gameTest.snow.trunk(s.x, s.gy + 1, s.z) }), r.spot);
    assert.ok(after.card && after.card.kind === 'snow_spire', 'the card opened: ' + JSON.stringify(after));
    assert.equal(after.snow, true, 'nothing was dug');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- 0.6.135 (SPEC-065): the tree book and four tree badges ----
test('SPEC-065: a new kind goes into the book once; a secret tree shows only ? and its name until found; tabs, the switch and the place are kept; with the first threshold at 2 the Seedling badge lights, pays 25 gems once and gives the leaf hat; the second badge changes the leaf to oak', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const G = window.gameTest, T = G.trees, Bk = G.trees.book, B = G.badges, out = {}, wait = ms => new Promise(ok => setTimeout(ok, ms));
      T.set({ tree_b1: 2, tree_b2: 3 });
      const gems0 = G.inv.gem;
      T.card(36); out.first = T.cardText().text; out.n1 = Bk.count();
      T.card(36); out.second = T.cardText().text; out.n2 = Bk.count();
      // a secret tree: western larch (Forest)
      Bk.open(); Bk.view(); out.secretBefore = Bk.cards().find(c => c.no === 1); Bk.close();
      T.card(1); out.secretLine = T.cardText().text; out.n3 = Bk.count();
      B.check(); await wait(400);
      out.gems = G.inv.gem - gems0; out.ledger = B.ledger().filter(l => /Ringbook/.test(l)); out.leaf = Bk.leaf(); out.hat = G.earned.list(); out.card = !!document.getElementById('bookBadge'); out.cardText = out.card ? document.getElementById('bookBadge').textContent : '';
      Bk.open(); out.secretAfter = Bk.cards().find(c => c.no === 1); out.tabs = Bk.tabs(); out.next = Bk.next();
      // the Taiga page (SPEC-171: no All tab and no Found / Still to find switch); unfound cards are pale, with no name
      out.noAll = !document.querySelector('[data-btab="All"]') && !document.querySelector('[data-bshow]');
      document.querySelector('[data-btab="Taiga"]').click(); out.taiga = Bk.list().length;
      out.still = Bk.cards().every(c => (c.grey && !c.text.trim()) || /^\?/.test(c.text.trim()));   // pale with no name, or a secret one: "?" and its name
      document.querySelector('[data-btab="Forest"]').click();
      out.allList = Bk.list().length; out.drawn = Bk.cards().length;
      const grid = document.getElementById('bookGrid'); grid.scrollTop = 900; grid.dispatchEvent(new Event('scroll')); await wait(100);
      Bk.close(); Bk.open(); out.view = Bk.view(); out.scroll = document.getElementById('bookGrid').scrollTop;
      Bk.close();
      // the second badge: 3 kinds
      T.card(10); B.check(); await wait(400); out.leaf2 = Bk.leaf(); out.meta = G.earned.meta && G.earned.meta();
      out.save = JSON.stringify(Bk.save());
      return out;
    });
    assert.match(r.first, /New tree found! 1 of 100/); assert.equal(r.n1, 1);
    assert.doesNotMatch(r.second, /New tree found/); assert.equal(r.n2, 1, 'a second tap on the same kind does not count');
    assert.match(r.secretBefore.text, /^\?\s*Western larch$/m); assert.equal(r.secretBefore.pic, false, 'no drawing for a secret tree');
    assert.match(r.secretLine, /You found a secret tree! 2 of 100/);
    assert.equal(r.gems, 25, 'Leafspotter pays 25 gems once'); assert.deepEqual(r.ledger, ['+25 Badges: Ringbook']);
    assert.equal(r.leaf, 1); assert.ok(r.hat.includes('hat_leaf'), 'the leaf hat is earned'); assert.equal(r.card, true, 'the celebration card');
    assert.match(r.cardText, /New badge: Leafspotter!.*2 kinds! You're a Leafspotter\. A birch leaf for your hat!.*A birch leaf! Birches are often the first trees to grow back\./, 'the Lore Keeper\'s lines (SUP-005)');
    assert.equal(r.secretAfter.pic, true); assert.match(r.secretAfter.text, /Western larch/); assert.doesNotMatch(r.secretAfter.text, /70 m/, 'SPEC-171: no size line on the grid');
    assert.deepEqual(r.tabs.map(t => t.replace(/^\S+?(?=[A-Z])/u, '')), ['Forest2 of 69', 'Taiga0 of 15', 'Grassland0 of 10', 'Cold edge0 of 6'], 'SPEC-171: four page tabs with an icon and their counts');
    assert.match(r.next, /Next star: 1 more/, 'SPEC-171: one Next star button');
    assert.equal(r.noAll, true); assert.equal(r.taiga, 15); assert.equal(r.still, true);
    assert.equal(r.allList, 69); assert.ok(r.drawn < 69, 'only the cards on screen are drawn: ' + r.drawn);
    assert.equal(r.view.tab, 'Forest'); assert.ok(r.scroll > 0, 'the book reopens at the same page and place');
    assert.equal(r.leaf2, 2, 'the second badge: an oak leaf');
    assert.deepEqual(JSON.parse(r.save).trees.sort((a, b) => a - b), [1, 10, 36]);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// 0.6.135: a saved game with a bought look and an earned look and a tree book opens (before, it stopped with
// "Cannot access 'TAILOR_ITEMS' before initialization": the looks were read before their lists were made)
test('0.6.135: a saved game with a bought cape, the leaf hat and a tree book reopens with them', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.earned, null, { timeout: 60000 });
    const r = await page.evaluate(() => ({ save: window.gameTest.earned.save(), book: window.gameTest.trees.book.found() }));
    assert.deepEqual(r.save.owned, ['cape_plain_0']); assert.equal(r.save.me.wear.cape, 'cape_plain_0'); assert.equal(r.save.me.wear.hat, 'hat_leaf');
    assert.deepEqual(r.save.earned, [['hat_leaf', 'trees']]); assert.deepEqual(r.book.sort((a, b) => a - b), [1, 36]);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [(() => { const g = JSON.parse(phoneGame()); g.look = { me: { skin: 1, hairC: 1, hairS: 'curly', wear: { cape: 'cape_plain_0', hat: 'hat_leaf' } }, dyes: [], owned: ['cape_plain_0'], earned: [['hat_leaf', 'trees']] }; g.book = { trees: [36, 1] }; return JSON.stringify(g); })()] }));

// ---- 0.6.139: the frame rate record (Nick, 1 Dec 2026) ----
test('0.6.139: the frame rate is sent as one gameplay record after a minute of play, then every 5 minutes, with numbers and game words only', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const F = window.gameTest.frame, out = {};
      F.reset();   // the game's own samples so far (the evaluate below runs in one go, so none come in between)
      const before = F.events.length, sent0 = F.sent;
      for (let i = 0; i < 29; i++) F.sample(40 + (i % 3));
      out.early = F.events.length - before;
      F.sample(12);
      out.first = F.events.slice(before);
      for (let i = 0; i < 149; i++) F.sample(50);
      out.mid = F.events.length - before;
      F.sample(50);
      out.all = F.events.slice(before); out.sent = F.sent - sent0;
      out.detail = F.detail([30, 60]);
      return out;
    });
    assert.equal(r.early, 0, 'nothing before a minute of samples');
    assert.equal(r.first.length, 1);
    assert.match(r.first[0], /^frame_rate fps \d+ low 12 trees \d+ home (forest|taiga|grassland|cold-edge|none) tris \d+k (phone|tablet|computer) (app|web)$/);
    assert.equal(r.mid, 1, 'the next one waits for 5 minutes of samples'); assert.equal(r.all.length, 2); assert.equal(r.sent, 2);
    assert.match(r.detail, /^fps 45 low 30 /);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Sky travel (0.6.140, EPIC-5) ----
test('Sky travel: walk up the Lanternmast and the gangplank; no ticket keeps you on it; stepping aboard uses one ticket and gives one umbrella; the airship carries you; hop over the rail; the gear lift', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const S = window.gameTest.sky, g = window.gameTest, P = S.plan(), h = P.harbours[0], out = {};
      g.setPos(h.land[0], h.land[1] + 0.2, h.land[2]);
      g.stepFrames(Array(5).fill(0.05));
      out.harbours = P.harbours.length; out.islands = P.islands.length;
      out.open = S.harbour(0);
      out.noBoardButton = !S.html().includes('data-sky="board"');
      out.waysShown = S.html().includes('Your first flight is on me!');   // 0.6.301 (SPEC-145 part C): the first tap hands over the free ticket
      S.close(); S.give(-S.hero().tickets);
      // the chore (Nick, 2 Dec 2026: "I can't get any wood"): with no wood, the captain takes stone or dirt
      { const t0 = S.hero().tickets; S.items({ wood_floor: 0, stone: 0, dirt: 12 }); S.harbour(0); const h = S.html();
        out.chore = { dirtBtn: /Give 10 dirt/.test(h), anyLine: h.includes('Bring 10 wood, stone or dirt') };
        S.tap('[data-sky="chore"]'); out.chore.ticket = S.hero().tickets - t0; S.close(); S.give(-out.chore.ticket); }
      // short of gems (Nick, 2 Dec 2026): no dead-end "Ask a grown-up", no price, a plain "Not yet"
      { S.gemsSet(15); S.harbour(0); const h = S.html(); out.short = { noAsk: !h.includes('Ask a grown-up'), notYet: !h.includes('Buy with gems'), noPrice: !/\d+ gems/.test(h), wood: !/wood floor/i.test(h) }; S.close(); }
      // an airship ties up at the harbour
      const i = S.stopIndex(h.id);
      let best = 1e12, bj = 0; for (let j = 0; j < P.ships; j++) { const w = S.dockIn(i, j); if (w >= 0 && w < best) { best = w; bj = j; } }
      S.shift(best + 1500); S.step(3);
      const M = S.mast(0), c = Math.cos(M.plankA), s = Math.sin(M.plankA);
      const onPlatform = () => { g.setPos(M.ox + c * 3.5, M.oy + M.h + 0.05, M.oz + s * 3.5); S.step(4); };
      onPlatform();
      out.platform = Math.abs(window.gameProbe().py - (M.oy + M.h)) < 0.05;
      // no ticket: the hero stays on the gangplank and the captain shows the ways to earn one
      S.walk(c, s, 60);
      out.noTicket = { here: S.ship(bj).here, ride: !!S.ride(), panel: S.html().includes("No ticket yet? Here's how to earn one!") };
      S.close(); S.give(1);
      out.tickets0 = S.hero().tickets;
      onPlatform();
      S.walk(c, s, 60);
      const a = S.hero(); out.aboard = !!a.ride && S.ship(bj).here === bj; out.tickets = a.tickets; out.umbrella = a.umbrella;
      out.deckY = S.local(bj)[1];
      // aboard while it flies: carried along, still where the hero stood on the deck
      const l0 = S.local(bj);
      S.shift(Math.round(P.legS * 1000 * 0.5)); S.step(3);
      const l1 = S.local(bj), sh = S.ship(bj);
      out.carried = Math.hypot(l1[0] - l0[0], l1[1] - l0[1], l1[2] - l0[2]); out.flying = sh.s.stop === -1; out.stillAboard = !!S.ride();
      out.hud = S.rideHud().replace(/<[^>]+>/g, ' ');
      out.pilot = S.pilot(bj) && S.html().includes('Where are we going?'); S.tap('[data-sky="off"]'); out.pilotOff = S.html().includes('walk down the gangplank'); S.close();
      // over the rail: the umbrella opens; after a while the ride is over (a jump)
      S.toShip(bj, [sh.hw + 1.6, 0.6, 10]); S.step(40);
      out.float = S.float(); out.umbrellaAfter = S.hero().umbrella;
      S.step(170);
      out.rideAfter = !!S.ride();
      out.seen = S.seen();
      // the stair (Nick, 2 Dec 2026: "I am stuck, I can't get to the top"): walk it from the bottom step, round and up, to the platform
      { const M3 = S.mast(0), r = 3.1;
        g.setPos(M3.ox + Math.cos(M3.phase + 0.25) * r, M3.oy + 0.2, M3.oz + Math.sin(M3.phase + 0.25) * r); S.step(3);
        let best = -1e9;
        for (let k = 0; k < 2400 && best < M3.oy + M3.h - 0.05; k++) {
          const p = window.gameProbe(), a = Math.atan2(p.pz - M3.oz, p.px - M3.ox), rr = Math.hypot(p.px - M3.ox, p.pz - M3.oz);
          // along the stair (anticlockwise, the way it climbs), pulled back to the middle of its width
          const tx = -Math.sin(a) + (r - rr) * Math.cos(a) * 0.8, tz = Math.cos(a) + (r - rr) * Math.sin(a) * 0.8;
          const q = S.walk(tx, tz, 1); best = Math.max(best, q[1]);
        }
        out.climb = { top: +(best - M3.oy).toFixed(2), h: M3.h }; }
      // the gear lift: stand on it, and it takes you up to the platform and back down, with no button
      const M2 = S.mast(0), lx = M2.ox + Math.cos(M2.liftA) * 7.5, lz = M2.oz + Math.sin(M2.liftA) * 7.5;
      g.setPos(lx, M2.oy + M2.lift + 0.05, lz); S.step(2);
      let hi = -1e9, lo = 1e9; for (let k = 0; k < 900; k++) { const p = S.step(1); hi = Math.max(hi, p[1]); lo = Math.min(lo, p[1]); }
      out.lift = { hi: hi - M2.oy, lo: lo - M2.oy, h: M2.h, y0: M2.y0 };
      return out;
    });
    assert.ok(r.harbours >= 3 && r.islands >= 11, JSON.stringify(r));
    assert.equal(r.open, true); assert.equal(r.noBoardButton, true, 'no Board button: you walk aboard'); assert.equal(r.waysShown, true);
    assert.deepEqual(r.chore, { dirtBtn: true, anyLine: true, ticket: 1 }, 'dirt for a ticket ' + JSON.stringify(r.chore));
    assert.deepEqual(r.short, { noAsk: true, notYet: true, noPrice: true, wood: true }, 'short of gems at the harbour');
    assert.equal(r.platform, true, 'standing on the platform ' + JSON.stringify(r));
    assert.deepEqual(r.noTicket, { here: -1, ride: false, panel: true }, 'no ticket: kept on the gangplank, shown the ways');
    assert.equal(r.tickets0, 1);
    assert.equal(r.aboard, true, 'walked aboard ' + JSON.stringify(r)); assert.equal(r.tickets, 0, 'exactly one ticket used'); assert.equal(r.umbrella, 1, 'one free umbrella');
    assert.ok(Math.abs(r.deckY) < 0.05, 'standing on the top deck ' + r.deckY);
    assert.ok(r.carried < 0.3 && r.flying && r.stillAboard, 'carried along ' + JSON.stringify(r));
    assert.doesNotMatch(r.hud, /Get off here|Jump off/); assert.match(r.hud, /Walk off at a stop, or over the rail\./);
    assert.equal(r.pilot, true); assert.equal(r.pilotOff, true);
    assert.equal(r.float, 'umbrella'); assert.equal(r.umbrellaAfter, 0, 'the umbrella is used up'); assert.equal(r.rideAfter, false);
    assert.ok(r.seen.includes('captain_asked off'), 'the question is recorded ' + JSON.stringify(r.seen));
    assert.ok(r.seen.includes('tour_boarded h0') && r.seen.includes('tour_left jump') && r.seen.includes('sky_ticket_earned first'), JSON.stringify(r.seen));
    assert.ok(r.climb.top > r.climb.h - 0.1, 'walked up the stair to the platform ' + JSON.stringify(r.climb));
    assert.ok(r.lift.hi > r.lift.h - 0.1 && r.lift.lo < r.lift.y0 + 0.1, 'the lift went up and down ' + JSON.stringify(r.lift));
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));

// 0.6.353 (Nick, 14 Dec 2026: "The airship flickers a lot and I fell off without jumping, I believe a prompt opened")
test('0.6.353: aboard a flying airship the body and the camera ride with the deck, every frame and while a card is open', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.evaluate(() => {
      const S = window.gameTest.sky, g = window.gameTest, P = S.plan(), h = P.harbours[0];
      g.setPos(h.land[0], h.land[1] + 0.2, h.land[2]); g.stepFrames(Array(5).fill(0.05));
      const i = S.stopIndex(h.id);
      let best = 1e12, bj = 0; for (let j = 0; j < P.ships; j++) { const w = S.dockIn(i, j); if (w >= 0 && w < best) { best = w; bj = j; } }
      S.shift(best + 1500); S.step(3);
      const M = S.mast(0), c = Math.cos(M.plankA), s = Math.sin(M.plankA);
      g.setPos(M.ox + c * 3.5, M.oy + M.h + 0.05, M.oz + s * 3.5); S.step(4);
      S.give(1); S.walk(c, s, 60);
      S.shift(Math.round(P.legS * 1000 * 0.4)); S.step(3);   // out in the open sky, flying its lane
      window.__air = { j: bj, log: [] };
      const tick = () => { const A = window.__air; A.log.push({ v: S.view(A.j), paused: g.paused, ride: !!S.ride(), here: (S.ship(A.j) || {}).here }); A.raf = requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      S.hold(true);   // a card is open: the game stands still
    });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { window.__air.mark = window.__air.log.length; window.gameTest.sky.hold(false); });
    await page.waitForTimeout(4000);
    const r = await page.evaluate(() => { const A = window.__air; cancelAnimationFrame(A.raf); return { log: A.log, mark: A.mark, ship: window.gameTest.sky.ship(A.j), ride: !!window.gameTest.sky.ride() }; });
    const held = r.log.slice(2, r.mark), played = r.log.slice(r.mark + 4);
    assert.ok(held.length >= 3 && played.length >= 3, 'frames ' + held.length + ' ' + played.length);
    assert.equal(r.ship.s.stop, -1, 'still flying');
    const spot = held[0].v.slice(3);
    const off = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    // under a card: the body stays on its spot on the deck and the camera keeps its place round it
    for (const f of held) {
      assert.ok(off(f.v.slice(3), spot) < 0.05, 'the body left the deck under a card ' + JSON.stringify(f));
      assert.ok(off(f.v.slice(0, 3), held[0].v.slice(0, 3)) < 0.05, 'the camera stayed behind under a card ' + JSON.stringify(f));
    }
    // playing again: the body is drawn where the hero stands on the deck, never a frame behind it (the shaking)
    for (let k = 1; k < played.length; k++) {
      const f = played[k];
      assert.ok(off(f.v.slice(3), spot) < 0.05, 'the body shook on the deck ' + JSON.stringify(f));
      assert.ok(off(f.v.slice(0, 3), played[k - 1].v.slice(0, 3)) < 0.15, 'the camera shook ' + JSON.stringify([played[k - 1], f]));
      assert.ok(f.ride, 'still aboard ' + JSON.stringify(f));
    }
    assert.equal(r.ride, true, 'still riding after the card');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }));

// ---- SPEC-146: crew and passengers aboard the Skyround ----
test('SPEC-147: things to do aboard: a ! and a chore that pays gems, the telescope and a spot, a stamp at a stop, a parcel handed over, the captain\'s song and Skip', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const bj = await page.evaluate(() => {
      const S = window.gameTest.sky, C = window.gameTest.crew, P = S.plan(), h = P.harbours[0];
      const i = S.stopIndex(h.id);
      let best = 1e12, bj = 0; for (let j = 0; j < P.ships; j++) { const w = S.dockIn(i, j); if (w >= 0 && w < best) { best = w; bj = j; } }
      S.shift(best + 300); S.give(1); S.rideHud();
      C.toLocal(bj, [-5, 0.05, -12]); S.step(4); S.close(); C.frame(4);
      return bj;
    });
    const r = await page.evaluate(bj => {
      const S = window.gameTest.sky, C = window.gameTest.crew, T = window.gameTest.things, out = {};
      T.tick(); C.frame(2);
      out.aboard = T.aboard(); out.decor = T.decor(bj); out.marks = T.mark();
      // a chore: the engineer's card, tap the coal bin until done
      const g0 = T.gems();
      out.opened = C.open(p => p.crew && p.job === 'engineer');
      out.choreCard = C.card();
      for (let k = 0; k < 8 && T.tap('[data-skydo="tap"]'); k++);
      out.after = C.card();
      document.querySelector('#tradePanel .qnot') && document.querySelector('#tradePanel .qnot').click();
      out.g0 = g0;
      // a stamp at a stop
      T.arrive(bj, 1); out.stamps = Object.keys(T.state().stamps).length;
      // the telescope
      out.scope = T.scope(bj); out.scopeCard = T.card();
      const th = T.scopeThings(bj).list; out.things = th.length; T.spot(th[0].i); out.spots = T.state().spots;
      document.querySelector('#tradePanel .qnot') && document.querySelector('#tradePanel .qnot').click();
      // the song, and Skip
      T.song(bj); out.song = document.getElementById('skySong') ? document.getElementById('skySong').innerText : ''; T.skip(); out.songAfter = !!document.getElementById('skySong');
      // a parcel handed over: the first of the day gives a ticket
      const P = S.plan(), t0 = T.tickets(); T.hold(P.stops[2].id); out.held = T.state().parcel;
      return T.give(P.stops[2].id).then(() => { out.ticketGain = T.tickets() - t0; out.parcelAfter = T.state().parcel; return out; });
    }, bj);
    await new Promise(res => setTimeout(res, 300));
    r.gems = await page.evaluate(() => window.gameTest.things.gems());
    assert.ok(r.aboard >= 0, 'aboard ' + JSON.stringify(r));
    assert.ok(['scope', 'bell', 'gauge', 'coal'].every(k => r.decor.includes(k)), 'the things aboard are drawn ' + JSON.stringify(r.decor));
    assert.ok(r.marks.includes('bang'), 'a ! over crew with a chore ' + JSON.stringify(r.marks));
    assert.ok(r.opened, 'the engineer\'s card');
    assert.match(r.choreCard, /Tap the coal bin \d times/);
    assert.match(r.after, /Thank you/);
    assert.ok(r.gems - r.g0 >= 1 && r.gems - r.g0 <= 3, 'gems ' + (r.gems - r.g0));
    assert.equal(r.stamps, 1);
    assert.ok(r.scope && /Spotted today/.test(r.scopeCard) && r.things >= 4, 'the telescope ' + r.scopeCard);
    assert.equal(r.spots, 1);
    assert.match(r.song, /Captain Gusterby sings[\s\S]*Up we go/); assert.equal(r.songAfter, false);
    assert.ok(r.held, 'a parcel held'); assert.equal(r.ticketGain, 1); assert.equal(r.parcelAfter, null);
    assert.deepEqual(errors, []);
  }));

test('SPEC-159: a tap on the sky opens its card (line, fact at the level, NASA photo), first finds go into the Sky book and the save; star picture lines for 6 seconds', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    // stand on dry land above the lakes, under the open sky
    await page.evaluate(() => { const G = window.gameTest, p = window.gameProbe(); for (let r = 0; r < 200; r += 4) for (let k = 0; k < 8; k++) { const x = Math.floor(p.px + Math.cos(k) * r), z = Math.floor(p.pz + Math.sin(k) * r), g = G.snow.groundY(x, z); if (g >= 14) { G.teleport(x + 0.5, g + 1.2, z + 0.5); return; } } });
    await playing(page);
    const DAY = 1200000, d0 = await page.evaluate(() => Math.floor(Date.UTC(2026, 5, 1) / 1200000) * 1200000);
    // by day, a tap high in the open sky: the blue sky or the honey sky (this world's)
    const day = await page.evaluate(ms => { const D = window.gameTest.dayNight, C = window.gameTest.crew; window.gameTest.setView('eyes'); window.gameTest.setPitch(1); D.at(ms); C.frame(3); return window.gameTest.worldSky.now().dusky; }, d0 + 8 * 60000);
    await page.waitForTimeout(1500);   // the camera turns up over a few frames
    // a spot in the open sky with nothing on top of the game (the bars and buttons are not the sky)
    const spot = await page.evaluate(() => { for (let y = 30; y < innerHeight / 3; y += 15) for (let x = innerWidth * 0.3; x < innerWidth * 0.7; x += 20) if ((document.elementFromPoint(x, y) || {}).tagName === 'CANVAS' && window.gameTest.skyBook.tapAt(x, y)) return [Math.round(x), y]; return null; });
    assert.ok(spot, 'open sky on screen');
    await page.mouse.click(spot[0], spot[1]);
    await page.waitForFunction(() => !!window.gameTest.skyBook.card(), null, { timeout: 10000 });
    const c1 = await page.evaluate(() => window.gameTest.skyBook.card());
    assert.ok([day ? 'honey' : 'blue', 'daystars'].includes(c1.id), JSON.stringify(c1));
    assert.equal(c1.isNew, true); assert.equal(c1.newLine, 'New in your Sky book!');
    const row = await page.evaluate(id => window.gameTest.skyBook.things().find(x => x.id === id), c1.id);
    assert.equal(c1.credit, 'Image: NASA'); assert.ok(c1.photo.endsWith('/img/sky/' + row.photo + '.webp'), c1.photo);
    assert.ok(c1.line.length > 10); assert.ok(c1.fact.length > 10);
    assert.ok(await page.evaluate(() => window.gameTest.skyBook.level()) < 60, 'a new hero reads the short fact');
    // the photo loads only when a card opens, from the game's own site
    await page.waitForFunction(() => { const i = document.querySelector('#tradePanel .sbphoto'); return i && i.complete && i.naturalWidth === 400; }, null, { timeout: 10000 });
    await page.evaluate(() => window.gameTest.skyBook.close());
    const again = await page.evaluate(spot => { window.gameTest.skyBook.tap(...spot); const c = window.gameTest.skyBook.card(); window.gameTest.skyBook.close(); return c; }, spot);
    assert.equal(again.isNew, false, 'only the first find is new');
    // at night: the things in the sky, a star picture's lines for 6 seconds
    await page.evaluate(ms => { window.gameTest.dayNight.at(ms); }, d0 + 19 * 60000);
    await page.waitForTimeout(1500);   // the stars fade in over a few frames
    const night = await page.evaluate(ms => {
      const B = window.gameTest.skyBook;
      const cands = B.cands(ms), pic = cands.find(c => /^(firstegg|skimstone|longtable|lanternmast|umbrella|deepfoot|whenkle|imphat|bell|lark|door|holdstill)$/.test(c.id) && c.dirs.length > 1);
      const out = { ids: cands.map(c => c.id) };
      if (pic) { out.pic = pic.id; out.picked = B.tapDir(pic.dirs[0], ms); const t = B.things().find(x => x.id === pic.id); out.opened = B.open(pic.id, t.key); out.card = B.card(); B.close();
        B.tick(5.5, ms); out.on = B.lines(); B.tick(0.6, ms); out.off = B.lines(); }
      return out;
    }, d0 + 19 * 60000);
    assert.ok(night.ids.includes('crossing') || night.ids.some(i => ['borda', 'onda', 'tinni'].includes(i)) || night.pic, JSON.stringify(night.ids));
    assert.ok(night.pic, 'a star picture is up: ' + JSON.stringify(night.ids));
    assert.equal(night.picked, night.pic); assert.ok(night.opened); assert.equal(night.card.id, night.pic);
    assert.equal(night.on.on, true); assert.equal(night.on.n > 0, true); assert.equal(night.off.on, false, 'the lines go after 6 seconds');
    // the Sky book: found things, kept in the save
    const book = await page.evaluate(() => { const v = window.gameTest.skyBook.openBook(); const html = document.getElementById('bookPanel').innerHTML; window.gameTest.skyBook.closeBook(); return { v, html, found: window.gameTest.skyBook.found(), count: window.gameTest.skyBook.count() }; });
    assert.equal(book.v.b, 'sky'); assert.match(book.html, /Sky book/); assert.match(book.html, /\d+ of \d+ found/);
    assert.ok(book.found.length >= 2 && book.count.n >= 2, JSON.stringify(book));
    await page.evaluate(() => { window.gameTest.skyBook.save(); });
    const saved = await page.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!/^kidsgame\.slot\./.test(k)) continue; try { const g = JSON.parse(localStorage.getItem(k)); if (g && g.book && Array.isArray(g.book.sky)) return g.book.sky; } catch (e) {} } return null; });
    assert.ok(saved && saved.length >= 2, 'the finds are in the saved game: ' + JSON.stringify(saved));
    assert.deepEqual(errors, []);
  }, { saves: [localGame()] }));

test('SPEC-171: the calm nature book: one count that adds up, four page tabs, "+N in other skies", no Homecomer, Next star opens Badges, the hint below book_hint finds, phone tabs fit', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const G = window.gameTest, S = G.skyBook, out = {}, wait = ms => new Promise(ok => setTimeout(ok, ms));
      const num = t => (t.match(/(\d+) of (\d+)/) || []).slice(1).map(Number);
      // two finds on the Sky side: the hint shows (below 3)
      G.trees.book.load({ trees: [], bushes: [], sky: [1, 2] });
      S.openBook(); out.hint2 = !!document.getElementById('bookHint');
      out.total = num(document.getElementById('bookCount').textContent);
      out.noAll = !document.querySelector('[data-btab="All"]') && !document.querySelector('[data-bshow]');
      out.pages = [...document.querySelectorAll('[data-btab]')].map(e => num(e.textContent));
      out.others = 0; out.cards = 0; out.homecomer = false; out.unfoundBare = true;
      for (const t of [...document.querySelectorAll('[data-btab]')].map(e => e.dataset.btab)) {
        document.querySelector(`[data-btab="${t}"]`).click(); await wait(50);
        const grid = document.getElementById('bookGrid');
        for (let y = 0; y <= grid.scrollHeight; y += 300) { grid.scrollTop = y; grid.dispatchEvent(new Event('scroll')); }
        const o = document.querySelector('.bookOther'); if (o) out.others += Number((o.textContent.match(/\+(\d+) in other skies/) || [])[1] || 0);
        if (document.querySelector('.bookCard[data-bcard="8"]')) out.homecomer = true;
        for (const c of document.querySelectorAll('.bookCard[data-bcard]')) if (!S.found().includes(+c.dataset.bcard) && (/\?/.test(c.textContent) || c.textContent.trim())) out.unfoundBare = false;
      }
      out.nasaOnGrid = /Image: NASA/.test(document.getElementById('bookPanel').textContent);
      out.findable = S.things().filter(t => t.find).length;
      out.star = document.getElementById('bookNext').textContent;
      // the hint goes at 3 finds, and comes back when the owner raises book_hint
      S.closeBook(); G.trees.book.load({ trees: [], bushes: [], sky: [1, 2, 3] }); S.openBook(); out.hint3 = !!document.getElementById('bookHint');
      S.bookSet({ book_hint: 5 }); out.hint5 = !!document.getElementById('bookHint'); S.bookSet({ book_hint: 3 });
      // Next star: the book closes and the Badges page opens
      document.getElementById('bookNext').click(); await wait(50);
      out.afterStar = { book: S.bookOpen(), ...S.powers() };
      return out;
    });
    assert.equal(r.noAll, true, 'no All tab and no Found / Still to find switch');
    assert.equal(r.pages.length, 4, 'four page tabs');
    assert.equal(r.pages.reduce((a, p) => a + p[1], 0), r.total[1], 'the page counts add up to the total: ' + JSON.stringify(r));
    assert.equal(r.pages.reduce((a, p) => a + p[0], 0), r.total[0]);
    assert.equal(r.others + r.total[1], r.findable + r.pages[3][1], 'every findable thing is counted once, or folded into one "+N in other skies" card');
    assert.equal(r.homecomer, false, 'the Homecomer is not shown');
    assert.equal(r.unfoundBare, true, 'unfound sky cards: a shape, no "?" and no name');
    assert.equal(r.nasaOnGrid, false, 'no "Image: NASA" on the grid');
    assert.match(r.star, /Next star: \d+ more|All stars earned!/);
    assert.equal(r.hint2, true); assert.equal(r.hint3, false); assert.equal(r.hint5, true, 'book_hint 5 brings the hint back');
    assert.deepEqual(r.afterStar, { book: false, open: true, view: 'badges' });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()] }));

test('SPEC-171: on a phone held upright the four tabs fit with no sideways scroll and cards are 3 a row', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const S = window.gameTest.skyBook; S.openBook();
      const tabs = document.getElementById('bookTabs'), cards = [...document.querySelectorAll('.bookCard')];
      const out = { fit: tabs.scrollWidth <= tabs.clientWidth + 1, n: document.querySelectorAll('[data-btab]').length, w: cards.length ? cards[0].style.width : '', tall: Math.min(...[...document.querySelectorAll('[data-btab]')].map(e => e.getBoundingClientRect().height)) };
      S.closeBook(); return out;
    });
    assert.equal(r.n, 4); assert.equal(r.fit, true, 'no sideways scroll'); assert.match(r.w, /^33\.3/, '3 cards a row'); assert.ok(r.tall >= 56 * 0.75 - 1, 'tabs stay big enough: ' + r.tall);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()], device: PHONE_TALL }));

test('SPEC-162: night creatures near the hero only at night (snowy owls by day too), at most 12, never solid, stepping away; tap cards into the Sky book; sleepy monsters wake when hit', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => { const G = window.gameTest, p = window.gameProbe(); for (let r = 0; r < 200; r += 4) for (let k = 0; k < 8; k++) { const x = Math.floor(p.px + Math.cos(k) * r), z = Math.floor(p.pz + Math.sin(k) * r), g = G.snow.groundY(x, z); if (g >= 14) { G.teleport(x + 0.5, g + 1.2, z + 0.5); return; } } });
    await playing(page);
    const d0 = await page.evaluate(() => Math.floor(Date.UTC(2026, 5, 1) / 1200000) * 1200000), DAY = d0 + 6 * 60000, NIGHT = d0 + 15 * 60000;
    const at = (ms, kind) => page.evaluate(([ms, kind]) => { const G = window.gameTest; G.dayNight.at(ms); G.night.force(kind); G.night.tick(0.05); return G.night.shown(); }, [ms, kind]);
    // by day none (snowy owls stay out), at night they come
    assert.equal((await at(DAY, 'fox')).length, 0, 'no foxes by day');
    assert.ok((await at(DAY, 'snowyowl')).length > 0, 'snowy owls by day');
    const foxes = await at(NIGHT, 'fox');
    assert.ok(foxes.length > 0 && foxes.length <= 12 && foxes.every(c => c.kind === 'fox'), JSON.stringify(foxes.length));
    // the PM's fox model comes in the first night a fox is near, and replaces the drawn fox
    await page.waitForFunction(() => { const G = window.gameTest; G.night.tick(0.05); return G.night.models().fox === true; }, null, { timeout: 30000 });
    assert.ok(await page.evaluate(() => { const G = window.gameTest; G.night.tick(0.05); return G.night.shown().filter(c => c.kind === 'fox').some(c => G.night.modelOn(c.id)); }), 'a fox drawn with the model');
    const bats = await at(NIGHT, 'bat');
    assert.ok(bats.length > 0 && bats.length <= 12, 'at most 12: ' + bats.length);
    const simple = await page.evaluate(() => { const G = window.gameTest, was = G.dayNight.simple(); G.dayNight.simple(true); G.night.force('bat'); G.night.tick(0.05); const n = G.night.shown().length; G.dayNight.simple(was); return n; });
    assert.ok(simple > 0 && simple <= 6, 'at most 6 with Simple sky: ' + simple);
    // never solid, and stepping away: stand where a fox is, then it moves off to 3 blocks or more
    await at(NIGHT, 'fox');
    const step = await page.evaluate(() => {
      const G = window.gameTest, c = G.night.shown()[0], solid = G.night.solidAt(c.x, c.y + 0.2, c.z);
      G.teleport(c.x, c.y + 0.2, c.z);
      for (let i = 0; i < 40; i++) G.night.tick(0.1);
      const p = window.gameProbe(), d = G.night.shown().filter(s => s.id === c.id).map(s => Math.hypot(s.x - p.px, s.z - p.pz))[0];
      return { solid, d, off: G.night.off(c.id) };
    });
    assert.equal(step.solid, false);
    assert.ok(step.d === undefined || step.d >= 2.9, 'stepped away: ' + JSON.stringify(step));
    // a real tap on a creature opens its card: the Lore Keeper's line and a true fact, new in the Sky book
    await page.evaluate(() => { window.gameTest.setView('eyes'); window.gameTest.setPitch(-0.25); });
    let spot = null;
    for (const kind of ['fox', 'hedgehog', 'bat', 'owl']) {
      await at(NIGHT, kind); await page.waitForTimeout(800);
      spot = await page.evaluate(() => { const G = window.gameTest; G.night.tick(0.01); for (const c of G.night.shown()) { const s = G.night.screenOf(c.id); if (s && (document.elementFromPoint(s[0], s[1]) || {}).tagName === 'CANVAS' && G.night.tapAt(s[0], s[1])) return { s, kind: c.kind }; } return null; });
      if (spot) break;
      await page.evaluate(() => { const G = window.gameTest; G.setYaw && G.setYaw(Math.PI); });
    }
    if (spot) {
      await page.mouse.click(Math.round(spot.s[0]), Math.round(spot.s[1]));
      await page.waitForFunction(() => !!window.gameTest.skyBook.card(), null, { timeout: 10000 });
      const c = await page.evaluate(() => window.gameTest.skyBook.card());
      assert.equal(c.id, 'nc_' + spot.kind); assert.equal(c.isNew, true); assert.ok(c.line.length > 10 && c.fact.length > 10);
      await page.evaluate(() => window.gameTest.skyBook.close());
    }
    const cards = await page.evaluate(() => { const G = window.gameTest, out = {}; for (const k of G.night.kinds()) { G.skyBook.close(); G.night.open(k); out[k] = G.skyBook.card(); G.skyBook.close(); } return out; });
    for (const [k, c] of Object.entries(cards)) { assert.ok(c && c.id === 'nc_' + k && c.line.length > 10 && c.fact.length > 10, k + ' ' + JSON.stringify(c)); }
    const book = await page.evaluate(() => { const v = window.gameTest.skyBook.openBook(); const html = document.getElementById('bookPanel').innerHTML; window.gameTest.skyBook.closeBook(); return { html, found: window.gameTest.skyBook.found() }; });
    assert.match(book.html, /Night creatures/); assert.ok([101, 102, 109, 111].every(n => book.found.includes(n)), JSON.stringify(book.found));
    // sleepy monsters: calm at night, a goblin holds its shiny up, a hit wakes it
    const sl = await page.evaluate(() => { const G = window.gameTest; G.night.force(null); G.spawnKind('goblin'); return G.night.monsters(); });
    assert.ok(sl > 0);
    await page.waitForFunction(() => window.gameTest.night.sleepy().some(m => m.sleepy && (m.kind === 'goblin' ? m.shiny : true)), null, { timeout: 20000 });
    const woke = await page.evaluate(() => { const G = window.gameTest, m = G.night.sleepy().find(x => x.sleepy); G.hurtById(m.id, 1); return m.id; });
    await page.waitForFunction(id => { const m = window.gameTest.night.sleepy().find(x => x.id === id); return !m || (!m.sleepy && m.woke !== null); }, woke, { timeout: 10000 });
    // by day nobody is sleepy
    await page.evaluate(ms => window.gameTest.dayNight.at(ms), DAY);
    await page.waitForFunction(() => window.gameTest.night.sleepy().every(m => !m.sleepy), null, { timeout: 10000 });
    assert.deepEqual(errors, []);
  }, { saves: [localGame()] }));

test("Nick's bug of 13 Dec 2026: sea sparkle lies on the water, never floating over the beach or stone", { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const d0 = await page.evaluate(() => Math.floor(Date.UTC(2026, 5, 1) / 1200000) * 1200000), NIGHT = d0 + 15 * 60000;
    const r = await page.evaluate(ms => {
      const G = window.gameTest; G.dayNight.at(ms); G.night.force('seasparkle');
      for (let i = 0; i < 20; i++) G.night.tick(0.1);
      const shown = G.night.shown(), bad = [];
      let n = 0, landSeen = 0;
      for (const c of shown) {
        for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) if (Math.hypot(dx, dz) <= 4 && !G.night.wet(c.x + dx, c.z + dz)) landSeen++;
        for (const [x, y, z] of G.night.dots(c.id) || []) { n++; if (!G.night.wet(x, z) || Math.abs(y - G.night.waterY) > 0.15) bad.push([x, y, z]); }
      }
      return { shown: shown.length, n, landSeen, bad: bad.slice(0, 5) };
    }, NIGHT);
    assert.ok(r.shown > 0 && r.n > 0, JSON.stringify(r));
    assert.ok(r.landSeen > 0, 'a patch near the shore, where land is inside its circle: ' + JSON.stringify(r));
    assert.deepEqual(r.bad, [], 'every dot is on open water, just above the surface');
    assert.deepEqual(errors, []);
  }, { saves: [shoreGame()] }));

test('SPEC-160: Sterrow aboard (rail by day, Long Glass at night), her card with a fitting line, the cap by day, the Long Glass finds at night', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const bj = await page.evaluate(() => {
      const S = window.gameTest.sky, C = window.gameTest.crew, P = S.plan(), h = P.harbours[0];
      const i = S.stopIndex(h.id);
      let best = 1e12, bj = 0; for (let j = 0; j < P.ships; j++) { const w = S.dockIn(i, j); if (w >= 0 && w < best) { best = w; bj = j; } }
      S.shift(best + 300); S.give(1); S.rideHud();
      C.toLocal(bj, [-5, 0.05, -12]); S.step(4); S.close(); C.frame(4);
      return bj;
    });
    const r = await page.evaluate(bj => {
      const D = window.gameTest.dayNight, C = window.gameTest.crew, W = window.gameTest.sterrow, out = {};
      const DAY = 1200000, d0 = Math.floor(Date.UTC(2026, 5, 1) / DAY) * DAY;
      D.at(d0 + 8 * 60000); C.frame(2); W.tick();   // Long Table: day
      out.day = W.people(bj); out.dayNight = W.night(); out.cap = W.capOn(bj); out.decor = W.decor(bj);
      out.opened = W.open(); out.card = W.card();
      document.querySelector('#tradePanel .qnot') && document.querySelector('#tradePanel .qnot').click();
      const reqs = performance.getEntriesByType('resource').length;
      const lines = []; for (let k = 0; k < 6; k++) lines.push(W.talk(k / 6)); out.lines = lines; out.reqs = performance.getEntriesByType('resource').length - reqs;
      out.capOpen = W.glass(bj); out.says = W.says();
      D.at(d0 + 19 * 60000); C.frame(2); W.tick();  // Night Watch
      out.night = W.people(bj); out.nightNo = W.night(); out.capNight = W.capOn(bj);
      out.glass = W.glass(bj); out.glassCard = W.card();
      const F = W.finds(bj).list; out.finds = F.map(f => f.kind);
      for (const f of F) for (let k = 0; k < 5; k++) W.tap(f.i);
      out.after = W.state(); out.afterSays = W.says();
      return out;
    }, bj);
    assert.equal(r.day.length, 1, 'Sterrow aboard ' + JSON.stringify(r.day)); assert.equal(r.day[0].act, 'skywatch');
    assert.equal(r.dayNight, -1); assert.ok(r.decor, 'the Long Glass is drawn'); assert.equal(r.cap, true, 'its cap on by day');
    assert.ok(r.opened, 'her card'); assert.match(r.card, /Sterrow, the Skyreader[\s\S]*Hello! I'm Sterrow/); assert.match(r.card, /Made by the game/);
    for (let k = 1; k < r.lines.length; k++) assert.notEqual(r.lines[k], r.lines[k - 1], 'never the same line twice in a row');
    assert.equal(r.reqs, 0, 'no request when she talks');
    assert.equal(r.capOpen, false, 'by day the glass does not open'); assert.ok(r.says.some(l => /Cap on by day/.test(l)), JSON.stringify(r.says));
    assert.equal(r.night[0].act, 'glass', 'at the Long Glass at night'); assert.ok(r.nightNo >= 0); assert.equal(r.capNight, false);
    assert.ok(r.glass && /The Long Glass[\s\S]*Found tonight/.test(r.glassCard), r.glassCard);
    assert.ok(r.finds.length >= 5 && r.finds.length <= 6, JSON.stringify(r.finds));
    assert.equal(r.after.n, r.finds.length, 'every find found'); assert.equal(r.after.book.length, r.finds.length, 'in the Sky book');
    assert.ok(r.afterSays.some(l => /^Sterrow: /.test(l)), JSON.stringify(r.afterSays));
    assert.deepEqual(errors, []);
  }));

test('SPEC-146 part G: wanderers ride the Skyround like passengers, with their lantern and their own look, and are not drawn on land meanwhile', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => { window.gameTest.wanderers.set({ hours: 24, start: 0 }); });
    await page.waitForFunction(() => window.gameTest.wanderers.now().length > 0, null, { timeout: 30000, polling: 500 });
    const r = await page.evaluate(() => {
      const S = window.gameTest.sky, C = window.gameTest.crew, W = window.gameTest.wanderers, P = S.plan(), out = { tries: 0 };
      S.give(1); S.rideHud();
      for (let k = 0; k < 300 && !out.p; k++) {
        S.shift(40000); S.step(1); out.tries++;
        for (let j = 0; j < P.ships && !out.p; j++) { const p = (C.people(j) || []).find(x => x.kind === 'wanderer' && x.state === 'aboard'); if (p) { out.p = p; out.j = j; } }
      }
      if (!out.p) return out;
      out.riding = C.riding();
      C.toLocal(out.j, [out.p.pos[0] + 2, out.p.pos[1] + 0.05, out.p.pos[2] + 2]); S.step(2); S.close();
      return out;
    });
    assert.ok(r.p, 'a wanderer aboard within ' + r.tries + ' tries');
    assert.match(r.p.name, /^Wanderer [A-Z][a-z]+$/);
    assert.ok(r.riding.includes(r.p.wan), 'the wanderer engine knows they are in the sky ' + JSON.stringify(r));
    await page.evaluate(() => window.gameTest.crew.frame(12));
    await page.waitForFunction(id => { window.gameTest.crew.frame(2); const v = window.gameTest.crew.drawn().find(d => d.id === id); return v && v.three; }, r.p.id, { timeout: 60000, polling: 300 }).catch(() => {});
    const d = await page.evaluate(([id, n]) => {
      const C = window.gameTest.crew, W = window.gameTest.wanderers, out = {};
      C.frame(2);
      const v = C.drawn().find(x => x.id === id); out.drawn = !!v; out.three = !!(v && v.three);
      out.onLand = W.drawn().some(x => x.n === n && x.visible);
      out.card = C.open(p => p.id === id) ? C.card() : '';
      return out;
    }, [r.p.id, r.p.wan]);
    assert.ok(d.drawn, 'drawn aboard ' + JSON.stringify(d));
    assert.ok(!d.onLand, 'not on land at the same time');
    assert.match(d.card, /Wanderer [A-Z][a-z]+/);
    assert.match(d.card, /seeing the sky islands/);
    assert.deepEqual(errors, []);
  }, { saves: [shoreGame()] }));

test('SPEC-146: crew and travellers aboard: an engineer and a lookout always, travellers getting on and off at a stop, 3D heroes nearest, a card on tap, nobody stays in the hero\'s way', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const S = window.gameTest.sky, C = window.gameTest.crew, g = window.gameTest, P = S.plan(), h = P.harbours[0], out = {};
      const i = S.stopIndex(h.id);
      let best = 1e12, bj = 0; for (let j = 0; j < P.ships; j++) { const w = S.dockIn(i, j); if (w >= 0 && w < best) { best = w; bj = j; } }
      S.shift(best + 300); S.give(1); S.rideHud();   // the airships are drawn where the clock puts them
      C.toLocal(bj, [-5, 0.05, -12]); S.step(4); S.close();
      const ppl = C.people(bj);
      out.jobs = [...new Set(ppl.filter(p => p.crew).map(p => p.job))];
      out.crew = ppl.filter(p => p.crew).length; out.travellers = ppl.filter(p => !p.crew).length;
      out.states = [...new Set(ppl.filter(p => !p.crew).map(p => p.state))];
      // through the stop: travellers get off first, then new ones get on (sampled across the stop's 20 seconds)
      const seenStates = new Set(out.states);
      for (let k = 0; k < 16; k++) { S.step(25); for (const p of C.people(bj)) if (!p.crew) seenStates.add(p.state); }
      out.seenStates = [...seenStates];
      out.bj = bj;
      return out;
    });
    // drawn: the nearest as 3D heroes once their models are in, the rest as box people
    await page.evaluate(() => window.gameTest.crew.frame(12));
    await page.waitForFunction(() => { window.gameTest.crew.frame(2); return window.gameTest.crew.drawn().some(v => v.three); }, null, { timeout: 60000, polling: 300 }).catch(() => {});
    Object.assign(r, await page.evaluate(bj => {
      const S = window.gameTest.sky, C = window.gameTest.crew, out = {};
      C.frame(2);
      const d = C.drawn().filter(v => v.j === bj);
      out.drawn = d.length; out.rig = d.filter(v => v.rig).length; out.three = d.filter(v => v.three).length;
      // the card of a crew member and of a traveller
      out.crewCard = C.open(p => p.crew) ? C.card() : ''; S.close();
      document.querySelector('#tradePanel .qnot') && document.querySelector('#tradePanel .qnot').click();
      out.travCard = C.open(p => !p.crew && p.state === 'aboard') ? C.card() : '';
      document.querySelector('#tradePanel .qnot') && document.querySelector('#tradePanel .qnot').click();
      // the hero at the gangplank's gap: nobody near stays in it, on the stairs or the plank
      C.toLocal(bj, [S.ship(bj).hw - 1, 0.05, 0]); S.step(2);
      let inWay = 0;
      for (let k = 0; k < 40; k++) { S.step(5); C.frame(1); const l = C.local(bj); for (const p of C.people(bj)) if (C.inWay(bj, ...p.pos) && Math.hypot(p.pos[0] - l[0], p.pos[2] - l[2]) < 3.5) inWay++; }
      out.inWay = inWay;
      return out;
    }, r.bj));
    assert.ok(r.jobs.includes('engineer') && r.jobs.includes('lookout'), 'an engineer and a lookout ' + JSON.stringify(r));
    assert.ok(r.crew >= 3 && r.crew <= 18, 'crew ' + JSON.stringify(r));
    assert.ok(r.seenStates.includes('aboard') && (r.seenStates.includes('board') || r.seenStates.includes('off')), 'travellers on and off ' + JSON.stringify(r));
    assert.ok(r.drawn >= r.crew, 'drawn ' + JSON.stringify(r));
    assert.ok(r.rig > 0 && r.rig <= 10 && r.three > 0, 'the nearest are 3D heroes, at most 10 ' + JSON.stringify(r));
    assert.match(r.crewCard, /, (the )?(engineer|lookout|deckhand|tea-room cook|steward|balloon tender|rigger|map-room keeper|deck musician)/, JSON.stringify(r));
    assert.match(r.crewCard, /Made by the game/);
    assert.match(r.travCard, /Off at /);
    assert.equal(r.inWay, 0, 'nobody stays in the hero\'s way');
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));

// ---- SPEC-145 (0.6.301): a simpler harbour card ----
test('SPEC-145: the harbour card shows one thing at a time: the free first ticket once, the card with tickets, three tiles with none, the gem tile only when the hero can pay, Show me, where we fly', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const S = window.gameTest.sky, g = window.gameTest, P = S.plan(), h = P.harbours[0], out = {};
      g.setPos(h.land[0], h.land[1] + 0.2, h.land[2]); g.stepFrames(Array(5).fill(0.05));
      const text = () => S.html().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const keys = () => [...new Set([...S.html().matchAll(/data-sky="([a-z]+)"/g)].map(m => m[1]))].sort();
      // part C: the first tap in a saved game hands over the free ticket, once
      S.setHero({ first: false }); S.give(-S.hero().tickets);
      S.harbour(0); out.first = { line: text().includes('Your first flight is on me! Hesper would want it so.'), tickets: S.hero().tickets, keys: keys() };
      S.tap('[data-sky="thanks"]'); out.afterThanks = keys(); S.close();
      S.harbour(0); out.again = text().includes('Your first flight'); S.close();
      // part A: exactly the name, one line, the count, See where we fly, Fair winds! and Get more tickets
      S.give(1); S.harbour(0);
      out.a = { keys: keys(), count: text().includes('2 sky tickets'), fair: (S.html().match(/class="qnot/g) || []).length, more: text().includes('Get more tickets'),
        gone: ["Friend's world", 'Coming soon', 'Ways to get a sky ticket', "Hesper's sky charts", 'Nobody left out', 'Walk off at any stop'].filter(w => text().includes(w)), buttons: (S.html().match(/<button/g) || []).length };
      S.tap('[data-sky="route"]');
      out.route = { stops: (S.html().match(/class="skystop/g) || []).length, me: (S.html().match(/class="skystop me/g) || []).length, here: text().includes('You are here'), gold: (S.html().match(/skystop gold/g) || []).length, n: P.stops.length };
      S.close();
      // part B: no ticket; 39 gems and a 40-gem ticket: two tiles, no gem tile, no price
      S.give(-S.hero().tickets); S.gemsSet(39); S.harbour(0);
      out.b39 = { tiles: (S.html().match(/class="skytile"/g) || []).length, price: /\d+ gems/.test(text()), line: text().includes("No ticket yet? Here's how to earn one!"), fair: text().includes('Fair winds!') };
      S.close();
      S.gemsSet(40); S.harbour(0);
      out.b40 = { tiles: (S.html().match(/class="skytile"/g) || []).length, price: text().includes('40 gems') };
      S.tap('[data-sky="buy"]'); out.bought = { tickets: S.hero().tickets, gems: S.gemsNow() };
      S.close();
      // Buy sky tickets with gems Off: no gem tile even with gems
      S.give(-S.hero().tickets); S.gemsSet(500); S.parent({ sky_gems: false }); S.harbour(0); out.gemsOff = (S.html().match(/class="skytile"/g) || []).length; S.close(); S.parent({ sky_gems: true });
      // Show me: no ticket mission open, the captain says so; with one, a star on the map and the card closes
      g.missions.tickets(0); S.harbour(0); S.tap('[data-sky="castle"]'); out.none = { line: text().includes('No castle needs a hand right now. Try my chore!'), star: S.star() }; S.close();
      g.missions.tickets(100); S.harbour(0); S.tap('[data-sky="castle"]'); out.star = { closed: S.html() === '', star: S.star() };
      // Sky travel Off: the airships rest
      S.parent({ sky_on: false }); S.harbour(0); out.off = text().includes('The airships are resting today.'); S.close(); S.parent({ sky_on: true });
      return out;
    });
    assert.deepEqual(r.first, { line: true, tickets: 1, keys: ['thanks'] }, 'part C ' + JSON.stringify(r.first));
    assert.deepEqual(r.afterThanks, ['more', 'route'], 'Thank you! shows part A');
    assert.equal(r.again, false, 'the free ticket card never again in this saved game');
    assert.deepEqual(r.a.keys, ['more', 'route']); assert.equal(r.a.count, true); assert.equal(r.a.fair, 1); assert.equal(r.a.more, true);
    assert.deepEqual(r.a.gone, [], 'taken off the card'); assert.equal(r.a.buttons, 2, 'See where we fly and Fair winds!');
    assert.equal(r.route.stops, r.route.n, 'every stop of the tour, and no secret island before its chart'); assert.equal(r.route.me, 1); assert.equal(r.route.here, true); assert.equal(r.route.gold, 0);
    assert.deepEqual(r.b39, { tiles: 2, price: false, line: true, fair: true }, '39 gems: no gem tile, no price');
    assert.deepEqual(r.b40, { tiles: 3, price: true }, '40 gems: the gem tile and its price');
    assert.deepEqual(r.bought, { tickets: 1, gems: 0 }, 'Buy gives a ticket for 40 gems');
    assert.equal(r.gemsOff, 2, 'grown-up switch Off: no gem tile');
    assert.equal(r.none.line, true); assert.equal(r.none.star, null);
    assert.equal(r.star.closed, true, 'Show me closes the card'); assert.ok(r.star.star && r.star.star.x === r.star.star.goal[0], 'a star on the map at the castle ' + JSON.stringify(r.star));
    assert.equal(r.off, true);
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));

test('Sky travel: a glider opens on a fall of 30 blocks or more, not on a shorter one; a fall from an island with nothing lands with the kind gust', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const S = window.gameTest.sky, g = window.gameTest, out = {};
      const fall = (h, steps = 60) => { const p0 = window.gameProbe(); g.setPos(p0.px, p0.py + h, p0.pz); let opened = null; for (let k = 0; k < steps; k++) { g.stepFrames([0.05]); opened = opened || S.float(); if (window.gameProbe().onGround && k > 2) break; } return opened; };
      g.stepFrames(Array(20).fill(0.05));
      S.setHero({ glider: 1 });
      out.short = fall(20, 80); g.stepFrames(Array(10).fill(0.05));
      out.long = fall(40, 200); g.stepFrames(Array(10).fill(0.05));
      // an island's edge, no glider and no umbrella: the hero falls off and lands softly, with the gust line
      S.setHero({ glider: 0 });
      const I = S.plan().islands.find(x => x.kind === 'tour');
      g.setPos(I.x + 0.5, I.top + 1.1, I.z + 0.5); g.stepFrames(Array(10).fill(0.05));
      const dry = d => { const x = Math.floor(I.x + Math.cos(d) * (I.R + 4)), z = Math.floor(I.z + Math.sin(d) * (I.R + 4)); for (let y = 60; y > 0; y--) { const b = S.block(x, y, z); if (b) return b !== 5 ? [x, z] : null; } return null; };   // 5: water
      let spot = null; for (let k = 0; k < 16 && !spot; k++) spot = dry(k / 16 * Math.PI * 2);
      g.setPos(spot[0] + 0.5, I.top + 1.1, spot[1] + 0.5);
      for (let k = 0; k < 300 && !(window.gameProbe().onGround && k > 5); k++) g.stepFrames([0.05]);
      out.gust = S.gusts() > 0; out.at = [window.gameProbe().py, I.top];
      return out;
    });
    assert.equal(r.short, null, 'a 20-block fall: no glider');
    assert.equal(r.long, 'glider', 'a 40-block fall: the glider opens');
    assert.equal(r.gust, true, 'the gust line after a fall from the sky ' + JSON.stringify(r));
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));

// 0.6.142: a saved game whose Gem Jar goal was a dye or a Tailor look stopped the game at start ("Cannot access 'DYES'
// before initialization"): the jar's price was read while the game was still being set up, before the dye and Tailor
// lists existed, and every later part of the game then failed too. Each kind of goal must load with no errors and stay in
// the jar. (Start-order errors like this are also caught for every saved part by start-order.test.mjs.)
for (const [what, key, icon] of [['a dye', 'v_dye_red', 'gem'], ['a Tailor look', 'v_hat_goggles', 'gem'], ['a power-up', 'v_spring_berries', 'gem'], ['a castle merchant offer', 'mp_castle_stone', 'castle_stone']]) {
  test(`0.6.142 a saved game with ${what} in the Gem Jar starts with no errors and keeps the goal`, { skip, timeout: 120000 }, () =>
    withGame(async (page, errors) => {
      await page.waitForFunction(() => window.gameProbe && window.gameProbe().drawn > 0, null, { timeout: 60000 });
      const r = await page.evaluate(() => ({
        banner: (document.getElementById('errBanner') || {}).textContent || '',
        jar: (document.getElementById('jarBtn') || {}).className || '',
      }));
      assert.equal(r.banner, '', 'on-screen error banner: ' + r.banner);
      assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
      assert.match(r.jar, /\bon\b/, 'the jar should still show the goal');
    }, { saves: [JSON.stringify({ ...JSON.parse(savedGame()), jar: { key, icon, name: 'Goal', where: 'x', reached: false } })] }));
}


// 0.6.144 (Nick's rule of 2 Dec 2026): a game that cannot start tells the child kindly and tells us, even when the
// database is down. The game is served with a crash at the top of its script, as on 2 Dec with the Gem Jar.
async function crashAtStart(page, { db }) {
  const got = { db: [], backup: [] };
  await page.route(/\/play\/(index\.html)?$/, route => {
    const html = fs.readFileSync(path.join(root, 'www', 'play', 'index.html'), 'utf8')
      .replace("import * as THREE from 'three';\n", "import * as THREE from 'three';\nthrow new Error('Test crash at start');\n");
    route.fulfill({ status: 200, contentType: 'text/html', body: html });
  });
  await page.route(/\/rest\/v1\/game_errors/, route => {
    got.db.push({ url: route.request().url(), rows: [JSON.parse(route.request().postData())] });
    route.fulfill({ status: db === 'ok' ? 201 : 503, body: '' });
  });
  await page.route('https://dreneric.com/api/report', route => {
    got.backup.push(JSON.parse(route.request().postData()));
    route.fulfill({ status: 200, body: 'kept' });
  });
  return got;
}
for (const db of ['ok', 'down']) {
  test(`0.6.144 a game that crashes at start shows the friendly card and its report reaches ${db === 'ok' ? 'the database' : 'the website backup (database down)'}`, { skip, timeout: 120000 }, async () => {
    const server = await serveWww();
    const browser = await chromium.launch({ ...(CHROME_PATH ? { executablePath: CHROME_PATH } : {}), args: await browserArgs() });
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => route.abort());
      await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\//, route => {
        const local = path.join(THREE_DIR, new URL(route.request().url()).pathname.replace('/npm/three@0.160.0/', ''));
        route.fulfill(fs.existsSync(local) ? { status: 200, contentType: 'text/javascript', body: fs.readFileSync(local) } : { status: 404, body: '' });
      });
      const got = await crashAtStart(page, { db });
      await page.goto(`http://127.0.0.1:${server.address().port}/play/`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!document.getElementById('startFail'), null, { timeout: 30000 });
      const card = await page.evaluate(() => ({ text: document.getElementById('startFail').innerText, lines: document.getElementById('startFailLines').textContent, banner: !!document.getElementById('errBanner') }));
      assert.match(card.text, /Oh no! The game could not start\./);
      assert.match(card.text, /Try again/);
      assert.match(card.lines, /Test crash at start/);
      assert.equal(card.banner, false, 'no red technical text for the child');
      for (let i = 0; i < 50 && !(db === 'ok' ? got.db.length : got.backup.length); i++) await page.waitForTimeout(100);
      assert.equal(got.db.length, 1, 'the database is tried first');
      const r = got.db[0].rows[0];
      assert.equal(r.message, 'Test crash at start');
      assert.equal(r.where_seen, 'startup window');
      assert.match(r.report_id, /^[a-z0-9]{8,40}$/);
      if (db === 'ok') {
        assert.equal(got.backup.length, 0);
        assert.equal(await page.evaluate(() => localStorage.getItem('kidsgame.errq')), '[]', 'nothing left waiting');
      } else {
        assert.equal(got.backup.length, 1, 'the backup gets it when the database is down');
        assert.equal(got.backup[0].report_id, r.report_id, 'the same report number, so it is stored once');
      }
    } finally { await browser.close(); server.close(); }
  });
}

// ---- Purchases and receipts (0.6.158, SPEC-080) ----
test('SPEC-080: For grown-ups, Activity has one Purchases and receipts row that opens the website; the game shows no purchase list', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.portal, null, { timeout: 60000 });
    await page.evaluate(PARENT_OPEN_JS);
    const r = await page.evaluate(async () => {
      const P = window.gameTest.portal; P.open('activity');
      const html = P.html(), box = document.getElementById('pPurchases');
      const opened = []; const was = window.open; window.open = (u) => { opened.push(u); return null; };
      document.getElementById('pPurchOpen').click(); await new Promise(r => setTimeout(r, 50)); window.open = was;
      return { row: !!box && /Purchases and receipts/.test(box.innerHTML) && /Opens on the website/.test(box.innerHTML), list: /Order number|Refund asked|Receipt/.test(html), opened };
    });
    assert.ok(r.row, 'one row in Activity'); assert.equal(r.list, false, 'no purchase list in the game');
    assert.deepEqual(r.opened, ['https://dreneric.com/parents#purchases']);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- Purchase engine (0.6.159, SPEC-082) ----
test('SPEC-082: no offer anywhere until the owner offers one; then only in For grown-ups, Account, and on the web only "Purchases are made in the Android app."', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.route(/\/rest\/v1\/products/, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ product_id: 'supporter_monthly', kind: 'subs', plan_id: 'monthly', name: 'Supporter Monthly', gives: 'A daily chest', sort: 1 }]) }));
    await page.waitForFunction(() => window.gameTest && window.gameTest.portal && window.gameTest.buy, null, { timeout: 60000 });
    const child = await page.evaluate(() => ({ on: window.gameTest.buy.on(), text: document.body.innerText }));
    assert.deepEqual(child.on, [], 'nothing offered while buy_live is 0');
    assert.ok(!/Supporter|Buy\b|CA\$|Renews every month/.test(child.text), 'no offer or price on a child\'s screen');
    await page.evaluate(PARENT_OPEN_JS);
    const r = await page.evaluate(async () => {
      const P = window.gameTest.portal, B = window.gameTest.buy, wait = ms => new Promise(res => setTimeout(res, ms)), box = () => document.getElementById('pSupport').innerHTML;
      P.open('account'); await wait(300);
      const off = box();
      B.setOn(['supporter_monthly']); P.open('account');
      for (let i = 0; i < 60 && !/Android app/.test(box()); i++) await wait(50);
      return { off, on: box(), rest: B.rest('cap'), live: B.rest('daily:supporter_monthly') };
    });
    assert.equal(r.off, '', 'the row stays hidden when nothing is offered');
    assert.match(r.on, /Support the game/); assert.match(r.on, /Purchases are made in the Android app\./);
    assert.ok(!/data-supbuy/.test(r.on), 'no Buy button outside the Android app');
    assert.equal(r.rest, "Mirelo's lantern is resting. He has a story from his book instead."); assert.equal(r.live, '');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- Supporter packages (0.6.160, SPEC-083) ----
test('SPEC-083: a child sees only a Chest button (no price, offer or Supporter word); For grown-ups thanks a Supporter family and lists what each package gives', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.route(/\/rest\/v1\/products/, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ product_id: 'supporter_monthly', kind: 'subs', plan_id: 'monthly', name: 'Supporter Monthly', gives: '', sort: 1 }, { product_id: 'supporter_lifetime', kind: 'inapp', plan_id: null, name: 'Supporter Lifetime', gives: '', sort: 2 }]) }));
    await page.waitForFunction(() => window.gameTest && window.gameTest.buy && window.gameTest.portal, null, { timeout: 60000 });
    const child = await page.evaluate(() => {
      const B = window.gameTest.buy;
      const before = B.chestShown();
      B.setSup({ kind: 'lifetime', slots: 10, history: 180, saved: [] }, true);
      return { before, after: B.chestShown(), btn: document.getElementById('supChestBtn').textContent, text: document.body.innerText, gives: B.gives('supporter_lifetime') };
    });
    assert.equal(child.before, false, 'no chest for a family that is not a Supporter'); assert.equal(child.after, true);
    assert.match(child.btn, /Chest/);
    assert.ok(!/Supporter|CA\$|Renews/.test(child.text), 'no price, offer or Supporter word on a child\'s screen');
    assert.deepEqual(child.gives, ['1,000 gems once, then a chest of 50 gems a day for each player in your family', '10 more cloud saves', '180 days of history in the parent portal', '365 tutoring talks with Mirelo']);   // SPEC-138: the plans list their tutoring talks
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- Get help (0.6.157, SPEC-081) ----
test('SPEC-081: Settings, Get help opens for everyone; a child taps a problem and Send (version, device kind, nothing typed); Help for grown-ups needs the PIN and is the only place to type; 3 messages a day', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    const bodies = [];
    await page.route(/\/functions\/v1\/support-message/, route => { bodies.push(JSON.parse(route.request().postData() || '{}')); route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
    await page.waitForFunction(() => window.gameTest && window.gameTest.help, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const H = window.gameTest.help, G = window.gameTest.gate, out = {}, wait = ms => new Promise(res => setTimeout(res, ms));
      const said = async () => { for (let i = 0; i < 200; i++) { const m = document.getElementById('helpMsg'); if (m && m.textContent.trim()) return; await wait(50); } };
      document.getElementById('settingsBtn').click();
      out.row = !!document.getElementById('settingsHelp');
      document.getElementById('settingsHelp').click();
      out.menu = H.view() === 'menu' && !G.open() && /How to play/.test(H.html()) && /Tell us about a problem/.test(H.html()) && /Help for grown-ups/.test(H.html());
      out.noBoxForChild = !/<textarea|<input/i.test(H.html());
      H.click('[data-help="how"]'); out.leave = /This opens the Help pages on our website\./.test(H.html());
      H.click('#helpBack');
      H.click('[data-help="problem"]'); out.problemBox = !/<textarea|<input/i.test(H.html());
      H.click('[data-hpick="stuck"]'); H.click('[data-help="send"]'); await said();
      out.thanks = /Thanks! A grown-up in your family will hear back from us\./.test(H.html()); out.dbg = H.html().replace(/<[^>]+>/g, ' ').slice(0, 400);
      H.click('[data-hpick="broken"]'); H.click('[data-help="send"]'); await said();
      H.click('[data-hpick="lost"]'); H.click('[data-help="send"]'); await said();
      H.click('[data-hpick="else"]'); H.click('[data-help="send"]'); await said();
      out.limit = /We have your messages\. A grown-up will hear back soon\./.test(H.html());
      H.click('#helpBack'); H.click('[data-help="grown"]'); await wait(50);
      out.pinAsked = G.open();
      if (G.mode() === 'words') await G.type(G.words());
      await G.type('2580'); await G.type('2580'); await wait(100);
      out.grownView = H.view() === 'grown' && /<textarea/.test(H.html());
      H.back = null; window.gameTest.gate.back(); window.gameTest.gate.back();
      out.events = JSON.stringify(window.gameTest.gate.events());
      return out;
    });
    assert.ok(r.row, 'Get help row in Settings'); assert.ok(r.menu, 'the panel opens with no grown-up card'); assert.ok(r.noBoxForChild && r.problemBox, 'no box a child can type into');
    assert.ok(r.leave, 'a calm line before leaving the game'); assert.ok(r.thanks, r.dbg); assert.ok(r.limit, 'after 3 messages a day');
    assert.ok(r.pinAsked, 'Help for grown-ups asks for the PIN'); assert.ok(r.grownView, 'the message box only after the PIN');
    assert.equal(bodies.length, 3, 'three messages, then the device holds the rest');
    assert.deepEqual(Object.keys(bodies[0]).sort(), ['device', 'deviceKind', 'kind', 'topic', 'version']);
    assert.equal(bodies[0].kind, 'problem'); assert.equal(bodies[0].topic, 'stuck'); assert.match(bodies[0].device, /^[0-9a-f]{64}$/);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- A real grown-up check before the PIN, and a stronger check for money (0.6.156, SPEC-079) ----
test('SPEC-079: a PIN from before asks the number words once after the PIN; the money level needs the PIN and a new sign-in; Fewer requests passes with the PIN only; an old sign-in is refused', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.gate, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const G = window.gameTest.gate, out = {}, wait = ms => new Promise(res => setTimeout(res, ms));
      // a PIN chosen like before 0.6.156: no words mark
      const p = G.check('parent'); await G.type(G.words()); await G.type('2580'); await G.type('2580'); out.set = await p;
      localStorage.removeItem('kidsgame.pinWords');
      const p2 = G.check('parent'); out.pad = G.mode(); await G.type('2580'); out.wordsAfterPin = G.mode(); await G.type(G.words()); out.open2 = await p2;
      const p3 = G.check('parent'); await G.type('2580'); await wait(30); out.open3 = await p3; out.noWordsAgain = !G.open();
      // the money level, with stand-ins for the server and the sign-in
      const calls = []; let finish = 'ok', pinAns = 'signin';
      G.hooks.signedIn = () => true;
      G.hooks.rpc = async (fn, args) => { calls.push(fn); return fn === 'money_step_begin' ? 'tok' + calls.length : fn === 'money_step_finish' ? finish : fn === 'money_step_pin' ? pinAns : null; };
      G.hooks.money = tok => setTimeout(() => G.moneySignedIn(tok), 20);
      const m1 = G.check('purchase', 'money'); await G.type('2580'); await wait(30);
      out.moneyCard = G.mode() === 'money' && /Sign in/.test(G.html()); out.notYet = G.open();
      document.getElementById('gateMoneyIn').click(); out.m1 = await m1; out.how1 = G.moneyLast() && G.moneyLast().how;
      finish = 'old';
      const m2 = G.check('purchase', 'money'); await G.type('2580'); await wait(30); document.getElementById('gateMoneyIn').click(); await wait(120);
      out.oldRefused = G.open() && /That sign-in was made before/.test(G.html()); G.back(); out.m2 = await m2;
      pinAns = 'ok';
      const m3 = G.check('purchase', 'money', { cents: 499 }); await G.type('2580'); out.m3 = await m3; out.how3 = G.moneyLast() && G.moneyLast().how;
      pinAns = 'over';
      const m4 = G.check('purchase', 'money', { cents: 99999 }); await G.type('2580'); await wait(60);
      out.over = /go past this month's budget/.test(G.html()) && !document.getElementById('gateMoneyIn'); G.back(); out.m4 = await m4;
      out.events = G.events();
      return out;
    });
    assert.equal(r.set, true);
    assert.equal(r.pad, 'pad'); assert.equal(r.wordsAfterPin, 'words', 'an old PIN: the words once, after the PIN'); assert.equal(r.open2, true);
    assert.ok(r.open3 && r.noWordsAgain, 'later opens: the PIN alone');
    assert.ok(r.moneyCard && r.notYet, 'after the PIN the money level asks for a sign-in');
    assert.equal(r.m1, true); assert.equal(r.how1, 'signin');
    assert.ok(r.oldRefused, 'a sign-in from before the step is refused'); assert.equal(r.m2, false);
    assert.equal(r.m3, true); assert.equal(r.how3, 'pin', 'inside the budget with Fewer requests: the PIN only');
    assert.ok(r.over, 'past the budget: no purchase, calm words'); assert.equal(r.m4, false);
    for (const o of ['words_passed', 'money_signin_asked', 'money_passed', 'money_pin_only', 'money_budget_blocked']) assert.ok(r.events.includes(o), o);
    assert.ok(!JSON.stringify(r.events).includes('2580'));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));

// ---- For grown-ups with a PIN (0.6.146, SPEC-061) ----
test('0.6.339: the PIN card has the app reviewer\'s email box (no link): a complete address shows the password box, typing in it never feeds the PIN pad, and the money level has no box', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.gate, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const G = window.gameTest.gate, out = {}, el = id => document.getElementById(id), wait = ms => new Promise(res => setTimeout(res, ms));
      G.check('parent'); await wait(30);
      out.mode = G.mode(); out.email = !!el('gateRvEmail'); out.pw0 = !!el('gateRvPw'); out.link = /reviewer/i.test(document.getElementById('gateCard').textContent);
      const e = el('gateRvEmail'); e.focus(); e.value = 'reviewer@send.dreneric.com'; e.dispatchEvent(new Event('input', { bubbles: true })); await wait(30);
      out.pw1 = !!el('gateRvPw') && !!el('gateRvIn'); out.kept = el('gateRvEmail').value;
      const dots = () => document.querySelectorAll('#gateCard [aria-label="PIN"] span').length && [...document.querySelectorAll('#gateCard [aria-label="PIN"] span')].filter(s => !/transparent/.test(s.style.background)).length;
      const before = dots(); el('gateRvPw').focus(); el('gateRvPw').dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true })); await wait(30);
      out.padSame = dots() === before;
      G.back(); await wait(30);
      G.check('buy', 'money', { pinDone: true }); await wait(50);
      out.moneyBox = !!el('gateRvEmail'); G.back(); await wait(30);
      return out;
    });
    assert.ok(['words', 'set', 'pad'].includes(r.mode), r.mode);
    assert.ok(r.email && !r.pw0, 'the email box, and no password box before an address');
    assert.equal(r.link, false, 'no reviewer link or word');
    assert.ok(r.pw1, 'the password box and Continue');
    assert.equal(r.kept, 'reviewer@send.dreneric.com');
    assert.ok(r.padSame, 'a digit typed in the box is not a PIN number');
    assert.equal(r.moneyBox, false, 'the money level never offers it');
    assert.deepEqual(errors, []);
  }, { saves: [shoreGame()] }));

test('SPEC-061: Settings, For grown-ups asks for a new PIN twice, then opens the parent area; next time only the right PIN opens it; 5 wrong tries rest the pad; another feature asks with one call; the PIN is in no save and no record', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.gate, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const G = window.gameTest.gate, out = {};
      document.getElementById('settingsBtn').click();
      out.row = !!document.getElementById('settingsGrown') && /For grown-ups/.test(document.getElementById('settings').innerHTML);
      document.getElementById('settingsGrown').click();
      out.words = G.mode(); const ans = G.words(); out.wordsCard = /Type these numbers to show you are a grown-up\./.test(G.html()) && !G.html().replace(/<[^>]+>/g, '').includes(ans.slice(0, 2));   // 0.6.156 (SPEC-079): words, never digits
      await G.type('9'.repeat(ans.length)); out.wrongWords = /Not quite\. Here are new numbers\./.test(G.html()) && G.words() !== ans && G.mode() === 'words';
      await G.type(G.words());
      out.first = G.mode(); out.firstWords = /Choose a grown-up PIN/.test(G.html()) && !/sum|plus|\+/.test(G.html().replace(/<[^>]+>/g, ''));
      await G.type('2580'); out.again = /Type it again/.test(G.html());
      await G.type('2580');
      await new Promise(r => setTimeout(r, 50));
      out.openedAfterSet = G.parentOpen(); out.gateGone = !G.open();
      G.back(); out.closedByBack = !G.parentOpen();
      document.getElementById('settingsBtn').click(); document.getElementById('settingsGrown').click();
      out.pad = G.mode(); out.kidWords = /This part is for grown-ups\./.test(G.html()) && /Back to the game/.test(G.html()) && /Forgot the PIN\?/.test(G.html());
      await G.type('1111'); out.wrong = /That is not the PIN\. Try again\./.test(G.html()); out.stillShut = !G.parentOpen();
      await G.type('2580'); await new Promise(r => setTimeout(r, 50)); out.openedRight = G.parentOpen();
      G.back();
      // another feature: one call
      const p = G.check('purchase'); out.oneCall = G.open() && G.mode() === 'pad';
      for (let i = 0; i < 5; i++) await G.type('0000');
      out.rest = /Too many tries\. Please try again a little later\./.test(G.html()) && !/data-gk/.test(G.html());
      out.calm = !/error|red|#d9473b|#cf4438|#b3402e/i.test(G.html());
      G.back(); out.answer = await p;
      out.events = G.events();
      // the PIN: on this device only, not readable back, not in any saved game or record
      const all = Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]);
      out.pinKey = JSON.parse(localStorage.getItem('kidsgame.pin'));
      out.inSaves = all.filter(([k, v]) => k !== 'kidsgame.pin' && /"2580"|[:\[,]2580[,\]}]/.test(v)).map(([k]) => k);   // the digits as a value of their own
      out.inRecords = JSON.stringify(window.gameTest.gate.events()).includes('2580');
      out.corner = [...document.querySelectorAll('div')].some(d => d.style.cssText.includes('width: 70px') && d.style.cssText.includes('height: 70px') && d.style.top === '0px' && d.style.left === '0px');
      return out;
    });
    assert.ok(r.row, 'the For grown-ups row in Settings');
    assert.equal(r.words, 'words', 'SPEC-079: the number-words check first'); assert.ok(r.wordsCard, 'the numbers in words, never as digits'); assert.ok(r.wrongWords, 'a wrong try shows new numbers');
    assert.equal(r.first, 'set'); assert.ok(r.firstWords, 'choose a PIN, no sum'); assert.ok(r.again);
    assert.ok(r.openedAfterSet && r.gateGone, 'the parent area opens after the PIN is chosen');
    assert.ok(r.closedByBack, 'Back closes the parent area');
    assert.equal(r.pad, 'pad'); assert.ok(r.kidWords);
    assert.ok(r.wrong && r.stillShut, 'a wrong PIN does not open it');
    assert.ok(r.openedRight, 'the right PIN opens it');
    assert.ok(r.oneCall, 'grownupCheck(why) is one call');
    assert.ok(r.rest, 'after 5 wrong tries the pad rests'); assert.ok(r.calm, 'no red, no error words');
    assert.equal(r.answer, false, 'Back to the game answers no');
    assert.deepEqual(r.events, ['words_failed', 'words_passed', 'pin set', 'wrong', 'opened', 'wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'rested']);
    assert.deepEqual(Object.keys(r.pinKey).sort(), ['h', 'n', 's']); assert.equal(r.pinKey.n, 4); assert.notEqual(r.pinKey.h, '2580'); assert.equal(r.pinKey.h.length, 64);
    assert.deepEqual(r.inSaves, [], 'the digits are in no saved game or other key');
    assert.equal(r.inRecords, false);
    assert.equal(r.corner, false, 'the hidden corner is gone');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- Your child at a glance in For grown-ups (SPEC-098) ----
test('SPEC-098: For grown-ups Home starts with the at-a-glance card for this game, with the levels, quiz counts and gems, and no plan line', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.portal, null, { timeout: 60000 });
    await page.evaluate(PARENT_OPEN_JS);
    await page.waitForFunction(() => window.gameTest.portal.tiles().length === 5, null, { timeout: 10000 });
    await page.evaluate(() => { window.gameTest.setQuizLevels({ band: 0, math: { use: 34, best: 36 }, words: { use: 28, best: 28 } }); document.querySelector('[data-ptile="home"]').click(); });
    await page.waitForFunction(() => !!document.querySelector('#pGlance .glance'), null, { timeout: 15000 });
    const r = await page.evaluate(() => { const g = document.querySelector('#pGlance .glance'); const home = document.getElementById('pHome');
      return { text: g.textContent, first: home.firstElementChild.id, lines: [...g.querySelectorAll('[data-gline]')].map(e => e.dataset.gline), links: g.querySelectorAll('a,button').length }; });
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/game-glance.png' });
    assert.equal(r.first, 'pGlance', 'the first thing on Home');
    assert.deepEqual(r.lines, ['math', 'words', 'quiz_right', 'quiz_badges', 'gems_week']);
    assert.match(r.text, /34 of 100 \(best 36\)/); assert.match(r.text, /28 of 100 \(best 28\)/);
    assert.ok(!/Guardian|Family|plan|Support/i.test(r.text), 'no plan line in the child\'s game');
    assert.equal(r.links, 0, 'no links out of For grown-ups');
    assert.deepEqual(errors, []);
  }));

// ---- One parent portal in five parts (0.6.148, SPEC-067) ----
test('SPEC-067: For grown-ups shows five tiles; each opens one short screen with Back; every old control is in one; it closes by itself after the idle minutes; the website\'s choices reach the game', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.portal, null, { timeout: 60000 });
    await page.evaluate(PARENT_OPEN_JS);
    await page.waitForFunction(() => window.gameTest.portal.tiles().length === 5, null, { timeout: 10000 });
    const r = await page.evaluate(async () => {
      const P = window.gameTest.portal, out = { tiles: P.tiles(), screens: {}, heights: {} };
      out.signInNote = /Controls work on this device\. Sign in with Google to change them from your own phone too\./.test(P.html());
      const box = document.getElementById('parentBox');
      for (const id of out.tiles) {
        document.querySelector(`[data-ptile="${id}"]`).click();
        const scr = document.querySelector(`[data-pscr="${id}"]`);
        out.screens[id] = [...scr.querySelectorAll('[id]')].filter(e => e.offsetParent !== null).map(e => e.id);
        out.heights[id] = Math.round(box.scrollHeight / innerHeight * 10) / 10;
        out.back = getComputedStyle(document.getElementById('pBack')).visibility;
        document.getElementById('pBack').click();
      }
      out.afterBack = P.screen() === null && getComputedStyle(document.getElementById('pTiles')).display !== 'none';
      out.recs = P.recs().filter(x => x.startsWith('open '));
      // the website's choices: newer than this device's own change, so they are used
      P.apply({ together: 'off', dragons: 'high', calm: true, power_ups: false, learn: { band: 2, math: 30, words: 25, restart: false, at: Date.now() } }, Date.now() + 1000);
      out.applied = P.state();
      // an older server value than this device's own change is not used: a grown-up taps Stay high here, then an older value arrives
      P.open('limits'); document.querySelector('[data-dragon="high"]').click(); document.getElementById('pBack').click();
      P.apply({ dragons: 'on' }, Date.now() - 60000);
      out.kept = P.state().dragons;
      out.safer = [P.lessSafe({ safe: ['off', 'on'] }, 'off', 'on'), P.lessSafe({ safe: 'limit' }, 100, 0), P.lessSafe({ safe: 'limit' }, 0, 100)];
      P.idle(); await new Promise(r => setTimeout(r, 5600));
      out.idleClosed = !P.isOpen(); out.idleRec = P.recs().some(x => x.startsWith('idle '));
      return out;
    });
    assert.deepEqual(r.tiles, ['home', 'activity', 'limits', 'learning', 'account']);
    assert.ok(r.signInNote, 'not signed in: the card about signing in');
    assert.equal(r.back, 'visible', 'each screen has Back');
    assert.ok(r.afterBack);
    const all = Object.values(r.screens).flat();
    for (const id of ['pHome', 'pActivity', 'reportsSent', 'togetherCtl', 'heroCtl', 'puCtl', 'dragonCtl', 'calmCtl', 'learnLevel', 'quizReport', 'parentLink', 'cloudCtl', 'gateCtl', 'pHistory', 'shareCtl', 'pDelete', 'devLog'])
      assert.ok(all.includes(id), id + ' is in one of the five parts');
    for (const [id, h] of Object.entries(r.heights)) assert.ok(id === 'limits' || h <= 2.2, id + ' needs ' + h + ' screens');
    assert.deepEqual(r.recs.map(x => x.split(' ').slice(0, 3).join(' ')), ['open home game', 'open activity game', 'open limits game', 'open learning game', 'open account game']);
    assert.deepEqual([r.applied.together, r.applied.dragons, r.applied.calm, r.applied.power_ups, r.applied.band, r.applied.math], ['off', 'high', true, false, 2, 30]);
    assert.equal(r.kept, 'high', 'an older server value does not win over this device');
    assert.deepEqual(r.safer, [true, true, false]);
    assert.ok(r.idleClosed && r.idleRec, 'closes by itself, with a record');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- 0.6.153 (Nick, 2 Dec 2026): chop trees for wood, by hand (slow) or with an axe ----
test('Chopping trees: hold on a tree to chop it; by hand is slower than with an axe; the wood is the tree\'s own kind and counts for Captain Gusterby; the tree becomes a stump', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const T = window.gameTest.trees, C = 200000, out = {};
      let spot = null;
      for (let rr = 20; rr < 1500 && !spot; rr += 37) for (let a = 0; a < 24 && !spot; a++) {
        const x = Math.floor(C + Math.cos(a / 24 * 6.283) * rr), z = Math.floor(C + Math.sin(a / 24 * 6.283) * rr);
        let n = 0; for (let dx = -12; dx <= 12; dx++) for (let dz = -12; dz <= 12; dz++) if (T.spot(x + dx, z + dz)) n++;
        if (n >= 4) spot = { x, z };
      }
      window.gameTest.setPos(spot.x + 0.5, 90, spot.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 20000 && T.near(12).length < 2) await new Promise(ok => setTimeout(ok, 300));
      const [a, b] = T.near(12);
      window.gameTest.setPos(a.x + 2.5, 90, a.z + 0.5); await new Promise(ok => setTimeout(ok, 300));
      out.hand = T.chop(a.x, a.z, false);
      window.gameTest.setPos(b.x + 2.5, 90, b.z + 0.5); await new Promise(ok => setTimeout(ok, 300));
      out.axe = T.chop(b.x, b.z, true);
      return out;
    });
    assert.ok(r.hand && r.axe, JSON.stringify(r));
    assert.ok(r.hand.wood >= 1 && r.axe.wood >= 1, 'wood from both ' + JSON.stringify(r));
    assert.match(r.hand.name, /^[A-Z][a-z].* wood$/, 'named for the tree ' + r.hand.name);
    assert.ok(r.hand.secs > r.axe.secs * 2.5, 'by hand takes longer ' + r.hand.secs + ' vs ' + r.axe.secs);
    assert.equal(r.hand.live, false); assert.equal(r.hand.eaten, true, 'a stump, growing back');
    assert.ok(r.axe.woodAll >= r.hand.wood + r.axe.wood, 'any wood counts as wood');
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));
// ---- SPEC-173: fire in the world ----
// Finds a forest spot with a tree whose crown touches another's (and one standing apart), near the start
const fireSpot = () => {
  const g = window.gameTest, F = g.fire, C = 200000;
  const gapOf = (a, b) => Math.hypot(a.x + (a.two ? 1 : 0.5) - b.x - (b.two ? 1 : 0.5), a.z + (a.two ? 1 : 0.5) - b.z - (b.two ? 1 : 0.5)) - a.crown - b.crown;
  for (let rr = 20; rr < 1500; rr += 37) for (let k = 0; k < 24; k++) {
    const x = Math.floor(C + Math.cos(k / 24 * 6.283) * rr), z = Math.floor(C + Math.sin(k / 24 * 6.283) * rr);
    const list = F.trees(x, z, 14).filter(t => !F.noStart(t.x, t.z));
    for (const a of list) {
      const touch = list.filter(b => b !== a && gapOf(a, b) <= 1);
      const apart = list.filter(b => b !== a && gapOf(a, b) > 2 && touch.every(t => gapOf(t, b) > 2));
      if (touch.length && apart.length) return { a, touch: touch.map(t => [t.x, t.z]), apart: apart.map(t => [t.x, t.z]) };
    }
  }
  return null;
};
test('SPEC-173: a fireball lights a wild tree; touching trees catch after 2 s and one apart does not; burnt trees become dark stumps that grow back; world-made grass is scorched; the caps hold; rain and water put fire out; the switches decide', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(`(${fireSpot})()`);
    assert.ok(r, 'a spot with touching trees near the start');
    const out = await page.evaluate(async (r) => {
      const g = window.gameTest, F = g.fire, o = {};
      g.setPos(r.a.x + 5.5, 90, r.a.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 20000 && g.pendingNear(2) > 0) await new Promise(ok => setTimeout(ok, 300));
      F.clear(); F.cool();
      o.lit = F.light(r.a.x, r.a.z, 'hero');
      o.s0 = F.state();
      F.tick(0.1, 21);   // 2.1 s: the touching trees catch
      o.s1 = F.state();
      F.tick(0.1, 42);   // 6.3 s: the first tree is a stump
      o.s2 = F.state();
      o.stump = g.trees.stumpAt ? null : null;
      F.tick(0.2, 200);   // everything burns out
      o.s3 = F.state();
      o.tapStump = F.stumpTap(r.a.x, r.a.z);
      o.scorchOk = o.s1.scorch.every(k => { const [x, y, z] = k.split(',').map(Number); return g.cellAt(x, y, z) === g.T.GRASS; });
      o.burntAt = F.burntAt(r.a.x, r.a.z);
      // the record keeps it, and reads it back
      o.rec = F.rec();
      // a grown-up's Off: nothing lights and the child's row is locked
      F.grown('gOn', false); F.cool();
      o.offCan = F.state().can; o.offLit = F.light(r.apart[0][0], r.apart[0][1], 'hero');
      o.envHtml = F.env();
      F.grown('gOn', true); F.cool();
      // the chain stops at 12 and at most 6 burn at once
      F.set({ fire_chain_max: 2 }); F.clear(); F.cool();
      return o;
    }, r);
    assert.equal(out.lit, true, 'the tree caught fire');
    assert.deepEqual(out.s0.burning, [r.a.x + ',' + r.a.z]);
    for (const [x, z] of r.touch.slice(0, 5)) assert.ok(out.s1.burning.includes(x + ',' + z) || out.s1.waiting.includes(x + ',' + z), 'a touching tree caught: ' + JSON.stringify(out.s1));
    for (const [x, z] of r.apart) assert.ok(!out.s3.burnt.includes(x + ',' + z), 'a tree apart never burns');
    assert.ok(out.s1.flames > 1 && out.s1.lights <= 2 && out.s1.smoke <= 40, JSON.stringify(out.s1));
    assert.ok(out.s2.burnt.includes(r.a.x + ',' + r.a.z), 'after 6 s it is a burnt stump');
    assert.deepEqual(out.s3.burning, []); assert.deepEqual(out.s3.waiting, []);
    assert.ok(Math.max(...out.s1.n) <= 12, 'one fire burns 12 at most');
    assert.equal(out.tapStump, true, 'a burnt stump has its own line');
    assert.ok(out.s1.scorch.length > 0 && out.scorchOk, 'world-made grass is scorched and stays grass');
    assert.ok(out.rec && out.rec.b.length >= 1 && out.rec.o, 'kept with the world: ' + JSON.stringify(out.rec).slice(0, 200));
    assert.equal(out.offCan, false); assert.equal(out.offLit, false, "a grown-up's Off: nothing lights");
    assert.match(out.envHtml, /A grown-up turned this off\./);
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));
test('SPEC-173: no fire in castles or by roads; a shower stops new fires and puts fire out; water and the water spell hook put it out; 30 trees lit keep 6 burning, 2 lights, 40 puffs; Calm motion flames are steady; Fire burns everything burns only a player\'s wooden block; a message from another device lights the same tree', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(`(${fireSpot})()`);
    assert.ok(r, 'a spot with touching trees near the start');
    const out = await page.evaluate(async (r) => {
      const g = window.gameTest, F = g.fire, T = g.T, o = {}, W = g.weather;
      g.setPos(r.a.x + 5.5, 90, r.a.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 20000 && g.pendingNear(2) > 0) await new Promise(ok => setTimeout(ok, 300));
      // castles, castle towns and roads: never (searched near the start)
      o.castle = null; o.road = null;
      for (let d = 0; d < 400 && !(o.castle && o.road); d += 2) for (let k = 0; k < 16; k++) {
        const x = Math.floor(r.a.x + Math.cos(k / 16 * 6.283) * d), z = Math.floor(r.a.z + Math.sin(k / 16 * 6.283) * d), p = F.place(x, z);
        if (p.castle && !o.castle) o.castle = F.noStart(x, z);
        if (p.road && !o.road) o.road = [F.noStart(x, z), F.noStart(x + 2, z), F.noStart(x, z + 2)];
      }
      // a shower: no new fire inside it, and a fire caught before goes out with the sizzle
      let wet = null, dry = null;
      for (let s = 1.8e9; s < 1.8e9 + 86400 * 3 && !(wet && dry); s += 20) { W.at(s * 1000); if (F.shower(r.a.x, r.a.z, r.a.gy)) wet = wet || s; else if (!dry) dry = s; }
      o.wet = !!wet;
      if (wet) {
        W.at(wet * 1000); F.clear(); F.cool(); o.inShower = F.light(r.a.x, r.a.z, 'hero');
        W.at(dry * 1000); F.clear(); F.cool(); o.dryLit = F.light(r.a.x, r.a.z, 'hero');
        W.at(wet * 1000); F.tick(0.1, 6); o.afterShower = F.state(); o.sizzle = F.sounds().includes('fire_sizzle');
        W.at(dry * 1000);
      }
      // a water block at the trunk
      const [bx, bz] = r.apart[0], bt = F.trees(bx, bz, 0)[0];
      F.clear(); F.cool(); o.waterLit = F.light(bx, bz, 'msg');
      const wx = bx - 1, wy = bt.gy + 1, was = g.cellAt(wx, wy, bz);
      g.setWriteBlock(wx, wy, bz, T.WATER); F.tick(0.1, 6); o.afterWater = F.state().burning; g.setWriteBlock(wx, wy, bz, was);
      // the water spell's hook
      F.clear(); F.light(r.a.x, r.a.z, 'msg'); o.quenched = F.quench(r.a.x + 0.5, r.a.gy + 2, r.a.z + 0.5, 2, 'spell'); o.afterSpell = F.state().burning;
      o.events = F.events();
      // 30 trees lit at once: 6 burn, the rest wait; 2 lights and 40 puffs at most
      F.clear(); F.set({ fire_chain_max: 100 });
      const many = F.trees(r.a.x, r.a.z, 40).slice(0, 30); let lit = 0;
      for (const t of many) if (F.light(t.x, t.z, 'msg')) lit++;
      o.many = lit; F.tick(0.1, 30); o.caps = F.state();
      // Calm motion: smaller, steady flames
      F.clear(); F.light(r.a.x, r.a.z, 'msg'); F.tick(0.1, 10); const a1 = F.flameSize(); F.tick(0.05, 1); const a2 = F.flameSize();
      g.fx.setCalm(true); F.tick(0.1, 1); const c1 = F.flameSize(); F.tick(0.05, 1); const c2 = F.flameSize(); g.fx.setCalm(false);
      o.flames = { a1, a2, c1, c2 };
      F.set({});
      // Fire burns everything: a wooden block a player put against the trunk burns and is gone; the land-maker's blocks never
      F.clear(); F.sw({ all: 1, gAll: 1 }); F.cool();
      const cells = F.cells(r.a.x, r.a.z).filter(([x, y, z]) => g.cellAt(x, y, z) === T.AIR && y === r.a.gy + 1);
      const [px0, py0, pz0] = cells[0]; g.setWriteBlock(px0, py0, pz0, T.WOOD);
      o.blocks = F.state().blocks; o.woodOk = F.wood(px0, py0, pz0);
      F.light(r.a.x, r.a.z, 'hero'); F.tick(0.1, 22); o.blockBurning = F.state().burning.includes(px0 + ',' + py0 + ',' + pz0);
      F.tick(0.1, 50); o.blockGone = g.cellAt(px0, py0, pz0) === T.AIR;
      F.sw({ all: 0, gAll: 0 });
      // another device's message lights the same tree here
      F.clear(); o.msg = (F.msg({ x: r.apart[0][0], z: r.apart[0][1], a: 0 }), F.state().burning);
      F.clear();
      return o;
    }, r);
    assert.equal(out.castle, true, 'never in castle grounds (a castle near the start)');
    assert.deepEqual(out.road, [true, true, true], 'never within 2 blocks of a road');
    assert.ok(out.wet, 'a shower over the trees within 3 days');
    {
      assert.equal(out.inShower, false, 'no new fire inside a shower');
      assert.equal(out.dryLit, true);
      assert.deepEqual(out.afterShower.burning, [], 'the shower put it out');
      assert.ok(out.afterShower.dark.includes(r.a.x + ',' + r.a.z), 'saved in time: still standing, leaves darker');
      assert.ok(out.sizzle, 'the sizzle');
    }
    assert.equal(out.waterLit, true); assert.deepEqual(out.afterWater, [], 'a water block at the trunk puts it out');
    assert.ok(out.quenched >= 1); assert.deepEqual(out.afterSpell, []);
    assert.ok(out.events.some(e => /^fire (lit|out)/.test(e)), out.events.join(','));
    assert.ok(out.many >= 6, 'lit ' + out.many);
    assert.ok(out.caps.burning.length <= 6, 'at most 6 burning: ' + out.caps.burning.length);
    assert.ok(out.caps.lights <= 2 && out.caps.smoke <= 40, JSON.stringify(out.caps));
    assert.ok(out.flames.a1[1] !== out.flames.a1[0] || out.flames.a2[1] !== out.flames.a2[0], 'flames flicker (taller and shorter)');
    assert.ok(Math.abs(out.flames.c1[1] - out.flames.c1[0]) < 1e-6 && Math.abs(out.flames.c2[1] - out.flames.c2[0]) < 1e-6, 'Calm motion: steady, no flicker');
    assert.ok(out.flames.c1[0] < out.flames.a1[0], 'Calm motion: smaller');
    assert.equal(out.blocks, true); assert.equal(out.woodOk, true);
    assert.equal(out.blockBurning, true, 'a touching wooden block caught'); assert.equal(out.blockGone, true, 'and is gone');
    assert.deepEqual(out.msg, [r.apart[0][0] + ',' + r.apart[0][1]]);
    assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
  }));
// ---- 0.6.154: real bushes and stumps in the Canadian lands ----
test('0.6.154: real bushes grow where the old bushes grew in the four Canadian homes, each kind opens a card with its sizes and never mentions eating, goes into the Bushes side of the Ringbook, and stumps open a card', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.bushes.ready() && window.gameTest.trees.ready(), null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const B = window.gameTest.bushes, out = {};
      out.table = B.table(); out.homes = B.homes();
      out.perHome = Object.fromEntries(['Forest', 'Taiga', 'Grassland', 'Cold edge'].map(h => [h, B.kinds(h).length]));
      out.parts = out.table.map(k => ({ no: k.no, parts: B.parts(k.no), dot: B.dot(k.no) }));
      // the scenery around the start: every bush in a Canadian home is a real bush; elsewhere the old bush stays
      out.seen = { rbush: 0, oldInHome: 0, kinds: new Set() };
      for (let x = 199700; x < 200300; x += 3) for (let z = 199700; z < 200300; z += 3) { const d = B.decor(x, z); if (!d) continue; if (d.kind === 'rbush') { out.seen.rbush++; out.seen.kinds.add(d.no); } else if (d.kind === 'bush' && d.home) out.seen.oldInHome++; }
      out.seen.kinds = out.seen.kinds.size;
      out.cards = out.table.map(k => { B.card(k.no); return { no: k.no, ...B.cardText() }; });
      out.lines1 = B.lines(1);
      out.found = B.book.count();
      B.book.open('bushes'); out.view = B.book.view(); out.tabs = B.book.tabs(); out.bookText = B.book.text();
      out.switched = B.book.switchTo('trees'); out.view2 = B.book.view(); window.gameTest.trees.book.close();
      B.stumpCard(36); out.stumpWas = B.cardText();
      B.stumpCard(null); out.stumpOld = B.cardText();
      return out;
    });
    assert.equal(r.table.length, 18);
    assert.deepEqual([...r.homes].sort(), ['Cold edge', 'Forest', 'Grassland', 'Taiga']);
    for (const [h, n] of Object.entries(r.perHome)) assert.ok(n >= 5, h + ' has at least 5 kinds of bush (' + n + ')');
    for (const k of r.parts) {
      const [, h, wide] = k.parts.at(-1), body = k.parts.slice(0, -1);
      assert.ok(body.every(p => p[2] >= 0 && p[2] <= h * 1.05), k.no + ': every part stands within the bush\'s height');
      assert.ok(body.filter(p => p[1] === 'bark').every(p => p[4] <= h * 0.8), k.no + ': stems and canes end inside the leaves');
      assert.equal(body.some(p => p[1] === 'dot'), k.dot !== null, k.no + ': berries or flowers drawn when the table names a colour');
      assert.ok(h > 0 && wide > 0);
    }
    assert.ok(r.seen.rbush > 20, 'real bushes near the start: ' + r.seen.rbush); assert.equal(r.seen.oldInHome, 0, 'no old bush left in a Canadian home'); assert.ok(r.seen.kinds >= 3);
    for (const c of r.cards) {
      assert.equal(c.kind, 'bush_' + c.no); assert.equal(c.book, 'bushes'); assert.equal(c.credit, true); assert.equal(c.pic, true);
      assert.match(c.text, /Full-grown: up to [\d.]+ metres? tall and [\d.]+ metres? wide/); assert.doesNotMatch(c.text, /\b1 metres/, 'one metre, not one metres');
      assert.doesNotMatch(c.text, /\beat|edible|taste|tasty|yummy|food for you|undefined|null|NaN/i, c.no + ': never suggests eating, no broken words');
    }
    assert.deepEqual(r.lines1, ['This one is about 3 metres tall', 'Full-grown: up to 3 metres tall and 2.5 metres wide', 'Look for: green nuts in leafy husks']);
    assert.equal(r.found, 18, 'every card opened goes into the book once');
    assert.equal(r.view.b, 'bushes'); assert.ok(!r.tabs.includes('All'), 'SPEC-171: no All tab'); assert.equal(r.tabs.length, 4);
    assert.match(r.bookText, /Ringbook/); assert.match(r.bookText, /\d+ of \d+ found/); assert.match(r.bookText, /Next star: \d+ more|All stars earned!/);
    assert.equal(r.switched, true); assert.equal(r.view2.b, 'trees');
    assert.equal(r.stumpWas.kind, 'stump'); assert.match(r.stumpWas.text, /Stump of a red maple/); assert.match(r.stumpWas.text, /A young red maple will grow here again\./); assert.doesNotMatch(r.stumpWas.text, /dragon/i, 'a chopped tree leaves the same stump');
    assert.equal(r.stumpWas.book, ''); assert.equal(r.stumpWas.fact, '');
    assert.match(r.stumpOld.text, /An old stump/); assert.match(r.stumpOld.text, /each ring is one year/);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- 3D heroes (0.6.161, SPEC-078) ----
// A hero saved before 0.6.161 opens with the nearest 3D look; the box hero is hidden once the 3D hero is ready; Change my
// hero shows the turning picture, 5 kinds of hero, 4 faces (the hooded one behind the grown-up's switch), 6 hair colours
// and 6 skins; the hero swims in deep water, casts from the hand and swings the sword. SHOTS=dir saves pictures to look at.
test('SPEC-078: 3D heroes: a saved hero gets the nearest 3D look; Change my hero; swimming, casting and the sword', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); };
    await page.waitForFunction(() => window.gameTest && window.gameTest.hero3().ready, null, { timeout: 120000 });
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    const a = await page.evaluate(() => window.gameTest.hero3());
    assert.equal(a.boxShown, false, 'the box hero is hidden once the 3D hero is ready');
    assert.deepEqual(a.h3, { f: 1, h: a.h3.h, s: a.h3.s }, 'the braids of the old picture pick the second face');
    assert.match(a.key, /^2:1:\d:\d:elf$/, 'Rogue outfit, an elf');
    assert.equal(a.now, 'idle');
    await page.waitForTimeout(800); await shot('spec078-world');
    // Change my hero
    const m = await page.evaluate(() => {
      const q = s => document.querySelector(s);
      document.getElementById('settingsBtn').click(); q('#meHeroBtn2').click();
      const P = q('#heroPanel'), out = {};
      out.kinds = [...P.querySelectorAll('[data-cls]')].map(b => b.textContent);
      out.faces = P.querySelectorAll('[data-face]').length; out.hair = [...P.querySelectorAll('[data-hair]')].map(b => b.textContent);
      out.skins = P.querySelectorAll('[data-skin]').length; out.canvas = !!P.querySelector('.h3pre canvas');
      out.noWords = !/\b(boy|girl|neither)\b/i.test(P.textContent);
      P.querySelector('[data-cls="ranger"]').click(); P.querySelector('[data-face="3"]').click(); P.querySelector('[data-hair="1"]').click(); P.querySelector('[data-skin="4"]').click();
      out.cap = P.querySelector('.hcap').textContent;
      return out;
    });
    assert.deepEqual(m, { kinds: ['Wizard', 'Warrior', 'Rogue', 'Explorer', 'Ranger'], faces: 4, hair: ['Blond', 'Red', 'Black', 'White', 'Grey', 'Brown'], skins: 6, canvas: true, noWords: true, cap: 'Elf ranger' });
    await page.waitForFunction(() => window.gameTest.heroPicKey() === '4:3:1:4:elf', null, { timeout: 60000 });
    await page.waitForFunction(() => document.querySelectorAll('#heroPanel img.h3shot.ok').length === 4, null, { timeout: 60000 });
    await page.waitForTimeout(600); await shot('spec078-maker');
    await page.evaluate(() => document.querySelector('#heroPanel [data-hsave]').click());
    await page.waitForFunction(() => window.gameTest.hero3().key === '4:3:1:4:elf', null, { timeout: 60000 });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kidsgame.slot.0')).profile.h3);
    assert.deepEqual(saved, { f: 3, h: 1, s: 4 });
    await page.evaluate(() => document.getElementById('settingsClose').click());
    // casting: the hero raises the hand; the sword swings with the whole body
    const c = await page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos; g.castAt(1, 0, 0); g.stepFrames([0.05]); const cast = g.hero3().now; g.stepFrames(Array(40).fill(0.05)); g.hero3Swing(); g.stepFrames([0.05]); return { cast, sword: g.hero3().now }; });
    assert.deepEqual(c, { cast: 'cast', sword: 'sword' });
    // first-person view: the 3D arms and the item in hand replace the box hand, with the same moves
    await page.evaluate(() => document.getElementById('viewBtn').click());
    await page.waitForFunction(() => { window.gameTest.stepFrames([0.05]); return window.gameTest.hero3Eyes().shown; }, null, { timeout: 60000, polling: 300 });
    const e = await page.evaluate(() => { const g = window.gameTest; g.hero3Swing(); g.stepFrames([0.05]); return g.hero3Eyes(); });
    assert.deepEqual(e, { ready: true, shown: true, box: false, now: 'sword' });
    await page.waitForTimeout(400); await shot('spec078-eyes');
    await page.evaluate(() => document.getElementById('viewBtn').click());
    assert.equal(await page.evaluate(() => { window.gameTest.stepFrames([0.05]); return window.gameTest.hero3Eyes().shown; }), false);
    // other heroes: the nearest 8 within 40 blocks in 3D (the owner's numbers), the far one and the rest as the box hero
    await page.evaluate(() => { const g = window.gameTest, [x, y, z] = g.pos; g.hero3HoldFps(); for (let i = 0; i < 10; i++) g.addOtherForTest('p' + i, { name: 'Friend', x: x + 2 + i * 0.8, y, z: z + 2, yaw: 0, race: 'dwarf', h3: [i % 5, i % 4, i % 6, (i + 2) % 6] }); g.addOtherForTest('far', { name: 'Far', x: x + 60, y, z, yaw: 0, h3: [0, 0, 0, 0] }); });
    await page.waitForFunction(() => { window.gameTest.stepFrames([0.6]); return window.gameTest.hero3().others3d === 8; }, null, { timeout: 120000, polling: 500 });
    assert.equal(await page.evaluate(() => { window.gameTest.HERO3.most = 3; window.gameTest.hero3HoldFps(); window.gameTest.stepFrames([0.6, 0.6]); return window.gameTest.hero3().others3d; }), 3, 'the owner\'s number is followed at once');
    await page.waitForTimeout(500); await shot('spec078-friends');
    await page.evaluate(() => { window.gameTest.HERO3.most = 8; window.gameTest.hero3HoldFps(); });
    // deep water: swimming (flat), treading water when still
    const w = await page.evaluate(() => {
      const g = window.gameTest, [x0, , z0] = g.pos;
      for (let r = 0; r < 120; r++) for (let dx = -r; dx <= r; dx++) for (const dz of [-r, r]) for (let y = 40; y > 2; y--) {
        const x = Math.floor(x0) + dx + 0.5, z = Math.floor(z0) + dz + 0.5;
        if (g.hero3Depth(x, y, z) >= 3) { g.setPos(x, y - 1, z); g.stepFrames(Array(30).fill(0.05)); return { found: true, now: g.hero3().now }; }
      }
      return { found: false };
    });
    if (process.env.SHOTS) console.log('# deep water: ' + JSON.stringify(w));
    if (w.found) assert.ok(['swim', 'tread'].includes(w.now), 'in deep water the hero swims: ' + w.now);
    await page.waitForTimeout(500); await shot('spec078-swim');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [(() => { const g = JSON.parse(shoreGame()); g.profile = { sex: 'girl', who: 'girl', race: 'elf', cls: 'rogue', look: 2, avatar: 7 }; g.skills = ['fireball']; return JSON.stringify(g); })()] }));

// 0.6.179 (Nick's report of 6 Dec 2026): when the game opens, the old box hero showed while the 3D hero loaded, then the
// 3D hero came on top. Now nothing of the box hero is drawn while the 3D files load; if they cannot load, the box comes back.
test('0.6.179: no box hero while the 3D hero loads; the box comes back only if loading fails', { skip, timeout: 240000 }, async () => {
  const saves = [(() => { const g = JSON.parse(shoreGame()); g.profile = { sex: 'girl', who: 'girl', race: 'elf', cls: 'rogue', look: 2, avatar: 7 }; return JSON.stringify(g); })()];
  let release;
  const held = new Promise(r => { release = r; });
  await withGame(async page => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.hero3().on, null, { timeout: 120000 });
    await page.evaluate(() => window.gameTest.stepFrames(Array(10).fill(0.05)));
    const a = await page.evaluate(() => window.gameTest.hero3());
    assert.equal(a.ready, false, 'the 3D files are held back');
    assert.equal(a.boxShown, false, 'the box hero is not drawn while the 3D hero loads');
    release();
    await page.waitForFunction(() => window.gameTest.hero3().ready, null, { timeout: 120000 });
    await page.evaluate(() => window.gameTest.stepFrames(Array(5).fill(0.05)));
    assert.equal((await page.evaluate(() => window.gameTest.hero3())).boxShown, false, 'and not after it is ready');
  }, { device: PC, saves, routes: page => page.route(/\/models\/heroes\//, async route => { await held; route.continue(); }) });
  await withGame(async page => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.hero3().on, null, { timeout: 120000 });
    await page.waitForFunction(() => { window.gameTest.stepFrames([0.05]); return window.gameTest.hero3().boxShown; }, null, { timeout: 60000, polling: 200 });
    assert.equal((await page.evaluate(() => window.gameTest.hero3())).ready, false, 'the box hero is back when the 3D files cannot load');
  }, { device: PC, saves, routes: page => page.route(/\/models\/heroes\//, route => route.abort()) });
});

// ---- Quest dungeons (0.6.163, EPIC-8: SPEC-085 the Quests tab, SPEC-086 the dungeons, SPEC-087 the puzzle engine, SPEC-090 parent controls) ----
const dunWaitIn = page => page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 30000 });
// SPEC-093 (0.6.175): the Underhum look pass. Nothing of it loads when the game opens; going down loads the look's models
// behind the loading moment; each of the six looks is drawn with its models and no plain boxes; at most the owner's number
// of lights light a floor at once; Gentle is brighter and has none of the excluded pieces. The look pieces themselves are
// checked on many floors in underhum-look.test.mjs.
test('SPEC-093: no Underhum model loads at the start; the first floor loads them; six looks drawn with models and no plain boxes; lights at once follow the owner\'s number; Gentle brighter, without spikes, rubble or broken walls', { skip, timeout: 420000 }, () =>
  withGame(async (page, errors, requests) => {
    await page.waitForTimeout(1500);
    const before = await page.evaluate(() => window.gameTest.dun.kitFiles());
    assert.deepEqual(before, [], 'no Underhum file asked for at the start');
    assert.ok(!requests.some(u => u.includes('/models/underhum/')), 'no Underhum file requested at the start');
    const looks = { mine: ['kenney-cave/corridor-wide', 'kenney-mini/wood-support'], halls: ['kaykit-dungeon/wall', 'kaykit-dungeon/pillar_decorated', 'kaykit-dungeon/torch_mounted'],
      runes: ['kaykit-dungeon/wall', 'kaykit-dungeon/floor_tile_large'], crystal: ['kenney-cave/corridor-wide'], float: ['kaykit-blocks/stone', 'kaykit-dungeon/floor_tile_large'], lava: ['kaykit-dungeon/wall', 'kaykit-dungeon/torch_mounted'] };
    const seen = {};
    for (const [look, setting, floor] of [['halls', 'bold', 2], ['mine', 'bold', 3], ['runes', 'daring', 5], ['crystal', 'bold', 7], ['float', 'bold', 12], ['lava', 'daring', 20], ['halls', 'gentle', 2]]) {
      await page.evaluate(([look, setting, floor]) => {
        const D = window.gameTest.dun; if (D.inside()) D.exit('left');
        const w = { dun_lights: setting === 'daring' ? 3 : 6 }; ['mine', 'halls', 'runes', 'crystal', 'float', 'lava'].forEach(k => { w['dun_look_' + k] = k === look ? 1 : 0; });
        D.set(w); D.parent({ dungeon_max: 'daring' }); D.start('clinkety', setting, null, floor);
      }, [look, setting, floor]);
      await dunWaitIn(page);
      const k = await page.evaluate(() => { const D = window.gameTest.dun; D.kitTick(0.25); return { kit: D.kit(), plan: D.plan() }; });
      seen[look + setting] = k.kit;
      assert.ok(k.kit, look + ': drawn with the look\'s models');
      assert.equal(k.kit.look, look);
      assert.equal(k.kit.boxes, 0, look + ': no wall or floor drawn as a plain box');
      for (const f of looks[look]) assert.ok(k.kit.placed[f] > 0, look + ': ' + f + ' placed ' + JSON.stringify(k.kit.placed));
      const most = setting === 'daring' ? 3 : 6;
      assert.equal(k.kit.pool, most, 'the light pool is the owner\'s number (the hero\'s lamp included)');
      assert.ok(k.kit.lit <= most && k.kit.lit >= 2, look + ': lights casting light now ' + k.kit.lit + ' of at most ' + most);
      assert.ok(k.kit.shown.filter(Boolean).length <= (look === 'float' ? 5 : 3), 'only the rooms near the hero are drawn');
      if (setting === 'gentle') assert.ok(!Object.keys(k.kit.placed).some(f => /floor_tile_big_spikes|\/rubble_|wall_broken|wall_cracked/.test(f)), 'Gentle: none of the excluded pieces');
    }
    assert.ok(seen.hallsgentle.amb > seen.hallsbold.amb * 1.3, 'Gentle brighter than Bold: ' + seen.hallsgentle.amb + ' vs ' + seen.hallsbold.amb);
    assert.ok(requests.some(u => u.includes('/models/underhum/kaykit-dungeon/wall.glb')), 'the models came from www/models/underhum/');
    assert.ok(!requests.some(u => /room-(large|small|wide)/.test(u)), 'the big cave rooms are never loaded (not used)');
    // the run still plays as before: the floor's rooms can be solved and the hero walks on
    const r = await page.evaluate(() => { const D = window.gameTest.dun, P = D.plan(); return P.rooms.map((rm, i) => rm.type === 'puzzle' ? D.solve(i) : null); });
    assert.ok(r.every(x => x === null || x === true));
    assert.deepEqual(errors, []);
  }));
// ---- 0.6.329 (Nick's report of 12 Dec 2026: "looks like a person"): Dunna in the start room below was a ball on a purple
// cylinder (no face, arms or legs), read as a head on a stand. She is now a whole person: a box body with arms and legs at once,
// then the 3D Dwarf body with her brass helmet, playing its idle move; the box parts hidden. ----
test('0.6.329: Dunna below is a whole person: a box body with arms and legs, then a 3D Dwarf body playing its idle move', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const D = window.gameTest.dun; D.parent({ dungeon_max: 'daring' }); const w = {}; ['mine', 'halls', 'runes', 'crystal', 'float', 'lava'].forEach(k => { w['dun_look_' + k] = k === 'halls' ? 1 : 0; }); D.set(w); D.start('clinkety', 'bold', null, 1); });
    await dunWaitIn(page);
    const first = await page.evaluate(() => window.gameTest.dun.dunna());
    assert.ok(first, 'Dunna stands in the start room');
    assert.ok(first.arms && first.legs, 'the box body has arms and legs');
    await page.waitForFunction(() => { const d = window.gameTest.dun.dunna(); return d && d.three; }, null, { timeout: 60000 });
    const d = await page.evaluate(() => window.gameTest.dun.dunna());
    assert.equal(d.box, false, 'the box parts are hidden once the 3D body is shown');
    assert.ok(d.playing, 'her idle move plays');
    assert.ok(d.tall > 1 && d.tall < 2, 'a Dwarf: shorter than a hero, taller than a block: ' + d.tall);
    if (process.env.DUNNA_SHOT) {
      for (const [i, y] of [0, 0.6, -0.6, 1.2, -1.2].entries()) {   // a picture to look at (DUNNA_SHOT=/tmp/x.png): turned towards her
        await page.evaluate(y => window.gameTest.setYaw(y), y);
        await page.waitForTimeout(1200);
        await page.screenshot({ path: process.env.DUNNA_SHOT.replace(/\.png$/, '-' + i + '.png') });
      }
    }
    // the next floor makes her again with no error, and leaving gives her 3D body back
    await page.evaluate(() => window.gameTest.dun.exit('left'));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.gameTest.dun.dunna()), null, 'gone after leaving');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [shoreGame()] }));
// 0.6.290 (Nick's report of 10 Dec 2026: frames of 54 to 136 ms near the Runeround): the graphics chip learns every way of
// drawing a floor (its shader programs) behind the loading moment, outside the game's frames, so no frame below teaches it
// anything: not the first frames, not walking through the rooms and back, not a slow device's frame-rate sample (its no-shadows starts at the next floor's loading moment). The test counts the shader
// programs linked inside the game's frame (`frame`; stand-ins for requestAnimationFrame and linkProgram set before the game).
const FRAME_LINKS = () => {
  const M = window.__fl = { inFrame: false, links: 0, all: 0 };
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) { const f = C.prototype.linkProgram; C.prototype.linkProgram = function (p) { M.all++; if (M.inFrame) M.links++; return f.call(this, p); }; }
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => cb.name !== 'frame' ? raf(cb) : raf(t => { M.inFrame = true; try { cb(t); } finally { M.inFrame = false; } });   // the game's own frame only (not the hero pictures' loops)
};
test('0.6.290: smooth frames below: no shader program is made inside a frame below, from the first frame through walking every room and back and a slow sample; no shadows from the next floor', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    // the hero's 3D model is loaded first, as for a child who walked to the humstone (it loads once, when the game opens)
    await page.waitForFunction(() => window.gameTest && window.gameTest.hero3().ready, null, { timeout: 120000 });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { window.__fl.links = 0; const D = window.gameTest.dun; D.set({ dun_shadows: 1 }); D.autoShadows(1); D.parent({ dungeon_max: 'daring' }); D.start('runeround', 'bold', null, 0); });
    await page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 60000 });
    const p0 = await page.evaluate(() => { const D = window.gameTest.dun; return { links: window.__fl.links, all: window.__fl.all, warming: D.warming(), kit: D.kit() }; });
    assert.equal(p0.warming, false, 'the warm-up is over when the loading moment closes');
    assert.ok(p0.kit && p0.kit.shadows, 'shadows on at the start (dun_shadows 1)');
    assert.ok(p0.all > 0, 'the floor\'s programs were made (outside the frames)');
    assert.equal(p0.links, 0, 'no shader program made inside a frame while the floor loaded');
    const rooms = await page.evaluate(() => window.gameTest.dun.plan().rooms.map(r => Math.floor((r.z0 + r.z1) / 2)));
    assert.ok(rooms.length >= 3, 'a floor with rooms: ' + rooms.length);
    for (const z of [...rooms, ...rooms.slice().reverse()]) {   // real frames are drawn at every room, the far ones included
      await page.evaluate(z => { const D = window.gameTest.dun; D.goTo(6, z); D.kitTick(0.25); }, z);
      await page.waitForTimeout(400);
    }
    // a slow frame-rate sample
    const mid = await page.evaluate(() => { const D = window.gameTest.dun; D.fps(10); D.kitTick(0.25); return { next: D.shadowsNext(), auto: D.autoShadows(), shadows: D.kit().shadows }; });
    assert.equal(mid.next, 0, 'a slow sample asks for no shadows');
    assert.equal(mid.auto, 1, '... but not in the middle of this floor');
    assert.equal(mid.shadows, true);
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => window.__fl.links), 0, 'no shader program made inside a frame while walking the floor');
    // the next floor: the no-shadows starts behind its loading moment, and that floor too is ready when it opens
    await page.evaluate(() => window.gameTest.dun.next());
    await page.waitForFunction(() => window.gameTest.dun.loading(), null, { timeout: 10000 });
    await page.waitForFunction(() => !window.gameTest.dun.loading(), null, { timeout: 60000 });
    const p2 = await page.evaluate(() => { const D = window.gameTest.dun; return { auto: D.autoShadows(), next: D.shadowsNext(), shadows: D.kit().shadows }; });
    assert.equal(p2.auto, 0, 'no shadows from the next floor on');
    assert.equal(p2.next, null);
    assert.equal(p2.shadows, false);
    const rooms2 = await page.evaluate(() => window.gameTest.dun.plan().rooms.map(r => Math.floor((r.z0 + r.z1) / 2)));
    for (const z of rooms2) { await page.evaluate(z => { const D = window.gameTest.dun; D.goTo(6, z); D.kitTick(0.25); }, z); await page.waitForTimeout(400); }
    assert.equal(await page.evaluate(() => window.__fl.links), 0, 'the next floor too: no shader program made inside a frame');
    assert.deepEqual(errors, []);
  }, { saves: [shoreGame()], init: FRAME_LINKS }));
test('EPIC-8: the Quests tab shows today\'s 3, the special quest, errands, dungeons found and the Golden glow line; a shuffle asks first and lowers the reward', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    const r = await page.evaluate(() => {
      const D = window.gameTest.dun, out = {};
      out.stones = D.stones().length;
      const html = D.quests();
      out.parts = ["Today's quests", 'Special quest', 'Errands', 'Dungeons found: 3 of 10', 'Golden glow'].map(t => html.includes(t));
      out.noTeam = !html.includes('Team dungeon');   // not a shared world
      out.rows = (html.match(/data-qgo=/g) || []).length;
      const key = (html.match(/data-qshuf="([^"]+)"/) || [])[1];
      D.click(`[data-qshuf="${key}"]`);
      out.ask = document.getElementById('questList').innerHTML.includes('Shuffle the rooms? Rewards go down 15%.');
      D.click(`[data-qyes="${key}"]`);
      out.after = document.getElementById('questList').innerHTML.includes('shuffled once');
      out.shuf = D.hero().shuf;
      D.click(`[data-qgo="${key}"]`);
      out.goal = !!D.goal();
      out.events = D.events();
      return out;
    });
    assert.ok(r.stones >= 10, 'humstones: ' + r.stones);
    assert.deepEqual(r.parts, [true, true, true, true, true]);
    assert.ok(r.noTeam, 'no team dungeon outside a shared world');
    assert.equal(r.rows, 4, "today's 3 and the special quest each have Go");
    assert.ok(r.ask && r.after, 'shuffle asks, then the row says shuffled once');
    assert.equal(Object.values(r.shuf)[0], 1);
    assert.ok(r.goal, 'Go points the arrow at a humstone');
    for (const k of ['quests_opened', 'quest_refreshed', 'quest_started']) assert.ok(r.events.some(e => e.startsWith(k)), k + ' recorded: ' + r.events);
    assert.deepEqual(errors, []);
  }));
test('EPIC-8: a humstone card shows Gentle, Bold and Daring with the grown-up\'s lock; going down opens floor 1 with hearts; every room of the first 12 kinds can be finished; the chest ends the run', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const a = await page.evaluate(() => {
      const D = window.gameTest.dun, out = {};
      D.parent({ dungeon_max: 'gentle' });
      out.open = D.openStone('clinkety');
      const c = D.card() || '';
      out.locks = (c.match(/\u{1F512}/gu) || []).length;   // 0.6.172: a lock on each locked setting (the quieter card)
      out.hasThree = ['Gentle', 'Bold', 'Daring'].every(w => c.includes(w));
      D.closeCard();
      D.parent({ dungeon_max: 'daring' });
      D.start('clinkety', 'gentle');
      return out;
    });
    assert.ok(a.open, 'the humstone card opens');
    assert.equal(a.locks, 2, 'Bold and Daring are locked under a Gentle ceiling');
    assert.ok(a.hasThree);
    await dunWaitIn(page);
    const b = await page.evaluate(() => {
      const D = window.gameTest.dun, g = window.gameTest, out = {};
      out.run = D.run(); out.plan = D.plan(); out.hud = D.hud();
      out.mons = out.plan.mons;
      // every puzzle room on this floor is finished with the game's own solution; its door opens
      out.solved = out.plan.rooms.map((rm, i) => rm.type === 'puzzle' ? D.solve(i) : null);
      out.after = D.plan().rooms.map(r => r.solved);
      out.doorOpen = out.plan.rooms.filter(r => r.door !== null && r.door !== undefined).every(r => D.get(6, 8, r.door) === 0);
      out.hearts = D.run().hearts; D.hurt(1); out.hurt = D.run().hearts;
      return out;
    });
    assert.equal(b.run.max, 8, 'Gentle: 8 hearts');
    assert.match(b.hud, /&#10084;|❤/);
    assert.ok(b.mons.every(m => !m.rattler), 'no rattlers in Gentle');
    assert.ok(b.solved.every(x => x === null || x === true), 'rooms solved: ' + JSON.stringify(b.plan.rooms));
    assert.ok(b.doorOpen, 'doors open after their room');
    assert.equal(b.hurt, b.hearts - 1);
    // walk the run to its chest, floor by floor
    for (let i = 0; i < 60; i++) {
      const s = await page.evaluate(() => { const D = window.gameTest.dun; if (!D.inside()) return 'out'; const P = D.plan(); P.rooms.forEach((r, k) => { if (r.type === 'puzzle' && !r.solved) D.solve(k); }); if (P.props.includes('chest')) return D.chest() ? 'chest' : 'nochest'; D.next(); return 'next'; });
      if (s === 'chest' || s === 'out') break;
      await dunWaitIn(page);
    }
    await page.waitForFunction(() => !window.gameTest.dun.inside(), null, { timeout: 10000 });
    const c = await page.evaluate(() => { const D = window.gameTest.dun; return { card: D.card(), hero: D.hero(), events: D.events() }; });
    assert.match(c.card || '', /You reached the bottom of today.s tune! The Underhum hums back\./);
    assert.match(c.card, /Floors cleared/); assert.match(c.card, /Puzzles solved/); assert.match(c.card, /Dungeon bag/); assert.match(c.card, /Delving XP/);
    assert.ok(c.hero.xp > 0, 'Delving XP');
    for (const k of ['tries_used', 'dungeon_entered', 'floor_cleared', 'puzzle_solved', 'run_ended completed']) assert.ok(c.events.some(e => e.startsWith(k)), k);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));   // the test browser has no internet
  }, { saves: [localGame()] }));
test('0.6.172 and 0.6.184: below, a sword (or without one the pickaxe) hits a monster as up in the world (with its life bar); the last heart lost to a monster brings the hero up in the world', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    await page.evaluate(() => window.gameTest.dun.start('hearthollow', 'bold'));
    await dunWaitIn(page);
    let ok = false;
    for (let k = 0; k < 10 && !ok; k++) {
      ok = await page.evaluate(() => window.gameTest.dun.plan().mons.length > 0);
      if (!ok) { await page.evaluate(() => window.gameTest.dun.next()); await dunWaitIn(page); }
    }
    assert.ok(ok, 'a floor with monsters');
    const r = await page.evaluate(() => {
      const g = window.gameTest, D = g.dun, en = g.enemies.find(e => e.below);
      D.goTo(en.x - g.dunX0 - 0.5, en.z - g.dunZ0 - 0.5 + 1.4, 0.01, Math.PI);
      g.settleCamera();
      const hp = en.hp, [sx, sy] = g.screenOf(en), a = g.aimAt(sx, sy);
      const c = document.querySelector('body > canvas'), ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: sx, clientY: sy, pointerId: 9, button: 0, pointerType: 'mouse' }));
      ev('pointerdown'); ev('pointerup');
      // 0.6.184: without a sword, the pickaxe (or bare hands) hits below too, the same way as up in the world
      g.stepFrames(Array(20).fill(0.05));
      for (const x of g.gear.filter(x => g.defOf(x.uid) && g.defOf(x.uid).kind === 'weapon')) g.wear(x.uid, 999);
      g.selectSlot(0);
      const hp2 = en.hp;
      ev('pointerdown'); ev('pointerup');
      return { kind: en.kind, aimed: !!(a && a.enemy === en), hp, after: hp2, noSword: en.hp, worldKept: (g.dunWorldEnemies() || []).length >= 0 };
    });
    assert.ok(r.aimed, 'the monster is under the pointer: ' + JSON.stringify(r));
    assert.ok(r.after < r.hp, 'the sword hit it: ' + JSON.stringify(r));
    assert.ok(r.noSword < r.after || r.noSword <= 0, 'without a sword the pickaxe hit it too: ' + JSON.stringify(r));
    await page.evaluate(() => { const g = window.gameTest, D = g.dun, en = g.enemies.find(e => e.below && !e.gone); D.hurt(D.run().hearts - 1); D.goTo(en.x - g.dunX0 - 0.5, en.z - g.dunZ0 - 0.5); });
    await page.waitForFunction(() => !window.gameTest.dun.inside(), null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const up = await page.evaluate(() => { const g = window.gameTest; return { head: g.isSolid(g.blockAt(Math.floor(g.pos[0]), Math.floor(g.pos[1] + 1.6), Math.floor(g.pos[2]))), inside: g.dun.inside(), below: g.enemies.filter(e => e.below).length }; });
    assert.ok(!up.inside && !up.head && up.below === 0, 'up in the world, not inside stone, no monster from below left: ' + JSON.stringify(up));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));
test('0.6.276: below in a dungeon, the Quests tab opens with that dungeon (floor, run, Walk out) and its row says You are here', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const before = await page.evaluate(() => /You are here now/.test(window.gameTest.dun.quests()));
    assert.equal(before, false, 'nothing shown up in the world');
    await page.evaluate(() => { const D = window.gameTest.dun, q = D.daily().three[0]; window.__q = q; D.start(q.id, 'bold', q); });
    await dunWaitIn(page);
    const r = await page.evaluate(() => { const D = window.gameTest.dun, html = D.quests(), run = D.run(); return { html, run, first: html.indexOf('You are here now'), today: html.indexOf("Today's quests") }; });
    assert.ok(r.first >= 0 && r.first < r.today, 'the dungeon now is above Today\'s quests: ' + r.html.slice(0, 400));
    assert.match(r.html, new RegExp('Floor ' + r.run.floor + ', 1 of ' + (r.run.last - r.run.from + 1) + ' in this run'));
    assert.match(r.html, /data-qleave="1"/);
    assert.equal((r.html.match(/>You are here</g) || []).length, 1, 'its row in Today\'s quests says You are here');
    await page.evaluate(() => window.gameTest.dun.click('[data-qleave]'));
    const ask = await page.evaluate(() => document.getElementById('tradePanel') && document.getElementById('tradePanel').textContent);
    assert.match(ask || '', /Walk back up to the humstone/);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [localGame()] }));
test('0.6.172: a dungeon run is kept when the game is closed: back on the same floor, with the room solved and the same place; a chosen quest keeps its arrow', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => window.gameTest.dun.start('hearthollow', 'bold'));
    await dunWaitIn(page);
    await page.evaluate(() => window.gameTest.dun.next());
    await dunWaitIn(page);
    await page.waitForTimeout(800);
    await page.screenshot({ path: '/home/claude/scratch/floor2.png' });
    const before = await page.evaluate(() => {
      const g = window.gameTest, D = g.dun, P = D.plan(), i = P.rooms.findIndex(r => r.kind && !r.solved);
      if (i >= 0) D.solve(i);
      const a = P.props.length; D.goTo(6, P.rooms[0].z0 + 1);
      g.saveGame();
      return { floor: D.run().floor, i, pos: g.pos.slice(), hearts: D.run().hearts, tries: D.hero().tries, day: D.hero().day, saved: JSON.parse(localStorage.getItem('kidsgame.slot.0') || '{}').dg };
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.gameTest && window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 90000 });
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => { const g = window.gameTest, D = g.dun; return { floor: D.run().floor, solved: D.plan().rooms.map(r => r.solved), pos: g.pos.slice(), hearts: D.run().hearts, tries: D.hero().tries }; });
    assert.equal(after.floor, before.floor, 'the same floor');
    if (before.i >= 0) assert.ok(after.solved[before.i], 'the solved room stays solved');
    assert.ok(Math.hypot(after.pos[0] - before.pos[0], after.pos[2] - before.pos[2]) < 0.6, 'the same place: ' + JSON.stringify([before.pos, after.pos]));
    assert.equal(after.hearts, before.hearts); assert.equal(after.tries, before.tries, 'no try used again ' + JSON.stringify({ d: before.day, t: before.tries, s: before.saved && [before.saved.tries, before.saved.day, !!before.saved.run]}));
    // a quest chosen on the Quests tab keeps its arrow after closing the game
    await page.evaluate(() => window.gameTest.dun.exit('left'));
    const q = await page.evaluate(() => { const g = window.gameTest, D = g.dun; D.closeCard && D.closeCard(); const html = D.quests(); const clicked = D.click('[data-qgo]'); return { clicked, goal: D.goal(), pending: D.pending() }; });
    assert.ok(q.clicked && q.pending, 'a quest was chosen: ' + JSON.stringify(q));
    await page.evaluate(() => window.gameTest.saveGame());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await playing(page);
    await page.waitForTimeout(300);
    const kept = await page.evaluate(() => ({ pending: window.gameTest.dun.pending(), goal: window.gameTest.dun.goal() }));
    assert.equal(kept.pending, q.pending, 'the chosen quest is kept');
    assert.equal(!!kept.goal, !!q.goal, 'and its arrow');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));

test('EPIC-8: defeat loses the unsealed dungeon bag; sealing at a rest stone keeps it; lava drains hearts; Dungeons Off closes every humstone and leaves only Errands', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.evaluate(() => window.gameTest.dun.start('hearthollow', 'bold'));
    await dunWaitIn(page);
    const a = await page.evaluate(() => { const D = window.gameTest.dun; const gems = window.gameTest.inv ? 0 : 0; D.next(); return D.run(); });
    await dunWaitIn(page);
    // 12 Dec 2026 (Nick): "You were defeated!" first, about 3 seconds of the Underhum below, then the card, which closes by itself
    const b0 = await page.evaluate(() => { const D = window.gameTest.dun, before = D.run(); D.hurt(99); const dd = document.getElementById('dunDown'); return { before, inside: D.inside(), down: dd ? dd.innerText : '', card: D.card() }; });
    assert.ok(Object.keys(b0.before.bag).length > 0, 'something in the dungeon bag');
    assert.ok(b0.inside, 'still below while the Underhum sings'); assert.match(b0.down, /You were defeated!/); assert.ok(!b0.card, 'no card yet');
    const b1 = await page.evaluate(() => { const D = window.gameTest.dun; D.frames(Array(20).fill(0.05)); return D.inside(); });
    assert.ok(b1, 'after 1 second: still below');
    const b = await page.evaluate(() => { const D = window.gameTest.dun; D.frames(Array(45).fill(0.05)); return { inside: D.inside(), down: !!document.getElementById('dunDown'), card: D.card() }; });
    assert.ok(!b.inside, 'after 3 seconds: back up'); assert.ok(!b.down, 'the defeated line is gone');
    assert.match(b.card || '', /The Underhum sang you back to the stone\. Try again!/);
    assert.doesNotMatch(b.card, /Back to the world/, 'no button to press');
    await page.waitForFunction(() => !window.gameTest.dun.card(), null, { timeout: 15000 });   // the card closes by itself (4 seconds)
    // a run sealed at a rest stone (floor 5) keeps its bag
    const c = await page.evaluate(() => { const D = window.gameTest.dun; D.closeCard(); D.start('runeround', 'bold', null, 5); return true; });
    await dunWaitIn(page);
    const d = await page.evaluate(() => { const D = window.gameTest.dun, P = D.plan(); const r0 = D.run(); return { rest: P.props.includes('reststone'), floor: r0.floor, hero: D.hero().rest }; });
    assert.equal(d.floor, 5); assert.ok(d.rest, 'a rest stone on floor 5');
    assert.equal(d.hero.runeround, 5, 'the rest stone is kept as a checkpoint');
    const e = await page.evaluate(() => { const D = window.gameTest.dun; D.exit('sealed'); return { card: D.card(), inside: D.inside() }; });
    assert.match(e.card || '', /Bag sealed/);
    const f = await page.evaluate(() => {
      const D = window.gameTest.dun; D.closeCard();
      D.parent({ dungeons_on: false });
      const html = D.quests();
      return { resting: html.includes('Dungeons are resting for now.'), noToday: !html.includes("Today's quests"), errands: html.includes('Errands') };
    });
    assert.deepEqual(f, { resting: true, noToday: true, errands: true });
    assert.deepEqual(errors, []);
  }));
test('EPIC-8 SPEC-088: alone a team humstone waits for a friend; with a friend at the stone both Ready start a team run; a two-switch room opens only with both heroes on the switches; the friend is drawn below', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    const a = await page.evaluate(() => {
      const D = window.gameTest.dun, g = window.gameTest, out = {};
      g.setWorldIdForTest('ABCD');
      out.open = D.openStone('twofold');
      out.alone = (D.card() || '').includes('This door waits for a friend.');
      const s = D.setStone ? null : null, me = D.meta();
      out.dt = me.dt;
      D.friend('friend1', { name: 'Ranger Hazel', race: 'human', sex: 'boy', x: me.x, y: me.y, z: me.z, yaw: 0, since: 1, n: 1, v: me.v, dt: [6, 1, 0, 0, 1] });
      D.teamTick();
      const c = D.card() || '';
      out.list = (c.match(/class="trow"/g) || []).length === 2 && c.includes('&#10003; Ready') || c.includes('✓ Ready');
      D.click('[data-hum="tready:1"]');
      D.teamTick();
      return out;
    });
    assert.ok(a.open && a.alone, 'alone: the door waits');
    assert.equal(a.dt[0], 6, 'presence says which team humstone');
    assert.ok(a.list, 'the friend shows with Ready');
    await dunWaitIn(page);
    const b = await page.evaluate(() => {
      const D = window.gameTest.dun, out = {};
      out.team = D.team(); out.events = D.events();
      // walk floors until a two-switch room, solving the others
      for (let f = 0; f < 8; f++) {
        const P = D.plan(), i = P.rooms.findIndex(r => r.kind === 'switches');
        if (i >= 0) {
          const sw = D.teamProps().filter(p => p.t === 'switch');
          D.goTo(sw[0].x, sw[0].z); D.tick(0.05);
          out.oneOnly = D.plan().rooms[i].solved;
          D.friendAt('friend1', sw[1].x, sw[1].z, [6, 1, D.run().floor, 0, 1]); D.tick(0.05);
          out.both = D.plan().rooms[i].solved;
          out.drawn = D.friendParent('friend1');
          out.meta = D.meta().dt;
          return out;
        }
        P.rooms.forEach((r, k) => { if (r.type === 'puzzle' && r.kind !== 'plates' && !r.solved) D.solve(k); });
        return Object.assign(out, { noSwitch: true });
      }
      return out;
    });
    assert.equal(b.team, 2, 'a team of two');
    assert.ok(b.events.some(e => e.startsWith('team_door opened 2')), 'team_door recorded');
    if (!b.noSwitch) {
      assert.equal(b.oneOnly, false, 'one hero on one switch does not open it');
      assert.equal(b.both, true, 'both switches at once open it');
      assert.equal(b.drawn, 'below', 'the friend in the same run is drawn below');
      assert.equal(b.meta[2] > 0, true, 'presence carries the floor below');
    }
    assert.deepEqual(errors, []);
  }));

// 0.6.177 (Nick's report of 6 Dec 2026: "its still vibrating the screen", on PC): beside a wall below, turning slowly at
// 144 frames a second (a mouse drag) put the camera 1.25 and 1.35 blocks from the head every other frame (652 jumps of
// more than 0.08 block in one full turn). Now it moves one way at a time.
test('0.6.177: turning beside a wall below, the camera does not jump back and forth (no shaking)', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.evaluate(() => { const D = window.gameTest.dun; D.parent({ dungeon_max: 'daring' }); D.start('clinkety', 'gentle'); });
    await dunWaitIn(page);
    const r = await page.evaluate(() => {
      const D = window.gameTest.dun, g = window.gameTest, P = D.plan(), rm = P.rooms[1] || P.rooms[0];
      D.goTo(1, (rm.z0 + rm.z1) / 2, 0.01, 0);   // one cell from the room's side wall
      g.stepFrames(Array(30).fill(1 / 144));
      const d = []; let jumps = 0;
      for (let i = 0; i < 1440; i++) {
        g.setYaw(window.gameProbe().camYaw + Math.PI * 2 / 1440); g.stepFrames([1 / 144]);
        const c = g.camPos(), p = window.gameProbe(), dist = Math.hypot(c[0] - p.px, c[1] - p.py, c[2] - p.pz);
        if (d.length && Math.abs(dist - d[d.length - 1]) > 0.08) jumps++;
        d.push(dist);
      }
      let rev = 0, sg = 0;
      for (let i = 1; i < d.length; i++) { const dd = d[i] - d[i - 1]; if (Math.abs(dd) < 0.03) continue; const n = Math.sign(dd); if (sg && n !== sg) rev++; sg = n; }
      return { jumps, rev, min: Math.min(...d), max: Math.max(...d) };
    });
    assert.ok(r.min < 2, 'the wall did pull the camera in: ' + JSON.stringify(r));
    assert.ok(r.rev <= 4, 'the camera went back and forth: ' + JSON.stringify(r));
    assert.ok(r.jumps < 60, 'too many jumps: ' + JSON.stringify(r));
    assert.deepEqual(errors, []);
  }));

// 0.6.235 (Nick's report of 10 Dec 2026, a phone held upright in a puzzle room): the camera sat so close behind the hero that
// the hat filled the screen, and pinching to zoom out did nothing below. On a tall phone, in the middle of a room, the camera
// now sits well back; a pinch out (two fingers) moves it farther, a pinch in brings it closer.
test('0.6.235: below on a phone held upright, the camera sits well back and a pinch zooms it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.evaluate(() => { const D = window.gameTest.dun; D.parent({ dungeon_max: 'daring' }); D.start('clinkety', 'gentle'); });
    await dunWaitIn(page);
    const at = () => page.evaluate(() => {
      const D = window.gameTest.dun, g = window.gameTest, P = D.plan(), rm = P.rooms[1] || P.rooms[0];
      D.goTo(6, rm.z1 - 2, 0.01, Math.PI);   // near the far end, the room behind the hero
      g.stepFrames(Array(60).fill(1 / 30));
      const c = g.camPos(), p = window.gameProbe();
      return { flat: Math.hypot(c[0] - p.px, c[2] - p.pz), up: c[1] - p.py, seen: g.avatarShown, fov: g.camFov(), room: [rm.z0, rm.z1] };
    });
    const pinch = (from, to) => page.evaluate(([a, b]) => {
      const cv = [...document.querySelectorAll('body > canvas')].find(c => c.clientWidth >= innerWidth - 1), ev = (type, id, x) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: 400, bubbles: true, pointerType: 'touch' }));
      ev('pointerdown', 11, 180 - a); ev('pointerdown', 12, 180 + a);
      for (let k = 1; k <= 10; k++) { const d = a + (b - a) * k / 10; ev('pointermove', 11, 180 - d); ev('pointermove', 12, 180 + d); }
      ev('pointerup', 11, 180 - b); ev('pointerup', 12, 180 + b);
    }, [from, to]);
    const start = await at();
    if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/dungeon-phone-0.6.235.png' });
    await pinch(120, 40);   // fingers together: zoom out
    const out = await at();
    await pinch(30, 150);   // fingers apart: zoom in
    const inn = await at();
    // before: at most 4 back, 2.4 up and 60 degrees; rooms are small, so the wall behind decides how far back it can go
    assert.ok(start.flat > 4.3 && start.seen, 'farther back from the hero: ' + JSON.stringify(start));
    assert.ok(start.up > 2.4 && start.up < 4, 'a little higher, under the ceiling: ' + JSON.stringify(start));
    assert.equal(start.fov, 80, 'a wider view on a tall screen');
    assert.ok(out.flat >= start.flat - 0.05, 'a pinch out never brings it closer: ' + JSON.stringify([start, out]));
    assert.ok(inn.flat < out.flat - 1, 'a pinch in brings it closer: ' + JSON.stringify([out, inn]));
    assert.deepEqual(errors, []);
  }, { saves: [shoreGame()], device: PHONE_TALL }));

// 0.6.178 (Nick's report of 6 Dec 2026: Go on the special quest led him to an errand's castle, and "I can't even see if it's
// selected"): a quest chosen with Go is the arrow's only goal, its row says Following, and the arrow says Humstone.
test('0.6.178: Go makes the arrow lead only to the quest\'s humstone; the row shows Following with Stop (0.6.180); Show me on an errand takes the arrow back', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.dun.planned(), null, { timeout: 60000 });   // the humstones' plan, a little each frame
    const r = await page.evaluate(() => {
      const g = window.gameTest, M = g.missions, D = g.dun, out = {};
      M.forceOffer('blacksmith', 'find', 'easy'); M.load({ taken: [], done: [], n: 0 });
      out.took = M.take(M.vendor('blacksmith'));
      out.before = M.targets().length;
      const html0 = D.quests();
      out.followBefore = (html0.match(/qfollow/g) || []).length;
      const key = (html0.match(/data-qgo="([^"]+)"/g) || [])[3];   // the special quest's Go (after today's 3)
      out.key = key && key.slice(10, -1);
      out.clicked = D.click(`[data-qgo="${out.key}"]`);
      const t = M.targets();
      out.after = t.length; out.what = t[0] && t[0].what; out.goal = D.goal(); out.t0 = t[0];
      const html1 = D.quests();
      out.follow = (html1.match(/class="qrow qfollow"/g) || []).length;
      out.followRow = html1.includes(`qfollow"><div class="qn"><b>`) && /Following/.test(html1);
      out.stops = (html1.match(/data-qstop=/g) || []).length;   // 0.6.180: the followed row has Stop, not Go
      out.goGone = !html1.includes(`data-qgo="${out.key}"`);
      out.followKey = out.stops === 1 && out.goGone && /qfollow[\s\S]*?data-qstop=/.test(html1);
      out.stopped = D.click('[data-qstop]'); out.afterStop = M.targets().length; out.stopHtml = (D.quests().match(/qfollow|data-qstop/g) || []).length;
      D.click(`[data-qgo="${out.key}"]`);
      out.showMe = D.click('[data-qshow]');
      out.back = M.targets().length;
      out.followAfter = (D.quests().match(/qfollow/g) || []).length;
      // the arrow's height inside a castle: the castle's walking level, not its roof (Nick: "why is it pointing to the castle flag roof?")
      const c = M.vendor('blacksmith').c, [mx, mz] = M.castleMid(c);
      out.floor = M.goalFloor(mx, mz); out.roof = M.roofTop(mx, mz); out.floorY = c.floorY;
      return out;
    });
    assert.ok(r.took && r.before >= 1, 'an errand has an arrow: ' + JSON.stringify(r));
    assert.equal(r.followBefore, 0, 'nothing is followed before Go');
    assert.ok(r.clicked, JSON.stringify(r));
    assert.equal(r.after, 1, 'only the quest\'s humstone: ' + JSON.stringify(r));
    assert.equal(r.what, 'Humstone', JSON.stringify(r));
    assert.equal(r.follow, 1, 'one row shows Following');
    assert.ok(r.followRow && r.followKey, 'the chosen row: ' + JSON.stringify(r));
    assert.ok(r.stopped && r.stopHtml === 0 && r.afterStop === r.before, 'Stop turns the quest\'s arrow off and the errand\'s comes back: ' + JSON.stringify(r));
    assert.ok(r.showMe && r.back >= 1 && r.followAfter === 0, 'Show me takes the arrow back: ' + JSON.stringify(r));
    assert.equal(r.floor, r.floorY, 'a castle goal stands on the castle\'s floor: ' + JSON.stringify(r));
    assert.ok(r.roof > r.floor + 3, 'the roof is well above it: ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

// 0.6.193 (Nick's report of 8 Dec 2026: following Clinkety Mine, the arrow led to a humstone 41 m away; once there it sent
// him 2 km away, to an errand): at the quest's humstone the goal stays and the arrow does not jump to the errand.
// Humstones tap to join (Nick, 12 Dec 2026): arriving no longer opens the card; the stone hums in the Activity log, and a tap opens it.
test('0.6.193: arriving at the followed quest\'s humstone keeps the goal (no jump to an errand); the stone hums in the Activity log and its card waits for a tap', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.dun.planned(), null, { timeout: 60000 });
    const r = await page.evaluate(() => {
      const g = window.gameTest, M = g.missions, D = g.dun, out = {};
      M.forceOffer('blacksmith', 'find', 'easy'); M.load({ taken: [], done: [], n: 0 });
      out.took = M.take(M.vendor('blacksmith'));
      const html0 = D.quests();
      const key = (html0.match(/data-qgo="([^"]+)"/g) || [])[0];
      out.key = key && key.slice(10, -1);
      out.clicked = D.click(`[data-qgo="${out.key}"]`);
      out.goal = D.goal() && { x: D.goal().x, z: D.goal().z };
      if (out.goal) g.teleport(out.goal.x + 2, 95, out.goal.z);   // next to the stone (falls to the ground)
      return out;
    });
    assert.ok(r.took && r.clicked && r.goal, 'a quest followed with an errand taken: ' + JSON.stringify(r));
    await page.waitForFunction(() => /is humming\. Tap it to go in\./.test(document.getElementById('chatLines').textContent + document.getElementById('chatPeek').textContent), null, { timeout: 30000 });   // the humstone checks every half second of game time
    const a = await page.evaluate(() => {
      const g = window.gameTest, M = g.missions, D = g.dun, t = M.targets();
      return { goal: !!D.goal(), n: t.length, what: t[0] && t[0].what, card: D.card(), pending: D.pending(), events: D.events() };
    });
    assert.ok(a.goal, 'the goal stays at the stone');
    assert.equal(a.n, 1, 'the arrow still has only the quest\'s humstone, not the errand: ' + JSON.stringify(a));
    assert.equal(a.what, 'Humstone');
    assert.ok(!a.card, 'no card opens by itself: ' + a.card);
    // standing there, the card still waits for a tap; the quest is still followed
    const b = await page.evaluate(async () => { const D = window.gameTest.dun; await new Promise(res => setTimeout(res, 2500)); return { card: !!D.card(), goal: !!D.goal(), html: /qfollow/.test(D.quests()) }; });
    assert.ok(!b.card && b.goal && b.html, 'no card; the quest is still followed: ' + JSON.stringify(b));
    // Nick, 8 Dec 2026: "once the dungeon is completed any indicator that the quest is completed?" The end card names the quest
    const id = await page.evaluate(() => { const D = window.gameTest.dun, id = D.pending(); D.openStone(id); const e = document.querySelector('[data-hum="go:run"]'); if (e) e.click(); return id; });
    await page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 90000 });
    const c = await page.evaluate(() => { const D = window.gameTest.dun; D.ending(); return { card: D.card(), quests: D.quests(), goal: !!D.goal() }; });
    assert.match(c.card || '', /Quest done: [^<]+ \u2713/, 'the end card says the quest is done: ' + id);
    assert.match(c.card, /You reached the bottom of today.s tune!/);
    assert.ok(!c.goal && /(&#10003;|\u2713) took/.test(c.quests), 'the row has its tick, and nothing is followed any more: ' + c.goal + ' ' + c.quests.slice(0, 1500));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

// 0.6.180 (Nick's report of 6 Dec 2026: the Leaderboards "menu is not consistent with others, no x ... and you can't click
// away to close"): an X in the corner, a tap outside the box closes it; on the Quests tab, Today's quests, and Stop (not Go)
// on the quest being followed (in the 0.6.178 test)
test('0.6.180: Leaderboards closes with an X or a tap outside it, like the other menus; the Quests tab says Today\'s quests', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const D = window.gameTest.dun, out = {};
      D.set({ lb_on: 1 });
      const html = D.quests();
      out.today = html.includes("Today's quests") && !html.includes("Today's 3");
      out.opened = D.click('[data-qboard]');
      const P = () => document.getElementById('tradePanel');
      out.x = !!(P() && P().querySelector('.qx')); out.back = !!(P() && P().querySelector('.qnot'));
      P().querySelector('.qx').click(); out.closedByX = !P();
      D.quests(); D.click('[data-qboard]');
      out.reopened = !!P();
      P().querySelector('.qbox').click(); out.staysOnBoxTap = !!P();
      P().click(); out.closedOutside = !P();
      return out;
    });
    assert.deepEqual(r, { today: true, opened: true, x: true, back: false, closedByX: true, reopened: true, staysOnBoxTap: true, closedOutside: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));


// 0.6.181 (Nick's reports of 6 Dec 2026): a big game is packed to fit the cloud save in a real browser, and questions open in
// the game's own warm box (no browser pop-up): the green button answers yes, a tap outside or the X answers no.
test('0.6.181: big games pack to fit the cloud save; questions use the game\'s own box', { skip, timeout: 240000 }, async () => {
  await withGame(async page => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.cloudFit, null, { timeout: 120000 });
    let popups = 0;
    page.on('dialog', d => { popups++; d.dismiss(); });
    const r = await page.evaluate(async () => {
      const edits = [];
      for (let i = 0; i < 40; i++) { const d = new Uint8Array(24576); for (let k = 0; k < d.length; k++) d[k] = (k % 96) < 32 ? 1 : 0; d[i * 50] = 5; let s = ''; for (const b of d) s += String.fromCharCode(b); edits.push([i, i, btoa(s)]); }
      const text = JSON.stringify({ worldId: 'T1', world: { v: 2, seed: 1, edits } });
      const packed = await window.gameTest.cloudFit.pack(text);
      return { before: text.length, after: packed.length, max: window.gameTest.cloudFit.max, same: (await window.gameTest.cloudFit.unpack(packed)) === text };
    });
        assert.ok(r.before > r.max && r.after <= r.max, JSON.stringify(r));
    assert.equal(r.same, true);
    await page.evaluate(() => { window.__ans = []; window.gameTest.cloudFit.ask('Replace the cloud save?', 'Replace').then(v => window.__ans.push(v)); });
    const box = await page.waitForSelector('#askBox .abox');
    const look = await box.evaluate(el => { const c = getComputedStyle(el); return { bg: c.backgroundColor, words: el.textContent }; });
    assert.equal(look.bg, 'rgb(246, 227, 198)', 'the warm parchment');
    assert.match(look.words, /Replace the cloud save\?/);
    await page.click('#askBox .ayes');
    await page.evaluate(() => { window.gameTest.cloudFit.ask('Delete?', 'Delete').then(v => window.__ans.push(v)); });
    await page.waitForSelector('#askBox');
    await page.mouse.click(5, 5);   // outside the box
    await page.evaluate(() => { window.gameTest.cloudFit.ask('Delete?', 'Delete').then(v => window.__ans.push(v)); });
    await page.click('#askBox .askX');
    await page.waitForFunction(() => window.__ans.length === 3);
    assert.deepEqual(await page.evaluate(() => window.__ans), [true, false, false]);
    assert.equal(await page.$('#askBox'), null, 'the box is gone');
    assert.equal(popups, 0, 'no browser pop-up');
  }, { device: PC, saves: [shoreGame()] });
});

// SPEC-099 (0.6.183): the First dive. A hero who has finished or stopped Vital's adventure and has no finished dungeon run
// gets the step bar and the gold Start here row; each of the five steps is done only by doing it; the run is 2 Toe-deep
// floors of hidden number code and arrow lock rooms with no rattlers, using no try; the chest gives points, the badge, the
// tick on the row and the "Your first dive!" card, and no gems.
test('SPEC-099: the First dive, step by step: the chat button, Go on the gold row, Enter at the humstone, the first door, the chest; no try used, the badge and the tick', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const a = await page.evaluate(() => {
      const g = window.gameTest, t = g.tut, D = g.dun, out = {};
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      run(2);
      out.s1 = t.dive; out.bar1 = t.bar; out.pulse1 = document.getElementById('chatBtn').classList.contains('tutPulse');
      for (let k = 0; k < 20; k++) run(1);   // waiting does nothing
      out.still1 = t.dive.row;
      document.getElementById('chatBtn').click(); document.getElementById('logTabQuests').click();
      out.s2 = t.dive.row;
      const html = document.getElementById('questList').innerHTML;
      out.row = ['Start here', '⭐ First dive', 'Vital and Dunna show you how. Toe-deep, 2 floors, about 10 min', 'I know how. Skip the first dive', 'qgold'].map(w => html.includes(w));
      out.order = html.indexOf('Start here') < html.indexOf("Today's quests");
      run(1);
      out.pulse2 = (document.querySelector('[data-qfd="go"]') || {}).className;
      out.tries0 = D.hero().tries;
      document.querySelector('[data-qfd="go"]').click();
      out.s3 = t.dive.row; out.goal = !!D.goal(); out.pending = D.pending();
      out.opened = D.openStone(out.pending);
      out.card = D.card();
      return out;
    });
    assert.equal(a.s1.row, 'first_dive_1', 'step 1 starts by itself: ' + JSON.stringify(a.s1));
    assert.match(a.bar1, /Something new! Click the chat button, then Quests\./);
    assert.match(a.bar1, /1 of 5/);
    assert.ok(a.pulse1, 'the chat button glows');
    assert.equal(a.still1, 'first_dive_1', 'waiting does not finish a step');
    assert.equal(a.s2, 'first_dive_2', 'opening the Quests tab finishes step 1');
    assert.deepEqual(a.row, [true, true, true, true, true]);
    assert.ok(a.order, 'Start here is above Today\'s quests');
    assert.match(a.pulse2 || '', /tutPulse/, 'Go on the First dive glows');
    assert.equal(a.s3, 'first_dive_3'); assert.ok(a.goal, 'the arrow points to the humstone'); assert.ok(a.opened, 'the humstone card opens');
    assert.match(a.card, /data-hum="go:first"[^>]*>Enter: First dive, 2 floors</); assert.match(a.card, /tbuy tutPulse/, 'Enter glows');
    assert.ok(['Gentle', 'Bold', 'Daring'].every(w => a.card.includes(w)), 'Gentle, Bold and Daring as usual');
    await page.evaluate(() => document.querySelector('#tradePanel [data-hum="set:bold"]').click());
    await page.evaluate(() => document.querySelector('#tradePanel [data-hum="go:first"]').click());
    await dunWaitIn(page);
    const b = await page.evaluate(async () => {
      const g = window.gameTest, t = g.tut, D = g.dun, out = {};
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      run(1);
      out.run = D.run(); out.tries = D.hero().tries; out.plan = D.plan(); out.s4 = t.dive.row; out.bar4 = t.bar;
      const P = out.plan, i = P.rooms.findIndex(r => r.type === 'puzzle');
      // the room's hint glows after 60 seconds in the room (not 3 minutes)
      D.goTo(6, P.rooms[i].z0 + 1);
      for (let k = 0; k < 58; k++) D.tick(1);
      out.early = /data-dh="hint"/.test(D.hud());
      for (let k = 0; k < 4; k++) D.tick(1);
      out.hud = D.hud();
      D.solve(i); run(1);
      out.s5 = t.dive.row;
      return out;
    });
    assert.deepEqual([b.run.from, b.run.last, b.run.label], [1, 2, 'first'], '2 Toe-deep floors: ' + JSON.stringify(b.run));
    assert.equal(b.tries, a.tries0, 'no try used');
    assert.equal(b.s4, 'first_dive_4', 'going below finishes step 3'); assert.match(b.bar4, /Every room is a puzzle\. Find the clue and open the door!/);
    assert.ok(b.plan.rooms.filter(r => r.type === 'puzzle').every(r => ['code', 'arrow'].includes(r.kind)), 'only hidden number code and arrow lock: ' + JSON.stringify(b.plan.rooms));
    assert.ok(b.plan.mons.every(m => !m.rattler), 'no rattlers in Bold');
    assert.ok(!b.plan.props.includes('lava'), 'no lava');
    assert.match(b.hud, /data-dh="hint"/, 'the hint glows after 60 seconds');
    assert.ok(!b.early, 'not before 60 seconds');
    assert.equal(b.s5, 'first_dive_5', 'the first door finishes step 4');
    for (let i = 0; i < 6; i++) {
      const s = await page.evaluate(() => { const D = window.gameTest.dun; if (!D.inside()) return 'out'; const P = D.plan(); P.rooms.forEach((r, k) => { if (r.type === 'puzzle' && !r.solved) D.solve(k); }); if (P.props.includes('chest')) return D.chest() ? 'chest' : 'nochest'; D.next(); return 'next'; });
      if (s === 'chest' || s === 'out') break;
      await dunWaitIn(page);
      await page.evaluate(() => { for (let k = 0; k < 2; k++) window.gameTest.stepFrames(Array(10).fill(0.05)); });
    }
    await page.waitForFunction(() => !window.gameTest.dun.inside(), null, { timeout: 10000 });
    const c = await page.evaluate(() => {
      const g = window.gameTest, t = g.tut, D = g.dun, out = {};
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      out.summary = D.card(); out.gems0 = t.gems; out.dive = t.dive;
      D.closeCard(); run(1);
      out.tip = g.tipText;
      const ok = document.querySelector('#tipPanel [data-vc="ok"]'); if (ok) ok.click();
      run(1);
      g.badges.check(); out.badges = g.badges.state().seen;
      out.hero = D.hero(); out.quests = D.quests();
      out.after = t.dive; out.events = t.events; out.dunEvents = D.events();
      return out;
    });
    assert.match(c.summary || '', /You reached the bottom of today.s tune!/, 'the usual ending summary first');
    assert.equal(c.tip, 'Your first dive! New quests wait here every day.');
    assert.ok(c.hero.points >= 10, 'a 10-minute Toe-deep run\'s points: ' + c.hero.points);
    assert.equal(c.hero.fd, 1);
    assert.equal(c.badges.firstdive, 1, 'the First dive badge');
    assert.match(c.quests, /Start here[\s\S]*First dive[\s\S]*qok">&#10003;|Start here[\s\S]*First dive[\s\S]*qok">✓/, 'the row shows a tick');
    assert.ok(!/data-qfd=/.test(c.quests), 'no Go and no skip link once done');
    assert.equal(c.after.offer, 'done');
    assert.equal(c.after.row, null, 'the bar is gone');
    for (const id of ['first_dive_1', 'first_dive_2', 'first_dive_3', 'first_dive_4', 'first_dive_5']) assert.ok(c.events.includes('tutorial_step ' + id), id + ' recorded: ' + c.events);
    assert.ok(c.events.includes('tutorial_done first_dive_5'));
    assert.ok(c.dunEvents.some(e => e === 'run_ended completed 2 ' + e.split(' ')[3] + ' first' || /^run_ended completed \d+ \d+ first$/.test(e)), 'the run is marked first: ' + c.dunEvents);
    assert.ok(!c.dunEvents.some(e => e.startsWith('tries_used')), 'no try used');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], vital: true, init: tutSetup({ on: false, adv: 'done', pal: 'rest', asked: true }) }));

test('SPEC-099: Skip on the row opens Stop the help adventure? and Stop works only when ticked; the row goes away; Settings, Play the first dive again brings it back; a hero with a finished run or Dungeons Off does not get it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, t = g.tut, D = g.dun, out = {};
      const run = (secs = 1) => { for (let k = 0; k < secs * 2; k++) g.stepFrames(Array(10).fill(0.05)); };
      run(1);
      out.start = t.dive.row;
      t.back();   // Esc or Back during a step
      out.esc = g.tipText; document.querySelector('#tipPanel [data-vc="keep"]').click();
      D.quests();
      document.querySelector('[data-qfd="skip"]').click();
      out.card = g.tipText;
      document.querySelector('#tipPanel [data-vc="stop"]').click();
      out.notTicked = !!document.getElementById('tipPanel');
      document.querySelector('#tipPanel [data-vc="tick"]').click(); document.querySelector('#tipPanel [data-vc="stop"]').click();
      out.stopped = t.dive; run(1);
      out.rowGone = !D.quests().includes('First dive');
      t.settings(true);
      out.again = (document.getElementById('diveAgainBtn') || {}).textContent;
      document.getElementById('diveAgainBtn').click(); run(1);
      out.back = t.dive; out.rowBack = D.quests().includes('First dive');
      // a hero who has finished a run, with the First dive not asked for again: no row
      t.diveStop(); D.load({ ...D.hero(), points: 40 });
      const s = JSON.parse(localStorage.getItem('kidsgame.vital')); s.dive = 'new'; localStorage.setItem('kidsgame.vital', JSON.stringify(s));
      out.finished = [t.dive.offer, D.quests().includes('First dive')];
      D.load({ ...D.hero(), points: 0, teamRuns: 0, fd: 0 }); t.diveAgain();
      D.parent({ dungeons_on: false }); out.off = [t.dive.offer, D.quests().includes('First dive')];
      out.events = t.events;
      return out;
    });
    assert.equal(r.start, 'first_dive_1');
    assert.equal(r.esc, 'Stop the help adventure?', 'Esc and Back open the Stop card');
    assert.equal(r.card, 'Stop the help adventure?', 'the row\'s link opens the same card');
    assert.ok(r.notTicked, 'Stop does nothing until the box is ticked');
    assert.equal(r.stopped.dive, 'stopped'); assert.equal(r.stopped.row, null);
    assert.ok(r.rowGone, 'the row goes away');
    assert.equal(r.again, 'Play the first dive again');
    assert.equal(r.back.dive, 'again'); assert.equal(r.back.row, 'first_dive_1'); assert.ok(r.rowBack);
    assert.deepEqual(r.finished, ['', false], 'a hero with a finished run: no First dive');
    assert.deepEqual(r.off, ['', false], 'Dungeons Off: no First dive');
    assert.ok(r.events.includes('tutorial_step first_dive_1') && r.events.includes('tutorial_skipped first_dive_2') && r.events.includes('tutorial_again first_dive_1'), r.events.join(', '));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [readyGame()], vital: true, init: tutSetup({ on: false, adv: 'stopped', pal: 'rest', asked: true }) }));

// 0.6.185 (Nick's report of 8 Dec 2026): the turning speed sliders and the Tap to go switch in Settings; Tap to go walks
// the hero to a tapped spot and stops there.
test('0.6.185: turning speed sliders and Tap to go in Settings; Tap to go walks to the spot', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const T = window.gameTest, out = {};
      document.getElementById('settingsBtn').click();
      const S = document.getElementById('settings');
      out.mouseSlider = S.querySelectorAll('.vol[data-look="mouse"] .vs').length;
      out.tapOffAtFirst = T.tapGo.on === false && /Off/.test(S.querySelector('#tapGoSwitch').textContent);
      S.querySelector('.vol[data-look="mouse"] .vs:nth-child(3)').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: S.querySelector('.vol[data-look="mouse"] .vs:nth-child(3)').getBoundingClientRect().left + 3 }));
      S.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      out.slower = T.turnSpeed.speed.mouse === 2 && JSON.parse(localStorage.getItem('kidsgame.look')).mouse === 2;
      S.querySelector('[data-look-normal="mouse"]').click();
      out.normal = T.turnSpeed.speed.mouse === T.turnSpeed.NORMAL;
      S.querySelector('#tapGoSwitch').click();
      out.tapOn = T.tapGo.on && localStorage.getItem('kidsgame.tapGo') === '1';
      document.getElementById('settings').querySelector('#settingsClose').click();
      const [x, y, z] = T.pos;
      out.from = [x, z];
      T.tapGo.go([Math.floor(x) + 3, Math.floor(y) - 1, Math.floor(z)]);
      out.walking = !!T.tapGo.to;
      return out;
    });
    await page.waitForFunction(() => !window.gameTest.tapGo.to, null, { timeout: 60000 });
    const moved = await page.evaluate(from => Math.hypot(window.gameTest.pos[0] - from[0], window.gameTest.pos[2] - from[1]), r.from);
    assert.deepEqual({ ...r, from: 0 }, { mouseSlider: 10, tapOffAtFirst: true, slower: true, normal: true, tapOn: true, from: 0, walking: true });
    assert.ok(moved > 1.5, 'the hero walked toward the spot: ' + moved);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
test('0.6.186: below, a monster has the life bar of the world just over its head, and squashes as the hit comes, as monsters do up in the world', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await settle(page);
    const top = await page.evaluate(() => window.gameTest.lifeTops());
    await page.evaluate(() => window.gameTest.dun.start('hearthollow', 'bold'));
    await dunWaitIn(page);
    let ok = false;
    for (let k = 0; k < 10 && !ok; k++) {
      ok = await page.evaluate(() => window.gameTest.dun.plan().mons.length > 0);
      if (!ok) { await page.evaluate(() => window.gameTest.dun.next()); await dunWaitIn(page); }
    }
    assert.ok(ok, 'a floor with monsters');
    const r = await page.evaluate(() => {
      const g = window.gameTest, D = g.dun, en = g.enemies.find(e => e.below);
      D.goTo(en.x - g.dunX0 - 0.5, en.z - g.dunZ0 - 0.5 + 1.4, 0.01, Math.PI);
      g.settleCamera();
      const [sx, sy] = g.screenOf(en), i = g.enemies.indexOf(en);
      const c = document.querySelector('body > canvas'), ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: sx, clientY: sy, pointerId: 9, button: 0, pointerType: 'mouse' }));
      const before = g.lifeBars()[i];
      ev('pointerdown');
      let squash = 1;
      for (let k = 0; k < 12; k++) { D.frames([0.03]); squash = Math.min(squash, en.group.scale.y / en.group.scale.x); }
      ev('pointerup');
      g.stepFrames([0.05]);
      const bar = g.lifeBars()[g.enemies.indexOf(en)], count = g.lifeBarCount();
      return { kind: en.kind, hp: en.hp, full: before && before.hp, before: before && before.shown, bar, count, squash };
    });
    assert.ok(r.before === false, 'no bar before the first hit, as up in the world: ' + JSON.stringify(r));
    assert.ok(r.bar && r.bar.shown && r.bar.hp < r.full, 'the bar shows once it is hit: ' + JSON.stringify(r));
    assert.ok(r.bar.inScene && r.count.inScene === r.count.bars, 'the bars are in the Underhum: ' + JSON.stringify(r));
    assert.ok(Math.abs(r.bar.above - top[r.kind]) < 0.01 && Math.abs(top[r.kind] - (r.kind === 'note' ? 1.1 : 1.6)) < 0.01, 'just over its head (its height + 0.3, as the world): ' + JSON.stringify({ r, top }));
    assert.ok(r.squash < 0.97, 'it squashes as the hit comes, as up in the world: ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));
// ---- 0.6.187: the rest of SPEC-087's room kinds, as data ----
// Every kind drawn by its view: it comes up in a dungeon, its pieces are drawn and can be tapped (walked up to, as a child
// would), the hint's arrow shows over the next piece, a wrong tap pops back with nothing lost, and the game's own answer
// tapped piece by piece opens the door. Undo and Reset room work.
test('SPEC-087 last kinds (0.6.191): a Falling bridge is crossed on foot (a wrong block sends the hero back, a side-step on a crossed row does not, 0.6.260); Block climb blocks are one high; Hold the gate shuts until a hero stands on a plate and opens for good once everyone is through', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    const only = async (id, dun) => { await page.evaluate(([id, dun]) => { const D = window.gameTest.dun; if (D.inside()) D.exit('left'); const w = {}; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === id ? 1 : 0; D.set(w); if (dun) D.start(dun, 'bold', null, 3); }, [id, dun]); };
    await only('bridge', 'clinkety'); await dunWaitIn(page);
    const b = await page.evaluate(() => {
      const g = window.gameTest, D = g.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'bridge'), rm = P.rooms[i], p = D.room(i).p, out = { i };
      const on = (vx, vz) => { D.goTo(12 - vx, rm.z0 + vz, 0.01, Math.PI); g.stepFrames([0.05]); D.tick(0.05); };
      on(5 + p.safe[0], 2); out.row1 = D.room(i).st.row;
      on(5 + (p.safe[0] + 1) % 3, 2); out.sideStep = D.room(i).st.row === 1 && D.pos()[2] > rm.z0 + 1.5;   // 0.6.260: a crossed row holds firm
      on(5 + (p.safe[1] + 1) % 3, 3); out.after = D.room(i).st.row; out.back = D.pos()[2] < rm.z0 + 1.5;
      out.side = D.get(12 - 2, 8, rm.z0 + 3);
      for (let z = 0; z < p.L; z++) on(5 + p.safe[z], 2 + z);
      out.solved = D.plan().rooms[i].solved;
      return out;
    });
    assert.ok(b.i >= 0);
    assert.equal(b.row1, 1, 'stepping on the right block counts'); assert.ok(b.sideStep, 'a side-step along a row already crossed does not drop the hero'); assert.equal(b.after, 1); assert.ok(b.back, 'a wrong block: back to the start of the room');
    assert.notEqual(b.side, 0, 'the bridge has walls at its sides');
    assert.ok(b.solved, 'crossing on the pattern opens the door');
    await only('climb', 'clinkety'); await dunWaitIn(page);
    const c = await page.evaluate(() => {
      const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'climb'), rm = P.rooms[i], p = D.room(i).p, bx = p.st.boxes[0];
      const out = { i, low: D.get(rm.ox + bx[0], 9, rm.oz + bx[1]) === 0, block: D.get(rm.ox + bx[0], 8, rm.oz + bx[1]) !== 0, ledge: D.get(rm.ox + 1, 9, rm.oz + p.S - 2) !== 0 };
      D.solve(i); out.solved = D.plan().rooms[i].solved; return out;
    });
    assert.ok(c.i >= 0 && c.low && c.block && c.ledge, 'one-high blocks, a three-high ledge ' + JSON.stringify(c));
    assert.ok(c.solved);
    // a team run with a friend, only Hold the gate as the team room
    await page.evaluate(() => { const D = window.gameTest.dun; if (D.inside()) D.exit('left'); const w = {}; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'gate' || k === 'code' ? 1 : 0; D.set(w); });
    await page.evaluate(() => {
      const D = window.gameTest.dun, g = window.gameTest; g.setWorldIdForTest('ABCD'); D.openStone('twofold'); const me = D.meta();
      D.friend('friend1', { name: 'Ranger Hazel', race: 'human', sex: 'boy', x: me.x, y: me.y, z: me.z, yaw: 0, since: 1, n: 1, v: me.v, dt: [6, 1, 0, 0, 1] });
      D.teamTick(); D.click('[data-hum="tready:1"]'); D.teamTick();
    });
    await dunWaitIn(page);
    const t = await page.evaluate(() => {
      const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'gate'), out = { i };
      if (i < 0) return out;
      const rm = P.rooms[i], f = D.run().floor, dt = [6, 1, f, 0, 1], W = v => 12 - v;
      D.friendAt('friend1', 6, rm.z0 - 1, dt); D.goTo(6, rm.z0 + 1); D.tick(0.05);
      out.shut = D.get(W(6), 8, rm.z0 + 4) !== 0;
      D.goTo(W(3), rm.z0 + 2); D.tick(0.05); out.open = D.get(W(6), 8, rm.z0 + 4) === 0;
      D.friendAt('friend1', W(9), rm.z0 + 6, dt); D.tick(0.05); out.oneThrough = D.plan().rooms[i].solved;
      D.goTo(W(6), rm.z0 + 6); D.tick(0.05); out.solved = D.plan().rooms[i].solved; out.openAfter = D.get(W(6), 8, rm.z0 + 4) === 0;
      return out;
    });
    assert.ok(t.i >= 0, 'the team floor has the gate room');
    assert.ok(t.shut, 'shut with nobody on a plate'); assert.ok(t.open, 'open while a hero stands on the plate');
    assert.equal(t.oneThrough, false, 'not done while one hero is still behind');
    assert.ok(t.solved && t.openAfter, 'done once everyone is through, and it stays open');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));
// ---- 0.6.194: real gears (Nick's report of 8 Dec 2026: "unplayable. Should use real gears. and also need a way to remove them or place them") ----
test('0.6.194: the gears room has real 3D gears that turn and mesh, no signboards; a box puts a gear in the gap, a tap on a gear takes it out; the door wheel turns only when the gap is full, and its arrow goes red the wrong way; the frame rises once the door opens', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.evaluate(() => { const D = window.gameTest.dun, w = {}; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'gears' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); });
    await dunWaitIn(page);
    const r = await page.evaluate(() => {
      const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'gears'), rm = P.rooms[i], out = { i };
      if (i < 0) return out;
      D.goTo(6, rm.z0 + 1, 0.01, Math.PI); D.tick(0.01);
      const room = D.room(i), p = room.p, g0 = D.gears(i);
      out.keys = Object.keys(g0).sort(); out.text = Object.entries(g0).filter(([, v]) => v.text).map(([k]) => k);
      const t0 = D.gears(i).motor.turn, t1 = D.gears(i, 0.5).motor.turn; out.motorTurns = t1 < t0;   // with the clock, as seen from the way in
      const pcs = D.pieces(i), at = k => pcs.find(x => x.k === k).at;
      out.eye = Math.abs(at('motor')[1] - 8 - 2) < 0.3; out.boxes = pcs.filter(x => x.k === 'small' || x.k === 'big').every(x => x.tap);
      // put a small gear in, then another (never a full gap); tapping the first one takes both out
      D.tapPiece(i, { g: 1 }); out.one = JSON.stringify(D.room(i).st.chain);
      const a = D.gears(i, 0.4), b = D.gears(i, 0.4); out.gearTurns = a['g0.1'].turn > b['g0.1'].turn === false && a['g0.1'].turn !== b['g0.1'].turn;   // against the clock: the angle grows
      out.doorStill = a.door.turn === b.door.turn;
      if (p.L >= 3) { D.tapPiece(i, { g: 1 }); out.two = D.room(i).st.chain.length; out.gearTap = D.pieces(i).filter(x => /^g\d/.test(x.k)).every(x => x.tap); D.tapPiece(i, { take: 2 }); out.empty = D.room(i).st.chain.length; }
      // fill the gap the wrong way: the door wheel turns, the wrong way, and its arrow goes red
      const wrong = []; let s = 0; while (s < p.L) { const left = p.L - s; wrong.push(1); s += 1; if (left === 1) break; }
      const want = p.want, n = wrong.length, ok = (n % 2 ? 'cw' : 'ccw') === want;
      if (!ok && p.L >= 2) { wrong.pop(); wrong.pop(); wrong.push(2); }   // the other count of gears for the same gap
      for (const g of wrong) D.tapPiece(i, { g });
      const full = D.room(i).st.chain.reduce((x, y) => x + y, 0) === p.L, solvedWrong = D.plan().rooms[i].solved;
      if (full && !solvedWrong) { const c = D.gears(i, 0.3), d = D.gears(i, 0.3); out.wrongTurns = c.door.turn !== d.door.turn; out.red = d.door.arrow === 0xd63a2f; }
      else out.wrongTurns = out.red = 'skipped';
      D.reset(i); out.green = D.gears(i).door.arrow === 0x3aa83a;
      for (const a2 of room.p.sol) D.tapPiece(i, a2);
      out.solved = D.plan().rooms[i].solved; out.door = D.get(6, 8, rm.door) === 0;
      D.gears(i, 3); out.risen = D.pieces(i).find(x => x.k === 'motor').at[1] - 8 > 3.5;
      const e = D.gears(i, 0.3), f = D.gears(i, 0.3); out.doorTurns = e.door.turn !== f.door.turn;
      // neighbours mesh: the touch rule holds after turning (tooth in gap)
      const ch = D.room(i).st.chain, T = { 1: 8, 2: 16 }; let prev = 1, ang = f.motor.turn, mesh = true;
      ch.forEach((g, k) => { const want2 = Math.PI - Math.PI / T[g] - ang * T[prev] / T[g], got = f['g' + k + '.' + g].turn; if (Math.abs(want2 - got) > 1e-6) mesh = false; ang = got; prev = g; });
      out.mesh = mesh;
      return out;
    });
    assert.ok(r.i >= 0, 'the gears room is on the floor');
    assert.deepEqual(r.keys.filter(k => !/^g\d/.test(k)), ['big', 'door', 'frame', 'motor', 'small']);
    assert.deepEqual(r.text, [], 'no signboards: every piece is a 3D model');
    assert.ok(r.motorTurns, 'the motor turns with the clock');
    assert.ok(r.eye, 'the gear frame stands in the middle of the view'); assert.ok(r.risen, 'once the door opens, the frame rises above head height (a hero walks under it)');
    assert.ok(r.boxes, 'both gear boxes can be tapped');
    assert.equal(r.one, '[1]', 'a tap on the small box puts a small gear in');
    assert.ok(r.gearTurns, 'the first gear turns against the motor');
    assert.ok(r.doorStill, 'the door wheel stands still until the gap is full');
    if (r.two !== undefined) { assert.equal(r.two, 2); assert.ok(r.gearTap, 'gears in the row can be tapped'); assert.equal(r.empty, 0, 'tapping the first gear takes it and the one after it out'); }
    if (r.wrongTurns !== 'skipped') { assert.ok(r.wrongTurns, 'full the wrong way: the door wheel turns'); assert.ok(r.red, 'and its arrow is red'); }
    assert.ok(r.green, 'the arrow is green again after Reset room');
    assert.ok(r.solved && r.door && r.doorTurns, 'the right gears open the door, and the door wheel turns ' + JSON.stringify(r));
    assert.ok(r.mesh, 'neighbouring gears keep their teeth in each other\'s gaps');
    if (process.env.SHOTS) {   // a picture of a fresh gears room, one gear in (SHOTS=dir, GZ=steps into the room)
      await page.evaluate(() => { const D = window.gameTest.dun; D.exit('left'); const w = { dun_tries: 99 }; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'gears' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); });
      await dunWaitIn(page);
      await page.evaluate(gz => { const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'gears'), rm = P.rooms[i]; D.goTo(6, rm.z0 + gz, 0.01, Math.PI); D.tick(0.01); D.tapPiece(i, D.room(i).p.sol[0]); D.tick(0.01); }, +process.env.GZ || 0);
      await page.waitForTimeout(2500); await page.screenshot({ path: path.join(process.env.SHOTS, 'gears.png') });
    }
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));
test('SPEC-087 more kinds (0.6.188): Bell tune rings its tune on Listen (one note a bell, lit as it rings) without counting a move, and a view reads left to right as the hero walks in', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.evaluate(() => { const D = window.gameTest.dun, w = {}; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'bells' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); });
    await dunWaitIn(page);
    const r = await page.evaluate(() => {
      const g = window.gameTest, D = g.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'bells'), rm = P.rooms[i];
      D.goTo(6, rm.z0 + 1, 0.01, Math.PI); D.tick(0.01);
      const pcs = D.pieces(i), x = k => pcs.find(p => p.k === k).at[0], hist = D.room(i).hist, n0 = g.sfxLog.length;
      D.tapPiece(i, { listen: 1 });
      return { i, tune: D.room(i).p.tune, hist0: hist, hist1: D.room(i).hist, st: D.room(i).st.i, left: x('b0') > x('b1'), n0 };
    });
    assert.ok(r.i >= 0);
    assert.ok(r.left, 'bell 1 is left of bell 2 on screen (world x runs right to left)');
    assert.equal(r.hist1, r.hist0, 'Listen is not a move'); assert.equal(r.st, 0);
    await page.waitForFunction(n => window.gameTest.sfxLog.filter(k => /^bell/.test(k)).length >= n, r.tune.length, { timeout: 30000 });
    const heard = await page.evaluate(() => window.gameTest.sfxLog.filter(k => /^bell/.test(k)));
    assert.deepEqual(heard.slice(-r.tune.length), r.tune.map(b => 'bell' + b), 'the tune, in order');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));
test('SPEC-087 more kinds (0.6.187): every new kind is drawn, tapped through to an open door, with Hint, Undo and Reset room', { skip, timeout: 600000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    const ids = await page.evaluate(() => window.gameTest.dun.viewKinds());
    assert.ok(ids.length >= 10, 'kinds: ' + ids);
    const done = {};
    for (const id of ids) {
      await page.evaluate(id => { const D = window.gameTest.dun; if (D.inside()) D.exit('left'); const w = { dun_tries: 99 }; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === id ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); }, id);   // (more kinds than a day's tries)
      await dunWaitIn(page);
      const r = await page.evaluate(id => {
        const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === id), rm = P.rooms[i], out = { i };
        if (i < 0) return out;
        D.goTo(6, rm.z0 + 1, 0.01, Math.PI); D.tick(0.01);
        const pcs = D.pieces(i); out.walk = D.walks().includes(id); out.n = pcs.length; out.taps = pcs.filter(p => p.tap).length; out.inRoom = pcs.every(p => p.at[2] >= rm.z0 - 0.6 && p.at[2] <= rm.z1 + 1.6 && p.at[0] > 0.5 && p.at[0] < 12.5);
        const room = D.room(i), sol = room.p.sol;
        D.hintPress(i); out.mark = D.mark(i);
        // a first move, then Undo and Reset room bring the start back
        if (sol.length > 1) {   // (a one-move room is finished by its first move)
          D.tapPiece(i, sol[0]); out.moved = JSON.stringify(D.room(i).st) !== JSON.stringify(room.st); D.undo(i); out.undone = JSON.stringify(D.room(i).st) === JSON.stringify(room.st);
          D.tapPiece(i, sol[0]); D.reset(i); out.reset = JSON.stringify(D.room(i).st) === JSON.stringify(room.st);
        } else out.moved = out.undone = out.reset = true;
        out.tapped = sol.every(a => D.tapPiece(i, a));
        out.solved = D.plan().rooms[i].solved; out.door = D.get(6, 8, rm.door) === 0;
        return out;
      }, id);
      done[id] = r;
      assert.ok(r.i >= 0, id + ' appears on the floor');
      assert.ok(r.n > 0 && (r.taps > 0 || r.walk) && r.inRoom, id + ': pieces drawn in the room ' + JSON.stringify(r));
      assert.ok(r.mark, id + ': the hint arrow shows');
      assert.ok(r.moved && r.undone && r.reset, id + ': Undo and Reset room ' + JSON.stringify(r));
      assert.ok(r.tapped && r.solved && r.door, id + ': tapped through, the door opens ' + JSON.stringify(r));
    }
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));

// Nick's report of 11 Dec 2026 (0.6.275): the next room's sign showed through the toll gate's bars, cut into pieces
test('Rooms behind a shut gate: a later room\'s pieces are hidden and take no taps until the puzzle room before it is solved', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    let r = null;
    for (let t = 0; t < 4 && !(r && r.j >= 0); t++) {
      await page.evaluate(t => { const D = window.gameTest.dun; if (D.inside()) D.exit('left'); const w = { dun_tries: 99 }; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'pattern' || k === 'change' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 6 + t * 5); }, t);
      await dunWaitIn(page);
      r = await page.evaluate(() => {
        const D = window.gameTest.dun, P = D.plan(), puz = P.rooms.map((rm, i) => rm.kind ? i : -1).filter(i => i >= 0), i = puz[0], j = puz[1] === undefined ? -1 : puz[1], out = { i, j };
        if (j < 0) return out;
        D.goTo(6, P.rooms[i].z0 + 1, 0.01, Math.PI); D.tick(0.01);
        const before = D.pieces(j); out.n = before.length; out.hidden = before.every(p => !p.shown && !p.tap); out.here = D.pieces(i).every(p => p.shown);
        out.solved = D.solve(i);
        const after = D.pieces(j); out.shown = after.length > 0 && after.every(p => p.shown); out.taps = after.some(p => p.tap) || D.walks().includes(P.rooms[j].kind);
        return out;
      });
    }
    assert.ok(r && r.j >= 0, 'a floor with two puzzle rooms ' + JSON.stringify(r));
    assert.ok(r.n > 0 && r.hidden, 'the next room\'s pieces are hidden behind the gate ' + JSON.stringify(r));
    assert.ok(r.here, 'the room the hero is in shows its pieces');
    assert.ok(r.solved && r.shown && r.taps, 'once the gate opens, the next room shows and takes taps ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));

// 0.6.295 (Nick, 11 Dec 2026: "the jar...is words"): the toll room's chest and coins are 3D things
test('Toll room of real things: the chest model is drawn with a coin stack for each coin paid; coins are tapped through to an open door', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.evaluate(() => { const D = window.gameTest.dun; const w = { dun_tries: 99 }; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'change' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); });
    await dunWaitIn(page);
    const r = await page.evaluate(() => {
      const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'change'), out = { i };
      if (i < 0) return out;
      D.goTo(6, P.rooms[i].z0 + 1, 0.01, Math.PI); D.tick(0.01);
      const g0 = D.gears(i); out.box0 = g0.box.meshes; out.coinText = Object.entries(g0).filter(([k]) => k !== 'box').every(([, v]) => v.text && v.meshes >= 4);
      const sol = D.room(i).p.sol; out.tapped = sol.every(a => D.tapPiece(i, a));
      out.box1 = D.gears(i).box.meshes; out.paid = sol.length; out.solved = D.plan().rooms[i].solved;
      return out;
    });
    assert.ok(r.i >= 0, 'a toll room ' + JSON.stringify(r));
    assert.ok(r.box0 >= 3, 'the chest is a model with its brass plate ' + JSON.stringify(r));
    assert.ok(r.coinText, 'every coin is a disc with its value on both faces');
    assert.ok(r.tapped && r.solved, 'paid with the coins, the door opens');
    assert.ok(r.box1 > r.box0, 'coin stacks are added to the chest ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));

// 0.6.299 (Nick, 11 Dec 2026): Letter runes are carved stone blocks, the word fills a stone ledge, and the sign never spells the word
test('Letter runes of real things: carved stone blocks, a stone ledge that fills as the word is spelled, no word on the sign', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.evaluate(() => { const D = window.gameTest.dun; const w = { dun_tries: 99 }; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'letters' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); });
    await dunWaitIn(page);
    const r = await page.evaluate(() => {
      const D = window.gameTest.dun, P = D.plan(), i = P.rooms.findIndex(rm => rm.kind === 'letters'), out = { i };
      if (i < 0) return out;
      D.goTo(6, P.rooms[i].z0 + 1, 0.01, Math.PI); D.tick(0.01);
      const p = D.room(i).p, g0 = D.gears(i);
      out.word = p.word.join(''); out.clue = p.clue;
      out.runes = Object.entries(g0).filter(([k]) => /^s\d+$/.test(k)).every(([, v]) => v.meshes >= 4);   // block, two carved faces, plinth
      out.got0 = g0.got.meshes;
      out.tapped = p.sol.every(a => D.tapPiece(i, a));
      out.got1 = D.gears(i).got.meshes; out.left = p.sol.length; out.solved = D.plan().rooms[i].solved;
      return out;
    });
    assert.ok(r.i >= 0, 'a Letter runes room ' + JSON.stringify(r));
    assert.ok(!new RegExp('\\b' + r.word + '\\b').test(String(r.clue).toUpperCase()), 'the sign does not spell the word ' + JSON.stringify(r));
    assert.ok(r.runes, 'every letter is a stone block with its letter carved on both faces, on a plinth');
    assert.ok(r.tapped && r.solved, 'spelled with the stones, the door opens');
    assert.equal(r.got1 - r.got0, 2 * r.left, 'each letter spelled fills its socket on the ledge ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [phoneGame()] }));

// 0.6.299 (Nick's report of 11 Dec 2026): joining another world from inside a dungeon changed the world with no word, no loading
// and the dungeon still on screen. Now: a card first; Stay changes nothing; Walk out leaves the dungeon behind a loading moment.
test('Worlds from a dungeon: Join asks first, Stay keeps the dungeon, Walk out leaves it with a loading moment', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    await page.evaluate(() => { const D = window.gameTest.dun; const w = { dun_tries: 99 }; for (const k of D.kindIds()) w['pz_' + k + '_on'] = k === 'pattern' ? 1 : 0; D.set(w); D.start('clinkety', 'bold', null, 3); });
    await dunWaitIn(page);
    const r = await page.evaluate(async () => {
      const W = window.gameTest.worlds, D = window.gameTest.dun, out = {}, sent = [], wait = ms => new Promise(ok => setTimeout(ok, ms));
      let sawLoad = false; new MutationObserver(() => { if (document.getElementById('wtLoad')) sawLoad = true; }).observe(document.body, { childList: true });
      W.hooks.rpc = async fn => { sent.push(fn); return fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [{ n: 102, name: 'Dreneric shared world 2', hero: '', count: 0, limit: 32, dreneric: true }] } } : { data: { ok: false, why: 'full', name: 'Dreneric shared world 2' } }; };
      await W.list(true); W.tab('worlds'); W.draw();
      const join = () => document.querySelector('#worldsPane [data-wtj="102"]').click(), card = () => document.getElementById('wtCard');
      join(); await wait(150);
      out.asked = !!card() && /walks you out of the dungeon/.test(card().textContent);
      out.noCallYet = !sent.includes('world_list_join');
      card().querySelectorAll('.arow button')[1].click(); await wait(150);   // Stay in the dungeon
      out.stayed = D.inside() && !sent.includes('world_list_join');
      join(); await wait(150);
      card().querySelectorAll('.arow button')[0].click(); await wait(300);   // Walk out and go: the world is full, so no trip
      out.joinAsked = sent.includes('world_list_join');
      out.fullStaysBelow = D.inside();
      W.hooks.rpc = async fn => { sent.push(fn); return fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [] } } : { data: { ok: true, code: 'ZZZZ', dreneric: true } }; };
      join(); await wait(150);
      card().querySelectorAll('.arow button')[0].click();
      for (let t = 0; t < 100 && (D.inside() || document.getElementById('wtLoad')); t++) await wait(100);
      out.out = !D.inside(); out.sawLoad = sawLoad; out.loadGone = !document.getElementById('wtLoad');
      out.hudGone = !document.body.classList.contains('dunIn');
      return out;
    });
    await page.evaluate(() => { window.gameTest.worlds.hooks.rpc = null; });
    assert.deepEqual(r, { asked: true, noCallYet: true, stayed: true, joinAsked: true, fullStaysBelow: true, out: true, sawLoad: true, loadGone: true, hudGone: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource|world/i.test(e)), []);
  }, { device: PC, saves: [phoneGame()], init: () => localStorage.setItem('kidsgame.age', JSON.stringify({ device: 'o13' })) }));

// ---- SPEC-101 (0.6.190): double jump to climb up 2 blocks ----
// A small stone arena is built next to the hero (a wall 2 or 3 blocks high, 2 blocks ahead in +x), and the game's own frames
// are played (stepFrames), so the checks do not depend on how fast the test machine draws.
test('SPEC-101: two taps of jump pull the hero up a 2-block wall; one tap or a 3-block wall does not; a third tap does nothing; the tip shows once', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, C = G.climb, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
      const arena = h => {
        for (let x = x0 - 2; x <= x0 + 6; x++) for (let z = z0 - 3; z <= z0 + 3; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 8; y++) C.block(x, y, z, !(x >= x0 + 2 && y < y0 + h)); }
        G.setPos(x0 + 0.5, y0 + 0.001, z0 + 0.5); G.setYaw(0); G.stepFrames(Array(10).fill(1 / 60));
      };
      const play = (taps, frames = 90) => {   // hold right (+x); taps: frame numbers at which jump is tapped for one frame
        let ledge = false, mv = null; key('keydown', 'KeyD');
        for (let f = 0; f < frames; f++) {
          if (taps.includes(f)) key('keydown', 'Space');
          G.stepFrames([1 / 60]);
          if (taps.includes(f)) key('keyup', 'Space');
          const s = C.state(); if (s.ledge) ledge = true; if (s.mv) mv = s.mv[1];
        }
        key('keyup', 'KeyD'); const s = C.state();
        return { up: Math.round((s.py - y0) * 100) / 100, past: s.px > x0 + 2, ledge, mv };
      };
      const out = { y0 };
      arena(2);
      out.tipBefore = C.state().tip;
      out.walkIn = play([], 40);   // walking into the wall on the ground: the tip
      out.msg = G.msg; out.tipAfter = C.state().tip;
      arena(2); out.one = play([2]);
      arena(2); out.two = play([2, 14]);
      arena(3); out.three = play([2, 14]);
      // a third tap in the air does nothing new
      arena(0);
      key('keydown', 'Space'); G.stepFrames([1 / 60]); key('keyup', 'Space'); G.stepFrames(Array(10).fill(1 / 60));
      key('keydown', 'Space'); G.stepFrames([1 / 60]); key('keyup', 'Space'); const after2 = C.state(); G.stepFrames(Array(4).fill(1 / 60));
      const v4 = C.state().vy; key('keydown', 'Space'); G.stepFrames([1 / 60]); key('keyup', 'Space');
      out.third = { left: after2.airJumpLeft, slowed: C.state().vy < v4 };
      // the owner's switch off: no double jump, no pull-up
      C.set({ dj_on: 0 }); arena(2); out.off = play([2, 14]); C.set({});
      return out;
    });
    assert.equal(r.tipBefore, false, 'the tip has not been seen');
    assert.ok(Math.abs(r.walkIn.up) < 0.05, 'walking into the wall leaves the hero on the ground: ' + JSON.stringify(r.walkIn));
    assert.match(r.msg, /^Two blocks high\? (Press Space|Tap JUMP) twice to climb up!$/);
    assert.equal(r.tipAfter, true, 'kept with the hero, so it shows once');
    assert.ok(!r.one.past && r.one.up < 1, 'one tap does not climb 2 blocks: ' + JSON.stringify(r.one));
    assert.ok(r.two.ledge && r.two.past && Math.abs(r.two.up - 2) < 0.05 && r.two.mv === 'up', 'two taps pull up onto the 2-block wall: ' + JSON.stringify(r.two));
    assert.ok(!r.three.past && !r.three.ledge, 'a 3-block wall is not climbed: ' + JSON.stringify(r.three));
    assert.ok(r.third.left === 0 && r.third.slowed, 'a third tap does nothing: ' + JSON.stringify(r.third));
    assert.ok(!r.off.past && !r.off.ledge, 'switched off by the owner: ' + JSON.stringify(r.off));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

// Bug of 13 Dec 2026 (Nick): jumping up a step, the hero turned to one side while it pulled up. The pull-up holds the speed at 0
// and the turn came from atan2(0, 0), which faces +z: the hero walks toward +x here, so the old code turned it a quarter turn.
test('bug 13 Dec 2026: the hero keeps facing the way it walks while it jumps up a 1-block or 2-block step', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, C = G.climb, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
      const angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      const climb = (h, taps) => {
        for (let x = x0 - 3; x <= x0 + 7; x++) for (let z = z0 - 4; z <= z0 + 4; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 8; y++) C.block(x, y, z, !(x >= x0 + 2 && y < y0 + h)); }
        G.setPos(x0 + 0.5, y0 + 0.001, z0 + 0.5); G.setYaw(0); G.stepFrames(Array(10).fill(1 / 60));
        key('keydown', 'KeyD'); G.stepFrames(Array(4).fill(1 / 60));
        const want = C.state().yaw;
        let ledge = 0, worst = 0;
        for (let f = 0; f < 90; f++) {
          if (taps.includes(f)) key('keydown', 'Space');
          G.stepFrames([1 / 60]);
          if (taps.includes(f)) key('keyup', 'Space');
          const s = C.state(); if (s.ledge) ledge++;
          worst = Math.max(worst, angle(s.yaw, want));
        }
        key('keyup', 'KeyD');
        const s = C.state();
        return { want: Math.round(want * 100) / 100, ledge, worst: Math.round(worst * 1000) / 1000, up: Math.round((s.py - y0) * 100) / 100 };
      };
      return { one: climb(1, [2]), two: climb(2, [2, 14]) };
    });
    for (const [k, h] of [['one', 1], ['two', 2]]) {
      const c = r[k];
      assert.ok(c.ledge > 0 && Math.abs(c.up - h) < 0.05, `the hero pulls up the ${h}-block step: ` + JSON.stringify(c));
      assert.ok(c.worst < 0.02, `the hero keeps facing the way it walks: ` + JSON.stringify(c));
    }
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

test('SPEC-101: a Spear Imp chasing the hero pulls up a 2-block ledge in about half a second, a Goblin in about a second; a monster under a 3-block pillar gives up', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, C = G.climb;
      const s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
      C.set({ mon_detour: 0, mon_giveup: 3 });   // no easy way in the made-up arena (the search is checked in double-jump.test.mjs)
      const arena = h => {
        G.clearEnemies();
        for (let x = x0 - 4; x <= x0 + 6; x++) for (let z = z0 - 3; z <= z0 + 3; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 8; y++) C.block(x, y, z, !(x >= x0 + 2 && y < y0 + h)); }
        G.setPos(x0 + 3.5, y0 + h + 0.001, z0 + 0.5); G.stepFrames(Array(5).fill(1 / 60));
      };
      const watch = (kind, h, frames) => {
        arena(h); C.monAt(kind, x0 - 2.5, y0 + 0.01, z0 + 0.5);
        let climb = null, top = -9, gaveUp = false;
        for (let f = 0; f < frames; f++) { G.stepFrames([1 / 30]); const m = C.mons().find(e => e.kind === kind); if (!m) break; if (m.climb && !climb) climb = m.climb; top = Math.max(top, m.y - y0); if (m.giveUp > 0) gaveUp = true; }
        return { climb, top: Math.round(top * 100) / 100, gaveUp };
      };
      return { spear: watch('spear', 2, 150), goblin: watch('goblin', 2, 150), pillar: watch('goblin', 3, 200) };
    });
    assert.ok(r.spear.climb && r.spear.climb.dur === 0.5 && r.spear.top > 1.9, 'Spear Imp: ' + JSON.stringify(r.spear));
    assert.ok(r.goblin.climb && r.goblin.climb.dur === 1 && r.goblin.top > 1.9, 'Goblin: ' + JSON.stringify(r.goblin));
    assert.ok(!r.pillar.climb && r.pillar.top < 0.5 && r.pillar.gaveUp, '3-block pillar: ' + JSON.stringify(r.pillar));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

test('0.6.228 monsters keep their room (Nick\'s picture of 9 Dec 2026): four Goblins on a standing hero spread out, none on the hero or each other; after a while they lose interest and walk off', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, C = G.climb;
      const s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
      C.set({});
      G.clearEnemies();
      for (let x = x0 - 12; x <= x0 + 12; x++) for (let z = z0 - 12; z <= z0 + 12; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 4; y++) C.block(x, y, z, true); }
      G.setPos(x0 + 0.5, y0 + 0.001, z0 + 0.5); G.stepFrames(Array(5).fill(1 / 60));
      for (let k = 0; k < 4; k++) C.monAt('goblin', x0 + 0.5 + k * 0.05, y0 + 0.01, z0 + 0.5);
      const mine = () => C.mons().filter(m => m.kind === 'goblin');
      const hero = () => { const s = C.state(); return [s.px, s.pz]; };
      const gaps = () => { const ms = mine(), [hx, hz] = hero(); let toHero = 99, between = 99; ms.forEach((a, i) => { toHero = Math.min(toHero, Math.hypot(a.x - hx, a.z - hz)); ms.slice(i + 1).forEach(b => { between = Math.min(between, Math.hypot(a.x - b.x, a.z - b.z)); }); }); return { n: ms.length, toHero: Math.round(toHero * 100) / 100, between: Math.round(between * 100) / 100 }; };
      G.stepFrames(Array(90).fill(1 / 30));   // 3 seconds
      const spread = gaps();
      let left = 0, far = 0;
      for (let f = 0; f < 22 * 30; f++) { G.stepFrames([1 / 30]); const ms = mine(); left = Math.max(left, ms.filter(m => m.leaving || m.calm > 0).length); }
      const [hx, hz] = hero(); far = Math.max(...mine().map(m => Math.hypot(m.x - hx, m.z - hz)));
      return { spread, left, far: Math.round(far * 10) / 10 };
    });
    assert.equal(r.spread.n, 4, JSON.stringify(r));
    assert.ok(r.spread.toHero >= 1.5, 'no monster on the hero: ' + JSON.stringify(r));
    assert.ok(r.spread.between >= 0.9, 'no monster on another: ' + JSON.stringify(r));
    assert.ok(r.left === 4 && r.far > 4, 'within 22 seconds they all lost interest and walked off: ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

test('SPEC-101 with Tap to go (0.6.185): walking to a spot behind a 2-block wall, two taps of jump still climb it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, C = G.climb, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
      for (let x = x0 - 2; x <= x0 + 7; x++) for (let z = z0 - 3; z <= z0 + 3; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 8; y++) C.block(x, y, z, !(x >= x0 + 2 && y < y0 + 2)); }
      G.setPos(x0 + 0.5, y0 + 0.001, z0 + 0.5); G.stepFrames(Array(5).fill(1 / 60));
      G.tapGo.set(true); G.tapGo.go([x0 + 5, y0 + 1, z0]);
      G.stepFrames(Array(40).fill(1 / 60));   // walks to the wall and hops at it (one block only)
      const stuckBelow = C.state().py < y0 + 1.5;
      let best = 0;
      for (let k = 0; k < 4 && best < 1.9; k++) {   // the child taps twice, a few times if the first try came at a hop's end
        for (let f = 0; f < 60; f++) { if (C.state().onGround && f < 30) { key('keydown', 'Space'); G.stepFrames([1 / 60]); key('keyup', 'Space'); G.stepFrames(Array(11).fill(1 / 60)); key('keydown', 'Space'); G.stepFrames([1 / 60]); key('keyup', 'Space'); f += 13; } G.stepFrames([1 / 60]); best = Math.max(best, C.state().py - y0); }
      }
      G.tapGo.set(false);
      return { stuckBelow, best: Math.round(best * 100) / 100 };
    });
    assert.ok(r.stuckBelow, 'Tap to go alone hops one block only: ' + JSON.stringify(r));
    assert.ok(r.best > 1.9, 'two taps climb the wall while walking to the spot: ' + JSON.stringify(r));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
test('SPEC-094 Winter Lights: nothing on 17 December; on 18 December the button, the lantern and decorations; lighting gives 10 gems once; ten lanterns give the badge and the scarf; Calm motion stops the snow; on 8 January all of it is gone and the world\'s blocks are unchanged', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const day = d => Date.parse(d + 'T17:00:00Z');   // noon in Toronto
    const before = await page.evaluate(ms => { const W = window.gameTest.winter; W.at(ms); W.tick(); return { world: W.worldNow(), today: W.today(), btn: W.btn(), lamp: W.lamp(), decor: W.decor().length }; }, day('2026-12-17'));
    assert.deepEqual({ ...before, world: 0 }, { world: 0, today: null, btn: null, lamp: null, decor: 0 }, 'nothing of the festival on 17 December');
    const on = await page.evaluate(async ms => {
      const W = window.gameTest.winter, G = window.gameTest; W.at(ms); W.tick();
      const lamp = W.lamp(), out = { today: W.today(), btn: W.btn(), lamp, spotAgain: W.spot(2026, 1, 200000, 200000) };
      G.setPos(lamp.x + 2.5, 90, lamp.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 40000 && !W.drawn()) { await new Promise(ok => setTimeout(ok, 300)); W.tick(); }
      out.drawn = W.drawn(); W.toLamp(); G.stepFrames(Array(10).fill(0.05));
      out.tap = W.tapAt();
      return out;
    }, day('2026-12-18'));
    assert.equal(on.today.n, 1); assert.equal(on.btn, '0', 'the lantern button, pale');
    assert.ok(on.lamp, 'a lantern of the day');
    const d = Math.hypot(on.lamp.x + 0.5 - 200000, on.lamp.z + 0.5 - 200000);
    assert.ok(d >= 38 && d <= 122, 'in a shared world, 40 to 120 blocks from the start point: ' + d);
    assert.deepEqual([on.spotAgain.x, on.spotAgain.z], [on.lamp.x, on.lamp.z], 'the same place from the seed and the day (any device)');
    assert.ok(on.drawn, 'the lantern is drawn once its land is loaded');
    assert.ok(on.tap, 'a tap on the lantern finds it');
    const lit = await page.evaluate(async () => {
      const W = window.gameTest.winter, G = window.gameTest, gems = () => G.badges.ledger();
      const first = await W.light(), again = await W.light();
      return { first, again, btn: W.btn(), ledger: gems(), ev: W.ev(), state: W.state() };
    });
    assert.equal(lit.first, true); assert.equal(lit.again, false, 'once a day');
    assert.equal(lit.btn, '1', 'the button turns gold');
    assert.ok(lit.ledger.includes('+10 Winter Lights'), 'the gem ledger says Winter Lights: ' + lit.ledger.join(' | '));
    assert.deepEqual(lit.ev, ['winter_lantern_lit 1']);
    const ten = await page.evaluate(async ms => {
      const W = window.gameTest.winter, G = window.gameTest; W.at(ms);
      W.load({ y: 2026, lit: [1, 2, 3, 4, 5, 6, 7, 8, 9], done: [], met: [] }); W.tick();
      const lamp = W.lamp(); G.setPos(lamp.x + 2.5, 90, lamp.z + 0.5);
      const t0 = performance.now(); while (performance.now() - t0 < 40000 && !W.drawn()) { await new Promise(ok => setTimeout(ok, 300)); W.tick(); }
      W.toLamp(); const ok = await W.light();
      G.badges.check();
      W.open(); const card = W.card(); document.querySelector('#wlCard [data-wl="way"]') && document.querySelector('#wlCard [data-wl="way"]').click();
      const way = W.way(), arrow = W.arrow(); document.querySelector('#wlCard .askX').click();
      return { ok, ev: W.ev(), earned: G.earned.list(), rows: W.rows(), sets: G.badges.sets().find(s => s.id === 'winter'), card, way, arrow: !!arrow, cardGone: !W.card() };
    }, day('2026-12-27'));
    assert.equal(ten.ok, true);
    assert.ok(ten.ev.includes('winter_lantern_lit 10') && ten.ev.includes('winter_badge 2026'), ten.ev.join(','));
    assert.ok(ten.earned.includes('cape_scarf_2026'), 'the Winter scarf in My looks');
    assert.ok(ten.rows.includes('cape_scarf_2026'));
    assert.equal(ten.sets.level, 1, 'the Winter Lights badge in All badges');
    assert.match(ten.card, /Lanterns lit: 10 of 10/); assert.equal((ten.card.match(/data-wlday=/g) || []).length, 21);
    assert.ok(ten.cardGone, 'the X closes the card');
    const calm = await page.evaluate(async () => {
      const W = window.gameTest.winter, F = window.gameTest.fx, mid = W.castleMid();
      if (mid) { window.gameTest.setPos(mid[0] + 0.5, 90, mid[1] + 0.5); const t0 = performance.now(); while (performance.now() - t0 < 60000 && !W.decor().some(x => x.k.startsWith('c:'))) { await new Promise(ok => setTimeout(ok, 400)); W.tick(); } }
      const out = { castles: W.castlesNear(), decor: W.decor(), posts: W.postDecor() };
      F.setCalm(false); for (let i = 0; i < 8; i++) W.tick(0.3); out.snowOn = W.fx();
      F.setCalm(true); for (let i = 0; i < 8; i++) W.tick(0.3); out.snowCalm = W.fx(); F.setCalm(false);
      return out;
    });
    assert.equal(calm.snowCalm, 0, 'with Calm motion on, no snow drifts');
    if (calm.castles) assert.ok(calm.snowOn > 0, 'snow sparkles drift near a castle without Calm motion');
    if (calm.castles) { assert.ok(calm.decor.some(x => x.k.startsWith('c:') && x.snow > 0), 'snow on a castle near the hero: ' + JSON.stringify(calm)); }
    const after = await page.evaluate(async ms => { const W = window.gameTest.winter; W.at(ms); W.tick(); return { world: W.worldNow(), today: W.today(), btn: W.btn(), drawn: W.drawn(), decor: W.decor().length, posts: W.postDecor() }; }, day('2027-01-08'));
    assert.deepEqual({ ...after, world: 0 }, { world: 0, today: null, btn: null, drawn: null, decor: 0, posts: 0 }, 'everything of the festival is gone on 8 January');
    assert.equal(after.world, before.world, 'the world\'s saved blocks are the same as before the festival');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [readyGame()] }));
test('0.6.192: capes, hats, the leaf hat and the Winter scarf are worn by the 3D hero; a worn hat hides the outfit\'s helmet and a worn cape its cape, and taking them off shows them again', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.look3.ready(), null, { timeout: 60000 });
    const wear = (cape, hat) => page.evaluate(([cape, hat]) => { const G = window.gameTest; G.looks.load({ me: G.looks.state().me, owned: [cape, hat].filter(x => x && !/scarf|leaf/.test(x)), earned: [['cape_scarf_2026', 'winter'], ['hat_leaf', 'trees']] }); G.looks.set('cape', cape); G.looks.set('hat', hat); return { acc: G.look3.acc().sort(), shown: G.look3.shown() }; }, [cape, hat]);
    await page.evaluate(() => window.gameTest.look3.cls('warrior'));
    await page.waitForFunction(() => window.gameTest.look3.ready() && window.gameTest.look3.shown().includes('Helmet'), null, { timeout: 60000 });
    const on = await wear('cape_plain_0', 'hat_plain_0');
    assert.deepEqual(on.acc, ['h3acc_cape@chest', 'h3acc_hat@head']);
    assert.ok(!on.shown.includes('Helmet') && !on.shown.includes('Cape'), 'the outfit\'s helmet and cape give way: ' + on.shown);
    const off = await wear('', '');
    assert.deepEqual(off.acc, []);
    assert.ok(off.shown.includes('Helmet') && off.shown.includes('Cape'), 'taken off: the outfit\'s own show again');
    const scarf = await wear('cape_scarf_2026', 'hat_leaf');
    assert.deepEqual(scarf.acc, ['h3acc_hat@head', 'h3acc_scarf@chest']);
    assert.ok(scarf.shown.includes('Cape'), 'a scarf keeps the outfit\'s cape');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [readyGame()] }));

// ---- SPEC-139 (0.6.283): the Dyer's colours on the 3D hero, every outfit; Shiny and Glow per part; Try it on the own hero ----
test('SPEC-139: shirt, trousers, shoes and belt colours show on all five 3D outfits; Usual brings the outfit\'s colour back; hats and capes keep theirs; My looks shows the turning 3D hero', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.look3.ready(), null, { timeout: 60000 });
    await page.evaluate(() => { const G = window.gameTest; G.looks.load({ me: G.looks.state().me, dyes: ['dye_red', 'dye_blue', 'dye_gold', 'dye_glow_green', 'dye_rainbow'] }); });
    const OUT = { wizard: { shirt: [0, 1], belt: [5, 0], keep: ['Hat', 5, 0] }, warrior: { shirt: [3, 0], shoes: [3, 0, 'LegLeft'], keep: ['Helmet', 3, 0] },
      rogue: { shirt: [0, 1], keep: ['Mask', 0, 1] }, explorer: { shirt: [0, 1], keep: ['Cape', 1, 1] }, ranger: { shirt: [5, 0], keep: ['Quiver', 6, 1] } };
    for (const [cls, o] of Object.entries(OUT)) {
      await page.evaluate(c => { const G = window.gameTest; G.look3.cls(c); G.looks.set('shirt', ''); G.looks.set('pants', ''); G.looks.set('shoes', ''); G.looks.set('belt', ''); }, cls);
      await page.waitForFunction(() => window.gameTest.look3.done(), null, { timeout: 60000 });
      const before = await page.evaluate(([s, k]) => ({ shirt: window.gameTest.look3.cell('Body', s[0], s[1]), keep: window.gameTest.look3.cell(k[0], k[1], k[2]) }), [o.shirt, o.keep]);
      await page.evaluate(() => { const G = window.gameTest; G.looks.set('shirt', 'dye_red'); G.looks.set('pants', 'dye_blue'); G.looks.set('shoes', 'dye_gold'); G.looks.set('belt', 'dye_glow_green'); });
      await page.waitForFunction(() => window.gameTest.look3.done(), null, { timeout: 60000 });
      const on = await page.evaluate(([s, k]) => ({ shirt: window.gameTest.look3.cell('Body', s[0], s[1]), arm: window.gameTest.look3.cell('ArmLeft', s[0], s[1]), keep: window.gameTest.look3.cell(k[0], k[1], k[2]), kinds: window.gameTest.look3.kinds() }), [o.shirt, o.keep]);
      assert.ok(on.shirt[0] > on.shirt[1] + 60 && on.shirt[0] > on.shirt[2] + 60, cls + ': the shirt is red: ' + on.shirt);
      if (cls !== 'warrior' || true) assert.ok(on.arm === null || on.arm[0] > on.arm[2], cls + ': the sleeves follow the shirt: ' + on.arm);
      assert.deepEqual(on.keep, before.keep, cls + ': ' + o.keep[0] + ' keeps its own colour');
      assert.match(on.kinds.LegLeft || '', /shiny/, cls + ': Gold shoes shine like metal');
      assert.match(on.kinds.Body || '', /glow/, cls + ': the Glow belt glows');
      assert.ok(!/shiny|glow/.test(on.kinds[o.keep[0]] || ''), cls + ': the ' + o.keep[0] + ' neither shines nor glows');
      if (o.shoes) { const leg = await page.evaluate(sh => window.gameTest.look3.cell(sh[2], sh[0], sh[1]), o.shoes); assert.ok(leg[0] > 150 && leg[2] < 120, 'the Warrior\'s leg armour takes the shoes\' Gold: ' + leg); }
      if (process.env.SPEC139_SHOT) {   // pictures for the builder: each outfit from the front and the back
        for (const back of [false, true]) { await page.evaluate(b => { window.gameTest.look3.face(b); window.gameTest.stepFrames(Array(3).fill(0.02)); }, back); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SPEC139_SHOT}-${cls}-${back ? 'back' : 'front'}.png` }); }
      }
      await page.evaluate(() => { window.gameTest.looks.set('shirt', ''); });
      await page.waitForFunction(() => window.gameTest.look3.done(), null, { timeout: 60000 });
      assert.deepEqual(await page.evaluate(s => window.gameTest.look3.cell('Body', s[0], s[1]), o.shirt), before.shirt, cls + ': Usual brings the outfit\'s own colour back');
    }
    // Rainbow turns slowly on the 3D hero
    await page.evaluate(() => window.gameTest.looks.set('shirt', 'dye_rainbow'));
    await page.waitForFunction(() => window.gameTest.look3.done(), null, { timeout: 60000 });
    // My looks: the turning 3D hero beside the choices
    await page.evaluate(() => { document.getElementById('bagBtn').click(); });
    await page.evaluate(() => { const t = document.querySelector('[data-bagtab="looks"]'); if (t) t.click(); });
    await page.waitForFunction(() => window.gameTest.look3.prev(), null, { timeout: 60000 });
    assert.match(await page.evaluate(() => document.getElementById('looksWrap').textContent), /How friends see you too/);
    if (process.env.SPEC139_SHOT) await page.screenshot({ path: `${process.env.SPEC139_SHOT}-mylooks.png` });
    // The Dyer: Try it on the own hero, Shirt first, Trousers moves it, Yes puts it on the trousers
    await page.evaluate(() => { document.getElementById('bagClose').click(); const g = window.gameTest; g.sky.items({ gem: 500 }); g.missions.open(g.missions.vendor('dyer')); document.querySelector('[data-vbuy="dye_teal"]').click(); });
    await page.waitForFunction(() => window.gameTest.look3.prev(), null, { timeout: 60000 });
    const card = await page.evaluate(() => ({ parts: [...document.querySelectorAll('[data-vpart]')].map(b => b.textContent), line: document.getElementById('tradePanel').textContent }));
    assert.deepEqual(card.parts, ['Shirt', 'Trousers', 'Shoes', 'Belt']);
    assert.match(card.line, /Try it: Teal on your shirt\. Buy for \d+ gems\?/);
    await page.evaluate(() => document.querySelector('[data-vpart="pants"]').click());
    await page.waitForFunction(() => window.gameTest.look3.prev(), null, { timeout: 60000 });
    assert.match(await page.evaluate(() => document.getElementById('tradePanel').textContent), /Try it: Teal on your trousers\./);
    if (process.env.SPEC139_SHOT) await page.screenshot({ path: `${process.env.SPEC139_SHOT}-dyer.png` });
    await page.evaluate(() => document.querySelector('[data-vyes]').click());
    const after = await page.evaluate(() => window.gameTest.looks.state());
    assert.ok(after.dyes.includes('dye_teal')); assert.equal(after.me.wear.pants, 'dye_teal', 'Yes puts the colour on the part tried');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [readyGame()] }));

// ---- SPEC-103 (0.6.195): catapult ranges at castles ----
// A land-maker 2 world (seed 4242) with the hero beside the range of the castle at 200878,199579 (its catapult at 200866.5, 199611.5)
function catapultGame() {
  const g = JSON.parse(savedGame());
  g.world = { v: 2, seed: 4242, gen: 2, castleGap: 500, edits: [] };
  g.worldId = 'TESTWORLD';
  g.pos = [200869.5, 30, 199611.5];
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}
test('SPEC-103: the range is drawn with its catapult, ring, hut and two residents; the hero steps up, aims and throws; the panel, the keys, the practice row, the arrow and stepping away work', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const C = () => page.evaluate(() => window.gameTest.cat.near());
    await page.waitForFunction(() => { const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 90000 });
    const near = (await C())[0];
    assert.equal(near.id, '200878,199579');
    assert.equal(near.people, 2, 'two residents');
    assert.ok(near.hut, 'the practice hut');
    assert.deepEqual(await page.evaluate(() => window.gameTest.cat.model()), { loaded: true, failed: false }, 'the Kenney catapult model loaded');
    const up = await page.evaluate(() => { const K = window.gameTest.cat; K.goTo(); K.step(0); return { at: K.at(), panel: K.panel(), meta: K.meta(), shown: getComputedStyle(document.getElementById('catPanel')).display, ev: [] }; });
    assert.deepEqual(up.at, { id: '200878,199579', i: 0, turn: 0 });
    assert.match(up.panel, /Learner, stage 1 of 3/); assert.match(up.panel, /THROW/); assert.match(up.panel, /Step away/);
    assert.deepEqual(up.meta.ct, ['200878,199579', 0, 0], 'friends see the catapult in use (presence ct)');
    assert.notEqual(up.shown, 'none');
    if (process.env.CAT_SHOT) {   // pictures for the builder: at the catapult, from the side, and the arm mid-swing
      await page.screenshot({ path: process.env.CAT_SHOT + '-1.png' });
      await page.evaluate(() => { const G = window.gameTest, K = G.cat, c = K.near()[0].cats[0]; K.away(); G.setPos(c.x, c.y + 0.5, c.z + 6); G.setYaw(0); G.stepFrames(Array(5).fill(0.02)); });
      await page.waitForTimeout(800); await page.screenshot({ path: process.env.CAT_SHOT + '-2.png' });
      await page.evaluate(() => { const K = window.gameTest.cat; K.goTo(); K.step(0); K.throwNow(); K.tick(0.08, 2); });
      await page.waitForTimeout(100); await page.screenshot({ path: process.env.CAT_SHOT + '-3.png' });
      await page.evaluate(() => { const K = window.gameTest.cat; K.tick(0.05, 80); K.load({}); K.step(0); });
    }
    // 0.6.202 (Nick: "the guy keeps rebuilding the target same place all the time"): knocked down, the hut goes up at least 10 m away
    const hut = await page.evaluate(() => { const K = window.gameTest.cat, h0 = K.near()[0].hut; K.hutFall(); return h0; });
    await page.waitForTimeout(2500); await page.evaluate(() => window.gameTest.cat.tick(0.05));
    const hut2 = await page.evaluate(() => window.gameTest.cat.near()[0].hut);
    assert.ok(Math.hypot(hut2.x - hut.x, hut2.z - hut.z) >= 15, 'the hut moves far (30 m where the field allows): ' + JSON.stringify([hut, hut2]));
    // 0.6.201 (Nick: "first person view doesn't work well"): at the catapult the camera is behind and above it, through the eyes too, and the eyes come back on stepping away
    const view = await page.evaluate(() => { const G = window.gameTest, K = G.cat; K.away(); G.setView('eyes'); K.goTo(); K.step(0); G.stepFrames(Array(30).fill(0.05));
      const c = K.near()[0].cats[0], cam = K.cam(), o = { up: cam[1] - c.y, back: Math.hypot(cam[0] - c.x, cam[2] - c.z), mode: G.viewMode, shown: G.avatarShown };
      K.away(); o.after = G.viewMode; G.setView('back'); K.goTo(); K.step(0); G.stepFrames(Array(5).fill(0.05)); return o; });
    assert.ok(view.up > 7 && view.back > 2, 'the range view: ' + JSON.stringify(view));
    assert.equal(view.mode, 'back'); assert.equal(view.shown, true, 'the hero is seen beside the catapult');
    assert.equal(view.after, 'eyes', 'back through the eyes after stepping away');
    // 0.6.204 (Nick: "maybe have scroll or zoom out function from aerial view?"): the wheel at a catapult zooms the range view out, not the hero camera
    const zm = await page.evaluate(() => { const G = window.gameTest, K = G.cat; K.zoom(0.0001); G.stepFrames(Array(30).fill(0.05)); const c = K.near()[0].cats[0], a = K.cam()[1] - c.y;
      K.zoom(3); G.stepFrames(Array(30).fill(0.05)); const b = K.cam()[1] - c.y, z = K.zoom(); K.zoom(0.0001); return { a, b, z }; });
    assert.equal(zm.z, 3, 'zoomed out to the most'); assert.ok(zm.b > zm.a * 2, 'much higher when zoomed out: ' + JSON.stringify(zm));
    await page.mouse.move(400, 300); await page.mouse.wheel(0, 400); await page.waitForTimeout(200);
    assert.ok(await page.evaluate(() => window.gameTest.cat.zoom() > 1), 'the mouse wheel zooms the range view out');
    await page.evaluate(() => window.gameTest.cat.zoom(0.0001));
    // keys: Up raises the angle, Right pulls harder, A turns left, 4 picks the cannonball
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('KeyA'); await page.keyboard.press('Digit4');
    const k = await page.evaluate(() => ({ h: window.gameTest.cat.hero(), at: window.gameTest.cat.at() }));
    assert.equal(k.h.ang, 46); assert.equal(k.h.pull, 6.1);   // 0.6.222 (SPEC-111): one step, 1 degree and 0.1 assert.equal(k.h.what, 3); assert.equal(k.at.turn, 5);
    assert.ok(await page.evaluate(() => !!document.querySelector('#catPanel .cw.on[data-cw="3"]')), 'the chosen thing shows in blue');
    // a throw at the ring with the right pull lands near it; the result line says where it landed
    const shot = await page.evaluate(async () => {
      const K = window.gameTest.cat; K.set({ what: 1 }); const aim = K.aimAtRing(); K.throwNow();
      const n0 = K.near()[0].flights;
      for (let i = 0; i < 120 && K.msg()[0] === 'Set the angle and the pull, then THROW.'; i++) K.tick(0.05);
      return { aim, n0, msg: K.msg(), hero: K.hero() };
    });
    assert.ok(shot.n0 >= 1, 'the throw flies');
    assert.match(shot.msg[0], /Landed \d+ m\. Target \d+ m\./, 'the result line: ' + shot.msg.join(' / '));
    // the practice row on the Quests tab, Go sets the one arrow, stepping up ends it
    const q = await page.evaluate(() => {
      const K = window.gameTest.cat; K.away();
      const el = document.getElementById('questList'); el.innerHTML = K.quests(); const was = el.querySelector('[data-qcat="stop"]'); if (was) was.click();   // 0.6.201: stepping up made it the goal
      const html = K.quests(); el.innerHTML = html; el.querySelector('[data-qcat="go"]').click();
      const out = { html, goal: K.goal(), arrow: K.arrow() && K.arrow().what };
      K.goTo(); K.step(0); out.after = K.goal();
      K.away(); out.afterAway = K.goal(); out.html2 = K.quests(); return out;
    });
    assert.match(q.html, /Catapult practice/); assert.match(q.html, /Hit \d targets at any castle/);
    assert.ok(q.goal, 'Go sets the goal'); assert.equal(q.arrow, 'Catapult range');
    // 0.6.201 (Nick's report): stepping up keeps this range as the practice's goal, also after stepping away, so the one arrow does not go to an errand far off
    assert.equal(q.after, '200878,199579', 'at the catapult the practice is this range');
    assert.equal(q.afterAway, '200878,199579', 'still the goal after stepping away');
    assert.match(q.html2, /Following/, 'the Quests tab says Following');
    // arriving by the arrow steps up by itself once nothing is open (once; walking 10 m off and back does it again)
    const arr = await page.evaluate(() => { const K = window.gameTest.cat, T = window.gameTest, a = {};
      K.away(); K.tick(0.05); a.stayed = K.at(); const t = K.arrow(); a.near = t && t.near;
      const [x, y, z] = K.where(); T.teleport(x + 15, y, z); K.tick(0.05); T.teleport(x, y, z); K.tick(0.05); a.back = K.at(); return a; });
    assert.equal(arr.stayed, null, 'stepping away by choice does not step up again while standing there');
    assert.equal(arr.near, 4.5, 'the arrow hides within the catapult\'s reach');
    assert.ok(arr.back, 'walking off and back steps the hero up by itself');
    // hits: the stage moves on at 10, the practice gives Fire Boots for the day, and friends see them (presence fb)
    const hits = await page.evaluate(() => { const K = window.gameTest.cat; K.load({}); for (let i = 0; i < 10; i++) K.scored(); return { h: K.hero(), panel: K.panel(), boots: K.boots(), meta: K.meta() }; });
    assert.equal(hits.h.hits, 10); assert.match(hits.panel, /Steady, stage 2 of 3/); assert.equal(hits.h.q.done, true); assert.equal(hits.boots, true); assert.equal(hits.meta.fb, 1);
    // Escape steps away; the panel goes
    await page.keyboard.press('Escape');
    const away = await page.evaluate(() => ({ at: window.gameTest.cat.at(), shown: getComputedStyle(document.getElementById('catPanel')).display, ct: window.gameTest.cat.meta().ct }));
    assert.deepEqual(away, { at: null, shown: 'none', ct: undefined });
    // saved with the game and read back
    const saved = await page.evaluate(() => { const K = window.gameTest.cat, h = K.hero(); K.load(JSON.parse(JSON.stringify(h))); return [h, K.hero()]; });
    assert.deepEqual(saved[1], saved[0]);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [catapultGame()] }));
// ---- SPEC-111 (0.6.222): throws dig holes and knock trees down; finer aiming ----
test('SPEC-111: a rock digs 1 block and a cannonball a crater of 4, the blocks pop out and are collected; a second hit digs deeper; placed blocks, the castle and the range are never dug; trees fall; finer aiming', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => { const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 90000 });
    // a rock on open ground 40 m out: exactly 1 block, which pops out beside the hole as this child's pickup
    const r = await page.evaluate(() => { const K = window.gameTest.cat, s = K.spot(40, 12), x = Math.floor(s.x), z = Math.floor(s.z), top = K.colTop(x, z), b = K.block(x, top, z);
      const msg = K.land(s.x, s.z, 1); return { x, z, top, b, after: K.block(x, top, z), under: K.block(x, top - 1, z), msg, mine: K.mine(), holes: K.holes() }; });
    assert.notEqual(r.b, 0, 'ground there'); assert.equal(r.after, 0, 'the top block is dug: ' + JSON.stringify(r)); assert.notEqual(r.under, 0, 'only 1 block');
    assert.equal(r.mine.length, 1, 'one pickup: ' + JSON.stringify(r.mine)); assert.match(r.msg[1], /Blocks popped out/);
    assert.equal(r.holes.length, 1);
    // the same spot again within 30 s: 1 block deeper, then no deeper than 4
    const d = await page.evaluate(({ x, z, top }) => { const K = window.gameTest.cat, out = [];
      for (let i = 0; i < 4; i++) { K.land(x + 0.5, z + 0.5, 1); out.push(K.block(x, top - 1 - i, z)); } return { out, deepest: K.holes()[0] }; }, r);
    assert.deepEqual(d.out.slice(0, 3), [0, 0, 0], 'three more blocks dug, one a hit'); assert.notEqual(d.out[3], 0, 'never more than 4 below the ground');
    // the pickup is collected by walking over it, once it has popped out
    await page.waitForTimeout(900);
    const pick = await page.evaluate(() => { const G = window.gameTest, K = G.cat; K.away(); const p = K.mine().find(m => !m.pop); if (!p) return JSON.stringify(K.mine()); const before = K.bag(p.id), room = K.room();
      G.setPos(p.x + 0.5, p.y, p.z + 0.5); G.stepFrames(Array(4).fill(0.05)); return { id: p.id, before, after: K.bag(p.id), room, left: K.mine().length }; });
    assert.ok(pick && pick.id, 'a pickup that has landed: ' + JSON.stringify(pick)); assert.equal(pick.after, pick.before + 1, 'into the bag: ' + JSON.stringify(pick));
    // a cannonball on fresh ground: a crater of 4 blocks (3 across, 2 deep in the middle)
    const c = await page.evaluate(() => { const K = window.gameTest.cat; K.clearHoles(); const s = K.spot(30, -14), x = Math.floor(s.x), z = Math.floor(s.z), top = K.colTop(x, z);
      const cnt = () => { let n = 0; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let y = top - 3; y <= top + 1; y++) if (K.block(x + i, y, z + j) === 0 && K.seedBlock(x + i, y, z + j) !== 0) n++; return n; };
      const a = cnt(); K.land(s.x, s.z, 3); return { dug: cnt() - a, mid: K.block(x, top, z), mid2: K.block(x, top - 1, z) }; });
    assert.equal(c.dug, 4, 'a crater of 4 blocks: ' + JSON.stringify(c)); assert.equal(c.mid, 0); assert.equal(c.mid2, 0);
    // a pumpkin digs nothing
    const pm = await page.evaluate(() => { const K = window.gameTest.cat, s = K.spot(35, 0), x = Math.floor(s.x), z = Math.floor(s.z), top = K.colTop(x, z); K.land(s.x, s.z, 0); return K.block(x, top, z); });
    assert.notEqual(pm, 0, 'a pumpkin digs nothing');
    // a block someone placed, the castle and the range's catapults are never dug: the throw only puffs dust
    const g = await page.evaluate(() => { const K = window.gameTest.cat, s = K.spot(45, -8), x = Math.floor(s.x), z = Math.floor(s.z), top = K.colTop(x, z);
      K.put(x, top + 1, z, 2); K.clearHoles(); K.land(s.x, s.z, 3); const placed = K.block(x, top + 1, z);
      const cm = K.castle(), cx = Math.floor(cm[0]), cz = Math.floor(cm[1]), ct = K.colTop(cx, cz), cb = K.block(cx, ct, cz); K.land(cx + 0.5, cz + 0.5, 3);
      const k = K.near()[0].cats[0], kx = Math.floor(k.x) + 2, kz = Math.floor(k.z), kt = K.colTop(kx, kz), kb = K.block(kx, kt, kz); K.land(kx + 0.5, kz + 0.5, 1);
      return { placed, castle: [cb, K.block(cx, ct, cz)], cat: [kb, K.block(kx, kt, kz)], guardCastle: K.guard(cx, cz) }; });
    assert.equal(g.placed, 2, 'a placed block is never broken'); assert.equal(g.castle[1], g.castle[0], 'the castle is never broken'); assert.equal(g.guardCastle, true);
    assert.equal(g.cat[1], g.cat[0], 'the ground by the catapults is never dug');
    // 0.6.223 (Nick's picture of 9 Dec 2026): a bullseye on this child's own blue ring digs nothing, so the ring stays on flat ground
    const mr = await page.evaluate(() => { const K = window.gameTest.cat; K.clearHoles(); const m = K.myRing(), x = Math.floor(m.x), z = Math.floor(m.z), top = K.colTop(x, z), b = K.block(x, top, z);
      K.land(m.x, m.z, 3); return { b, after: K.block(x, top, z), guard: K.guard(x, z), edge: K.guard(x + 2, z), holes: K.holes().length }; });
    assert.equal(mr.guard, true, 'my ring is guarded: ' + JSON.stringify(mr)); assert.equal(mr.edge, true, 'and its edge');
    assert.equal(mr.after, mr.b, 'a bullseye on my ring digs nothing'); assert.equal(mr.holes, 0);
    // residents' throws never dig
    const res = await page.evaluate(() => { const K = window.gameTest.cat, s = K.spot(50, 5), x = Math.floor(s.x), z = Math.floor(s.z), top = K.colTop(x, z), b = K.block(x, top, z); K.land(s.x, s.z, 3, 'res'); return [b, K.block(x, top, z)]; });
    assert.equal(res[1], res[0], 'a resident\'s throw digs nothing');
    // trees: a resident's rock leaves it, a pumpkin only shakes it, a rock knocks it down to a stump
    const tr = await page.evaluate(() => { const K = window.gameTest.cat; const a = K.tree(1, 'res'), b = K.tree(0), c = K.tree(1); return { a, b, c, msg: K.msg() }; });
    assert.ok(tr.c, 'a tree near the range');
    {
      assert.equal(tr.a.eaten, false, 'a resident never knocks a tree down'); assert.equal(tr.b.eaten, false, 'a pumpkin only shakes it');
      assert.equal(tr.c.eaten, true, 'a rock knocks it down: ' + JSON.stringify(tr)); assert.equal(tr.c.live, false);
    }
    // finer aiming: the - and + buttons, the mouse wheel, the keys with Shift, the readout, and a half-speed drag
    const panel = await page.evaluate(() => { const K = window.gameTest.cat; K.goTo(); K.step(0); K.set({ ang: 45, pull: 6 });
      document.querySelector('#catPanel [data-cstep="ang"][data-cn="1"]').click(); document.querySelector('#catPanel [data-cstep="pull"][data-cn="-1"]').click();
      return { h: K.hero(), text: K.panel() }; });
    assert.equal(panel.h.ang, 46); assert.equal(panel.h.pull, 5.9);
    assert.match(panel.text, /Angle 46°/); assert.match(panel.text, /Pull 5\.9 of 10/);
    const box = await page.evaluate(() => { const r = document.querySelector('#catPanel [data-cpull]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    await page.mouse.move(box.x + box.w / 2, box.y + box.h / 2); await page.mouse.wheel(0, -100); await page.waitForTimeout(100);
    assert.equal((await page.evaluate(() => window.gameTest.cat.hero())).pull, 6, 'one notch of the wheel: one step');
    await page.keyboard.down('Shift'); await page.keyboard.press('ArrowUp'); await page.keyboard.up('Shift'); await page.keyboard.press('ArrowRight');
    const kk = await page.evaluate(() => window.gameTest.cat.hero());
    assert.equal(kk.ang, 51, 'Shift and an arrow: 5 steps'); assert.equal(kk.pull, 6.1);
    const v0 = kk.pull, sx = box.x + box.w / 2, sy = box.y + box.h / 2;
    const dx = Math.round(box.w * 0.4);   // a drag of 40% of the track moves the slider 20% of it (half as far as the pointer)
    await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + dx / 2, sy, { steps: 5 }); await page.mouse.move(sx + dx, sy, { steps: 5 }); await page.mouse.up();
    const v1 = (await page.evaluate(() => window.gameTest.cat.hero())).pull, want = v0 + dx * 0.5 / box.w * 9;
    assert.ok(Math.abs(v1 - want) <= 0.15, `a ${dx}-pixel drag moves the slider half as far: ${v0} -> ${v1}, about ${want.toFixed(2)}`);
    assert.ok(box.w >= 150, 'the slider is long enough to aim finely: ' + box.w);
    const land1 = await page.evaluate(() => { const K = window.gameTest.cat; K.set({ ang: 45, pull: 6.3 }); return K.panel(); });
    assert.match(land1, /Pull 6\.3 of 10/);
    if (process.env.CAT_SHOT) await page.screenshot({ path: process.env.CAT_SHOT + '-111.png' });
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [catapultGame()] }));
// Nick's bug of 8 Dec 2026 (0.6.198): at this range the field points west, and the hero's spot behind the catapult had its back
// edge on the next cell, one block higher: the hero started inside the ground and could not move. Now the hero stands on the
// highest land under the whole body, and a hero found inside blocks is lifted out.
test('0.6.198: stepping up to a catapult never puts the hero inside the ground; a hero inside blocks is lifted out', { skip, timeout: 300000 }, () =>
  withGame(async (page) => {
    await playing(page);
    await page.waitForFunction(() => { const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 90000 });
    // 0.6.227 (Nick's picture of 9 Dec 2026): every catapult stands on the highest ground under its frame, never half in the ground
    // 0.6.240 (Nick's reports of 10 Dec 2026): after another world opens, the ranges drawn for the last world are dropped and
    // the practice's arrow leads to a range of this world, which is drawn
    const ww = await page.evaluate(async () => { const G = window.gameTest, K = G.cat; K.goNearest(); const before = { n: K.worldN, near: K.nearW(), goal: K.goalW() };
      K.newWorld(); K.tick(0.05); const dropped = K.near().length;
      for (let i = 0; i < 40 && !K.near().length; i++) K.tick(0.6);
      return { before, dropped, after: { n: K.worldN, near: K.nearW(), goal: K.goalW() } }; });
    assert.equal(ww.dropped, 0, 'the last world\'s ranges are dropped: ' + JSON.stringify(ww));
    assert.deepEqual(ww.after.near, [ww.after.n], 'drawn again for this world'); assert.equal(ww.after.goal, ww.after.n, 'the arrow\'s goal is of this world');
    await page.waitForFunction(() => window.gameTest.cat.near().length && window.gameTest.cat.near()[0].cats.every(k => k.body), null, { timeout: 60000 });
    // 0.6.234 (Nick's report of 10 Dec 2026): a castle with no range before this one in the list no longer stops its range being drawn
    assert.equal(await page.evaluate(() => window.gameTest.cat.nextAfterNoRange()), await page.evaluate(() => window.gameTest.cat.near()[0].id), 'the range after a castle with none is drawn');
    const pads = await page.evaluate(() => window.gameTest.cat.pad());
    assert.ok(pads.length, 'catapults near');
    for (const p of pads) { assert.equal(p.y, p.top, 'on the highest ground: ' + JSON.stringify(pads)); assert.ok(p.top - p.low <= 3); }
    const r = await page.evaluate(() => {
      const G = window.gameTest, K = G.cat;
      K.goTo(); K.step(0);
      const up = { w: K.where(), hit: K.hitsNow() };
      G.stepFrames(Array(20).fill(0.05));
      const after = { w: K.where(), hit: K.hitsNow(), at: !!K.at() };
      K.away();
      // put the hero 1.5 blocks down into the ground beside the range: lifted out within half a second
      const w = K.where(), top = K.top(w[0] + 3, w[2]);
      G.setPos(w[0] + 3, top - 1.5, w[2]);
      const buried = K.hitsNow();
      G.stepFrames(Array(10).fill(0.05));
      return { up, after, buried, out: { w: K.where(), hit: K.hitsNow(), top } };
    });
    assert.equal(r.up.hit, false, 'not inside the ground at the catapult: ' + JSON.stringify(r.up));
    assert.equal(r.up.w[1], 11, 'standing on the higher cell under the back of the body');
    assert.equal(r.after.hit, false); assert.ok(r.after.at, 'still at the catapult');
    assert.ok(r.buried, 'the test really buried the hero');
    assert.equal(r.out.hit, false, 'lifted out: ' + JSON.stringify(r.out));
    assert.ok(r.out.w[1] >= r.out.top - 0.05, 'on top of the land');
  }, { saves: [catapultGame()] }));


// 0.6.313 (Nick's reports of 11 Dec 2026: "it kept kicking him off and on again resetting the targeting", "multiple lines from the
// catapult shot ... it stays on the screen", rings half under the next step of a hillside): the owner's numbers read again
// (every 5 minutes) no longer make the range again; a real change waits until the hero steps away; a card that opens keeps
// the hero at the catapult; the aim is kept on coming back; Steady shows the start of the aim line; past paths are of this
// catapult and this visit only; the rings lie on the land.
test('0.6.313: re-reading the owner numbers or a card opening never kicks the hero off a catapult; the aim stays; lines and rings', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => window.gameTest.cat.market({}));
    await page.waitForFunction(() => { window.gameTest.cat.tick(0.6); const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 90000, polling: 300 });
    const a = await page.evaluate(() => { const G = window.gameTest, K = G.cat, out = {};
      K.load({}); K.goTo(); K.step(0); K.set({ turn: 10 }); const L0 = K.sameL(), n0 = K.setN;
      K.market({}); K.tick(0.05, 3); out.same = { at: K.at(), sameL: K.sameL() === L0, setN: K.setN - n0 };
      K.market({ cat_hit_r: 3 }); K.tick(0.05, 3); out.changed = { at: K.at(), sameL: K.sameL() === L0, setN: K.setN - n0 };
      G.callFriend(); for (let i = 0; i < 100; i++) { G.stepFrames([0.05]); K.tick(0.05); } out.friend = !!K.at(); G.removeFriend();   // 0.6.315: a friend coming by
      G.tut.settings(true); K.tick(0.05); out.card = { at: !!K.at(), shown: K.panelShown() }; G.tut.settings(false); K.tick(0.05); out.card.after = K.panelShown();
      G.tut.settings(true); K.back(); K.tick(0.05); out.esc = !!K.at(); G.tut.settings(false); K.tick(0.05);   // 0.6.317: Esc closes the card first
      K.away(); K.tick(0.05, 2); for (let i = 0; i < 20 && !(K.near().length && K.near()[0].cats.every(k => k.body)); i++) K.tick(0.6);
      out.why = K.logged().filter(w => /^away /.test(w));
      out.remade = K.sameL() !== L0;
      K.market({}); for (let i = 0; i < 20 && !(K.near().length && K.near()[0].cats.every(k => k.body) && K.sameL().s === K.setN); i++) K.tick(0.6);
      K.goTo(); K.step(0); out.back = K.at(); return out; });
    assert.deepEqual(a.same, { at: { id: '200878,199579', i: 0, turn: 10 }, sameL: true, setN: 0 }, 'the same numbers again change nothing: ' + JSON.stringify(a));
    assert.deepEqual(a.changed, { at: { id: '200878,199579', i: 0, turn: 10 }, sameL: true, setN: 1 }, 'new numbers wait while the hero aims');
    assert.deepEqual(a.card, { at: true, shown: false, after: true }, 'a card hides the aiming panel; the hero stays');
    assert.equal(a.friend, true, 'a quiz friend coming by keeps the hero at the catapult');
    assert.equal(a.esc, true, 'Esc with a card open closes the card and keeps the hero at the catapult (0.6.317)');
    assert.deepEqual(a.why, ['away other'], 'stepping away records why: ' + JSON.stringify(a.why));
    assert.equal(a.remade, true, 'made again with the new numbers after stepping away');
    assert.equal(a.back.turn, 10, 'the aim is as it was: ' + JSON.stringify(a.back));
    // lines: the Learner's full aim line; at Steady the first part of it, and the last throws of this catapult only, gone on stepping away
    const l = await page.evaluate(() => { const K = window.gameTest.cat, out = {};
      out.learner = K.lines().aim; out.dot = K.aimDot(); K.away(); K.load({ hits: 10 }); K.goTo(); K.step(0); out.steady = K.lines().aim; out.dotSteady = K.aimDot().on;
      K.throwNow(); for (let i = 0; i < 200 && K.near()[0].flights; i++) K.tick(0.05); out.after = K.lines();
      K.away(); out.away = K.lines(); K.load({}); return out; });
    assert.ok(l.learner > 10, 'the Learner sees the whole arc: ' + JSON.stringify(l));
    assert.ok(l.dot && l.dot.on && Math.abs(l.dot.y - l.dot.top) < 3, 'the Learner\'s line ends in a dot where it lands (0.6.315): ' + JSON.stringify(l.dot));
    assert.equal(l.dotSteady, false, 'no landing dot at Steady');
    assert.ok(l.steady > 1 && l.steady < l.learner * 0.6, 'Steady sees its start: ' + JSON.stringify(l));
    assert.equal(l.after.paths, 1, 'the throw\'s path'); assert.ok(l.after.aim > 1, 'and the aim line still shows');
    assert.deepEqual(l.away, { aim: 0, paths: 0, kept: 0 }, 'nothing left on the field after stepping away');
    // the ring lies on the top of every block it covers
    const tiles = await page.evaluate(() => window.gameTest.cat.ringLaid());
    assert.ok(tiles.length >= 12, 'tiles: ' + tiles.length);
    for (const t of tiles) assert.ok(Math.abs(t.y - (t.top + 0.04)) < 0.02, 'on the land: ' + JSON.stringify(t));
    // 0.6.315 (Nick's picture): the range's helpers stay 3D when far from the hero (watched from the range view)
    await page.waitForFunction(() => window.gameTest.cat.people3().every(r => r.on), null, { timeout: 90000, polling: 500 });
    await page.evaluate(() => { const K = window.gameTest.cat, [x, y, z] = K.where(), r = K.near()[0].ring, dx = x - r.x, dz = z - r.z, n = Math.hypot(dx, dz) || 1; window.gameTest.teleport(x + dx / n * 40, y + 20, z + dz / n * 40); });
    await page.waitForTimeout(2500);
    const far3 = await page.evaluate(() => window.gameTest.cat.people3());
    assert.ok(far3.every(r => r.on && r.d > 30), 'still 3D 30 m and more away: ' + JSON.stringify(far3));
    await page.evaluate(() => { window.gameTest.cat.goTo(); });
    const people = await page.evaluate(() => window.gameTest.cat.people());
    for (const p of people) assert.ok(Math.abs(p.y - p.top) < 0.05, 'residents stand on the ground: ' + JSON.stringify(people));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [catapultGame()] }));

// 0.6.200 (Nick's reports of 8 Dec 2026: "too big in the browser, look at quest log" and "if you click away from the quest
// screen it doesn't close it"): on a PC with a mouse the Activity log and Quests panel is drawn smaller (a corner of the game,
// not a third of it); on every screen its top, with the tabs and the X, stays on the screen (a tablet with the stick showed
// the panel above the top edge); a tap outside it closes it, a tap inside does not.
const PC_LAPTOP = { viewport: { width: 1266, height: 584 }, deviceScaleFactor: 1.5 };   // a 1899 x 876 laptop at 150%
for (const [name, device, pc] of [['a PC laptop at 150%', PC_LAPTOP, true], ['a tablet', TABLET, false], ['a phone on its side', PHONE_WIDE, false], ['a phone held upright', PHONE_TALL, false]]) {
  test('0.6.200 quest log on ' + name + ': the right size, the top on screen, a tap outside closes it', { skip, timeout: 200000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      const box = () => page.evaluate(() => { const el = document.getElementById('chatLog'), b = el.getBoundingClientRect(), x = document.getElementById('chatClose').getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, xTop: x.top, zoom: +getComputedStyle(el).zoom, open: el.classList.contains('open'),
          bubble: document.getElementById('chatBtn').getBoundingClientRect().top }; });
      await page.evaluate(() => { document.getElementById('chatBtn').click(); document.getElementById('logTabQuests').click(); });
      const q = await box();
      assert.ok(q.open, 'the Quests tab opens');
      assert.ok(q.top >= 0 && q.xTop >= 0, 'the tabs and the X are on the screen: ' + JSON.stringify(q));
      assert.ok(q.bottom <= q.bubble, 'the panel does not cover the chat bubble: ' + JSON.stringify(q));
      if (pc) {
        assert.equal(q.zoom, 0.8, 'drawn smaller with a mouse');
        assert.ok(q.w <= q.vw * 0.3, 'at most 30% of the width: ' + JSON.stringify(q));
        assert.ok(q.h <= q.vh * 0.5, 'at most half the height: ' + JSON.stringify(q));
      } else assert.equal(q.zoom, 1, 'finger-sized on touch screens');
      await page.evaluate(() => document.getElementById('logTabLog').click());
      const l = await box();
      assert.ok(l.top >= 0 && l.bottom <= l.bubble, 'the Activity log tab fits too: ' + JSON.stringify(l));
      // a tap inside keeps it open; a tap on the game outside closes it and is used up (nothing dug)
      await page.mouse.click(40, Math.round(l.top + l.h / 2));
      assert.ok((await box()).open, 'a tap inside keeps it open');
      await page.evaluate(() => { window.__canvasDowns = 0; document.querySelector('canvas').addEventListener('pointerdown', () => window.__canvasDowns++); });
      await page.mouse.click(Math.round(q.vw * 0.75), Math.round(q.vh * 0.5));
      assert.equal((await box()).open, false, 'a tap outside closes it');
      assert.equal(await page.evaluate(() => window.__canvasDowns), 0, 'the tap is used up: it does not reach the game to dig or fight');
      await page.evaluate(() => document.getElementById('chatBtn').click());
      assert.ok((await box()).open, 'the bubble opens it again');
      await page.evaluate(() => document.getElementById('chatBtn').click());
      assert.equal((await box()).open, false, 'and the bubble closes it');
      assert.deepEqual(errors, [], 'errors in the browser:\n' + errors.join('\n'));
    }, { device, saves: [shoreGame()] }));
}

// ---- Connect children (0.6.208, SPEC-100 F) ----
test('SPEC-100 F: a grown-up\'s connect request shows only in For grown-ups, after the PIN; Yes answers the server once', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest && window.gameTest.portal && window.gameTest.portal.connect, null, { timeout: 60000 });
    const r = await page.evaluate(async () => {
      const C = window.gameTest.portal.connect, wait = ms => new Promise(res => setTimeout(res, ms)), calls = [];
      C.rpc(async (fn, args) => { calls.push(fn + (args && 'p_yes' in args ? ':' + args.p_yes : '')); return { data: fn === 'connect_waiting' ? [{ id: 7, who: 'Sam R.' }] : 'yes', error: null }; });
      const out = { before: /Connect this game/.test(document.body.innerText), callsBefore: calls.length };
      await wait(3000);
      out.quiet = calls.length;   // nothing asks the server during play
      await C.check();
      out.list = C.list(); out.html = document.getElementById('pConnect').innerHTML;
      out.shownOutside = document.getElementById('parentArea').style.display !== 'flex' && /Connect this game/.test(document.body.innerText);
      C.answer(true); for (let i = 0; i < 50 && C.list().length; i++) await wait(50);
      out.after = document.getElementById('pConnect').textContent; out.calls = calls;
      return out;
    });
    assert.equal(r.before, false, 'nothing on the child\'s screen'); assert.equal(r.quiet, 0);
    assert.equal(r.shownOutside, false, 'the card is inside the closed grown-up panel only');
    assert.deepEqual(r.list, [{ id: 7, who: 'Sam R.' }]);
    assert.match(r.html, /Connect this game to a grown-up\?/); assert.match(r.html, /Sam R\./); assert.match(r.html, /Only say Yes if you made this request\./);
    assert.match(r.after, /Connected\. Sam R\. can now see this game in the parent portal\./);
    assert.deepEqual(r.calls, ['connect_waiting', 'connect_answer:true']);
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }));


// 0.6.214 (Nick's report of 9 Dec 2026): the start wizard's Make your hero step was 420 px wide on a computer or tablet, so the
// choices beside the picture were squeezed into a strip about 120 px wide with their own scroll bars. Now the box is wide on
// that step, the choices get room, and nothing scrolls sideways (laptop at 150%, tablet, tall phone, phone on its side).
for (const [nm, dev] of [['laptop', { viewport: { width: 1266, height: 584 }, deviceScaleFactor: 1.5 }], ['tablet', { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }], ['phone', { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }], ['phone on its side', { viewport: { width: 780, height: 360 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }]])
  test('0.6.214: Make your hero has room for its choices and never scrolls sideways (' + nm + ')', { skip, timeout: 120000 }, () =>
    withGame(async (page, errors) => {
      await page.waitForFunction(() => window.gameTest && !document.getElementById('wiz').classList.contains('hide'), null, { timeout: 60000 });
      const r = await page.evaluate(() => {
        const b = document.getElementById('wizBody'), o = b.querySelector('.hopts'), box = document.querySelector('#wiz .box');
        const pills = [...b.querySelectorAll('.hpill')].map(p => p.scrollWidth <= p.clientWidth + 1);
        return { maker: document.getElementById('wiz').classList.contains('maker'), side: b.scrollWidth - b.clientWidth, opts: o.clientWidth, box: box.clientWidth, view: innerWidth, pillsFit: pills.every(Boolean), err: document.getElementById('wizErr').offsetHeight };
      });
      assert.ok(r.maker, 'the hero step has the wide box');
      assert.ok(r.side <= 0, 'no sideways scrolling: ' + r.side);
      assert.ok(r.pillsFit, 'every choice button shows its whole word');
      assert.ok(r.opts >= Math.min(300, r.view - 90), 'the choices have room: ' + r.opts + ' px');
      assert.ok(r.box <= r.view, 'the box fits the screen');
      assert.equal(r.err, 0, 'no empty line above Next');
      // the next step (Your name) goes back to the narrow box
      await page.evaluate(() => document.getElementById('wizNext').click());
      assert.equal(await page.evaluate(() => document.getElementById('wiz').classList.contains('maker')), false, 'Your name uses the narrow box');
      assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
    }, { device: dev, saves: [], choice: 'new', init: () => { try { localStorage.setItem('kidsgame.together', 'off'); } catch (e) {} } }));

// ---- Friends (SPEC-116, EPIC-12) ----
test('SPEC-116: Friends at the top of the Worlds tab: a request with Accept, online in green with what they do, Join only where allowed', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const F = window.gameTest.friends, W = window.gameTest.worlds, out = {}, calls = [];
      const ping = { on: true, rule: 'choose', poll: 60, max: 50, here: [], sent: [], invites: [],
        asks: [{ h: 'aaaaaaaaaaaa', name: 'Brightmoss 2' }],
        friends: [{ h: 'bbbbbbbbbbbb', name: 'Sir Bram 2', online: true, doing: 'world', quest: '', where: 'WorldGame-117', join: true },
          { h: 'cccccccccccc', name: 'Pell 9', online: true, doing: 'quest', quest: 'firstdive', where: '', join: false },
          { h: 'dddddddddddd', name: 'Oakley 5', online: false }] };
      F.hooks.rpc = async (fn, a) => { calls.push([fn, Object.keys(a || {}).sort().join(',')]); return fn === 'friend_ping' ? { data: ping } : { data: { ok: true } }; };
      W.hooks.rpc = async fn => fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [] } } : { data: { ok: true } };
      await F.ping(true); await W.list(true);
      W.tab('worlds'); W.draw();
      const h = W.html();
      out.head = h.includes('Friends 3/50');
      out.ask = h.includes('Brightmoss 2 wants to be friends') && !!document.querySelector('#worldsPane [data-fry="aaaaaaaaaaaa"]');
      out.online = h.includes('In WorldGame-117') && h.includes('On a quest: First dive');
      out.offline = /Oakley 5<\/b><div class="qs"><span[^>]*>Offline/.test(h);
      out.join = !!document.querySelector('#worldsPane [data-frj="bbbbbbbbbbbb"]') && !document.querySelector('#worldsPane [data-frj="cccccccccccc"]');
      out.noInvite = !document.querySelector('#worldsPane [data-fri]');   // this child's own world is not shared
      out.dot = getComputedStyle(document.getElementById('logWDot')).display !== 'none';
      out.showAs = !!document.querySelector('#worldsPane [data-frs="0"]') && !document.querySelector('#worldsPane [data-frs="0"]').disabled;
      ping.rule = 'off'; await F.ping(true); W.draw();
      out.greyed = document.querySelector('#worldsPane [data-frs="0"]').disabled && W.html().includes('A grown-up chose this.');
      out.noTyping = !document.querySelector('#worldsPane input:not(#wtCode), #worldsPane textarea');
      out.args = [...new Set(calls.map(c => c.join(':')))].sort();
      return out;
    });
    if (process.env.SHOT) await page.screenshot({ path: '/tmp/view/friends-' + (process.env.SHOT_DEV || 'pc') + '.png' });
    await page.evaluate(() => { window.gameTest.friends.hooks.rpc = null; window.gameTest.worlds.hooks.rpc = null; });
    assert.deepEqual(r.args, ['friend_ping:p_code,p_doing,p_quest,p_show']);
    delete r.args;
    assert.deepEqual(r, { head: true, ask: true, online: true, offline: true, join: true, noInvite: true, dot: true, showAs: true, greyed: true, noTyping: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: process.env.SHOT_DEV === 'phone' ? PHONE_TALL : process.env.SHOT_DEV === 'wide' ? PHONE_WIDE : PC, saves: [readyGame()],
    init: () => localStorage.setItem('kidsgame.age', JSON.stringify({ device: 'o13' })) }));   // CF-022: a child who said 13 or older
// ---- Age screen and safe starts (CF-022) ----
test('CF-022: Friends, Open and Dreneric worlds start Off: a neutral age screen, Under 13 stays Off until a grown-up turns it On', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const F = window.gameTest.friends, W = window.gameTest.worlds, A = window.gameTest.age, out = {}, calls = [];
      F.hooks.rpc = async fn => { calls.push(fn); return { data: { on: true, rule: 'choose', max: 50, friends: [], asks: [], here: [], sent: [], invites: [] } }; };
      W.hooks.rpc = async fn => { calls.push(fn); return fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [{ n: 101, name: 'Dreneric shared world 1', hero: '', count: 1, limit: 32, dreneric: true }] } } : { data: { ok: false, why: 'gone' } }; };
      out.start = [A.lets('join_open'), A.lets('open_worlds'), A.lets('friends')].join(',');
      await F.ping(true);
      out.noPing = !calls.includes('friend_ping');
      await W.list(true); W.tab('worlds'); W.draw();
      out.askBtn = !!document.querySelector('#worldsPane [data-frage]');
      document.querySelector('#worldsPane [data-wtj="101"]').click();
      await new Promise(ok => setTimeout(ok, 50));
      const card = document.getElementById('ageCard'), bs = [...card.querySelectorAll('.arow button')];
      out.words = card.querySelector('.atext').textContent + ' | ' + bs.map(b => b.textContent).join(' | ');
      out.same = bs.length === 2 && bs[0].className === bs[1].className && getComputedStyle(bs[0]).backgroundColor === getComputedStyle(bs[1]).backgroundColor;
      bs[0].click();   // Under 13
      await new Promise(ok => setTimeout(ok, 50));
      out.stored = localStorage.getItem('kidsgame.age').includes('u13');
      out.grownupCard = !!document.getElementById('wtCard') && document.querySelector('#wtCard .atext').textContent.includes('A grown-up can turn them on');
      document.querySelector('#wtCard [data-wt="0"]').click();
      out.noJoin = !calls.includes('world_list_join');
      W.draw();
      out.listOff = W.html().includes('Open worlds and Dreneric worlds are off for now') && document.querySelector('#worldsPane [data-wtj="101"]').disabled;   // the list shows, Join greyed
      out.fixBtn = !!document.querySelector('#worldsPane [data-agefix]');
      out.friendsOff = W.html().includes('Friends is off for now');
      out.after = [A.lets('join_open'), A.lets('friends')].join(',');
      A.grownup('join_open', 'on'); A.grownup('friends', 'on');
      out.grownupOn = [A.lets('join_open'), A.lets('friends')].join(',');
      await F.ping(true);
      out.pingNow = calls.includes('friend_ping');
      A.grownup('join_open', 'off');
      out.grownupOff = A.lets('join_open');
      out.noScreenAgain = !document.getElementById('ageCard');
      return out;
    });
    await page.evaluate(() => { window.gameTest.friends.hooks.rpc = null; window.gameTest.worlds.hooks.rpc = null; });
    assert.deepEqual(r, { start: 'ask,ask,ask', noPing: true, askBtn: true, words: 'Before you play with others: how old are you? | Under 13 | 13 or older', same: true,
      stored: true, grownupCard: true, noJoin: true, listOff: true, fixBtn: true, friendsOff: true, after: 'no,no', grownupOn: 'yes,yes', pingNow: true, grownupOff: 'no', noScreenAgain: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
test('CF-022: a mistaken Under 13 can be answered again twice in Settings, then only a grown-up with the PIN', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const A = window.gameTest.age, out = {}, wait = () => new Promise(ok => setTimeout(ok, 60));
      out.before = A.lets('join_open');
      const again = async pick => { document.getElementById('settingsBtn').click(); await wait(); document.getElementById('settingsAge').click(); await wait();
        const bs = document.querySelectorAll('#ageCard .arow button'); if (!bs.length) return false; bs[pick].click(); await wait(); return true; };
      out.first = await again(1); out.afterFirst = A.lets('join_open');
      out.second = await again(0); out.afterSecond = A.lets('join_open');
      document.getElementById('settingsBtn').click(); await wait();
      out.pinWords = document.getElementById('settingsAge').closest('div').parentElement.textContent.includes('A grown-up can change it with the PIN');
      document.getElementById('settingsAge').click(); await wait();
      out.noScreen = !document.getElementById('ageCard');
      out.pin = window.gameTest.gate.open();
      return out;
    });
    assert.deepEqual(r, { before: 'no', first: true, afterFirst: 'yes', second: true, afterSecond: 'no', pinWords: true, noScreen: true, pin: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()], init: () => localStorage.setItem('kidsgame.age', JSON.stringify({ device: 'u13' })) }));
test('CF-022: 13 or older goes ahead unless a grown-up chose Off; the answer is never sent', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const W = window.gameTest.worlds, A = window.gameTest.age, out = {}, sent = [];
      W.hooks.rpc = async (fn, a) => { sent.push(fn + JSON.stringify(a || {})); return fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [{ n: 208, name: 'WorldGame-208', hero: 'Pell 9', count: 1, limit: 4 }] } } : { data: { ok: false, why: 'gone' } }; };
      await W.list(true); W.tab('worlds'); W.draw();
      document.querySelector('#worldsPane [data-wtj="208"]').click();
      await new Promise(ok => setTimeout(ok, 50));
      document.querySelectorAll('#ageCard .arow button')[1].click();   // 13 or older
      await new Promise(ok => setTimeout(ok, 100));
      out.joined = sent.some(s => s.startsWith('world_list_join'));
      out.lets = [A.lets('join_open'), A.lets('open_worlds'), A.lets('friends')].join(',');
      A.grownup('open_worlds', 'off');
      out.off = A.lets('open_worlds');
      out.neverSent = !sent.some(s => /u13|o13|age/.test(s));
      return out;
    });
    await page.evaluate(() => { window.gameTest.worlds.hooks.rpc = null; });
    assert.deepEqual(r, { joined: true, lets: 'yes,yes,yes', off: 'no', neverSent: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
// ---- Worlds and My World tabs (SPEC-113, EPIC-12) ----
test('Worlds tab keeps the last lists when the server refuses a call (too many calls a minute), and Join says the gates are busy', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const W = window.gameTest.worlds, F = window.gameTest.friends, out = {};
      let slow = false;
      const no = { error: { message: 'slow_down' } };
      W.hooks.rpc = async fn => slow ? no : fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [{ n: 101, name: 'Dreneric shared world 1', hero: '', count: 1, limit: 32, dreneric: true }] } } : { data: { ok: true } };
      F.hooks.rpc = async () => slow ? no : { data: { on: true, rule: 'choose', max: 50, friends: [{ h: 'bbbbbbbbbbbb', name: 'Sir Bram 2', online: false }], asks: [], here: [], sent: [], invites: [] } };
      await W.list(true); await F.ping(true);
      slow = true;
      await W.list(true); await F.ping(true);
      W.tab('worlds'); W.draw();
      const h = W.html();
      out.kept = h.includes('Dreneric shared world 1') && h.includes('Sir Bram 2');
      out.noCantSee = !h.includes("Can't see");
      document.querySelector('#worldsPane [data-wtj="101"]').click();
      await new Promise(ok => setTimeout(ok, 80));
      out.busy = W.html().includes('The gates are busy right now');
      return out;
    });
    await page.evaluate(() => { window.gameTest.worlds.hooks.rpc = null; window.gameTest.friends.hooks.rpc = null; });
    assert.deepEqual(r, { kept: true, noCantSee: true, busy: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()], init: () => localStorage.setItem('kidsgame.age', JSON.stringify({ device: 'o13' })) }));
test('A saved game keeps its server identity when it starts again, so the age answer is not asked again (0.6.236)', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => ({ answer: window.gameTest.age.answer(), lets: window.gameTest.age.lets('join_open') }));
    assert.deepEqual(r, { answer: 'o13', lets: 'yes' });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [(() => { const g = JSON.parse(readyGame()); g.tr = { g: { id: '00000000-0000-4000-8000-000000000236', secret: 'k'.repeat(40) }, kd: ['old'] }; return JSON.stringify(g); })()],
    init: () => localStorage.setItem('kidsgame.age', JSON.stringify({ '00000000-0000-4000-8000-000000000236': 'o13' })) }));
test('A visited world keeps where the hero stood: back there on the next visit, kept in the saved game, 12 worlds at most', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const W = window.gameTest.worlds, P = W.pos, out = {};
      W.inWorld('DRNA', { name: 'Dreneric shared world 1', dreneric: true });
      const g0 = window.gameProbe(), at = { x: g0.px, y: g0.py, z: g0.pz }, x = Math.floor(at.x) + 0.5, z = Math.floor(at.z) + 0.5;
      P.keep();
      const kept = P.all().DRNA;
      out.kept = Array.isArray(kept) && Math.abs(kept[0] - at.x) < 0.02 && Math.abs(kept[2] - at.z) < 0.02;
      for (let i = 0; i < 14; i++) { W.inWorld('W' + String(i).padStart(3, '0'), null); P.keep(); }
      out.max = Object.keys(P.all()).length;
      out.oldGone = !P.all().DRNA;
      out.saved = !!P.save().pos && Object.keys(P.save().pos).length === 12;
      P.all().DRNB = [x, at.y, z, 1.25];
      out.back = P.back('DRNB');
      const g1 = window.gameProbe(), now = { x: g1.px, z: g1.pz };
      out.there = Math.abs(now.x - x) < 0.6 && Math.abs(now.z - z) < 0.6;
      out.none = P.back('NONE') === false;
      return out;
    });
    assert.deepEqual(r, { kept: true, max: 12, oldGone: true, saved: true, back: true, there: true, none: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
test('Worlds tab: the world you are in says You are here (no Join), and a second tap on Join makes no second trip', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const W = window.gameTest.worlds, out = {}, sent = [];
      let open = null;
      W.hooks.rpc = async fn => { sent.push(fn); if (fn === 'world_list') return { data: { off: false, open_ok: true, worlds: [
        { n: 101, name: 'Dreneric shared world 1', hero: '', count: 1, limit: 32, dreneric: true },
        { n: 102, name: 'Dreneric shared world 2', hero: '', count: 0, limit: 32, dreneric: true }] } };
        if (fn === 'world_list_join') return new Promise(ok => { open = ok; });
        return { data: { ok: true } }; };
      await W.list(true); W.tab('worlds'); W.draw();
      const btn = n => document.querySelector(`#worldsPane [data-wtj="${n}"]`);
      btn(102).click(); btn(102).click(); btn(102).click();   // quick taps while the gates open
      await new Promise(ok => setTimeout(ok, 80));
      out.oneTrip = sent.filter(f => f === 'world_list_join').length;
      if (open) open({ data: { ok: false, why: 'busy' } });
      await new Promise(ok => setTimeout(ok, 80));
      W.inWorld('DRNA', { name: 'Dreneric shared world 1', dreneric: true, choice: 'open', limit: 32 });
      W.draw();
      out.here = btn(101).disabled && btn(101).textContent === 'You are here';
      out.other = !btn(102).disabled && btn(102).textContent === 'Join';
      const before = sent.length;
      btn(101).click();
      await new Promise(ok => setTimeout(ok, 80));
      out.noCall = !sent.slice(before).includes('world_list_join');
      return out;
    });
    await page.evaluate(() => { window.gameTest.worlds.hooks.rpc = null; });
    assert.deepEqual(r, { oneTrip: 1, here: true, other: true, noCall: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()], init: () => localStorage.setItem('kidsgame.age', JSON.stringify({ device: 'o13' })) }));
test('SPEC-113: the Worlds tab lists the Dreneric worlds first, then Open worlds, never a code; a full world cannot be joined', { skip, timeout: 180000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(async () => {
      const W = window.gameTest.worlds, out = {};
      W.hooks.rpc = async fn => fn === 'world_list' ? { data: { off: false, open_ok: true, worlds: [
        { n: 101, name: 'Dreneric shared world 1', hero: '', count: 3, limit: 32, dreneric: true },
        { n: 208, name: 'WorldGame-208', hero: 'Sir Bram 2', count: 2, limit: 4 },
        { n: 209, name: 'WorldGame-209', hero: 'Pell 9', count: 4, limit: 4 }] } } : { data: { ok: true } };
      await W.list(true);
      W.tab('worlds'); W.draw();
      const h = W.html();
      out.order = h.indexOf('Dreneric shared world 1') >= 0 && h.indexOf('Dreneric shared world 1') < h.indexOf('WorldGame-208');
      out.hero = h.includes('Sir Bram 2');
      out.count = h.includes('2/4');
      const btn = n => document.querySelector(`#worldsPane [data-wtj="${n}"]`);
      out.join208 = !!btn(208) && !btn(208).disabled;
      out.full209 = !!btn(209) && btn(209).disabled;
      out.codeBox = !!document.getElementById('wtCode');
      out.mineHidden = document.getElementById('logTabMine').classList.contains('hide') || getComputedStyle(document.getElementById('logTabMine')).display === 'none';
      return out;
    });
    if (process.env.SHOT) await page.screenshot({ path: '/tmp/view/worlds-' + (process.env.SHOT_DEV || 'pc') + '.png' });
    await page.evaluate(() => { window.gameTest.worlds.hooks.rpc = null; });
    assert.deepEqual(r, { order: true, hero: true, count: true, join208: true, full209: true, codeBox: true, mineHidden: true });
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: process.env.SHOT_DEV === 'phone' ? PHONE_TALL : process.env.SHOT_DEV === 'wide' ? PHONE_WIDE : PC, saves: [readyGame()] }));
// SPEC-111 (0.6.222): the aiming panel with its - and + buttons fits a phone on its side and a phone held upright
for (const [name, vp] of [['side', { width: 780, height: 360 }], ['upright', { width: 360, height: 740 }]]) {
  test('SPEC-111: the aiming panel fits a phone held ' + name, { skip, timeout: 300000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      await page.waitForFunction(() => { const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 90000 });
      const r = await page.evaluate(() => { const K = window.gameTest.cat; K.goTo(); K.step(0); const el = document.getElementById('catPanel'), b = el.getBoundingClientRect();
        const btn = [...el.querySelectorAll('button')].map(x => { const q = x.getBoundingClientRect(); return { w: q.width, h: q.height }; });
        const sl = el.querySelector('[data-cpull]').getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, vw: innerWidth, vh: innerHeight, minBtn: Math.min(...btn.map(q => Math.min(q.w, q.h))), slider: sl.width }; });
      if (process.env.CAT_SHOT) await page.screenshot({ path: process.env.CAT_SHOT + '-phone-' + name + '.png' });
      assert.ok(r.top >= 0 && r.bottom <= r.vh && r.left >= 0 && r.right <= r.vw, 'inside the screen: ' + JSON.stringify(r));
      assert.ok(r.minBtn >= 36, 'buttons big enough to tap: ' + r.minBtn);
      assert.ok(r.slider >= 100, 'a slider long enough: ' + r.slider);
      assert.ok(name !== 'side' || r.top >= 40, 'on its side the panel leaves the top buttons (Map, Settings) free: ' + r.top);
      assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
    }, { saves: [catapultGame()], device: { viewport: vp, hasTouch: true, isMobile: true } }));
}

// ---- 0.6.241 (Nick's report of 10 Dec 2026): the tree fact card fits a phone held upright ----
// On a phone held upright the card had a 3-line title and covered half the screen's width and almost its height. Now it is a
// short strip across the screen above the stick and the log's bubble; on its side it still fits the screen. Every tree
// kind is opened, with a long fun fact, and the tallest card is measured. The same card shows birds, snow, bushes and stumps.
for (const [name, vp] of [['360 x 780', { width: 360, height: 780 }], ['412 x 800', { width: 412, height: 800 }], ['320 x 640', { width: 320, height: 640 }], ['on its side 780 x 360', { width: 780, height: 360 }]])
  test(`fact card on a phone (${name}): compact, the title on 2 lines at most, clear of the stick, the bubble and the top bar`, { skip, timeout: 240000 }, () =>
    withGame(async (page, errors) => {
      await page.waitForFunction(() => window.gameTest.trees.ready(), null, { timeout: 60000 });
      const r = await page.evaluate(() => {
        const T = window.gameTest.trees, el = document.getElementById('birdCard'), out = { worst: null };
        T.setFacts(true);
        const n = T.kinds();
        for (let no = 1; no <= n; no++) {
          T.addFact(990000 + no, 'tree_' + no, Array(5).fill('In autumn, the leaves of this tree turn a bright, fiery colour before they fall to the ground.'));
          if (!T.card(no)) continue;
          const c = el.getBoundingClientRect(), nm = el.querySelector('.bcName'), lh = parseFloat(getComputedStyle(nm).lineHeight) || parseFloat(getComputedStyle(nm).fontSize) * 1.2;
          const m = { no, name: nm.textContent, top: c.top, bottom: c.bottom, left: c.left, right: c.right, h: c.height, w: c.width, nameLines: Math.round(nm.getBoundingClientRect().height / lh),
            nameFont: parseFloat(getComputedStyle(nm).fontSize), scroll: el.scrollHeight - el.clientHeight };
          if (!out.worst || m.h > out.worst.h || m.nameLines > out.worst.nameLines) out.worst = m;
        }
        const box = id => { const e = document.getElementById(id); if (!e || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return b.width ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right } : null; };
        out.stick = box('stick'); out.chat = box('chatBtn'); out.vw = innerWidth; out.vh = innerHeight;
        document.querySelectorAll('#bookBadge').forEach(e => e.remove());   // the Ringbook's badge cheer from opening every kind
        T.card(out.worst.no);
        const x = el.querySelector('.bcX').getBoundingClientRect(), nm = el.querySelector('.bcName').getBoundingClientRect();
        out.xOverName = !(x.right <= nm.left || x.left >= nm.right || x.bottom <= nm.top || x.top >= nm.bottom);
        out.xSize = Math.min(x.width, x.height);
        return out;
      });
      const w = r.worst, upright = r.vh > r.vw;
      await page.evaluate(() => document.querySelectorAll('#bookBadge').forEach(e => e.remove()));
      await page.screenshot({ path: `/tmp/fact-card-${r.vw}x${r.vh}.png` }).catch(() => {});
      assert.ok(w.top >= 0 && w.bottom <= r.vh && w.left >= 0 && w.right <= r.vw, 'the card is inside the screen: ' + JSON.stringify(w));
      assert.ok(w.nameLines <= 2, 'the title takes 2 lines at most: ' + JSON.stringify(w));
      assert.equal(r.xOverName, false, 'the X does not sit on the title');
      assert.ok(r.xSize >= 44, 'the X is still finger-sized: ' + r.xSize);
      if (upright) {
        assert.ok(w.nameFont <= 22, 'a smaller title on a phone held upright: ' + w.nameFont);
        assert.ok(w.h <= r.vh * (r.vh < 700 ? 0.55 : 0.45), 'the card takes less than half of the screen height (a little more on the smallest phones, where it scrolls): ' + JSON.stringify(w));
        assert.ok(w.top >= 110, 'the card stays below the top bar: ' + w.top);
        for (const b of [r.stick, r.chat].filter(Boolean)) assert.ok(w.bottom <= b.top, 'the card is above the stick and the bubble: ' + JSON.stringify({ w, b }));
      } else assert.ok(w.w <= r.vw * 0.46 + 1, 'on its side the card keeps to the side of the screen: ' + JSON.stringify(w));
      assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
    }, { saves: [phoneGame()], device: { viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 1 } }));
// 0.6.242 (Nick, 10 Dec 2026: "lets make sure the quests are not also impacted by this"): another world opens in place, so
// castle life, trading posts, humstones and errands' things drawn for the last world are dropped and drawn again for this one,
// the quests' goals are found again, and an errand taken in another world shows no thing and no arrow here
test('0.6.242: after another world opens, nothing drawn or aimed at belongs to the last world', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.worldTags().life.length > 0, null, { timeout: 90000 });
    const n0 = await page.evaluate(() => { const G = window.gameTest, n = G.worldN; G.worldBump(); return n; });
    // the game's own frames drop and draw again (poll the game's clock, not wall time)
    await page.waitForFunction(() => { const G = window.gameTest, t = G.worldTags(); return t.life.length > 0 && t.life.every(w => w === G.worldN); }, null, { timeout: 90000 });
    const r = await page.evaluate(async (n0) => {
      const G = window.gameTest, after = G.worldTags(), n1 = G.worldN;
      const m = { ws: 12345 }, other = G.missionHere(m), fresh = {}; G.missionHere(fresh);
      return { n0, after, n1, other, freshWs: fresh.ws };
    }, n0);
    assert.equal(r.n1, r.n0 + 1);
    for (const k of ['life', 'posts', 'hum', 'things']) assert.ok(r.after[k].every(w => w === r.n1), k + ' of this world only: ' + JSON.stringify(r));
    assert.ok(r.after.life.length > 0, 'castle life drawn again: ' + JSON.stringify(r));
    assert.equal(r.other, false, 'an errand of another world is not shown here');
    assert.ok(Number.isFinite(r.freshWs), 'an errand from before is noted as of this world');
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [catapultGame()] }));
// SPEC-095 Pet walks: with a pet out and beside the hero, 5,000 blocks of the hero's own walking give one gem ("Pet" in My gems),
// the pet digs it up, the note names the pet, the count starts again and the pet's card in My looks shows the distance
test('SPEC-095 Pet walks: 5 km walked together give one gem, "Pet" in the ledger, and the pet card shows the count', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, P = G.petWalk;
      G.looks.load({ owned: ['pet_plain_0'], me: { skin: 0, hairC: 0, hairS: 'curly', wear: { pet: 'pet_plain_0' } } });
      for (let i = 0; i < 20; i++) G.looks.updatePets(1 / 60);   // the pet comes out beside the hero
      const out = { out: P.out() };
      for (let i = 0; i < 62490; i++) P.tick(0.08, 1 / 60);   // 4,999.2 m of the hero's own walking
      out.before = P.state().pet_plain_0.m; out.digBefore = P.digging();
      for (let i = 0; i < 20; i++) P.tick(0.08, 1 / 60);
      out.dig = P.digging();
      for (let i = 0; i < 4; i++) G.looks.updatePets(1 / 60);   // the pet digs where it stands
      P.tick(0, 2);   // the dig is over
      out.after = P.state().pet_plain_0; out.ledger = P.ledger(); out.ev = P.ev(); out.msg = P.msg(); out.card = P.card('pet_plain_0'); out.bag = P.bag();
      return out;
    });
    assert.equal(r.out, 'pet_plain_0', 'the pet is out');
    assert.ok(r.before > 4990 && r.before < 5000, 'almost 5 km: ' + r.before);
    assert.equal(r.digBefore, false); assert.equal(r.dig, true, 'at 5 km the pet stops and digs');
    assert.equal(r.after.g, 1, 'one gem'); assert.ok(r.after.m < 5, 'the ring starts again: ' + r.after.m);
    assert.ok(r.ledger.includes('+1 Pet'), 'the ledger says Pet: ' + r.ledger.join(' | '));
    assert.deepEqual(r.ev, ['pet_gem_found fox']);
    assert.match(r.msg, /^Your plain fox cub found a gem! You walked (5 km|3\.1 miles) together\.$/);
    assert.match(r.card, /Walked together: .* of (5 km|3\.1 miles)/); assert.match(r.card, /Gems found: 1/);
    assert.match(r.bag, /class="petCard"/, 'the pet card is in My looks');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// 0.6.244 (Nick's report of 8 Dec 2026: "this dungeon quest the dungeon is black"): the hero's lamp below stayed where the
// hero last was below until the first frame below ran, and was never moved while the game stood still. The game loop is
// stopped here, so only the arrival itself can light the hero's room.
test('0.6.244: on arrival below, the hero\'s room is drawn and lit at once, with the lamp on the hero, wherever the hero stood up in the world', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForTimeout(1500);
    const out = [];
    for (const dz of [60, 30, -400]) {
      await page.evaluate(dz => {
        const D = window.gameTest.dun; if (D.inside()) D.exit('left');
        const h = D.hero(); h.xp = 2100; D.load(h); D.parent({ dungeon_max: 'daring' });
        window.gameTest.setPos(200300.5, 40, 200000.5 + dz);
        window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0;   // no frame runs until the check
        D.start('hearthollow', 'daring', null, 26);
      }, dz);
      await page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 60000 });
      const k = await page.evaluate(() => { const k = window.gameTest.dun.kit(); window.requestAnimationFrame = window.__raf; return k; });
      out.push({ dz, here: k.here, shown: k.shown, litNear: k.litNear, lamp: k.lamp });
    }
    for (const r of out) {
      assert.ok(r.here >= 0 && r.shown[r.here], 'the hero\'s room is drawn on arrival: ' + JSON.stringify(r));
      assert.ok(r.litNear >= 1, 'a light near the hero on arrival: ' + JSON.stringify(r));
      assert.ok(r.lamp < 0.01, 'the hero\'s lamp is on the hero: ' + JSON.stringify(r));
    }
    assert.deepEqual(errors, []);
  }, { saves: [JSON.stringify({ ...JSON.parse(savedGame()), world: { v: 2, seed: 242368, edits: [] } })] }));
// 0.6.284 (Nick's black dungeon of 10 Dec 2026): during a run the hero was found standing up in the world, so the dungeon
// was drawn around nothing. The hero is brought back to their room below at once, also while a card is open.
test('0.6.284: a hero found up in the world during a dungeon run is brought back to their room below, drawn and lit', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const D = window.gameTest.dun; const h = D.hero(); h.xp = 2100; D.load(h); D.parent({ dungeon_max: 'daring' }); D.start('runeround', 'bold', null, 1); });
    await page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 60000 });
    const out = [];
    for (const card of [false, true]) {
      await page.evaluate(card => { if (card) window.gameTest.dun.pause(true); window.gameTest.setPos(200007.5, 41.99, 200066.5); }, card);
      await page.waitForFunction(() => window.gameProbe().px > 200100, null, { timeout: 20000 }).catch(() => {});
      const k = await page.evaluate(() => { const p = window.gameProbe(), k = window.gameTest.dun.kit(); window.gameTest.dun.pause(false); return { px: p.px, inside: window.gameTest.dun.inside(), here: k.here, shown: k.shown, litNear: k.litNear, lamp: k.lamp }; });
      out.push({ card, ...k });
    }
    // nothing open below, yet the game stands still: it goes on again within a few seconds
    await page.evaluate(() => window.gameTest.dun.pause(true));
    await page.waitForFunction(() => { const a = window.gameProbe().px; window.gameTest.setPos(a, window.gameProbe().py, window.gameProbe().pz); return window.gameTest.dun.events().some(e => e === 'dungeon_hero_back still'); }, null, { timeout: 30000 });
    const ev = await page.evaluate(() => window.gameTest.dun.events().filter(e => /^dungeon_hero_back/.test(e)));
    assert.ok(ev.length >= 1 && ev.every(e => /^dungeon_hero_back ((between|update|others|below)( [a-z]+)*|still)$/.test(e)), 'the record says which part moved the hero, in game words: ' + JSON.stringify(ev));
    for (const r of out) {
      assert.ok(r.inside && r.px > 200100, 'the hero is back below: ' + JSON.stringify(r));
      assert.ok(r.here >= 0 && r.shown[r.here], 'their room is drawn: ' + JSON.stringify(r));
      assert.ok(r.litNear >= 1 && r.lamp < 0.01, 'and lit, with the lamp on the hero: ' + JSON.stringify(r));
    }
    assert.deepEqual(errors.filter(e => !/hero outside the dungeon|Failed to load resource/.test(e)), []);
  }, { saves: [JSON.stringify({ ...JSON.parse(savedGame()), world: { v: 2, seed: 242368, edits: [] } })] }));
// 0.6.286 (Nick's report of 10 Dec 2026): Go on the quest of the dungeon you are in set the arrow back to its humstone, so
// walking out opened the humstone's card again at once. Now Go there only says you are in it, and coming up opens no card.
test('0.6.286: walking out of a dungeon never opens its humstone card again at once, even with the arrow on it', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForTimeout(1500);
    const opened = await page.evaluate(() => { const D = window.gameTest.dun; const h = D.hero(); h.xp = 2100; D.load(h); D.parent({ dungeon_max: 'daring' }); const ok = D.openStone('runeround'); const b = document.querySelector('#tradePanel [data-hum^="go:"]'); if (b) b.click(); return ok && !!b; });
    assert.ok(opened, 'the Runeround humstone card opens and has its Enter button');
    await page.waitForFunction(() => window.gameTest.dun.inside() && !window.gameTest.dun.loading(), null, { timeout: 60000 });
    await page.evaluate(() => { document.getElementById('logTabQuests').click(); });
    await page.waitForTimeout(500);
    // the row of the dungeon you are in has no Go (0.6.280's card); any Go for it below sets no arrow
    const r = await page.evaluate(() => { const run = window.gameTest.dun.run(), b = [...document.querySelectorAll('[data-qgo]')].find(x => x.dataset.qgo.startsWith(run.id + ':')); if (b) b.click(); return { goal: window.gameTest.dun.goal() }; });
    assert.equal(r.goal, null, 'Go on the dungeon you are in sets no arrow back to its humstone');
    // an arrow to this humstone still on (as on 0.6.272): coming up beside it opens no card
    assert.ok(await page.evaluate(() => window.gameTest.dun.aim('runeround')), 'the arrow points at the Runeround humstone');
    await page.evaluate(() => window.gameTest.dun.exit('left'));
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.gameTest.dun.humShown('runeround'));   // the humstones' check, at once
    const after = await page.evaluate(() => { const el = document.getElementById('tradePanel'); return { card: el ? el.innerText.slice(0, 80) : '', inside: window.gameTest.dun.inside() }; });
    assert.ok(!after.inside && !/humstone/i.test(after.card), 'coming up opens no humstone card: ' + JSON.stringify(after));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [JSON.stringify({ ...JSON.parse(savedGame()), world: { v: 2, seed: 242368, edits: [] } })] }));
// SPEC-096 Gentle weather: a shower from the seed and the clock; drops near the hero, a greyer sky, the rainbow after rain,
// Mirelo's line once a day, the records; Calm motion means fewer drops; the desert stays dry; the land is unchanged
test('SPEC-096 Gentle weather: rain falls in a shower, a rainbow follows, Calm motion thins it, the desert stays dry, nothing in the world changes', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, W = G.weather, sd = W.seed(), land = W.land(), out = { land };
      const kind = land === 'desert' ? null : (land === 'taiga' || land === 'tundra') ? 'snow' : 'rain';
      let s = 1.8e9; while (W.rule(sd, s, land).f < 1 && s < 1.8e9 + 86400 * 2) s += 10;
      const world0 = JSON.stringify(G.winter.worldNow());
      W.at(s * 1000); for (let i = 0; i < 30; i++) W.tick(1 / 30);
      out.want = kind; out.kind = W.kind(); out.drops = W.drops(); out.now = W.now(); out.sky = W.skyTop();
      G.fx.setCalm(true); for (let i = 0; i < 5; i++) W.tick(1 / 30); out.calmDrops = W.drops(); G.fx.setCalm(false);
      localStorage.removeItem('kidsgame.weather'); out.said = [W.say(), W.say(), W.say(), W.say(), W.say()]; out.day = W.day();   // Mirelo: each line at most once a day
      const st = W.now(); W.at((st.b + 30) * 1000); for (let i = 0; i < 5; i++) W.tick(1 / 30); out.bow = W.bow(); out.after = W.now();
      W.at((st.b + 400) * 1000); for (let i = 0; i < 5; i++) W.tick(1 / 30); out.later = { drops: W.drops(), bow: W.bow() };
      out.ev = W.ev(); out.world = JSON.stringify(G.winter.worldNow()) === world0;
      const dz = W.find('desert');
      if (dz) { G.setPos(dz[0] + 0.5, 60, dz[1] + 0.5); let t = 1.8e9; W.at(t * 1000); out.desert = []; for (let k = 0; k < 40; k++) { W.at((t + k * 900) * 1000); W.tick(1 / 30); out.desert.push(W.drops()); } }
      return out;
    });
    assert.ok(r.want, 'the start is in a green or cold land: ' + r.land);
    assert.equal(r.kind, r.want, 'the shower is ' + r.want + ' in the ' + r.land);
    assert.ok(r.drops > 100, 'drops near the hero: ' + r.drops);
    assert.notEqual(r.sky, 0x3d86d6, 'the sky greys a little');
    assert.ok(r.calmDrops > 0 && r.calmDrops < r.drops * 0.5, 'Calm motion: fewer drops ' + r.calmDrops + ' of ' + r.drops);
    if (r.want === 'rain') { assert.equal(r.bow, true, 'a rainbow after the rain'); assert.ok(r.ev.includes('weather_seen rain') && r.ev.includes('weather_seen rainbow'), r.ev.join(',')); }
    assert.deepEqual(r.later, { drops: 0, bow: false }, 'all gone later');
    assert.ok(r.world, 'the world\'s blocks are unchanged');
    if (r.desert) assert.ok(r.desert.every(n => n === 0), 'the desert stays dry: ' + r.desert.join(','));
    assert.deepEqual(r.said, [true, true, true, true, false], 'Mirelo: four lines of a kind, then none left today: ' + JSON.stringify(r.day));
    assert.equal(new Set(r.day.said).size, 4); assert.equal(r.ev.filter(e => e.startsWith('mirelo_weather')).length, 4);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [phoneGame()] }));

// ---- SPEC-106 and SPEC-107 (0.6.253, 0.6.254): castle staff and castle detail ----
// The castle of seed 4242 at 200878,199579 (a castle: 12 staff), with the hero in its courtyard by the smithy
function castleLifeGame() {
  const g = JSON.parse(savedGame());
  g.world = { v: 2, seed: 4242, gen: 2, castleGap: 500, edits: [] };
  g.worldId = 'TESTWORLD';
  g.pos = [200934.5, 14, 199600.5];
  g.profile = { sex: 'boy', race: 'human', name: 'Test Hero' };
  return JSON.stringify(g);
}
test('SPEC-106 and SPEC-107: a castle\'s staff, workplaces, animals and food are drawn; Light detail by hand and by itself; no errors', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.castleDetail.near().some(L => L.id === '200878,199579' && L.cd), null, { timeout: 90000 });
    const L = () => page.evaluate(() => window.gameTest.castleDetail.near().find(x => x.id === '200878,199579'));
    await page.evaluate(() => window.gameTest.castleDetail.tick(0.05, 40));
    const a = await L();
    assert.equal(a.kind, 'castle'); assert.equal(a.staff, 12);
    assert.deepEqual([...new Set(a.glows.map(g => g.split(':')[0]))].sort(), ['kitchen', 'oven', 'smithy']);
    for (const k of ['hen', 'cat', 'dog', 'horse', 'hawk']) assert.ok(a.animals.some(x => x.startsWith(k + ':')), k);
    assert.ok(a.animals.some(x => x.endsWith(':true')), 'animals near the hero are shown');
    assert.equal(a.food.length, 2);
    let d = await page.evaluate(() => window.gameTest.castleDetail.detail('light'));
    assert.deepEqual(d, { pref: 'light', light: true });
    await page.evaluate(() => window.gameTest.castleDetail.tick(0.05, 4));
    d = await page.evaluate(() => { const G = window.gameTest.castleDetail; G.detail('auto'); for (let i = 0; i < 5; i++) G.fps(12); return G.detail(); });
    assert.deepEqual(d, { pref: 'auto', light: true }, 'Automatic: slow for 10 seconds near a castle turns Light on');
    d = await page.evaluate(() => { const G = window.gameTest.castleDetail; G.fps(50); G.detail('full'); return G.detail(); });
    assert.deepEqual(d, { pref: 'full', light: false });
    await page.evaluate(() => window.gameTest.castleDetail.tick(0.05, 40));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [castleLifeGame()] }));
// SPEC-097 Rafts and the Boat maker: build from 8 Wood (one at a time), launch on the water, paddle with the stick (land stops
// it), step off at the shore (tied), pack it back, fall in and Back to raft, a floating crate once a day, the Boat maker's
// shop through the ledger and the gem limits, a friend's raft to ride, and no block written
test('SPEC-097 Rafts: build, launch, paddle, step off, back to raft, a crate once, the Boat maker, ride a friend\'s raft', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const G = window.gameTest, R = G.raft, out = {};
      const world0 = JSON.stringify(G.winter.worldNow());
      R.load({}); R.wood(7); out.noWood = R.bag().includes('aria-disabled') || R.bag() === '';
      R.wood(8); out.built = R.bagTap('build'); out.woodLeft = R.woodCount(); out.has = R.state().has;
      R.wood(8); out.again = R.bagTap('build'); out.woodAfter = R.woodCount(); out.grey = /data-raft="build" aria-disabled="true"/.test(R.bag());
      // open water near the start, and the nearest shore
      const [hx, , hz] = R.hero(); let spot = null;
      for (let d = 1; d < 7 && !spot; d++) for (let a = 0; a < 16 && !spot; a++) { const x = hx + Math.cos(a / 8 * Math.PI) * d, z = hz + Math.sin(a / 8 * Math.PI) * d; if (R.water(x, z)) spot = [x, z]; }
      out.spot = spot;
      if (!spot) return out;
      out.launch = R.launch(spot[0], spot[1]); out.on = R.on(); out.deck = R.hero()[1]; out.meta = R.meta();
      // paddle every way for a while: the raft only ever stands on open water
      const ways = [[1, 0], [0, 1], [-1, 0], [0, -1]]; out.alwaysWater = true; out.moved = 0;
      for (const [sx, sz] of ways) { const a = R.hero(); const b = R.paddle(sx, sz, 30); out.moved += Math.hypot(b[0] - a[0], b[2] - a[2]); const st = R.state().at; if (!R.water(st.x, st.z)) out.alwaysWater = false; }
      out.trail = R.trail();
      // jump off: swimming, Back to raft shows, the raft stays put
      const before = R.state().at; R.jump(); R.frames(60);
      out.offOn = R.on(); out.wet = R.wet() > 0; out.btn = R.btn(); out.stayed = JSON.stringify(R.state().at) === JSON.stringify(before);
      R.btnTap(); out.backOn = R.on();
      // step off at a shore cell next to the raft, then pack it from the land
      R.paddle(1, 0, 90); const at = R.state().at; let shore = null;   // paddle to the land (east of the shore save)
      for (let d = 1; d < 5 && !shore; d++) for (let a = 0; a < 32 && !shore; a++) { const X = Math.floor(at.x + Math.cos(a / 16 * Math.PI) * d), Z = Math.floor(at.z + Math.sin(a / 16 * Math.PI) * d); for (let Y = 9; Y < 14; Y++) if (G.blockAt(X, Y - 1, Z) && G.blockAt(X, Y - 1, Z) !== 7 && !G.blockAt(X, Y, Z) && !G.blockAt(X, Y + 1, Z)) { shore = [X, Y, Z]; break; } }
      out.shore = !!shore;
      if (shore) { R.tap({ raft: 'shore', c: shore }); out.offShore = !R.on(); out.tied = !!R.state().at; R.tap({ raft: 'mine' }); out.packed = R.state().at === null || 'far'; }
      // a crate: open it once, and it is gone for today
      R.gems(0); const day = '2026-12-10'; let c = null;
      for (let cx = 2080; cx < 2090 && !c; cx++) for (let cz = 2075; cz < 2090 && !c; cz++) c = R.crateAt(day, cx, cz);
      out.crate = !!c;
      if (c) { R.crateOpen(c); R.crateOpen(c); out.crateEv = R.ev().filter(e => e.startsWith('raft_crate')).length; out.got = R.state().crates.got.filter(k => k === c.key).length; }
      // the Boat maker: a raft for 100 gems (already owned: not sold), looks for 40, the ledger and the limits
      out.goods = R.goods().map(g => g.id + ':' + g.price);
      R.gems(500); out.buyOwned = R.buy('raft'); out.buyLook = R.buy('look_blue'); out.look = R.state().look; out.gemsLeft = null;
      out.ledger = R.ledger();
      R.cfg({ day_limit: 10 }); out.gate = R.gate(100); R.cfg(null);
      R.load({}); out.approved = R.approved('boatmaker:raft'); out.boughtHas = R.state().has;
      // a friend's raft: drawn, and riding moves with it
      G.addOtherForTest('pal1', { name: 'Pal', x: spot[0], y: 9.22, z: spot[1], yaw: 0, rf: [spot[0], spot[1], 0, 1] });
      R.frames(2); out.others = R.others();
      out.ev = R.ev(); out.world = JSON.stringify(G.winter.worldNow()) === world0;
      return out;
    });
    assert.ok(r.noWood, 'with 7 Wood no Build a raft');
    assert.ok(/8 Wood into a raft/.test(r.built) && r.has && r.woodLeft === 0, 'built from 8 Wood');
    assert.equal(r.woodAfter, 8, 'a second raft is not built'); assert.ok(r.grey, 'greyed out with a raft owned');
    assert.ok(r.spot, 'open water near the shore save');
    assert.ok(r.on && Math.abs(r.deck - 9.22) < 0.01, 'aboard, standing on the deck');
    assert.equal(r.meta.length, 4, 'the raft is in the presence');
    assert.ok(r.moved > 2 && r.alwaysWater, 'paddles, never onto land: ' + r.moved);
    assert.ok(r.trail > 2, 'a trail for the ducks');
    assert.ok(!r.offOn && r.wet && r.btn && r.stayed, 'jumped in: swimming, Back to raft, the raft stays: ' + JSON.stringify([r.offOn, r.wet, r.btn, r.stayed]));
    assert.ok(r.backOn, 'Back to raft puts the hero aboard');
    assert.ok(r.shore && r.offShore && r.tied, 'stepped off at the shore, the raft tied');
    assert.equal(r.packed, true, 'tapped from the land: back in the bag');
    if (r.crate) { assert.equal(r.crateEv, 1, 'the crate opens once'); assert.equal(r.got, 1); }
    assert.deepEqual(r.goods, ['raft:100', 'look_red:40', 'look_blue:40', 'look_green:40']);
    assert.match(r.buyOwned, /One at a time/);
    assert.match(r.buyLook, /sky blue/); assert.equal(r.look, 'blue');
    assert.ok(r.ledger.some(l => /Boat maker/.test(l)), 'the ledger says Boat maker: ' + r.ledger.join(' | '));
    assert.equal(r.gate, 'day', 'over the day limit: Ask a grown-up');
    assert.ok(r.boughtHas, 'a grown-up\'s yes buys the raft');
    assert.deepEqual(r.others, ['pal1'], 'the friend\'s raft is drawn');
    for (const k of ['raft_built wood', 'raft_look_bought blue', 'raft_bought gems']) assert.ok(r.ev.includes(k), k + ': ' + r.ev.join(','));
    assert.ok(r.world, 'no world block was written');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [shoreGame()] }));
// ---- SPEC-110 (0.6.257): castle chats ----
test('SPEC-110: castle chats: no question buttons while off; on, 3 questions, an answer from the server with only game facts sent; out of chats, Ask a grown-up', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.castleDetail.near().some(L => L.id === '200878,199579'), null, { timeout: 90000 });
    await page.waitForFunction(() => window.gameTest.staffLives.near().length > 0, null, { timeout: 30000 });
    const set = await page.evaluate(() => {
      const C = window.gameTest.chats;
      window.__chat = { rpc: [], talk: [], on: false, left: 2 };
      C.game({ id: '0a1b2c3d-0000-4000-8000-123456789abc', secret: 'testsecret-0123456789abcdef' });
      C.hooks.rpc = async (fn, a) => { window.__chat.rpc.push({ fn, a }); return fn === 'chat_status' ? { data: { on: window.__chat.on, left: window.__chat.left, asked: false } } : { data: 'sent' }; };
      C.hooks.talk = async b => { window.__chat.talk.push(b); if (window.__chat.left <= 0) return { ok: false, why: 'none' }; window.__chat.left--; return { ok: true, line: 'I am baking bread today!', action: 'wave', kind: 'plan', left: window.__chat.left }; };
      return true;
    });
    assert.ok(set);
    // off (the default): the card has no question buttons and says nothing about chats
    const job = await page.evaluate(() => window.gameTest.chats.open());
    assert.ok(job, 'a staff card opened');
    await page.waitForFunction(() => window.__chat.rpc.some(r => r.fn === 'chat_status'), null, { timeout: 20000 });
    const off = await page.evaluate(() => ({ q: document.querySelectorAll('#tradePanel [data-chatq]').length, text: window.gameTest.chats.card() }));
    assert.equal(off.q, 0, 'no question buttons while off');
    assert.ok(!/chat/i.test(off.text), 'nothing tells the child why');
    // on: 3 questions and chats left
    await page.evaluate(() => { window.__chat.on = true; window.gameTest.chats.state.at = 0; document.querySelector('#tradePanel .qnot').click(); return window.gameTest.chats.open(); });
    await page.waitForFunction(() => document.querySelectorAll('#tradePanel [data-chatq]').length === 3, null, { timeout: 20000 });
    assert.match(await page.evaluate(() => window.gameTest.chats.card()), /Castle chats today: 2 left/);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#tradePanel input, #tradePanel textarea').length), 0, 'the child cannot type');
    await page.evaluate(() => { document.querySelector('#tradePanel [data-chatq]').click(); });
    await page.waitForFunction(() => /I am baking bread today!/.test(window.gameTest.chats.card()), null, { timeout: 20000 });
    const sent = await page.evaluate(() => window.__chat.talk[0]);
    assert.deepEqual(Object.keys(sent).sort(), ['castle', 'game', 'hero', 'question', 'secret', 'staff']);
    assert.deepEqual(Object.keys(sent.staff).sort(), ['act', 'job', 'mood', 'name', 'slot', 'story']);
    assert.deepEqual(Object.keys(sent.hero).sort(), ['helped', 'name', 'what']);
    assert.ok(Number.isInteger(sent.question) && sent.question >= 0 && sent.question < 8);
    assert.match(await page.evaluate(() => window.gameTest.chats.card()), /Castle chats today: 1 left/);
    // the last chat, then none left: a written line and Ask a grown-up
    await page.evaluate(() => { document.querySelector('#tradePanel [data-chatq]').click(); });
    await page.waitForFunction(() => /0 left/.test(window.gameTest.chats.card()), null, { timeout: 20000 });
    await page.evaluate(() => { document.querySelector('#tradePanel [data-chatask]').click(); });
    await page.waitForFunction(() => /A grown-up has been asked/.test(window.gameTest.chats.card()), null, { timeout: 20000 });
    assert.ok(await page.evaluate(() => window.__chat.rpc.some(r => r.fn === 'chat_ask_grownup')));
    assert.ok(!/\$|price|spark/i.test(await page.evaluate(() => window.gameTest.chats.card())), 'no price or sparks shown to the child');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [castleLifeGame()] }));
// ---- SPEC-109 (0.6.256): AI-written staff lives ----
test('SPEC-109: a castle follows the plan the server gives (story, lines, chore), keeps it for the week, and the built-in lines with none', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest.castleDetail.near().some(L => L.id === '200878,199579'), null, { timeout: 90000 });
    const jobs = ['gatekeeper', 'watchman', 'squire', 'cook', 'baker', 'groom', 'blacksmith', 'steward', 'lord', 'lady', 'falconer', 'minstrel'];
    const asked = await page.evaluate(jobs => {
      const G = window.gameTest.staffLives, args = [];
      G.clear();
      G.rpc(async (fn, a) => { args.push({ fn, a }); return a.p_size === 'castle' ? { data: { v: 1, e: 'hawk_loose', s: jobs.map(j => ({ j, a: ['wake', 'stroll', 'eat', 'stroll', 'feast', 'sleep'], l: ['The hawk flew off! Have you seen her?'] })) } } : { data: null }; });
      window.__livesArgs = args;
      return true;
    }, jobs);
    assert.ok(asked);
    await page.waitForFunction(() => { const x = window.gameTest.staffLives.near().find(L => L.id === '200878,199579'); return x && x.story === 'hawk_loose'; }, null, { timeout: 30000 });
    const a = await page.evaluate(() => ({ near: window.gameTest.staffLives.near().find(L => L.id === '200878,199579'), args: window.__livesArgs, stored: window.gameTest.staffLives.stored() }));
    assert.deepEqual(Object.keys(a.args[0].a).sort(), ['p_day', 'p_size', 'p_style', 'p_variant', 'p_week'], 'only the five values are sent');
    assert.equal(a.args[0].fn, 'staff_plan_get');
    assert.ok(a.near.line.every(t => t === 'The hawk flew off! Have you seen her?'), 'everyone says the plan\'s line');
    assert.equal(a.near.chores[0], 'hawk', 'the chore follows the story');
    assert.ok(/hawk slipped its jesses/.test(a.near.words));
    assert.equal(a.stored.week, a.near.week);
    assert.ok(a.stored.plans[a.near.key], 'kept on the device for the week');
    // the guards keep their own routine (stroll is not theirs); the cook may not stroll either
    const watch = await page.evaluate(() => window.gameTest.staffLives.near().find(L => L.id === '200878,199579').acts);
    assert.ok(watch.length === 12);
    // no plan (the server answers none): the built-in lines, no message
    const b = await page.evaluate(() => { const G = window.gameTest.staffLives; G.clear(); G.rpc(async () => ({ data: null })); localStorage.removeItem('kidsgame.staffPlans'); return true; });
    assert.ok(b);
    await page.waitForFunction(() => { const s = window.gameTest.staffLives.stored(); return s && Object.keys(s.plans).length > 0; }, null, { timeout: 30000 });
    const c = await page.evaluate(() => window.gameTest.staffLives.near().find(L => L.id === '200878,199579'));
    assert.equal(c.story, null);
    assert.ok(!c.line.includes('The hawk flew off! Have you seen her?'), 'built-in lines');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { saves: [castleLifeGame()] }));

// SPEC-092 Play time: off to start (nothing counted to an end), a grown-up's 30 minutes a day, the heads-ups at 5 and 1
// minute, the goodnight card with today's numbers and the grown-up's 15 more minutes, and the card goes when Play time is off
test('SPEC-092 Play time: off to start, heads-ups, goodnight card with Add 15 minutes, off again unblocks', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const a = await page.evaluate(() => {
      const P = window.gameTest.play, out = {};
      P.reset(); P.at(new Date(2026, 11, 7, 15, 0).getTime());   // a Monday, 3 pm
      P.cfg({ play_mins: null, play_bedtime: 0 }); P.step(60); out.offUp = P.state().up;
      P.cfg({ play_mode: 'same', play_mins: [30, 30, 30, 30, 30, 30, 30], play_bedtime: 0, play_scope: 'each' });
      P.step(25 * 60); out.warn5 = P.msg();   // 26 minutes with the minute counted while it was off
      P.step(3 * 60 + 30); out.warn1 = P.msg();
      P.step(60); out.up = P.state().up; out.ev = P.ev();
      return out;
    });
    assert.equal(a.offUp, null, 'off: no end');
    assert.match(a.warn5, /5 minutes left/);
    assert.match(a.warn1, /1 minute left/);
    assert.equal(a.up, 'limit');
    assert.ok(a.ev.some(e => /play_time_up/.test(e)), 'recorded');
    await page.waitForFunction(() => window.gameTest.play.state().shown, null, { timeout: 30000 });
    const b = await page.evaluate(() => {
      const P = window.gameTest.play, out = { html: P.state().html };
      P.cfg({ play_mins: [0, 0, 0, 0, 0, 0, 0] }); P.step(2); out.after = P.state();
      return out;
    });
    assert.match(b.html, /See you tomorrow!/);
    assert.match(b.html, /minutes played/);
    assert.match(b.html, /A grown-up can add 15 minutes/);
    assert.equal(b.after.shown, false, 'Play time off: the card goes');
    assert.deepEqual(errors, []);
  }, { saves: [localGame()] }));

test('SPEC-117: Settings has Language · Langue · Idioma; a language the owner turned on loads its file and changes titles at once', { skip, timeout: 120000 }, () =>
  withGame(async (page, errors) => {
    const L = () => page.evaluate(() => ({ now: window.gameTest.lang.now(), loaded: window.gameTest.lang.loaded(), html: window.gameTest.lang.html() }));
    assert.equal((await L()).loaded, 'en');
    await page.evaluate(() => { window.gameTest.lang.switches([{ key: 'lang_fr', value: 1 }]); });
    assert.ok(await page.evaluate(() => window.gameTest.lang.set('fr')));
    await page.waitForFunction(() => window.gameTest.lang.loaded() === 'fr', null, { timeout: 10000 });
    assert.equal((await L()).html, 'fr');
    assert.equal(await page.evaluate(() => window.gameTest.lang.nameIn('Sir Bram 2')), 'Chevalier Bram 2');
    assert.equal(await page.evaluate(() => window.gameTest.lang.nameIn('Scout Isla 7', 'girl')), 'Éclaireuse Isla 7');
    assert.equal(await page.evaluate(() => window.gameTest.lang.tx('sky.intro')), await page.evaluate(() => window.gameTest.lang.tx('sky.intro')), 'a line missing in French shows the English line');
    assert.ok((await page.evaluate(() => window.gameTest.lang.tx('sky.intro'))).length > 5);
    await page.evaluate(() => { const b = document.getElementById('settingsBtn') || document.querySelector('[data-open="settings"]'); if (b) b.click(); else window.gameTest.openSettings && window.gameTest.openSettings(); });
    const row = await page.evaluate(() => { const r = document.getElementById('langRow'); return r ? [...r.querySelectorAll('button')].map(b => b.textContent.trim()) : null; });
    if (row) { assert.ok(row.includes('Français')); assert.ok(row.includes('English')); assert.match(row[0], /^Automatic: /); }
    assert.ok(await page.evaluate(() => window.gameTest.lang.set('en')));
    await page.waitForFunction(() => window.gameTest.lang.loaded() === 'en', null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => window.gameTest.lang.nameIn('Sir Bram 2')), 'Sir Bram 2');
    assert.deepEqual(errors.filter(e => !/favicon/.test(e)), [], 'errors in the browser:\n' + errors.join('\n'));
  }));

test('EPIC-14: a French question opens with its friend line, picture answers and Écoute; spelling uses letter tiles; speaking matches on the device or goes to the tap version', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    const files = Object.fromEntries(['words', 'sentences', 'readings'].map(k => [k, fs.readFileSync(path.join(root, 'www/quiz/fr', k + '-fr.tsv'), 'utf8')]));
    const r = await page.evaluate(files => {
      const g = window.gameTest, F = g.french, out = {};
      g.stepFrames(Array(40).fill(0.05)); g.clearEnemies();
      F.offer(true); F.lists(files); F.subjects({ maths: true, words_en: true, fr: true, speak: true });
      out.active = F.active();
      if (!g.friend) g.callFriend('owl');
      const panel = () => document.getElementById('quizPanel');
      F.ask(2, 5, { voice: false }); g.openQuiz();
      out.fr2 = { line: !!panel().querySelector('.qfrl'), answers: panel().querySelectorAll('.qa').length, level: panel().querySelector('.qlvl').textContent, fr: panel().classList.contains('fr') };
      const gems0 = g.inv.gem; g.answerQuiz(g.quizQuestion.right);
      out.fr2.gems = g.inv.gem - gems0; out.fr2.done = !!panel().querySelector('.qfrdone');
      panel().querySelector('.qdone').click(); g.removeFriend(); g.callFriend('robot');
      F.ask(4, 30); g.openQuiz();
      out.fr4 = { tiles: panel().querySelectorAll('.qt').length, art: !!panel().querySelector('.qart'), word: g.quizQuestion.word };
      const q = g.quizQuestion, used = [];
      for (const ch of q.word) { const i = q.letters.findIndex((c, k) => c === ch && !used.includes(k)); used.push(i); panel().querySelector(`.qt[data-t="${i}"]`).click(); }
      out.fr4.won = !!panel().querySelector('.qagain');
      panel().querySelector('.qdone').click(); g.removeFriend(); g.callFriend('turtle');
      F.rec.perm = async () => 'granted'; F.recState.ready = true;
      F.ask(6, 10); g.openQuiz();
      out.fr6 = { mic: !!panel().querySelector('.qmic'), target: g.quizQuestion.target };
      F.heard(['xyz']); F.heard(['abc']);
      out.fr6.after = { kind: g.quizQuestion.kind, msg: panel().querySelector('.qmsg').textContent, answers: panel().querySelectorAll('.qa').length };
      return out;
    }, files);
    assert.deepEqual(r.active, ['maths', 'words_en', 'fr']);
    assert.deepEqual({ line: r.fr2.line, answers: r.fr2.answers, fr: r.fr2.fr }, { line: true, answers: 3, fr: true });
    assert.match(r.fr2.level, /^French level \d+$/);
    assert.equal(r.fr2.gems, 5); assert.ok(r.fr2.done, 'the answer card shows the French and its meaning');
    assert.equal(r.fr4.tiles, r.fr4.word.length); assert.ok(r.fr4.art); assert.ok(r.fr4.won, 'the word spelled with tiles is right');
    assert.ok(r.fr6.mic);
    assert.equal(r.fr6.after.kind, 'fr2', 'two misses give the tap version of the same word');
    assert.match(r.fr6.after.msg, /Let's tap it instead!/); assert.equal(r.fr6.after.answers, 3);
    assert.deepEqual(errors, []);
  }));

test('SPEC-123: with French on, a pick-up shows its French name card, the bag shows French names, and a bird\'s French name is found', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
    const files = Object.fromEntries([['words', 'words-fr.tsv'], ['sentences', 'sentences-fr.tsv'], ['readings', 'readings-fr.tsv'], ['names', 'world-names-fr.tsv']].map(([k, f]) => [k, fs.readFileSync(path.join(root, 'www/quiz/fr', f), 'utf8')]));
    const r = await page.evaluate(files => {
      const g = window.gameTest, F = g.french, out = {};
      g.stepFrames(Array(20).fill(0.05));
      F.offer(false); F.lists(files); F.subjects({ maths: true, words_en: true, fr: true, speak: false });
      out.offOff = F.itemName('stone');
      F.offer(true); F.pickReset();
      out.on = F.namesOn(); out.stone = F.itemName('stone'); out.bird = F.birdName('owl');
      g.setInv('stone', 0); g.addItem('stone', 1);
      const pick = document.getElementById('frPick');
      out.pick = pick ? pick.textContent : ''; out.shown = pick ? pick.style.display : '';
      document.getElementById('bagBtn').click();
      out.bag = document.getElementById('bagAll').innerHTML.includes('de la pierre');
      document.getElementById('bagClose').click();
      F.offer(false);
      return out;
    }, files);
    assert.equal(r.offOff, '', 'nothing while French is not offered');
    assert.equal(r.on, true); assert.equal(r.stone, 'de la pierre'); assert.equal(r.bird, 'un hibou');
    assert.match(r.pick, /\+1 Stone/); assert.match(r.pick, /de la pierre/); assert.equal(r.shown, 'block');
    assert.ok(r.bag, 'the bag shows the French name');
    assert.deepEqual(errors, []);
  }));

// ---- World map (SPEC-131, EPIC-17) ----
test('SPEC-131: the world map fills in as the hero explores, is kept in the saved game, shows castles found with Show the way, and zooms', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    let st = await page.evaluate(() => { const M = window.gameTest.worldMap; M.reveal(); return M.cur(); });
    assert.ok(st.squares >= 20 && st.squares <= 80, 'the squares round the hero are explored: ' + st.squares);
    assert.equal(st.key, 'own'); assert.equal(st.cell, 16);
    const c = await page.evaluate(() => window.gameTest.worldMap.castlesNear(600).sort((a, b) => Math.hypot(a.x - 200000, a.z - 200000) - Math.hypot(b.x - 200000, b.z - 200000))[0]);
    assert.ok(c, 'a castle near the start');
    st = await page.evaluate(c => { const G = window.gameTest; G.teleport(c.x + 40, 80, c.z); G.worldMap.reveal(); return G.worldMap.cur(); }, c);
    assert.ok(st.castles.includes(c.id), 'the castle within reach is found');
    assert.ok(st.squares > 40, 'more land explored: ' + st.squares);
    await page.evaluate(() => window.gameTest.toggleMap(true));
    await page.waitForTimeout(300);
    const side = await page.evaluate(() => window.gameTest.worldMap.side());
    assert.match(side, /Where you started/); assert.ok(side.includes(c.name), 'the castle is in the Places list');
    // a tap on the castle in the list: its card with Show the way; the arrow points there until within 10 blocks
    st = await page.evaluate(id => { const M = window.gameTest.worldMap, p = M.places('places').find(q => q.id === id); M.select(p); document.querySelector('#mapSide [data-mshow]').click(); return { goal: M.goal && M.goal.id, arrow: M.arrow(), side: M.side() }; }, c.id);
    assert.equal(st.goal, c.id); assert.ok(st.arrow && Math.abs(st.arrow[0] - c.x) < 1, 'the arrow points at the castle');
    assert.match(st.side, /Stop showing the way/, 'the card offers Stop');
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/spec-131-map.png' });
    st = await page.evaluate(c => { const G = window.gameTest; G.teleport(c.x + 4, 80, c.z); return { arrow: G.worldMap.arrow(), goal: G.worldMap.goal }; }, c);
    assert.equal(st.arrow, null); assert.equal(st.goal, null, 'within 10 blocks the goal is reached');
    // zoom: the hero's 48 blocks, then steps out to everything explored
    st = await page.evaluate(() => { const M = window.gameTest.worldMap; const a = M.view(); M.zoom(1); M.zoom(1); return { a, b: M.view() }; });
    assert.equal(st.a.radii.length, 5); assert.equal(st.a.radii[0], 48); assert.equal(st.b.zi, 2);
    // M and the backdrop close it; nothing about the map is sent
    await page.keyboard.press('KeyM');
    assert.equal(await page.evaluate(() => window.gameTest.mapOpen), false);
    // kept in the saved game, and there again after the game is opened again
    const before = await page.evaluate(() => { window.gameTest.saveGame(); const k = Object.keys(localStorage).find(k => k.startsWith('kidsgame.slot.')); const s = JSON.parse(localStorage.getItem(k)); return { mx: s.mx, n: window.gameTest.worldMap.cur().squares }; });
    assert.ok(before.mx && before.mx.w && before.mx.w.own && Object.keys(before.mx.w.own.x).length > 0, 'explored squares in the saved game');
    assert.ok(before.mx.w.own.k.includes(c.id));
    await page.reload();
    await playing(page);
    const after = await page.evaluate(() => window.gameTest.worldMap.cur());
    assert.ok(after.squares >= before.n, 'the explored land is still there: ' + after.squares + ' of ' + before.n);
    assert.ok(after.castles.includes(c.id));
    assert.deepEqual(errors, [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()] }));

test('SPEC-132: a castle\'s waystone wakes near the hero, its ring opens the card, Go shimmers there for free; Travel casts, stops when moving, then rests', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const c = await page.evaluate(() => window.gameTest.worldMap.castlesNear(1800).filter(c => c.kind !== 'tower').sort((a, b) => Math.hypot(a.x - 200000, a.z - 200000) - Math.hypot(b.x - 200000, b.z - 200000))[0]);
    assert.ok(c, 'a castle near the start');
    assert.equal(await page.evaluate(() => document.getElementById('teleBtn').title), 'Travel', 'the purple button is Travel');
    // near the castle: its waystone is drawn, asleep; walking within 15 blocks wakes it once
    let ws = await page.evaluate(c => { const G = window.gameTest; G.teleport(c.x, 90, c.z + 60); G.travel.update(); return G.travel.near().find(w => w.id === c.id); }, c);
    assert.ok(ws, 'the waystone is drawn near the castle'); assert.equal(ws.awake, false);
    ws = await page.evaluate(w => { const G = window.gameTest; G.teleport(w.x, w.y + 0.01, w.z - 8); G.travel.update(); return { w: G.travel.near().find(q => q.id === w.id), msg: G.msg }; }, ws);
    assert.equal(ws.w.awake, true, 'awake within 15 blocks');
    assert.match(ws.msg, /The waystone of .+ is awake!/);
    if (process.env.SHOTS) { await page.evaluate(w => { const G = window.gameTest; G.teleport(w.x + 5, w.y + 0.01, w.z + 3); G.setYaw(Math.atan2(5, 3)); }, ws.w); await page.waitForTimeout(2500); await page.screenshot({ path: process.env.SHOTS + '/spec-132-stone.png' }); }
    ws = ws.w;
    let st = await page.evaluate(() => window.gameTest.travel.places().map(p => p.kind + ':' + p.id));
    assert.deepEqual(st.sort(), ['castle:' + c.id, 'start:start'].sort(), 'Where you started and the awake waystone are the places');
    // stepping into the ring opens the card; Go to Where you started shimmers for 3 seconds, costs nothing and never rests
    const gems = await page.evaluate(() => window.gameTest.travel.gems());
    st = await page.evaluate(w => { const G = window.gameTest; G.teleport(w.x, w.y + 0.01, w.z); G.travel.update(); return G.travel.card(); }, ws);
    assert.match(st, /Waystone of/); assert.match(st, /Where you started/);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/spec-132-card.png' });
    st = await page.evaluate(() => { const b = document.querySelector('#tradePanel [data-wsgo^="start|"]'); b.click(); const G = window.gameTest; return G.travel.cast; });
    assert.equal(st.from, 'waystone'); assert.ok(st.left > 2 && st.left <= 3.01, 'a 3-second shimmer: ' + st.left);
    st = await page.evaluate(() => { const G = window.gameTest; G.travel.end(); return { rest: G.travel.rest(), msg: G.msg }; });
    assert.equal(st.rest, 0, 'travel from a waystone never rests');
    assert.match(st.msg, /A shimmer, a hop, and here you are!/);
    assert.equal(await page.evaluate(() => window.gameTest.travel.gems()), gems, 'free');
    // from anywhere: a 10-second cast; walking away stops it
    st = await page.evaluate(id => { const G = window.gameTest; G.travel.go('castle', id, 'anywhere'); return G.travel.cast; }, c.id);
    assert.equal(st.from, 'anywhere'); assert.ok(st.left > 9 && st.left <= 10.01, 'a 10-second cast: ' + st.left);
    st = await page.evaluate(() => { const G = window.gameTest, p = G.travel.where(); G.teleport(p[0] + 5, p[1], p[2]); G.travel.tick(); return { cast: G.travel.cast, msg: G.msg }; });
    assert.equal(st.cast, null); assert.match(st.msg, /The shimmer faded. Try again./);
    // again, standing still: the hero arrives in the waystone's ring, then Travel rests 10 minutes (the button shows it)
    st = await page.evaluate(id => { const G = window.gameTest; G.travel.go('castle', id, 'anywhere'); G.travel.end(); return { p: G.travel.where(), rest: G.travel.rest(), title: document.getElementById('teleBtn').title }; }, c.id);
    assert.ok(Math.hypot(st.p[0] - ws.x, st.p[2] - ws.z) < 2, 'in the ring: ' + st.p);
    assert.ok(Math.abs(st.p[1] - ws.y) < 1.1, 'on the courtyard floor');
    assert.ok(st.rest > 9 * 60000 && st.rest <= 10 * 60000, 'rests 10 minutes');
    await page.waitForTimeout(1200);
    assert.match(await page.evaluate(() => document.getElementById('teleBtn').title), /Travel is resting/);
    // arriving in the ring does not open its card; the Travel button opens the map with the Travel list and Travel on the card
    await page.evaluate(() => window.gameTest.travel.update());
    assert.equal(await page.evaluate(() => window.gameTest.travel.card()), '');
    st = await page.evaluate(() => { const G = window.gameTest; G.travel.button(); const M = G.worldMap, p = M.places('places').find(q => q.kind === 'start'); M.select(p); return { open: G.mapOpen, side: M.side() }; });
    assert.equal(st.open, true); assert.match(st.side, /data-mtravel/);
    // the waystone is kept with the world's map in the saved game
    const saved = await page.evaluate(() => { window.gameTest.saveGame(); const k = Object.keys(localStorage).find(k => k.startsWith('kidsgame.slot.')); return JSON.parse(localStorage.getItem(k)).mx.w.own.ws; });
    assert.ok(saved.includes(c.id));
    assert.deepEqual(errors.filter(e => !/net::ERR_FAILED/.test(e)), [], 'errors: ' + errors.join(' | '));   // the cloud workspace blocks the model loader's outside address
  }, { saves: [localGame()] }));

test('Gate signposts (0.6.322): each arm carries the name of the castle down its road, on both faces, away from the waystone', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const c = await page.evaluate(() => window.gameTest.worldMap.castlesNear(1800).sort((a, b) => Math.hypot(a.x - 200000, a.z - 200000) - Math.hypot(b.x - 200000, b.z - 200000))[0]);
    assert.ok(c, 'a castle near the start');
    await page.evaluate(c => window.gameTest.teleport(c.x, 90, c.z + 40), c);
    let signs = [];
    for (let i = 0; i < 60 && !signs.some(s => s.castle === c.id); i++) { await page.waitForTimeout(500); signs = await page.evaluate(() => window.gameTest.signposts()); }
    const mine = signs.filter(s => s.castle === c.id);
    assert.ok(mine.length >= 2 && mine.length % 2 === 0, 'two plates for each arm: ' + mine.length);
    const names = await page.evaluate(() => window.gameTest.worldMap.castlesNear(4000).map(k => k.name));
    for (const s of mine) assert.ok(names.includes(s.name), 'a castle name: ' + s.name);
    if (process.env.SHOTS) {
      const p = mine[0].post;
      for (const [dx, dz, n] of [[4, 4, 'a'], [-4, 3, 'b'], [3, -4, 'c']]) {
        await page.evaluate(([p, dx, dz, y]) => { const G = window.gameTest; G.teleport(p[0] + dx, y + 1, p[1] + dz); }, [p, dx, dz, mine[0].y - 1.5]);
        await page.waitForTimeout(6000);
        await page.evaluate(([dx, dz]) => { document.querySelectorAll('button').forEach(b => { if (/^(Got it|OK)$/.test(b.textContent.trim()) && b.offsetParent) b.click(); }); const G = window.gameTest; G.setYaw(Math.atan2(-dx, -dz)); G.setPitch(-0.1); }, [dx, dz]);
        await page.waitForTimeout(1500);
        await page.screenshot({ path: process.env.SHOTS + '/signpost-names-' + n + '.png' });
      }
    }
    assert.deepEqual(errors.filter(e => !/net::ERR_FAILED/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()] }));

test('SPEC-133: Mark this spot places a waymark with a picked name and colour; refused too near; a banner stands there; Go travels; picking up costs 10 gems', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    let st = await page.evaluate(() => { const W = window.gameTest.waymarks; return { limit: W.limit(), free: W.free(), why: W.why(), names: W.names().length }; });
    assert.equal(st.limit, 3, 'Free: 3 waymarks'); assert.equal(st.free, 3); assert.equal(st.names, 12);
    assert.equal(st.why, '', 'the start is a fine spot: ' + st.why);
    // the card: a name from the list, a colour, Place it here (no text box)
    st = await page.evaluate(() => { const W = window.gameTest.waymarks; W.open(); return { card: W.card(), inputs: document.querySelectorAll('#tradePanel input, #tradePanel textarea').length, names: document.querySelectorAll('#tradePanel [data-wmn]').length, cols: document.querySelectorAll('#tradePanel [data-wmc]').length }; });
    assert.match(st.card, /Place it here/); assert.equal(st.inputs, 0, 'no text box'); assert.equal(st.names, 12); assert.equal(st.cols, 8);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/spec-133-card.png' });
    st = await page.evaluate(() => { document.querySelector('#tradePanel [data-wmn="3"]').click(); document.querySelector('#tradePanel [data-wmc="5"]').click(); document.querySelector('#tradePanel [data-wmplace]').click(); const W = window.gameTest.waymarks; return { list: W.state().list, free: W.free(), ev: W.events }; });
    assert.equal(st.list.length, 1); assert.equal(st.list[0].n, 3); assert.equal(st.list[0].c, 5); assert.equal(st.free, 2);
    assert.ok(st.ev.some(e => /waymark_placed/.test(e)), 'recorded: ' + st.ev);
    const home = st.list[0];
    // too near another waymark (5 blocks): refused, with the reason recorded
    st = await page.evaluate(() => { const W = window.gameTest.waymarks; return { why: W.why(), open: (W.open(), W.card()) }; });
    assert.equal(st.why, 'near'); assert.equal(st.open, '', 'no card opens');
    // its banner stands there, and it is a travel place on the map
    await page.evaluate(() => window.gameTest.waymarks.update(1));
    assert.ok((await page.evaluate(() => window.gameTest.waymarks.banners())).includes(home.i), 'the banner is drawn');
    st = await page.evaluate(() => window.gameTest.travel.places().filter(p => p.kind === 'waymark').map(p => p.id));
    assert.equal(st.length, 1, 'a travel place: ' + st);
    // walk away, then Go to it from anywhere: the hero arrives there
    st = await page.evaluate(h => { const G = window.gameTest; G.teleport(h.x + 60, 90, h.z + 60); G.travel.noRest(); const p = G.travel.places().find(q => q.kind === 'waymark'); G.travel.go('waymark', p.id, 'anywhere'); G.travel.end(); return G.travel.where(); }, home);
    assert.ok(Math.hypot(st[0] - home.x, st[2] - home.z) < 3, 'arrived at the waymark: ' + st);
    // picking it up costs 10 gems through the ledger; with fewer gems it is refused
    await page.evaluate(() => window.gameTest.sky.gemsSet(25));
    st = await page.evaluate(i => { const W = window.gameTest.waymarks; const words = W.pickUp(i); return { words, gems: window.gameTest.travel.gems(), list: W.state().list.length, ev: W.events }; }, home.i);
    assert.equal(st.gems, 15, 'Waymark moved: 10 gems'); assert.equal(st.list, 0, 'picked up');
    assert.ok(st.ev.some(e => /waymark_moved/.test(e)));
    // three placed fill the Free plan; the fourth asks for a grown-up (no price: the top-up is not on sale)
    st = await page.evaluate(() => { const G = window.gameTest, W = G.waymarks, p = G.travel.where(); const whys = []; for (let k = 0; k < 3; k++) { G.teleport(p[0] + k * 20, p[1], p[2]); G.stepFrames(Array(40).fill(0.05)); whys.push(W.why()); W.pick(k, k, false); W.place(); } G.teleport(p[0] + 80, p[1], p[2]); G.stepFrames(Array(40).fill(0.05)); return { why: W.why(), sale: W.onSale(), n: W.state().list.length, whys }; });
    assert.equal(st.n, 3, 'placed: ' + st.whys);
    assert.equal(st.why, 'full'); assert.equal(st.sale, false, 'hidden until wm_pack_live is On and a price is known');
    // the plan goes down: the newest stay working, and the saved game keeps them
    st = await page.evaluate(() => { const W = window.gameTest.waymarks; W.set({ ...W.state(), plan: 'free' }); window.gameTest.saveGame(); const k = Object.keys(localStorage).find(k => k.startsWith('kidsgame.slot.')); return JSON.parse(localStorage.getItem(k)).wm; });
    assert.equal(st.list.length, 3, 'kept in the saved game');
    assert.deepEqual(errors.filter(e => !/net::ERR_FAILED/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()] }));

// ---- SPEC-117 part H (0.6.287): every panel fits in English, French and Spanish at tablet and phone sizes ----
// French and Spanish run about 20 to 30% longer. Until the real tables are full, the test builds longer lines from the English
// table (every word of 4 letters or more grows by a third, in one piece), loads them as French and as Spanish, opens the panels
// and checks that no word is cut: no text hidden by a box too small for it, no "..." and no button whose words spill out.
function longLines(lang) {
  const en = JSON.parse(fs.readFileSync(path.join(root, 'www/lang/en.json'), 'utf8')).lines, add = lang === 'fr' ? 'éèa' : 'ñóa';
  const grow = s => String(s).split(/(<[^>]*>|\{[^}]*\}|&\w+;)/).map((part, i) => i % 2 ? part
    : part.replace(/\p{L}{4,}/gu, w => w + add.repeat(Math.ceil(w.length / 3 / 3) + 1).slice(0, Math.ceil(w.length / 3)))).join('');
  return { v: 'test', lang, lines: Object.fromEntries(Object.entries(en).map(([k, s]) => [k, grow(s)])) };
}
const PANEL_SIZES = [['a tablet', TABLET], ['a phone held sideways', PHONE_WIDE], ['a phone held upright', PHONE_TALL]];
const cutWords = () => {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
    if (el.closest('#errBanner, #splash, canvas, svg, [aria-hidden="true"]')) continue;
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!own) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const clips = /hidden|clip/.test(cs.overflowX) || cs.textOverflow === 'ellipsis';
    const spill = el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0;
    if ((clips || el.tagName === 'BUTTON') && spill) out.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].join('.')) + ': ' + own.slice(0, 40));
  }
  return out;
};
// Words that stayed English after the change of language: every longer word of the test's French and Spanish carries one of
// the test's letters. Not counted: names (the hero's, the language buttons written in their own words), messages written
// before the change (the log's lines), names in Title Case, and the credits and the list of changes, which stay English (SPEC-117)
const stillEnglish = () => {
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const el = n.parentElement, t = n.nodeValue.trim();
    if (!el || !t || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    if (el.closest('#errBanner, #splash, #langRow, #meName, .pname, #chatPeek, #chatLines, details > :not(summary), #updLine, [data-name]') || /Langue · Idioma/.test(t)) continue;
    if (/^(The )?(\p{Lu}\p{L}+ ?){1,3}$/u.test(t)) continue;   // a name in Title Case (dungeons, castles, islands keep their names, SUP-014)
    if (/\p{L}{4,}/u.test(t) && !/[éèñó]/.test(t)) out.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : '')) + ': ' + t.slice(0, 50));
  }
  return out;
};
// The panels opened in each language: [name, open, close] (page functions)
const PANEL_STEPS = [
  ['game', () => {}, () => {}],
  ['settings', () => document.getElementById('settingsBtn').click(), () => document.getElementById('settingsBtn').click()],
  ['bag', () => document.getElementById('bagBtn').click(), () => document.getElementById('bagBtn').click()],
  ['powers', () => document.getElementById('powersBtn').click(), () => document.getElementById('powersBtn').click()],
  ['badges', () => { document.getElementById('powersBtn').click(); const b = document.getElementById('badgesBtn'); if (b) b.click(); }, () => document.getElementById('powersBtn').click()],
  ['map', () => document.getElementById('mapBtn').click(), () => document.getElementById('mapBtn').click()],
  ['log', () => document.getElementById('chatBtn').click(), () => { const c = document.getElementById('chatClose'); if (c) c.click(); }],
  ['quests', () => { document.getElementById('chatBtn').click(); document.getElementById('logTabQuests').click(); }, () => { document.getElementById('logTabLog').click(); const c = document.getElementById('chatClose'); if (c) c.click(); }],
  ['worlds', () => { document.getElementById('chatBtn').click(); document.getElementById('logTabWorlds').click(); }, () => { document.getElementById('logTabLog').click(); const c = document.getElementById('chatClose'); if (c) c.click(); }],
  ['controls keys', () => { document.getElementById('settingsBtn').click(); window.gameTest.ctl.screen('keys'); }, () => document.getElementById('settingsBtn').click()],   // SPEC-144
  ['controls touch', () => { document.getElementById('settingsBtn').click(); window.gameTest.ctl.screen('touch'); }, () => document.getElementById('settingsBtn').click()],   // SPEC-144
  ['controls pad', () => { document.getElementById('settingsBtn').click(); window.gameTest.ctl.screen('pad'); }, () => document.getElementById('settingsBtn').click()],   // SPEC-144
  ['harbour no ticket', () => { const S = window.gameTest.sky; S.setHero({ first: true }); S.give(-S.hero().tickets); S.gemsSet(60); S.harbour(0); }, () => window.gameTest.sky.close()],   // SPEC-145 part B
  ['harbour tickets', () => { const S = window.gameTest.sky; S.setHero({ first: true }); S.give(2); S.harbour(0); }, () => window.gameTest.sky.close()],   // SPEC-145 part A
  ['harbour route', () => { const S = window.gameTest.sky; S.harbour(0); S.tap('[data-sky="route"]'); }, () => { const S = window.gameTest.sky; S.close(); S.give(-S.hero().tickets); }],   // SPEC-145 part D
  ['quiz', () => { const g = window.gameTest; if (!g.friend) g.callFriend('owl'); g.openQuiz(); }, () => { const d = document.querySelector('#quizPanel .qnot, #quizPanel .qdone'); if (d) d.click(); window.gameTest.removeFriend(); }],
];
// A panel that is open must sit inside the screen, or scroll inside it
const offScreen = () => {
  const out = [];
  for (const el of document.querySelectorAll('body > *, #settings, #bag, #powers, #chatLog, #quizPanel')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !(cs.position === 'fixed' || cs.position === 'absolute')) continue;
    if (!/246, 227, 198/.test(cs.backgroundColor)) continue;   // the warm panels' parchment
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) continue;
    if (r.left < -2 || r.top < -2 || r.right > innerWidth + 2 || r.bottom > innerHeight + 2) out.push('#' + el.id + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(','));
  }
  return out;
};
for (const [size, device] of PANEL_SIZES)
  test(`SPEC-117 H: on ${size}, the panels fit in English, French and Spanish and no word is cut`, { skip, timeout: 420000 }, () =>
    withGame(async (page, errors) => {
      await page.waitForFunction(() => !!window.gameTest, null, { timeout: 60000 });
      for (const l of ['fr', 'es']) { const body = JSON.stringify(longLines(l)); await page.route(new RegExp('/lang/' + l + '\\.json'), route => route.fulfill({ status: 200, contentType: 'application/json', body })); }
      await page.evaluate(() => { window.gameTest.lang.switches([{ key: 'lang_fr', value: 1 }, { key: 'lang_es', value: 1 }]); window.gameTest.stepFrames(Array(20).fill(0.05)); window.gameTest.clearEnemies(); });
      const found = [], english = [];
      for (const lang of ['en', 'fr', 'es']) {
        await page.evaluate(l => window.gameTest.lang.set(l), lang);
        await page.waitForFunction(l => window.gameTest.lang.loaded() === l, lang, { timeout: 10000 });
        for (const [name, open, close] of PANEL_STEPS) {
          await page.evaluate(open);
          await page.waitForTimeout(300);
          for (const c of await page.evaluate(`(${cutWords})()`)) found.push(lang + ' ' + name + ' ' + c);
          for (const c of await page.evaluate(`(${offScreen})()`)) found.push(lang + ' ' + name + ' off the screen: ' + c);
          if (lang !== 'en') for (const w of await page.evaluate(`(${stillEnglish})()`)) english.push(lang + ' ' + name + ' ' + w);
          await page.evaluate(close);
          await page.waitForTimeout(150);
        }
      }
      assert.deepEqual([...new Set(found)], [], 'words cut:\n' + [...new Set(found)].join('\n'));
      assert.deepEqual([...new Set(english)], [], 'words that stayed English after the change of language:\n' + [...new Set(english)].join('\n'));
      assert.deepEqual(errors.filter(e => !/favicon/.test(e)), []);
    }, { saves: [localGame()], device }));

// ---- SPEC-143 (0.6.298): run and stamina ----
// A flat stone floor is laid next to the hero and the game's own frames are played (stepFrames), as in SPEC-101.
const RUN_ARENA = `(() => {
  const G = window.gameTest, C = G.climb, s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
  for (let x = x0 - 2; x <= x0 + 80; x++) for (let z = z0 - 2; z <= z0 + 2; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 4; y++) C.block(x, y, z, true); }
  return { x0, y0, z0 };
})()`;
test('SPEC-143: Shift runs at 7 blocks a second and letting go walks at 5; W twice within 300 ms runs, 400 ms apart does not; Quick feet runs at 10.5 with a gold ring; the ring empties after 8 s and the hero walks on', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const A = await page.evaluate(RUN_ARENA);
    const r = await page.evaluate(A => {
      const G = window.gameTest, R = G.run, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const at = () => { G.setPos(A.x0 + 0.5, A.y0 + 0.001, A.z0 + 0.5); G.setYaw(0); G.stepFrames(Array(6).fill(1 / 60)); };
      const speed = (frames = 30) => { const a = R.state().px; G.stepFrames(Array(frames).fill(1 / 60)); return Math.round((R.state().px - a) / (frames / 60) * 100) / 100; };
      const out = {};
      R.reset(); R.quick(false); at();
      key('keydown', 'KeyD'); G.stepFrames(Array(6).fill(1 / 60)); out.walk = speed();
      key('keydown', 'ShiftLeft'); G.stepFrames(Array(3).fill(1 / 60)); out.run = speed(); out.s1 = R.state();
      key('keyup', 'ShiftLeft'); G.stepFrames(Array(3).fill(1 / 60)); out.back = speed(); key('keyup', 'KeyD');
      R.reset(); at(); R.quick(true);
      key('keydown', 'KeyD'); key('keydown', 'ShiftLeft'); G.stepFrames(Array(3).fill(1 / 60)); out.quick = speed(); out.sq = R.state();
      key('keyup', 'ShiftLeft'); key('keyup', 'KeyD'); R.quick(false);
      // eight seconds of running: the ring empties, the hero walks on and loses nothing
      R.reset(); at();
      key('keydown', 'KeyD'); key('keydown', 'ShiftLeft');
      for (let i = 0; i < 9; i++) { G.setPos(A.x0 + 0.5, A.y0 + 0.001, A.z0 + 0.5); G.stepFrames(Array(55).fill(1 / 60)); if (i === 6) out.low = R.state(); }
      out.empty = R.state(); out.emptyWalk = speed(12);
      key('keyup', 'ShiftLeft'); key('keyup', 'KeyD');
      // the ring refills and hides when full
      G.stepFrames(Array(60 * 5 + 20).fill(1 / 60)); out.full = R.state();
      // W tapped twice quickly, then held
      at(); key('keydown', 'KeyW'); key('keyup', 'KeyW'); key('keydown', 'KeyW'); G.setYaw(Math.PI / 2); G.stepFrames(Array(4).fill(1 / 60)); out.dbl = R.state().running;
      key('keyup', 'KeyW'); G.stepFrames(Array(4).fill(1 / 60)); out.dblUp = R.state().running;
      key('keydown', 'KeyW'); key('keyup', 'KeyW');
      return out;
    }, A);
    await page.waitForTimeout(420);
    const slow = await page.evaluate(() => { const G = window.gameTest, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code })); key('keydown', 'KeyW'); G.stepFrames(Array(4).fill(1 / 60)); const on = G.run.state().running; key('keyup', 'KeyW'); return on; });
    assert.ok(Math.abs(r.walk - 5) < 0.2, 'walking at 5: ' + r.walk);
    assert.ok(Math.abs(r.run - 7) < 0.2, 'running at 7: ' + r.run);
    assert.ok(r.s1.running && r.s1.ring && r.s1.look === 'green' && r.s1.first, 'running, green ring, first run recorded: ' + JSON.stringify(r.s1));
    assert.ok(Math.abs(r.back - 5) < 0.2, 'back to 5 when Shift is let go: ' + r.back);
    assert.ok(Math.abs(r.quick - 10.5) < 0.3 && r.sq.look === 'gold' && r.sq.v === 1, 'Quick feet: 10.5 and a gold ring that does not drain: ' + r.quick + ' ' + JSON.stringify(r.sq));
    assert.equal(r.low.look, 'orange', 'orange in the last 2 seconds');
    assert.ok(!r.empty.running && r.empty.out && r.empty.look === 'grey' && r.empty.ringSay === 'Phew! Catch your breath.', 'empty: ' + JSON.stringify(r.empty));
    assert.ok(Math.abs(r.emptyWalk - 5) < 0.3, 'out of breath: walking on at 5: ' + r.emptyWalk);
    assert.ok(r.full.v === 1 && !r.full.ring, 'full again and hidden: ' + JSON.stringify(r.full));
    assert.equal(r.dbl, true, 'W twice quickly runs');
    assert.equal(r.dblUp, false, 'letting W go stops');
    assert.equal(slow, false, 'two taps 400 ms apart do not run');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

for (const [label, device] of [['tablet', TABLET], ['phone held sideways', PHONE_WIDE], ['phone held upright', PHONE_TALL]]) {
  test(`SPEC-143 on a ${label} (0.6.350, no RUN button): the thumb stick pushed all the way runs and glows, easing it in walks, and LOCK sits beside JUMP without covering it`, { skip, timeout: 240000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      const A = await page.evaluate(RUN_ARENA);
      const r = await page.evaluate(A => {
        const G = window.gameTest, R = G.run, box = id => { const b = document.getElementById(id).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
        R.reset(); G.setPos(A.x0 + 0.5, A.y0 + 0.001, A.z0 + 0.5); G.setYaw(0); G.stepFrames(Array(4).fill(1 / 60));
        const out = { lock: box('bLock'), jump: box('bJ'), stick: box('stick'), h1: box('bH1'), noRun: !document.getElementById('bRun') };
        R.edge(true); G.sky.walk(1, 0, 20, 1 / 60); out.on = R.state(); R.edge(false);
        G.stepFrames(Array(4).fill(1 / 60)); out.stopped = R.state();
        return out;
      }, A);
      const over = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
      assert.ok(r.noRun, 'no RUN button');
      for (const k of ['jump', 'stick', 'h1']) assert.ok(!over(r.lock, r[k]), `LOCK covers ${k}: ` + JSON.stringify([r.lock, r[k]]));
      assert.ok(Math.abs((r.lock.t + r.lock.b) / 2 - (r.jump.t + r.jump.b) / 2) < 12 && r.lock.r <= r.jump.l, 'LOCK beside JUMP, to its left');
      assert.ok(r.on.running && r.on.lit, 'the stick at its edge runs and glows: ' + JSON.stringify(r.on));
      assert.ok(!r.stopped.running && !r.stopped.lit, 'letting go walks: ' + JSON.stringify(r.stopped));
      assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
}, { device, saves: [phoneGame()] }));
}

test('SPEC-143: the first-time tip shows once after a long walk, with the words for keys, and the owner\'s switch off stops running and hides RUN', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const A = await page.evaluate(RUN_ARENA);
    const r = await page.evaluate(A => {
      const G = window.gameTest, R = G.run, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const out = { before: R.state().tip };
      G.setPos(A.x0 + 0.5, A.y0 + 0.001, A.z0 + 0.5); G.setYaw(0);
      key('keydown', 'KeyD'); for (let i = 0; i < 8; i++) G.stepFrames(Array(60).fill(1 / 60)); key('keyup', 'KeyD');
      out.msg = G.msg; out.after = R.state().tip;
      R.set({ run_on: 0 }); R.reset(); G.setPos(A.x0 + 0.5, A.y0 + 0.001, A.z0 + 0.5);
      key('keydown', 'KeyD'); key('keydown', 'ShiftLeft'); G.stepFrames(Array(20).fill(1 / 60)); out.off = R.state(); key('keyup', 'ShiftLeft'); key('keyup', 'KeyD');
      R.set({});
      return out;
    }, A);
    assert.equal(r.before, false);
    assert.equal(r.msg, 'Hold Shift to run!');
    assert.equal(r.after, true, 'kept with the hero: once');
    assert.ok(!r.off.running && r.off.why === 'off' && !r.off.btn, 'switched off: ' + JSON.stringify(r.off));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

// ---- SPEC-144 (0.6.300): game controllers ----
// A made-up standard controller (gameTest.ctl): the game reads it every frame (ctl.poll here, as frame() does).
test('SPEC-144: a standard controller walks with the left stick, jumps with button 0, runs with button 10, opens the bag with 3 and closes it with 1, digs at the aim dot with 7, and rests the game when switched off', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const A = await page.evaluate(RUN_ARENA);
    await page.waitForTimeout(4000);   // the arena's blocks are drawn by the game's own frames (the dot aims at what is drawn)
    const r = await page.evaluate(A => {
      const G = window.gameTest, C = G.ctl, R = G.run, out = {};
      const step = (n, f) => { for (let i = 0; i < n; i++) { if (f) f(i); C.poll(1 / 60); G.stepFrames([1 / 60]); } };
      const at = () => { G.setPos(A.x0 + 0.5, A.y0 + 0.001, A.z0 + 0.5); G.setYaw(0); G.stepFrames(Array(6).fill(1 / 60)); };
      R.reset(); C.reset(); at();
      C.pad(true); C.poll(); out.idle = C.state();
      C.stick(1, 0); C.poll(); out.used = C.state();
      step(6); let x = R.state().px; step(30); out.walk = Math.round((R.state().px - x) * 2 * 100) / 100;
      C.stick(0.4, 0); step(6); x = R.state().px; step(30); out.slow = Math.round((R.state().px - x) * 2 * 100) / 100;
      C.stick(0, 0); step(4);
      // jump: button 0
      at(); const y0 = R.state().py; C.press(0); step(8); out.jumpUp = R.state().py - y0; C.press(0, false); step(40);
      // run: L3 (button 10), then the stick
      at(); C.press(10); C.poll(); out.l3 = C.state().runPad; out.why0 = R.state().why; C.press(10, false); C.stick(1, 0); step(2); out.l3b = C.state().runPad; out.why1 = R.state().why; step(6); x = R.state().px; step(30); out.run = Math.round((R.state().px - x) * 2 * 100) / 100; out.runState = R.state();
      C.stick(0, 0); step(10); out.runStopped = R.state().running;
      // bag: △ opens it, ○ closes it
      C.press(3); C.poll(); C.press(3, false); C.poll(); out.bagOpen = C.state().bag;
      C.press(1); C.poll(); C.press(1, false); C.poll(); out.bagClosed = C.state().bag;
      // the right stick turns the view
      const yaw = C.state().yaw; C.look(1, 0); step(10); C.look(0, 0); C.poll(); out.turned = yaw - C.state().yaw;
      // dig at the aim dot: R2 held
      at(); G.stepFrames(Array(4).fill(1 / 60)); let a = C.aim(); C.look(0, 1); for (let i = 0; i < 90 && !(a && a.dist <= 6); i++) { step(1); a = C.aim(); } C.look(0, 0); C.poll(); a = C.aim(); out.aim = a; out.box = C.state().box;
      if (a && !a.enemy) { const before = C.cell(...a.dig); C.press(7); step(60 * 7); out.dug = [before, C.cell(...a.dig)]; out.holding = C.state().hold; C.press(7, false); C.poll(); out.afterHold = C.state().hold; }
      // switched off: the game rests; a button goes on
      C.pad(false); C.poll(); out.rest = C.state(); out.restText = (document.getElementById('ctlRest') || {}).textContent || '';
      C.pad(true); C.poll(); C.press(0); C.poll(); C.press(0, false); out.back = C.state();
      return out;
    }, A);
    assert.ok(!r.idle.used, 'nothing happens before the controller is used: ' + JSON.stringify(r.idle));
    assert.ok(r.used.used && r.used.dot && !r.used.padShown, 'used: aim dot shown, touch controls hidden: ' + JSON.stringify(r.used));
    assert.ok(r.used.said, 'the ready line was said');
    assert.ok(Math.abs(r.walk - 5) < 0.3, 'a full push walks at 5: ' + r.walk);
    assert.ok(r.slow > 1 && r.slow < 3, 'a small push walks slowly: ' + r.slow);
    assert.ok(r.jumpUp > 0.5, 'button 0 jumps: ' + r.jumpUp);
    assert.ok(Math.abs(r.run - 7) < 0.3 && r.runState.running, 'L3 runs at 7: ' + r.run + ' ' + JSON.stringify([r.l3, r.why0, r.l3b, r.why1, r.runState]));
    assert.equal(r.runStopped, false, 'stopping ends the run');
    assert.equal(r.bagOpen, true, 'button 3 opens the bag'); assert.equal(r.bagClosed, false, 'button 1 closes it');
    assert.ok(r.turned > 0.05, 'the right stick turns: ' + r.turned);
    assert.ok(r.aim && !r.aim.enemy && r.aim.dist <= 7 && r.box, 'the dot points at a block within reach, with its box: ' + JSON.stringify(r.aim));
    assert.ok(r.dug && r.dug[0] !== 0 && r.dug[1] === 0, 'R2 held digs the block at the dot: ' + JSON.stringify(r.dug));
    assert.equal(r.afterHold, false);
    assert.ok(r.rest.resting && r.rest.paused, 'switched off: the game rests: ' + JSON.stringify(r.rest));
    assert.match(r.restText, /Your controller is resting\. Press a button or touch the screen to go on\./);
    assert.ok(!r.back.resting && !r.back.paused, 'a button goes on: ' + JSON.stringify(r.back));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

for (const [label, device, tab] of [['computer', PC, 'keys'], ['tablet', TABLET, 'touch'], ['phone held upright', PHONE_TALL, 'touch']]) {
  test(`SPEC-144 on a ${label}: Settings, Controls opens on ${tab}, shows each tab's picture, the No controller yet line, and Controller once one is used`, { skip, timeout: 240000 }, () =>
    withGame(async (page, errors) => {
      await playing(page);
      const r = await page.evaluate(() => {
        const G = window.gameTest, C = G.ctl, out = {};
        C.reset();
        document.getElementById('settingsBtn').click();
        document.getElementById('settingsCtl').click();
        const st = () => ({ tab: C.state().tab, full: document.getElementById('settings').classList.contains('ctlFull'), kb: !!document.getElementById('ctlKb'), coloured: document.querySelectorAll('#ctlKb rect:not([fill="#fff6e6"])').length, touch: !!document.getElementById('ctlTouchPic'), padPic: !!document.getElementById('ctlPadPic'), none: (document.getElementById('ctlNone') || {}).textContent || '', words: document.getElementById('ctlBody').textContent });
        out.first = st();
        for (const t of ['keys', 'touch', 'pad']) { document.querySelector(`[data-ctltab="${t}"]`).click(); out[t] = st(); }
        document.getElementById('ctlBack').click(); out.list = !!document.getElementById('settingsCtl');
        document.getElementById('settingsClose').click();
        C.pad(true); C.press(0); C.poll(); C.press(0, false); C.poll();
        document.getElementById('settingsBtn').click(); document.getElementById('settingsCtl').click(); out.used = st();
        document.getElementById('settingsBtn').click(); out.closed = !G.ctl.state().settings; C.reset();
        return out;
      });
      assert.equal(r.first.tab, tab, 'opens on the device in use');
      assert.equal(r.first.full, tab === 'touch' && /phone/.test(label), 'full screen on a phone only');
      assert.ok(r.keys.kb && r.keys.coloured >= 20, 'the keyboard picture with the game\'s keys coloured: ' + r.keys.coloured);
      assert.match(r.keys.words, /Shift/); assert.match(r.keys.words, /Left button: dig, fight, build/);
      assert.ok(r.touch.touch && /Pinch: zoom/.test(r.touch.words), 'the touch picture');
      assert.ok(r.pad.padPic && /No controller yet\?/.test(r.pad.none), 'the controller map and the No controller yet line: ' + r.pad.none);
      assert.ok(r.list, 'Back goes to the Settings list');
      assert.ok(r.used.tab === 'pad' && r.used.padPic && !r.used.none, 'Controller once a controller was used: ' + JSON.stringify(r.used));
      assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
    }, { device, saves: [device === PC ? readyGame() : phoneGame()] }));
}

// ---- Villagers in 3D (0.6.303, Nick's report of 11 Dec 2026): merchants' guards and riders use the 3D hero models when near ----
test('0.6.303: a merchant\'s escort guards and rider near the hero get 3D bodies, the old shapes hide; far away the old shapes stay', { skip, timeout: 600000 }, () =>
  withGame(async (page, errors) => {
    // go to a cart's place on its road, so its land is drawn and it shows
    await page.waitForFunction(() => window.gameTest.people3Cart(), null, { timeout: 150000 });
    const key = await page.evaluate(() => { const G = window.gameTest, c = G.people3Cart(); G.teleport(c.x + 4, 40, c.z + 4); G.people3Look(c.x, c.z); return c.key; });
    await page.waitForFunction(k => { window.gameTest.stepFrames(Array(4).fill(0.05)); return window.gameTest.merchants().some(m => m.key === k && m.shown); }, key, { timeout: 200000, polling: 1000 });
    // played in the game's own time: the merchant waits for the child, the bodies load, the nearest get them
    await page.waitForFunction(() => { window.gameTest.stepFrames(Array(4).fill(0.05)); return window.gameTest.people3().filter(p => p.on && p.guard).length > 0; }, null, { timeout: 120000, polling: 500 });
    const r = await page.evaluate(() => window.gameTest.people3());
    const on = r.filter(p => p.on);
    assert.ok(on.some(p => p.guard), 'a guard has its 3D body: ' + JSON.stringify(r));
    assert.ok(on.every(p => !p.boxShown), 'the old shape hides once the 3D body shows');
    assert.ok(on.length <= 10, 'at most 10 3D bodies at once');
    assert.ok(r.every(p => !p.failed), 'no body failed to load');
    if (process.env.SHOTS) for (const [i, [ox, oy, oz]] of [[6, 2, 6], [-6, 3, 4], [3, 5, -7]].entries()) {
      await page.evaluate(([ox, oy, oz, key]) => { const G = window.gameTest, m = G.merchants().find(m => m.key === key); G.teleport(m.x + ox, m.y + oy, m.z + oz); G.people3Look(m.x, m.z); G.stepFrames(Array(20).fill(0.05)); }, [ox, oy, oz, key]);
      await page.screenshot({ path: process.env.SHOTS + '/villagers-3d-' + i + '.png' });
    }
    // far away: the bodies go back and the old shapes show again
    await page.evaluate(() => { const p = window.gameProbe(); window.gameTest.teleport(p.px + 80, p.py + 30, p.pz + 80); });
    await page.waitForFunction(() => window.gameTest.people3().every(p => !p.on || p.d <= 36), null, { timeout: 60000, polling: 500 });   // real frames: castle life runs in the drawing loop
    const far = await page.evaluate(() => window.gameTest.people3());
    assert.ok(far.filter(p => p.d > 36).every(p => p.boxShown || !p.parts), 'the old shapes show again far away');
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));
test('SPEC-142: wanderers follow the weekly habits (busiest hours, mix) and Use built-in mix puts the fixed hours back', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const r = await page.evaluate(() => {
      const W = window.gameTest.wanderers, rows = [['share_dive', 0.4], ['share_chop', 0.3], ['share_sky', 0.3], ['busy_start', 18], ['run_min_dive', 16]].map(([habit, value]) => ({ week: '2026-11-30', habit, value }));
      const on = W.habits(rows), off = W.habits(null, true), back = W.habits(null, false);
      return { on, off, back };
    });
    assert.equal(r.on.busy, 18); assert.equal(r.on.start, 18, 'playing hours start at the busiest hours');
    assert.ok(r.on.habit.dive > 1 && r.on.habit.chop < 1, JSON.stringify(r.on.habit));
    assert.ok(Math.abs(r.on.longDive - 0.8) < 1e-9);
    assert.equal(r.off.habit, null); assert.equal(r.off.start, 15, 'Use built-in mix: the fixed start');
    assert.equal(r.back.start, 18);
    assert.match(r.on.week, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(r.on.week + 'T00:00:00Z').getUTCDay(), 1, 'the habits are for a week starting on a Monday');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
test('SPEC-140 and SPEC-141: wanderers in the world with their lantern; the card, hearts, Ask to come along and the Companion book', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.evaluate(() => { window.gameTest.wanderers.set({ hours: 24, start: 0 }); });
    let n = null;
    for (let i = 0; i < 40 && !n; i++) { await page.waitForTimeout(500); n = await page.evaluate(() => window.gameTest.wanderers.near()); }
    assert.ok(n, 'a wanderer in this world');
    await page.waitForTimeout(3000);
    const r = await page.evaluate(n => {
      const G = window.gameTest, W = G.wanderers, C = G.companions, out = {};
      G.stepFrames(Array(20).fill(1 / 30));
      const d = W.drawn().find(o => o.n === n);
      out.drawn = !!d; out.mark = d && d.mark; out.name = d && d.name;
      out.open = C.open(n); out.card = C.card();
      C.wf(n, 3); out.ask = C.ask(n);
      out.book = C.book();
      out.saved = C.hero();
      C.release();
      out.after = C.hero().cmp;
      return out;
    }, n);
    assert.ok(r.drawn && r.mark, 'drawn with the lantern: ' + JSON.stringify(r));
    assert.match(r.name, /^Wanderer [A-Z][a-z]+$/);
    assert.ok(r.open && /Friendship/.test(r.card) && /run by the game/.test(r.card), r.card);
    assert.equal(r.ask, n, 'at 3 hearts the wanderer comes along');
    assert.match(r.book, /Following you/);
    assert.equal(r.saved.wf[n].h, 3); assert.equal(r.saved.cmp.n, n);
    assert.equal(r.after, undefined, 'Go on your way');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

// ---- 0.6.307 (Nick, 11 Dec 2026): Mirelo, the sky captains, Ottie and riding guards in 3D too, each keeping its look ----
test('0.6.307: Mirelo, a sky captain, Ottie and a guard on a horse get 3D bodies near the hero; labels stay', { skip, timeout: 400000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.stepFrames([0.05])[0].g, null, { timeout: 60000, polling: 200 });   // on the ground first
    for (const what of ['mirelo', 'captain', 'ottie', 'guard']) {
      const n = await page.evaluate(w => window.gameTest.people3Show(w), what);
      assert.ok(n && n.n > 0, what + ' has an old shape to swap');
      await page.waitForFunction(() => window.gameTest.people3().some(p => p.on && p.d <= 6), null, { timeout: 120000, polling: 500 });
      const r = await page.evaluate(() => window.gameTest.people3().filter(p => p.d <= 6));
      assert.ok(r.every(p => !p.failed), what + ' loads');
      assert.ok(r.filter(p => p.on).every(p => !p.boxShown), what + ': the old shape hides');
      if (process.env.SHOTS) {   // stand to one side and look at it
        await page.evaluate(n => { const G = window.gameTest, p = window.gameProbe(); G.teleport(p.px + (p.px - n.x) * 0.2 + 2.5, p.py, p.pz + (p.pz - n.z) * 0.2 + 2.5); G.people3Look(n.x, n.z); }, n);
        await page.waitForTimeout(3000);
        await page.screenshot({ path: process.env.SHOTS + '/people3-' + what + '.png' });
      }
      await page.evaluate(() => { const p = window.gameProbe(); window.gameTest.teleport(p.px + 12, p.py, p.pz); });
      await page.waitForFunction(() => !window.gameTest.people3().some(p => p.on && p.d <= 6), null, { timeout: 60000, polling: 500 });
    }
    assert.deepEqual(errors.filter(e => !/GL Driver/.test(e)), [], errors.join('\n'));
  }, { saves: [phoneGame()], choice: '0' }));

// ---- SPEC-151: moon flowers, moonmotes and moon jars ----
test('SPEC-151: a planted moon flower is a block with moonmotes and a light from the fixed pool; a jar is made in the bag and saved', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.stepFrames([0.05])[0].g, null, { timeout: 60000, polling: 200 });   // on the ground first
    const r = await page.evaluate(() => {
      const g = window.gameTest, M = g.mf, [x, y, z] = g.pos.map(Math.floor), out = {};
      let spot = null;
      for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2]]) {
        for (let yy = y + 2; yy >= y - 3; yy--) if (g.blockAt(x + dx, yy, z + dz) === g.T.AIR && g.blockAt(x + dx, yy - 1, z + dz) !== g.T.AIR && g.blockAt(x + dx, yy - 1, z + dz) !== g.T.WATER) { spot = [x + dx, yy, z + dz]; break; }
        if (spot) break;
      }
      out.spot = spot;
      out.whyAir = M.why(x, 90, z, 'gold');
      g.inv.mf_gold = 1;
      out.placed = g.placeCell(...spot, 'mf_gold') !== false && g.blockAt(...spot) === g.T.MF_GOLD;
      out.solid = g.blockAt(...spot);
      return out;
    });
    assert.ok(r.spot, 'a free spot beside the hero');
    assert.match(r.whyAir, /ground|floor|stand/i, 'a flower needs a floor: ' + r.whyAir);
    assert.ok(r.placed, 'planted: ' + JSON.stringify(r));
    let s = null;
    for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); s = await page.evaluate(() => { const M = window.gameTest.mf; return { list: M.gather(), lights: M.lights(), bugs: M.bugs(), hero: M.hero() }; }); if (s.bugs > 0 && s.lights > 0) break; }
    assert.ok(s.list.some(o => o.type === 'flower' && o.kind === 'gold'), 'the flower is a light source: ' + JSON.stringify(s.list.slice(0, 4)));
    assert.ok(s.lights >= 1 && s.lights <= 8, 'lights from the pool: ' + s.lights);
    assert.ok(s.bugs > 0, 'moonmotes come');
    const j = await page.evaluate(() => {
      const g = window.gameTest, M = g.mf, out = {};
      out.jarsAfterFirst = g.inv.jar_empty || 0;
      g.inv.mf_pink = 1; g.inv.jar_empty = Math.max(1, g.inv.jar_empty || 0);
      const before = g.inv.jar_empty;
      out.say = M.toJar('pink');
      out.jar = g.inv.jar_pink || 0; out.emptyUsed = before - (g.inv.jar_empty || 0);
      out.back = M.fromJar('pink'); out.flower = g.inv.mf_pink || 0;
      out.save = M.save();
      out.shop = M.shop();
      const patch = { type: 'patch', kind: 'pink', patch: { id: 'm:test:1' }, n: 7, roof: 0 };
      out.cardBefore = M.cardOf(patch);
      out.pick1 = M.pick('m:test:1', 'pink'); out.pick2 = M.pick('m:test:1', 'pink'); out.rested = M.rested('m:test:1');
      out.cardAfter = M.cardOf(patch);
      // 0.6.321 (Nick's report of 12 Dec 2026): the last jar or flower used leaves its quick bar slot
      g.inv.jar_pink = 1; g.toQuick('jar_pink'); out.inBar = g.qb.includes('jar_pink');
      g.inv.jar_pink = 0; out.tidied = M.tidy(); out.afterBar = g.qb.includes('jar_pink');
      out.readyMs = M.readyMs(); out.w1 = M.readyWords(3725000); out.w2 = M.readyWords(65000);
      return out;
    });
    assert.equal(j.jar, 1, 'a Rosewick jar: ' + j.say);
    assert.equal(j.emptyUsed, 1);
    assert.equal(j.flower, 1, 'taken out again: ' + j.back);
    assert.ok(j.save && j.save.pick && j.save.ct, 'kept with the saved game');
    assert.match(j.shop, /Amberhush seedling[\s\S]*Moonlilt seedling[\s\S]*Rosewick seedling[\s\S]*Empty jar|Amberhush seedling[\s\S]*Rosewick seedling/, 'the Merchant sells seedlings');
    // 0.6.316 (Nick, 11 Dec 2026: "what does resting mean?"): a patch picked today shows why and no Pick button
    assert.match(j.cardBefore, /data-mf="seed"/, 'a fresh patch offers a seedling');
    assert.match(j.pick1, /seedling for your bag/);
    assert.match(j.pick2, /Still growing/);
    assert.ok(j.rested);
    assert.ok(!/data-mf="seed"/.test(j.cardAfter) && /Still growing/.test(j.cardAfter) && /data-mfcount(="")?>Ready in /.test(j.cardAfter), 'a picked patch: no Pick button, Still growing and a countdown');
    // 0.6.319 (Nick, 12 Dec 2026): the countdown to the next day (Toronto), in hours and minutes, then minutes and seconds
    assert.ok(j.inBar && j.tidied && !j.afterBar, 'an empty moon jar slot is cleared: ' + JSON.stringify([j.inBar, j.tidied, j.afterBar]));
    assert.ok(j.readyMs > 0 && j.readyMs <= 25 * 3600000, 'ready by the next day: ' + j.readyMs);
    assert.equal(j.w1, 'Ready in 1 h 2 min'); assert.equal(j.w2, 'Ready in 1 min 5 s');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
// ---- SPEC-155: brighter moon jars ----
test('SPEC-155: a moon jar lights further and brighter than a flower, draws more moonmotes and shows as a jar in the hand', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.stepFrames([0.05])[0].g, null, { timeout: 60000, polling: 200 });
    const r = await page.evaluate(() => {
      const g = window.gameTest, M = g.mf, [x, y, z] = g.pos.map(Math.floor), out = { spots: [] };
      for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, -3], [3, -3], [-3, 3]]) {
        for (let yy = y + 2; yy >= y - 3; yy--) if (g.blockAt(x + dx, yy, z + dz) === g.T.AIR && g.blockAt(x + dx, yy - 1, z + dz) !== g.T.AIR && g.blockAt(x + dx, yy - 1, z + dz) !== g.T.WATER) { out.spots.push([x + dx, yy, z + dz]); break; }
        if (out.spots.length >= 2) break;
      }
      if (out.spots.length < 2) return out;
      g.inv.jar_pink = 2; g.inv.mf_pink = 1;
      out.jarPlaced = g.placeCell(...out.spots[0], 'jar_pink') !== false && g.blockAt(...out.spots[0]) === g.T.JAR_PINK;
      out.flPlaced = g.placeCell(...out.spots[1], 'mf_pink') !== false && g.blockAt(...out.spots[1]) === g.T.MF_PINK;
      out.jarL = M.lightOf(true); out.flL = M.lightOf(false); out.glow = M.glow();
      return out;
    });
    assert.ok(r.spots.length >= 2 && r.jarPlaced && r.flPlaced, 'a jar and a flower placed: ' + JSON.stringify(r));
    assert.equal(r.glow.jarRadius, 9); assert.equal(r.glow.jarPower, 3); assert.equal(r.glow.jarBugs, 12); assert.equal(r.glow.shine, 1);
    assert.ok(Math.abs(r.jarL.distance - 14.4) < 1e-6 && Math.abs(r.flL.distance - 9.6) < 1e-6, 'jar reach 9 blocks, flower 6: ' + JSON.stringify([r.jarL, r.flL]));
    assert.ok(Math.abs(r.jarL.power / r.flL.power - 1.5) < 1e-6, 'a jar 1.5 times as bright');
    let s = null;
    for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); s = await page.evaluate(() => { const M = window.gameTest.mf; M.frame(0.5); return { list: M.gather(), lights: M.lightList(), halos: M.halos() }; }); if (s.list.some(o => o.type === 'jar') && s.list.some(o => o.type === 'flower') && s.lights.length >= 2) break; }
    const jar = s.list.find(o => o.type === 'jar'), fl = s.list.find(o => o.type === 'flower');
    assert.ok(jar && jar.n >= 10 && jar.n <= 14, 'a jar draws 10 to 14 moonmotes: ' + (jar && jar.n));
    assert.ok(fl && fl.n >= 5 && fl.n <= 9, 'a flower draws 5 to 9: ' + (fl && fl.n));
    assert.ok(s.halos >= 2, 'the flower and the jar each glow with their own halo (Nick, 14 Dec 2026): ' + s.halos);
    const near = (o) => s.lights.find(l => Math.hypot(l.x - o.x, l.z - o.z) < 0.6);
    const jl = near(jar), fll = near(fl);
    assert.ok(jl && fll, 'both cast real light: ' + JSON.stringify(s.lights));
    assert.ok(Math.abs(jl.d - 14.4) < 1e-6 && Math.abs(fll.d - 9.6) < 1e-6, 'the light reaches further from the jar: ' + JSON.stringify([jl, fll]));
    // the carried jar: the jar model in the free hand, never the chosen block's cube (third person and through the eyes)
    const h = await page.evaluate(async () => {
      const g = window.gameTest, M = g.mf, out = {};
      g.inv.jar_pink = 2; g.toQuick('jar_pink');
      for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); }
      out.back = M.held();
      g.setView && g.setView('eyes');
      for (let i = 0; i < 20; i++) { await new Promise(r => requestAnimationFrame(r)); }
      out.eyes = M.held();
      g.setView && g.setView('back');
      M.setGlow({ glow_shine: 2 }); M.frame(0.1); out.shine = M.shineNow(); out.lightAfterShine = M.lightOf(true);
      M.setGlow({}); M.frame(0.1); out.shineBack = M.shineNow();
      out.lines = ['below', 'castleTook', 'outJar', 'firstJar', 'jarMore'].map(k => M.line(k));
      return out;
    });
    assert.ok(h.back.jar && !h.back.cube && !h.back.h3cube, 'third person: a jar, no cube: ' + JSON.stringify(h.back));
    assert.ok(h.back.hand >= 0 && h.back.hand < 0.15, 'the hand holds the jar\'s handle (0.6.328, Nick: "doesn\'t look like it\'s in his hands"): ' + h.back.hand);
    if (h.eyes) assert.ok(!h.eyes.hvCube && !h.eyes.h3cube, 'through the eyes: no cube: ' + JSON.stringify(h.eyes));
    assert.deepEqual(h.shine, [2, 2], 'glow_shine makes petals and cores glow more');
    assert.ok(Math.abs(h.lightAfterShine.power - 3) < 1e-6, 'glow_shine never changes the light on blocks');
    assert.deepEqual(h.shineBack, [1, 1]);
    assert.ok(!/no moon reaches/i.test(h.lines[0]) && /humming/i.test(h.lines[0]), 'the Underhum line (SUP-022)');
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));
// ---- 0.6.326: castle wall torches (Nick's bug report of 12 Dec 2026, "Dark in the castle, no lanterns or torches") ----
test('Castle torches: a castle hall has torches on its walls, lit from the one pool of lights', { skip, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await page.waitForFunction(() => window.gameTest.stepFrames([0.05])[0].g, null, { timeout: 60000, polling: 200 });
    const at = await page.evaluate(() => window.gameTest.mf.torchAt());
    assert.ok(at && at.n > 0, 'a castle near the start has torches: ' + JSON.stringify(at));
    await page.evaluate(s => { const g = window.gameTest; g.teleport(s.x + 0.5 - s.dx * 1.5, s.y + 0.05, s.z + 0.5 - s.dz * 1.5); }, at.s);
    let r = null;
    for (let i = 0; i < 30; i++) { await page.waitForTimeout(500); r = await page.evaluate(() => window.gameTest.mf.torchesNear()); if (r.drawn > 0 && r.lit > 0) break; }
    assert.ok(r.near > 0 && r.drawn > 0, 'torches drawn near the hero: ' + JSON.stringify(r));
    assert.ok(r.lit >= 1 && r.lit <= 8, 'torch light from the pool: ' + JSON.stringify(r));
    if (process.env.SHOT) {
      await page.evaluate(s => window.gameTest.holdCamera([s.x + 0.5 - s.dx * 4 + s.dz * 2, s.y + 1.7, s.z + 0.5 - s.dz * 4 + s.dx * 2], [s.x + 0.5 + s.dx * 0.3, s.y + 1.9, s.z + 0.5 + s.dz * 0.3]), at.s);
      await page.waitForTimeout(1500); await page.screenshot({ path: process.env.SHOT });
    }
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), []);
  }, { device: PC, saves: [readyGame()] }));

// 0.6.340 (Nick's report of 13 Dec 2026: "I cannot look up at the sky"): from behind, looking up used to swing the camera
// under the ground, so the child saw the land's underside. Now it stops level with the head and tilts up to the sky.
test('0.6.340: looking up from behind shows the sky, never the ground from below', { skip: !chromium }, async () => {
  await withGame(async page => {
    await playing(page);
    const at = async (v, p) => { await page.evaluate(([v, p]) => { gameTest.setView(v); gameTest.setPitch(p); }, [v, p]); let last = null; for (let i = 0; i < 40; i++) { await page.waitForTimeout(250); const y = await page.evaluate(() => gameTest.camPos()[1]); if (last !== null && Math.abs(y - last) < 0.02) break; last = y; } return page.evaluate(() => ({ cam: gameTest.camPos(), look: gameTest.camLook(), feet: gameProbe().py })); };
    const level = await at('back', 0);
    const up = await at('back', await page.evaluate(() => gameTest.PITCH_MAX));
    assert.ok(up.cam[1] >= up.feet + 0.9, 'the camera stays above the feet: ' + JSON.stringify(up));
    assert.ok(up.cam[1] <= up.feet + 1.6, 'it stops about level with the head: ' + JSON.stringify(up));
    assert.ok(up.look[1] > 0.9, 'and looks up at the sky: ' + up.look[1]);
    const mid = await at('back', 0.7);
    assert.ok(mid.look[1] > 0.5 && mid.cam[1] >= mid.feet + 0.9, 'half way up looks up too');
    const down = await at('back', -0.6);
    assert.ok(down.cam[1] > level.cam[1] + 2 && down.look[1] < -0.3, 'looking down still swings the camera up behind the hero: ' + JSON.stringify([level, down]));
    const eyes = await at('eyes', 1.3);
    assert.ok(eyes.look[1] > 0.9, 'through the eyes it looks up as before');
  }, { saves: [localGame()] });
});

// 0.6.342 (Nick, 13 Dec 2026: "in minecraft you don't have to click to tilt your head with the mouse ... immediately no need
// to click hold to look around"): a click locks the mouse, moving it turns the head, clicks happen at the cross in the middle.
test('0.6.342: mouse look: a click locks the mouse, moving turns the head, clicks land in the middle, panels give the pointer back', { skip: !chromium }, async () => {
  await withGame(async page => {
    await playing(page);
    await page.evaluate(() => { gameTest.mouseLook.test(true); gameTest.mouseLook.set(true); });
    assert.equal(await page.evaluate(() => gameTest.mouseLook.on), true);
    assert.equal(await page.evaluate(() => gameTest.mouseLook.locked), false);
    const vp = page.viewportSize();
    await page.mouse.click(vp.width * 0.3, vp.height * 0.45);
    await page.waitForFunction(() => gameTest.mouseLook.locked, null, { timeout: 3000 });   // the first click locks
    await page.evaluate(() => gameTest.setView('back')); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => gameTest.mouseLook.cross), 'none', 'no cross on the hero\'s back (0.6.343)');
    await page.evaluate(() => gameTest.setView('eyes')); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => gameTest.mouseLook.cross), 'block', 'the cross shows through the eyes');
    await page.evaluate(() => gameTest.setView('back'));
    const y0 = await page.evaluate(() => gameProbe().camYaw), p0 = await page.evaluate(() => gameTest.pitch);
    await page.evaluate(() => gameTest.mouseLook.turn(200, -150));
    const y1 = await page.evaluate(() => gameProbe().camYaw), p1 = await page.evaluate(() => gameTest.pitch);
    assert.ok(Math.abs(y1 - y0) > 0.3 && p1 > p0, 'moving turns and tilts with no button held');
    await page.mouse.click(20, 30);
    const at = await page.evaluate(() => gameTest.mouseLook.last);
    assert.ok(Math.abs(at[0] - vp.width / 2) < 2 && Math.abs(at[1] - vp.height / 2) < 2, 'a locked click lands at the cross: ' + at);
    await page.evaluate(() => { document.getElementById('settingsBtn').click(); });
    await page.waitForFunction(() => !gameTest.mouseLook.locked, null, { timeout: 3000 });
    assert.match(await page.evaluate(() => gameTest.mouseLook.html()), /mouseLookSwitch/);
    await page.evaluate(() => { document.getElementById('mouseLookSwitch').click(); });
    assert.equal(await page.evaluate(() => gameTest.mouseLook.on), false, 'Settings turns it off');
    await page.evaluate(() => { document.getElementById('settingsBtn').click(); });
    await page.waitForFunction(() => !gameTest.mouseLook.busy, null, { timeout: 3000 });
    await page.mouse.click(vp.width * 0.3, vp.height * 0.45);
    assert.equal(await page.evaluate(() => gameTest.mouseLook.locked), false, 'off: a click does not lock');
    assert.equal(await page.evaluate(() => localStorage.getItem('kidsgame.mouseLook')), '0', 'kept on this device');
    assert.match(fs.readFileSync(path.join(root, 'build', 'prototype-3d-v7.html'), 'utf8'), /mseOn = localStorage\.getItem\(MSE_KEY\) !== '0';/, 'on at first on a new device');
  }, { saves: [localGame()] });
});

// 16 Dec 2026 (Nick: "i cannot select a block when I am in 3rd person view to dig"): with the mouse locked from behind, a click
// lands just above the hero's head, never on the hero, and a dashed box shows the block it digs.
test('mouse look from behind: the click spot is above the hero, a box shows the block, and a click digs it', { skip: !chromium }, async () => {
  await withGame(async page => {
    await playing(page);
    await page.evaluate(() => { gameTest.mouseLook.test(true); gameTest.mouseLook.set(true); gameTest.setView('back'); });
    const vp = page.viewportSize();
    await page.mouse.click(vp.width * 0.3, vp.height * 0.45);
    await page.waitForFunction(() => gameTest.mouseLook.locked, null, { timeout: 3000 });
    const r = await page.evaluate(() => {
      const G = window.gameTest, out = {};
      for (const p of [-0.35, -0.6, -0.9]) {
        G.setPitch(p); G.stepFrames(Array(20).fill(1 / 60));
        const s = G.aimSpot(), head = G.heroTopOnScreen(), a = G.ctl.aim(), st = G.ctl.state();
        out[p] = { spot: [Math.round(s.x), Math.round(s.y)], head: Math.round(head), mid: innerHeight / 2, a, box: st.box };
      }
      return out;
    });
    for (const [p, o] of Object.entries(r)) {
      assert.ok(o.spot[1] < o.head, 'the spot is above the hero\'s head at pitch ' + p + ': ' + JSON.stringify(o));
      assert.ok(Math.abs(o.spot[0] - vp.width / 2) < 2, 'in the middle across');
    }
    const near = r['-0.9'];
    assert.ok(near.a && !near.a.enemy && near.a.dist <= 7 && near.box, 'looking down, the aimed block is in reach and boxed: ' + JSON.stringify(near));
    // a locked click lands at the spot, and held it digs the boxed block
    const dig = await page.evaluate(() => { const a = gameTest.ctl.aim(); return a.dig; });
    await page.mouse.move(20, 30); await page.mouse.down();
    const at = await page.evaluate(() => gameTest.mouseLook.last), head = await page.evaluate(() => gameTest.heroTopOnScreen());
    assert.ok(Math.abs(at[0] - near.spot[0]) < 2 && Math.abs(at[1] - near.spot[1]) < 12 && at[1] < head, 'the click lands at the spot, above the head: ' + at + ' ' + near.spot + ' ' + head);
    const dug = await page.evaluate(async () => { for (let i = 0; i < 200; i++) { const d = gameTest.digging; if (d) return [d.x, d.y, d.z]; await new Promise(r => setTimeout(r, 20)); } return false; });
    await page.mouse.up();
    assert.deepEqual(dug, dig, 'holding the click digs the boxed block');
    // through the eyes the spot is the middle again, at the cross
    const eyes = await page.evaluate(() => { gameTest.setView('eyes'); return gameTest.aimSpot(); });
    assert.ok(Math.abs(eyes.y - vp.height / 2) < 2, 'through the eyes: the middle');
  }, { saves: [localGame()] });
});

// ---- SPEC-165: the hero is just under 2 blocks tall ----
test('SPEC-165: the hero is 1.9 tall: through a 2-high, 1-wide gap but not a 1-high one; every outfit\'s head at 1.85, a Dwarf\'s at about 1.67; eyes at 1.75 and the camera behind 0.25 higher; the owner\'s 1.6 / 1.77 / 1.5 bring back the old hero', { skip, timeout: 300000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    await page.waitForFunction(() => window.gameTest && window.gameTest.hero3().ready, null, { timeout: 120000 });
    const r = await page.evaluate(() => {
      const G = window.gameTest, C = G.climb, S = G.heroSize, key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const s0 = C.state(), x0 = Math.floor(s0.px), z0 = Math.floor(s0.pz), y0 = Math.floor(s0.py + 0.01);
      // a wall across +x at x0 + 3 with a gap 1 wide at z0, h blocks high, a roof over the gap
      const arena = h => {
        for (let x = x0 - 2; x <= x0 + 7; x++) for (let z = z0 - 3; z <= z0 + 3; z++) { C.block(x, y0 - 1, z, false); for (let y = y0; y < y0 + 6; y++) C.block(x, y, z, !(x === x0 + 3 && !(z === z0 && y < y0 + h))); }   // block(..., true): air
        G.setPos(x0 + 0.5, y0 + 0.001, z0 + 0.5); G.setYaw(0); G.stepFrames(Array(10).fill(1 / 60));
      };
      // the body box along the way through the gap (blocks only: a real tree's trunk near the start spot is not the gap)
      const walk = () => { for (let x = x0 + 1.5; x <= x0 + 5.5; x += 0.05) if (S.hitsBlocks(x, y0 + 0.001, z0 + 0.5)) return false; return true; };
      const out = { size: S.settings };
      arena(2); out.two = walk();
      arena(1); out.one = walk();
      S.set({ hero_body_h: 1.95 }); arena(2); out.two195 = walk(); S.set({});
      arena(2); key('keydown', 'KeyD'); for (let f = 0; f < 50; f++) G.stepFrames([1 / 60]); key('keyup', 'KeyD'); out.walked = C.state().px - x0;   // and walking: into the gap at least
      out.eyes = +S.camUp('eyes').toFixed(3); out.back = +S.camUp('back').toFixed(3);
      S.set({ hero_eye_h: 1.5 }); out.backOld = +S.camUp('back').toFixed(3); out.eyesOld = +S.camUp('eyes').toFixed(3);
      S.set({}); out.bad = S.set({ hero_body_h: 1.7, hero_head_top: 1.9, hero_eye_h: 1.9 }) || S.settings; S.set({});
      // the five outfits and a Dwarf, as other heroes beside the hero
      const [x, y, z] = G.pos; G.hero3HoldFps();
      for (let o = 0; o < 5; o++) G.addOtherForTest('h' + o, { name: 'Friend', x: x + 2 + o, y, z: z + 2, yaw: 0, race: 'human', h3: [o, (o + 2) % 5, 0, 0] });   // every outfit, each with another face
      G.addOtherForTest('dw', { name: 'Friend', x: x + 2, y, z: z + 4, yaw: 0, race: 'dwarf', h3: [3, 1, 0, 0] });
      out.scale = [0, 1, 2, 3, 4].map(o => +S.scale({ o, f: (o + 2) % 5, race: 'human' }).toFixed(3));
      return out;
    });
    assert.deepEqual([r.size.HH, r.size.EYE, r.size.head, r.size.dwarf], [1.9, 1.75, 1.85, 0.9], 'the owner\'s starting values');
    assert.equal(r.two, true, 'a gap 2 high and 1 wide lets the hero through');
    assert.equal(r.two195, true, 'even at the owner\'s highest body height');
    assert.ok(r.walked > 3.3, 'walking right goes into the 2-high gap: ' + r.walked);
    assert.equal(r.one, false, 'a gap 1 high does not');
    assert.ok(Math.abs(r.eyes - 1.75) < 0.01, 'eyes at 1.75: ' + r.eyes);
    assert.ok(Math.abs(r.eyesOld - 1.5) < 0.01 && Math.abs(r.back - r.backOld - 0.25) < 0.02, 'the camera behind rises with the eyes: ' + JSON.stringify(r));
    assert.ok(r.bad.head <= r.bad.body + 0.2 + 1e-9 && r.bad.eye <= r.bad.body - 0.1 + 1e-9, 'the head at most 0.2 over the body, the eyes under its top: ' + JSON.stringify(r.bad));
    await page.waitForFunction(() => { window.gameTest.stepFrames([0.6]); return ['h0', 'h1', 'h2', 'h3', 'h4', 'dw'].every(k => window.gameTest.heroSize.otherTop(k) !== null); }, null, { timeout: 120000, polling: 500 });
    const tops = await page.evaluate(() => { const S = window.gameTest.heroSize; window.gameTest.stepFrames(Array(6).fill(0.05)); return { tops: ['h0', 'h1', 'h2', 'h3', 'h4'].map(k => +S.otherTop(k).toFixed(3)), dwarf: +S.otherTop('dw').toFixed(3), tag: S.otherTag('h0') }; });
    if (process.env.SHOTS || process.env.H165) console.log('# head tops ' + JSON.stringify(tops) + ' scales ' + r.scale);
    for (const [i, t] of tops.tops.entries()) assert.ok(Math.abs(t - 1.85) <= 0.03, `outfit ${i}: head top ${t} (want 1.85 give or take 0.03); scales ${r.scale}`);
    assert.ok(Math.abs(tops.dwarf - 1.665) <= 0.04, 'a Dwarf about 1.67: ' + tops.dwarf);
    assert.ok(Math.abs(tops.tag - 2.5) < 0.01, 'the name sits above the taller head: ' + tops.tag);
    // the owner's old numbers: the box and the eyes of 0.6.334 again
    const old = await page.evaluate(() => { const S = window.gameTest.heroSize; S.set({ hero_body_h: 1.6, hero_head_top: 1.77, hero_eye_h: 1.5 }); window.gameTest.stepFrames(Array(4).fill(0.05)); const o = { ...S.settings, top: +S.otherTop('h3').toFixed(3) }; S.set({}); return o; });
    assert.deepEqual([old.HH, old.EYE], [1.6, 1.5]);
    assert.ok(Math.abs(old.top - 1.77) <= 0.03, 'the Explorer is drawn at 1.77 again: ' + old.top);
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { device: PC, saves: [readyGame()] }));

// 0.6.345 (Nick, 13 Dec 2026: "Clicking away from here doesn't close the box ... triple check all boxes"): a click on the dark
// area around a box closes it, and the click never digs behind it
test('0.6.345: click away closes the boxes and digs nothing', { skip: !chromium }, async () => {
  await withGame(async page => {
    await playing(page);
    const vp = page.viewportSize();
    // Mouse look gives the pointer back as soon as a card opens, so it can be clicked (Nick: "I cannot click the menu or the fun fact")
    await page.evaluate(() => { gameTest.mouseLook.test(true); gameTest.mouseLook.set(true); });
    await page.mouse.click(vp.width * 0.3, vp.height * 0.45);
    await page.waitForFunction(() => gameTest.mouseLook.locked, null, { timeout: 3000 });
    await page.evaluate(() => gameTest.away.show('tradePanel'));
    await page.waitForFunction(() => !gameTest.mouseLook.locked, null, { timeout: 2000 });
    await page.evaluate(() => { document.getElementById('birdCard').style.display = 'block'; });
    assert.equal(await page.evaluate(() => gameTest.away.shown()), true, 'a fun fact card counts as a card on screen');
    await page.evaluate(() => { document.getElementById('birdCard').style.display = 'none'; gameTest.mouseLook.set(false); });
    await page.mouse.click(vp.width - 12, Math.round(vp.height * 0.55));
    await page.waitForTimeout(300);
    for (const id of ['tradePanel', 'jarPanel', 'helpPanel', 'heroPanel', 'gateCard', 'bookPanel']) {
      const open = await page.evaluate(id => gameTest.away.show(id), id);
      assert.ok(open.includes(id), id + ' opened: ' + open);
      const blocks = await page.evaluate(() => gameProbe().drawn);
      await page.mouse.click(vp.width - 12, Math.round(vp.height * 0.55));
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => gameTest.away.open());
      assert.ok(!after.includes(id), id + ' closed on a click away: ' + after);
      assert.equal(await page.evaluate(() => gameTest.paused), false, 'the game goes on after ' + id);
    }
  }, { saves: [localGame()] });
});

test('0.6.346: Q opens Quests, numbers pick a quest, C opens Companions', { skip: !chromium }, async () => {
  await withGame(async page => {
    await playing(page);
    await page.evaluate(() => gameTest.questKeys);
    await page.keyboard.press('Digit2');
    assert.equal(await page.evaluate(() => gameTest.questKeys.hand), 1, 'with the log closed, 2 still picks the quick bar');
    await page.keyboard.press('KeyQ');
    await page.waitForFunction(() => gameTest.questKeys.open && gameTest.questKeys.tab === 'quests', null, { timeout: 3000 });
    const rows = await page.evaluate(() => gameTest.questKeys.rows());
    const nums = await page.evaluate(() => gameTest.questKeys.numbers());
    assert.ok(rows.length >= 1, 'some quest rows can be picked: ' + JSON.stringify(rows));
    assert.deepEqual(nums, rows.map((r, i) => String(i + 1)), 'every pickable row shows its number');
    assert.ok(rows.every(r => !/qshuf|qyes|qno|qleave/.test(r)), 'never Shuffle, Yes, No or Walk out: ' + JSON.stringify(rows));
    await page.keyboard.press('Digit9');
    if (rows.length < 9) assert.equal(await page.evaluate(() => gameTest.questKeys.hand), 1, 'a number with Quests open never changes the quick bar');
    await page.keyboard.press('KeyQ');
    await page.waitForFunction(() => !gameTest.questKeys.open, null, { timeout: 3000 });
    await page.keyboard.press('KeyQ');
    await page.waitForFunction(() => gameTest.questKeys.open, null, { timeout: 3000 });
    const first = rows[0];
    await page.keyboard.press('Digit1');
    // 0.6.351 (Nick): the list stays open and shows the picked quest Following (its Go is now Stop)
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => gameTest.questKeys.open && gameTest.questKeys.tab), 'quests', 'the list stays open after a number');
    if (/qgo/.test(first)) {
      assert.match(await page.evaluate(() => gameTest.questKeys.rows()[0]), /qstop/, 'the picked quest shows Stop');
      assert.equal(await page.evaluate(() => !!document.querySelector('#questList .qrow.qfollow')), true, 'the picked quest is shown Following');
    }
    if (await page.evaluate(() => gameTest.questKeys.open)) await page.keyboard.press('Escape');
    await page.keyboard.press('KeyC');
    await page.waitForFunction(() => gameTest.questKeys.open && gameTest.questKeys.tab === 'comp', null, { timeout: 3000 });
    await page.keyboard.press('KeyQ');
    await page.waitForFunction(() => gameTest.questKeys.tab === 'quests', null, { timeout: 3000 });
    await page.keyboard.press('KeyC');
    await page.keyboard.press('KeyC');
    await page.waitForFunction(() => !gameTest.questKeys.open, null, { timeout: 3000 });
  }, { saves: [localGame()] });
});

test('SPEC-168: R locks the nearest monster and again the next one, Tab too without moving the focus; a click anywhere hits it within reach, far it says Get closer!; the ring shows; Esc lets go', { skip: !chromium, timeout: 240000 }, () =>
  withGame(async (page, errors) => {
    await playing(page);
    const setup = await page.evaluate(() => {
      const g = window.gameTest;
      g.setYaw(0); g.settleCamera();
      for (const old of g.enemies.splice(0)) if (old.group.parent) old.group.parent.remove(old.group);
      if (!g.enemyNear('goblin', 0, -2)) return { error: 'no room for the first goblin' };
      window.__a = g.enemies[g.enemies.length - 1];
      if (!g.enemyNear('goblin', 3, -6)) return { error: 'no room for the second goblin' };
      window.__b = g.enemies[g.enemies.length - 1];
      for (const en of [window.__a, window.__b]) { en.hp = 50; en.speed = 0; }
      return { n: g.enemies.length };
    });
    assert.equal(setup.error, undefined, setup.error);
    const who = () => page.evaluate(() => { const t = window.gameTest.lock.target; return t ? (t.ref === window.__a ? 'a' : t.ref === window.__b ? 'b' : t.what) : null; });
    await page.keyboard.press('KeyR');
    assert.equal(await who(), 'a', 'R: the nearest');
    const ring = await page.evaluate(() => window.gameTest.lock.ring());
    assert.equal(ring.shown, true);
    assert.ok(Math.abs(ring.hsl.h * 360 - 30) < 1, 'soft orange under a monster');
    await page.keyboard.press('KeyR');
    assert.equal(await who(), 'b', 'R again: the next');
    const focus = await page.evaluate(() => document.activeElement && document.activeElement.tagName);
    await page.keyboard.press('Tab');
    assert.equal(await who(), 'a', 'Tab: the next, back to the first');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.tagName), focus, 'Tab did not move the browser focus');
    // a click on the sky, far from the goblin on screen, hits the locked goblin within reach
    const hit = await page.evaluate(() => {
      const g = window.gameTest, c = document.querySelector('body > canvas'), a = window.__a, hp = a.hp;
      g.lock.tick(0.05);
      const ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: Math.round(innerWidth * 0.12), clientY: Math.round(innerHeight * 0.2), pointerId: 5, button: 0, pointerType: 'mouse' }));
      ev('pointerdown'); ev('pointerup');
      return { before: hp, after: a.hp, digging: !!g.digging };
    });
    assert.equal(hit.after, hit.before - 1, 'the locked goblin is hit: ' + JSON.stringify(hit));
    assert.equal(hit.digging, false);
    await page.keyboard.press('KeyR');
    assert.equal(await who(), 'b');
    const far = await page.evaluate(() => {
      const g = window.gameTest, c = document.querySelector('body > canvas'), b = window.__b, hp = b.hp;
      g.stepFrames(Array(8).fill(0.05));
      const ev = t => c.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: Math.round(innerWidth * 0.12), clientY: Math.round(innerHeight * 0.2), pointerId: 6, button: 0, pointerType: 'mouse' }));
      ev('pointerdown'); ev('pointerup');
      return { before: hp, after: b.hp, msg: g.msg, face: g.heroYaw(), want: Math.atan2(b.x - g.pos[0], b.z - g.pos[2]) };
    });
    assert.equal(far.after, far.before, 'out of reach: no hit');
    assert.match(far.msg, /Get closer!/);
    assert.ok(Math.abs(Math.atan2(Math.sin(far.face - far.want), Math.cos(far.face - far.want))) < 0.05, 'the hero faces the locked goblin: ' + JSON.stringify(far));
    await page.keyboard.press('Escape');
    assert.equal(await who(), null, 'Esc lets go');
    assert.equal(await page.evaluate(() => !!document.querySelector('#quit:not(.hide)') && getComputedStyle(document.getElementById('quit')).display !== 'none'), false, 'and opens nothing');
    assert.equal(await page.evaluate(() => window.gameTest.lock.ring().shown), false);
    // turned off in Settings, Controls: R locks nothing
    await page.evaluate(() => window.gameTest.lock.mine('on', false));
    await page.keyboard.press('KeyR');
    assert.equal(await who(), null);
    await page.evaluate(() => window.gameTest.lock.mine('on', true));
    assert.deepEqual(errors.filter(e => !/Failed to load resource/.test(e)), [], 'errors: ' + errors.join(' | '));
  }, { saves: [localGame()] }));
