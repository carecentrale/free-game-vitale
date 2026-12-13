// Takes the website's pictures of the game (SPEC-013 home page, SPEC-014 controls pictures, SPEC-136 the 3D hero) from the
// current game, in a local browser with no internet, so they never fall behind the game. A tool for releases, not part of the site.
//   CHROME_PATH=/usr/bin/google-chrome node scripts/site-shots.mjs                    every picture, into www/
//   CHROME_PATH=/usr/bin/google-chrome node scripts/site-shots.mjs controls           only the two controls pictures
//   CHROME_PATH=/usr/bin/google-chrome node scripts/site-shots.mjs --out /tmp/x       every picture, into another folder (to look first)
//   CHROME_PATH=/usr/bin/google-chrome node scripts/site-shots.mjs castle blacksmith  only those pictures (ids or scenes)
// Which pictures, their files, sizes and words: SITE_PICTURES in scripts/shots-list.mjs. The game opens the same way as for the
// store pictures (scripts/shots-game.mjs): cards a returning player has seen are marked seen, Vital's adventure and the First
// dive are stopped. The parent portal picture comes from scripts/portal-shots.mjs (stand-in data, no real account), so no
// grown-up PIN is needed. Writes WebP files (needs Python with Pillow).
// The pictures use the made-up test game (Kestrel, made-up numbers, no world code), never a real child's game.
// The owner looks at every picture before the home page goes live.
import fs from 'node:fs';
import path from 'node:path';
import { SITE_PICTURES } from './shots-list.mjs';
import { root, place, serve, launch, openGame, settle, tidy, findCastles, openCastle, standNear, zoomOut, webp } from './shots-game.mjs';
import { openPortal } from './portal-shots.mjs';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const OUT = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(root, 'www');
const asked = args.filter((a, i) => a !== '--out' && i !== outAt + 1).flatMap(a => a === 'controls' ? ['controls-computer', 'controls-phone'] : [a]);
const rows = SITE_PICTURES.filter(r => !asked.length || asked.includes(r.id) || asked.includes(r.scene));
const tmp = fs.mkdtempSync('/tmp/site-shots-');

// The labels on the controls pictures: they name the game's own buttons, so a renamed button shows up here
const CONTROL_LABELS = [
  ['#stick', 'Thumb stick: walk', 'right'], ['#bJ', 'Jump', 'above'], ['#bRun', 'Run', 'above'], ['#bLock', 'Lock on', 'left'], ['#bH1', 'Hand button', 'leftup'],
  ['#qb', 'Quick bar', 'above'], ['#bagBtn', 'Bag', 'below'], ['#teleBtn', 'Travel', 'below'], ['#powersBtn', 'Powers', 'below2'],
  ['#mapBtn', 'Map', 'below'], ['#settingsBtn', 'Settings', 'below2'], ['#viewBtn', 'Change view', 'below'], ['#chatBtn', 'Activity log', 'right'],
];
async function labelControls(page, labels) {
  await page.evaluate(labels => {
    const layer = document.createElement('div');
    layer.id = 'shotLabels';
    layer.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:none;font:700 14px system-ui,sans-serif';
    for (const [sel, text, side] of labels) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') continue;
      const tag = document.createElement('div');
      tag.textContent = text;
      tag.style.cssText = 'position:absolute;background:#f5c542;color:#2a1f00;border:2px solid #2a1f00;border-radius:8px;padding:2px 8px;white-space:nowrap';
      const x = side === 'left' || side === 'leftup' ? r.left - 8 : side === 'right' ? r.right + 8 : r.left + r.width / 2;
      const y = side === 'below' ? r.bottom + 8 : side === 'below2' ? r.bottom + 40 : side === 'above' ? r.top - 30 : side === 'leftup' ? r.top + r.height / 2 - 44 : r.top + r.height / 2 - 12;
      tag.style.left = x + 'px'; tag.style.top = y + 'px';
      tag.style.transform = side === 'left' || side === 'leftup' ? 'translateX(-100%)' : side === 'right' ? '' : 'translateX(-50%)';
      layer.append(tag);
      el.style.outline = '3px solid #f5c542';
    }
    document.body.append(layer);
  }, labels);
}

// A green place to stand for the forest pictures: the nearest dry grass in a forest 30 blocks all round
async function findForest(browser, base, C0) {
  let page = await openGame(browser, base, { viewport: { width: 400, height: 300 } });
  const f = await page.evaluate(C => {
    const g = window.gameTest, ok = (x, z) => [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]].every(([a, b]) => g.biomeAt(x + a, z + b) === 'forest');
    for (let r = 0; r <= 4000; r += 40) for (let a = 0; a < 360; a += r ? Math.max(3, 2400 / r) : 360) {
      const x = Math.round(C + r * Math.cos(a * Math.PI / 180)), z = Math.round(C + r * Math.sin(a * Math.PI / 180));
      if (ok(x, z)) return [x, z];
    }
    return null;
  }, C0);
  await page.close();
  if (!f) return null;
  place.spot = [f[0] + 0.5, 62, f[1] + 0.5];
  page = await openGame(browser, base, { viewport: { width: 400, height: 300 } });
  await page.waitForTimeout(3000);
  const xz = await page.evaluate(([cx, cz]) => {
    const g = window.gameTest, T = g.T;
    const top = (x, z) => { for (let y = 120; y > 0; y--) { const t = g.cellAt(x, y, z); if (t !== T.AIR && t !== undefined) return t; } return null; };
    const dry = (x, z) => [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12], [24, 24], [-24, -24], [24, -24], [-24, 24]].every(([a, b]) => top(x + a, z + b) === T.GRASS);
    const ok = (x, z) => [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]].every(([a, b]) => g.biomeAt(x + a, z + b) === 'forest');
    for (let r = 0; r <= 600; r += 8) for (let a = 0; a < 360; a += r ? Math.max(3, 600 / r) : 360) {
      const x = Math.round(cx + r * Math.cos(a * Math.PI / 180)), z = Math.round(cz + r * Math.sin(a * Math.PI / 180));
      if (ok(x, z) && dry(x, z)) return [x, z];
    }
    return null;
  }, [f[0], f[1]]);
  await page.close();
  return xz ? [xz[0] + 0.5, 62, xz[1] + 0.5] : place.spot;
}

