// Takes the Google Play store pictures (SPEC-057) from the current game in one step: 8 phone screenshots at 1920 by 1080
// (7 when the first adventure is not in the game), 4 tablet screenshots at 2560 by 1440 and the feature graphic at
// 1024 by 500, each with its caption band, from the list in scripts/shots-list.mjs. The store's twin of site-shots.mjs:
// a local browser with no internet and the same kind of made-up test game (a name from the game's own list, made-up
// numbers, never a real child's game, no world code). The owner looks at every picture before uploading it.
//   CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs              all pictures
//   CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs land quiz    only those scenes
// Writes PNG files to assets/store/listing/ and the list of files with their words to assets/store/listing/README.md.
import fs from 'node:fs';
import path from 'node:path';
import { PICTURES, FEATURE, SETS, BAND } from './shots-list.mjs';
import { root, place, serve, launch, openGame, tidy, findCastles, openCastle as open, standNear, zoomOut, vitalBeside, settle, VITAL_ON, VITAL_WITH, PIN } from './shots-game.mjs';   // shared with site-shots.mjs (SPEC-136)

const OUT = path.join(root, 'assets/store/listing');
const only = process.argv.slice(2);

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
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launch();
fs.mkdirSync(OUT, { recursive: true });
try {
  const castles = await findCastles(browser, base);
  const C = castles[0];
  if (!C) throw new Error('no castle with a sky harbour near the start of the test world');
  place.spot = [C.x + 0.5 - 90, 62, C.z + 0.5 - 40];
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