// A wall of dirt topped with stone, built in front of the hero the way a player would
const buildWall = page => page.evaluate(() => {
  const g = window.gameTest, wall = g.sightAt(innerWidth * 0.36, innerHeight * 0.6);
  if (wall) { const [x, y, z] = wall.map(Math.floor); for (let a = 0; a < 4; a++) for (let h = 1; h <= 3; h++) g.placeCell(x + a - 2, y + h, z, h === 3 ? 'stone' : 'dirt'); }
});

// Each scene: where the hero stands (forest or castle), the browser's size, and what is done before the picture
const DESK = { viewport: { width: 1200, height: 750 } };
const SCENES = {
  // the home page's top picture: the hero in front of a castle on green hills (the store's first picture, the open land)
  castle: { at: 'castle', device: DESK, async run(page, S) { await standNear(page, openCastle(S.castles, S.C), 75, 0.3, 0); await zoomOut(page, 3); await page.evaluate(() => window.gameTest.setPitch(-0.12)); await settle(page, 30); } },
  // a wall the hero built on the grass, among trees
  build: { at: 'forest', device: DESK, async run(page) { await settle(page, 60); await buildWall(page); await settle(page, 30); } },
  // the Blacksmith's panel in a castle (repair and upgrade with gems); the panel is big enough to read at 640 wide
  blacksmith: { at: 'castle', device: { viewport: { width: 960, height: 600 } }, async run(page, S) {
    await standNear(page, S.C, 14);
    await page.evaluate(() => { const g = window.gameTest; g.missions.open(g.missions.vendor('blacksmith')); });
    await page.waitForTimeout(1500);
  } },
  // a quiz friend walks up to the hero
  friend: { at: 'forest', device: DESK, async run(page) { await settle(page, 60); await buildWall(page); await page.evaluate(() => window.gameTest.callFriend('add')); await settle(page, 90); } },
  // the map, seen from above
  map: { at: 'forest', device: DESK, async run(page) { await settle(page, 60); await page.evaluate(() => window.gameTest.toggleMap(true)); await settle(page, 10); } },
  // a maths question at the test game's level (48)
  quiz: { at: 'castle', device: DESK, async run(page, S) {
    await standNear(page, S.C, 70);
    await page.evaluate(() => window.gameTest.callFriend('add'));
    await settle(page, 90);
    await page.evaluate(() => { const g = window.gameTest; g.askKind('mul'); g.openQuiz(); });
    await page.waitForTimeout(1500);
  } },
  // the controls pictures, with every button named
  'controls-computer': { at: 'forest', device: DESK, async run(page) { await settle(page); await labelControls(page, CONTROL_LABELS); } },
  'controls-phone': { at: 'forest', device: { viewport: { width: 780, height: 360 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(page) { await settle(page); await labelControls(page, CONTROL_LABELS); } },
};

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launch();
try {
  const S = {};
  if (rows.some(r => SCENES[r.scene] && SCENES[r.scene].at === 'castle')) {
    S.castles = await findCastles(browser, base);
    S.C = S.castles[0];
    if (!S.C) throw new Error('no castle with a sky harbour near the start of the test world');
  }
  if (rows.some(r => SCENES[r.scene] && SCENES[r.scene].at === 'forest')) S.forest = await findForest(browser, base, 200000);
  for (const row of rows) {
    const png = path.join(tmp, row.id + '.png'), out = path.join(OUT, row.file);
    if (row.scene === 'portal') {
      // the parent portal's Home with stand-in data (a made-up family and a made-up example.com address)
      const page = await openPortal(browser, { width: 1000, height: 625 });
      await page.waitForSelector('#portalTabs button, #portalTabs a', { timeout: 15000 });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: png });
      await page.close();
    } else {
      const sc = SCENES[row.scene];
      if (!sc) throw new Error('no scene for ' + row.id);
      if (sc.at === 'forest' && S.forest) place.spot = S.forest;
      if (sc.at === 'castle') place.spot = [S.C.x + 0.5 - 90, 62, S.C.z + 0.5 - 40];
      const page = await openGame(browser, base, sc.device);
      await sc.run(page, S);
      await tidy(page);
      await page.screenshot({ path: png });
      await page.close();
    }
    webp(png, out, row.width, row.height, row.kb);
  }
} finally {
  await browser.close();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
