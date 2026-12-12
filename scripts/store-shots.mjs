// Takes the Google Play store pictures (SPEC-057, SPEC-153) from the current game in one step: 8 phone screenshots at 1920 by
// 1080, 4 tablet screenshots at 2560 by 1440 and the feature graphic at 1024 by 500, each screenshot with its caption band, from
// the list in scripts/shots-list.mjs. A local browser with no internet and a made-up test game (a name from the game's own
// list, made-up numbers, never a real child's game, no world code, no email address, no price).
// SPEC-153: every picture of the game world shows the 3D hero (the KayKit models in www/models/heroes/), big and turned toward
// the camera. The script waits for the 3D hero before each picture and stops with an error if it does not load or if the old
// box hero is on screen. Beside the pictures it writes shots.json (what was on screen in each one, read from the game's test
// hook gameTest.shot3d, the game version and the wand hero art it was made from), the contact sheet and README.md. The release
// tool sends pictures only after its check of shots.json and the owner's typed SEND PICTURES (play-release.mjs listing --pictures).
//   CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs                  all pictures
//   CHROME_PATH=/usr/bin/google-chrome node scripts/store-shots.mjs castle quiz      only those scenes (the contact sheet
//                                                                                    and shots.json are made again)
//   ... --out DIR       write somewhere else first, to look before replacing
//   ... --lang fr|es    the French or Spanish pictures (captions approved by a person in www/lang/site-<lang>.json), into
//                       assets/store/listing/<lang>/ (SPEC-153: made when those store listings are turned on)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PICTURES, PICTURES_OLD, FEATURE, SETS, BAND, HERO_SHARE_MIN } from './shots-list.mjs';
import { root, place, serve, launch, openGame, tidy, findCastles, openCastle as open, standNear, settle, testGame, clearSky, PIN } from './shots-game.mjs';   // shared with site-shots.mjs (SPEC-136)
import { captionsIn } from './store-lang.mjs';

const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
const LANG = opt('--lang'), OUT = opt('--out');
if (LANG && !['fr', 'es'].includes(LANG)) { console.error('STOPPED: --lang is fr or es'); process.exit(1); }
const only = args;
const outDir = OUT ? path.resolve(OUT) : path.join(root, 'assets/store/listing', LANG || '');
const VERSION = (fs.readFileSync(path.join(root, 'build/prototype-3d-v7.html'), 'utf8').match(/const VERSION = '([^']+)'/) || [])[1];
const sha256 = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

// The captions: English from the list; French or Spanish only when every caption is approved by a person
const CAPTION = (() => {
  if (!LANG) return Object.fromEntries(PICTURES.map(r => [r.id, r.caption]));
  const f = path.join(root, `www/lang/site-${LANG}.json`);
  const lines = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).lines || {} : {};
  const c = captionsIn(lines);
  if (c.why) { console.error(`STOPPED: no ${LANG} pictures: ${c.why}`); process.exit(1); }
  return c.captions;
})();

// The picture: the game above (its own screen, so nothing of the game is hidden) and the caption band below it, in the warm
// menu colours, less than one fifth of the picture's height (SPEC-057)
const gameView = S => ({ width: S.view.width, height: Math.round(S.view.height * (1 - BAND.share)) });
async function captioned(browser, S, png, text, file) {
  const page = await browser.newPage({ viewport: S.view, deviceScaleFactor: S.scale });
  const g = gameView(S), bandH = S.view.height - g.height;
  await page.setContent(`<!doctype html><html><body style="margin:0;width:${S.view.width}px;height:${S.view.height}px;overflow:hidden;background:${BAND.bg}">
    <img src="data:image/png;base64,${png.toString('base64')}" style="display:block;width:${g.width}px;height:${g.height}px">
    <div style="height:${bandH}px;display:flex;align-items:center;justify-content:center;background:${BAND.bg};color:${BAND.text};border-top:${Math.max(3, Math.round(S.view.height * 0.008))}px solid ${BAND.border};box-sizing:border-box;
      font:800 ${Math.round(bandH * 0.42)}px system-ui,'Segoe UI',sans-serif;letter-spacing:.01em;white-space:nowrap">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div></body></html>`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: file });
  await page.close();
}

// The 3D hero has loaded (the box hero is never drawn while it loads, and comes back only if loading failed): wait for it,
// or stop. SPEC-153: no picture is taken without it.
async function hero3d(page, what = 'the 3D hero') {
  try { await page.waitForFunction(() => window.gameTest.look3.ready(), null, { timeout: 90000 }); }
  catch (e) { throw new Error(`STOPPED: ${what} did not load, so no picture was taken (the old box hero would show)`); }
}

// A camera held still for the picture (gameTest.holdCamera): from the hero's front, turned by ang (radians) from where the
// hero looks, d blocks away and h blocks up, looking at a spot sh blocks to the side of the hero so the hero sits off the
// middle (sh > 0: the hero on the left). turn: the hero is first turned toward the camera (false at a catapult, where the
// game turns the hero to the field every frame)
async function frontView(page, { ang = 0.35, d = 4.5, h = 1.9, sh = 0, up = 1.0, turn = true, yaw = null } = {}) {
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

const SCENES = {
  // 1: the hero in front of a castle, facing the camera, the castle behind
  async castle(page, C, set, all) {
    const K = open(all, C);
    await standNear(page, K, 26, 0, 0.2);
    await page.evaluate(K => { const G = window.gameTest; G.faceTo(G.pos[0] + (G.pos[0] - K.x), G.pos[2] + (G.pos[2] - K.z)); }, K);   // back to the castle
    await frontView(page, { ang: 0.45, d: 4.6, h: 2.4, sh: 1.2, up: 2.4 });
    await settle(page, 4);
  },
  // 2: at a castle's catapult range with the Catapult card open (SPEC-103). At the catapult the game turns the hero to the
  // field, so the camera stands in front of the catapult, a little to the side and above, with the hero on the left
  async catapult(page) {
    await page.waitForFunction(() => { const n = window.gameTest.cat.near(); return n.length && n[0].cats.every(k => k.body); }, null, { timeout: 150000 });
    await page.evaluate(() => { const G = window.gameTest, K = G.cat; K.goTo(); K.step(0); G.clearEnemies(); G.stepFrames(Array(20).fill(0.05)); });
    if (!(await page.evaluate(() => !!window.gameTest.cat.at()))) throw new Error('STOPPED: the hero could not step up to the catapult');
    await frontView(page, { ang: -0.35, d: 5.5, h: 3.4, sh: 2, up: 0.9, turn: false });
    await page.waitForTimeout(600);
  },
  // 3: the hero casts a fireball near a castle, three-quarters on to the camera
  async fireball(page, C, set, all) {
    const K = open(all, C);
    await standNear(page, K, 30, 0, -0.6);
    const [cx, cz] = await frontView(page, { ang: 0, d: 5, h: 2.1, sh: 1.0, up: 1.6, yaw: await page.evaluate(K => { const G = window.gameTest; return Math.atan2(K.x - G.pos[0], K.z - G.pos[2]) + 2.2; }, K) });
    const n = await page.evaluate(([cx, cz]) => {   // toward a spot beside the camera, so the hero stays three-quarters on
      const G = window.gameTest, [x, , z] = G.pos, a = Math.atan2(cx - x, cz - z) + 0.75;
      G.castToward(Math.sin(a), 0.08, Math.cos(a));
      G.stepFrames([0.03, 0.03, 0.03, 0.03, 0.03]);
      G.holdFrames(true);   // the moment of the cast stays on screen for the picture
      return G.fireballs.length;
    }, [cx, cz]);
    if (!n) throw new Error('STOPPED: the fireball was not cast');
  },
  // 4: the Blacksmith's card in a castle courtyard (warm menu)
  async blacksmith(page, C) {
    await standNear(page, C, 14);
    await page.evaluate(() => { const g = window.gameTest; g.missions.open(g.missions.vendor('blacksmith')); });
    await page.waitForTimeout(1500);
  },
  // 5: a quiz friend's maths question from a middle level
  async quiz(page, C) {
    await standNear(page, C, 70);
    await page.evaluate(() => { const g = window.gameTest; g.callFriend('add'); });
    await settle(page, 90);
    await page.evaluate(() => { const g = window.gameTest; g.askKind('mul'); g.openQuiz(); });
    await page.waitForTimeout(1500);
  },
  // 6: Make your hero on a new device, with the turning 3D hero
  async hero(page) {
    await page.waitForFunction(() => !document.getElementById('wiz').classList.contains('hide'), null, { timeout: 60000 });
    await page.evaluate(() => { const q = s => document.querySelector(s); const c = (s) => { const e = q(s); if (e) e.click(); }; c('#wizBody [data-race="elf"]'); c('#wizBody [data-cls="ranger"]'); c('#wizBody [data-avatar="7"]'); });
    try { await page.waitForFunction(() => !!window.gameTest.shot3d().maker, null, { timeout: 90000 }); }
    catch (e) { throw new Error('STOPPED: the 3D hero did not load in Make your hero'); }
    await page.waitForTimeout(1200);
  },
  // 7: two 3D heroes beside a wall they built; the second hero has a name the game made; no world code
  async together(page, C, set, all) {
    await standNear(page, open(all, C), 60, 0.9, 0);
    const [cx, cz] = await frontView(page, { ang: 0.2, d: 5.2, h: 2.2, sh: 0.9, up: 1.2 });
    await page.evaluate(([cx, cz]) => {
      const g = window.gameTest, [x, y, z] = g.pos, toCam = Math.atan2(cx - x, cz - z), side = toCam + Math.PI / 2;
      // the wall: behind the two heroes, across the view
      const bx = x - Math.sin(toCam) * 2.5, bz = z - Math.cos(toCam) * 2.5;
      for (let a = -3; a <= 3; a++) for (let h = 0; h < 2; h++) {
        const wx = Math.floor(bx + Math.sin(side) * a), wz = Math.floor(bz + Math.cos(side) * a);
        let gy = Math.floor(y) + 3; while (gy > 1 && !g.isSolid(g.blockAt(wx, gy - 1, wz))) gy--;
        g.placeCell(wx, gy + h, wz, h === 1 ? 'stone' : 'dirt');
      }
      const ox = x + Math.sin(side) * 1.5, oz = z + Math.cos(side) * 1.5;
      g.addOtherForTest('a1b2c3d4e5f6', { name: 'Lady Wren 7', race: 'elf', cl: ['warrior'], h3: [1, 1, 0, 1], x: ox, y, z: oz, yaw: Math.atan2(cx - ox, cz - oz) + 0.35 });
    }, [cx, cz]);
    try { await page.waitForFunction(() => window.gameTest.shot3d().heroes.length >= 2, null, { timeout: 90000 }); }
    catch (e) { throw new Error('STOPPED: the second 3D hero did not load'); }
    await settle(page, 4);
  },
  // 8: the parent area's Limits and safety, opened with the made-up PIN; made-up numbers, no email address
  async parents(page, C) {
    await standNear(page, C, 70);
    await page.evaluate(async PIN => {
      const G = window.gameTest.gate;
      if (!document.getElementById('settingsGrown')) document.getElementById('settingsBtn').click();
      document.getElementById('settingsGrown').click();
      if (G.mode() === 'words') await G.type(G.words());   // the number-words check before a first PIN (SPEC-079)
      if (G.mode() === 'set') { await G.type(PIN); await G.type(PIN); } else { await G.type(PIN); if (G.mode() === 'words') await G.type(G.words()); }
      await new Promise(r => setTimeout(r, 300));
      window.gameTest.portal.open('limits');
    }, PIN);
    await page.waitForTimeout(1500);
  },
};

// The made-up test game for each scene: the catapult range is in a world with castles of land-maker 2 (as the game's own test)
const CAT_WORLD = { world: { v: 2, seed: 4242, gen: 2, castleGap: 500, edits: [] }, pos: [200869.5, 30, 199611.5] };
const saveFor = scene => scene === 'hero' ? false : scene === 'catapult' ? testGame(CAT_WORLD) : undefined;

// What the picture shows, from the game (gameTest.shot3d), checked against the row's kind; a failed check stops the script
async function seen(page, row, file, k) {   // k: the game's share of the picture's height (the band is below it)
  const s = await page.evaluate(() => window.gameTest.shot3d());
  const heroes = s.heroes.map(h => ({ model: h.model, share: +(h.share * k).toFixed(3), turn: h.turn }));
  const bad = [];
  if (s.box) bad.push(`${s.box} box hero(es) on screen`);
  if (row.kind === 'world') {
    if (heroes.length < (row.min3d || 1)) bad.push(`${heroes.length} 3D hero(es), needs ${row.min3d || 1}`);
    const big = Math.max(0, ...heroes.map(h => h.share));
    if (big < HERO_SHARE_MIN) bad.push(`the 3D hero is ${Math.round(big * 100)}% of the height, needs ${HERO_SHARE_MIN * 100}%`);
    if (heroes.length && Math.min(...heroes.map(h => h.turn)) > 70) bad.push('the 3D hero is not turned toward the camera');
  }
  if (row.kind === 'maker' && !s.maker) bad.push('the 3D hero is not in Make your hero');
  if (bad.length) throw new Error(`STOPPED: ${path.basename(file)}: ${bad.join('; ')}`);
  return { heroes: row.kind === 'maker' ? [s.maker] : heroes, box: s.box };
}

// The feature graphic (SPEC-153, mockup 1): a game scene, blurred, with the wand hero on the left and the name on the right
async function feature(browser, base, C, all) {
  const page = await openGame(browser, base, { viewport: { width: FEATURE.width, height: FEATURE.height }, deviceScaleFactor: 1 });
  await clearSky(page);
  await standNear(page, open(all, C), 70, 0.25, 0);
  await page.evaluate(() => { const g = window.gameTest; g.setPitch(-0.05); g.settleCamera(); g.stepFrames(Array(30).fill(1 / 30)); });
  await page.evaluate(() => { for (const el of document.body.children) if (el.tagName !== 'CANVAS' && !el.querySelector('canvas')) el.style.visibility = 'hidden'; });
  await page.waitForTimeout(1500);
  const scene = (await page.screenshot()).toString('base64');
  await page.close();
  const art = fs.readFileSync(path.join(root, FEATURE.art)).toString('base64');
  const sheet = await browser.newPage({ viewport: { width: FEATURE.width, height: FEATURE.height }, deviceScaleFactor: 1 });
  await sheet.setContent(`<!doctype html><html><body style="margin:0;width:${FEATURE.width}px;height:${FEATURE.height}px;overflow:hidden;position:relative;background:#7fb3e0">
    <img src="data:image/png;base64,${scene}" style="position:absolute;inset:-12px;width:calc(100% + 24px);height:calc(100% + 24px);object-fit:cover;filter:blur(5px) saturate(1.1) brightness(1.05)">
    <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(255,255,255,0) 30%,rgba(255,248,236,.55) 62%,rgba(255,248,236,.7))"></div>
    <div style="position:absolute;left:-14px;bottom:0;width:430px;height:${FEATURE.height}px;background:url(data:image/png;base64,${art}) no-repeat;background-size:${FEATURE.height * 1536 / 1206}px auto;background-position:${-292 * FEATURE.height / 1206}px ${-330 * FEATURE.height / 1206}px"></div>
    <div id="name" style="position:absolute;left:420px;right:28px;top:150px;text-align:center;font:800 54px/1.08 system-ui,'Segoe UI',sans-serif;color:#1d2a3d;-webkit-text-stroke:10px #fff;paint-order:stroke fill;letter-spacing:.01em">${FEATURE.name}</div>
    <div id="line" style="position:absolute;left:420px;right:28px;top:300px;text-align:center;font:700 27px/1.25 system-ui,'Segoe UI',sans-serif;color:#5a3714;-webkit-text-stroke:6px #fff8ec;paint-order:stroke fill">${CAPTION._line || FEATURE.line}</div>
    </body></html>`);
  await sheet.waitForTimeout(300);
  const file = path.join(outDir, FEATURE.id + '.png');
  await sheet.screenshot({ path: file });
  await sheet.close();
  console.log('wrote', path.relative(root, file));
  return file;
}

// The contact sheet (SPEC-153 part B): every picture small on one page, in upload order, with its caption and what the check saw
async function contactSheet(browser, rows) {
  const cells = rows.map((r, i) => {
    const b = fs.readFileSync(path.join(outDir, r.file)).toString('base64');
    const h = r.heroes && r.heroes.length ? r.heroes.map(x => `${x.model}${x.share ? ' ' + Math.round(x.share * 100) + '%' : ''}`).join(', ') : r.kind === 'panel' ? 'card or screen' : r.kind === 'feature' ? 'wand hero art' : '';
    return `<figure><img src="data:image/png;base64,${b}"><figcaption><b>${i + 1}. ${r.file}</b><br>${r.caption || '(no caption)'}<br><span>${h}</span></figcaption></figure>`;
  }).join('');
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><body style="margin:0;padding:24px;background:#f6e3c6;font:15px system-ui,sans-serif;color:#5a3714;width:1552px">
    <h1 style="margin:0 0 4px;font-size:26px">Store pictures: contact sheet (SPEC-153)</h1>
    <p style="margin:0 0 16px">Game ${VERSION}${LANG ? ', ' + LANG : ''}. Upload order, left to right. Look at every picture before typing SEND PICTURES.</p>
    <style>figure{display:inline-block;vertical-align:top;margin:0 12px 14px 0;width:370px}img{width:370px;border:3px solid #9a6a3c;border-radius:6px;background:#fff}figcaption{font-size:13px;line-height:1.35;margin-top:4px}span{color:#2d6a2d}</style>
    ${cells}</body></html>`);
  await page.waitForTimeout(300);
  const file = path.join(outDir, 'contact-sheet.png');
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
  console.log('wrote', path.relative(root, file));
}

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await launch();
fs.mkdirSync(outDir, { recursive: true });
const shotsFile = path.join(outDir, 'shots.json');
const before = fs.existsSync(shotsFile) ? JSON.parse(fs.readFileSync(shotsFile, 'utf8')) : { pictures: [] };
const made = new Map(before.pictures.map(r => [r.file, r]));
try {
  const castles = await findCastles(browser, base);
  const C = castles[0];
  if (!C) throw new Error('no castle with a sky harbour near the start of the test world');
  place.spot = [C.x + 0.5 - 90, 62, C.z + 0.5 - 40];
  for (const row of PICTURES) {
    if (only.length && !only.includes(row.scene)) continue;
    for (const set of row.sets) {
      const S = SETS[set];
      const page = await openGame(browser, base, { viewport: gameView(S), deviceScaleFactor: S.scale, hasTouch: true, isMobile: true }, { save: saveFor(row.scene), lang: LANG });
      // a phone draws other heroes in 3D at full speed; the test browser draws in software, a few frames a second, which would
      // make the game draw them simpler (the box hero). Held at the owner's number of 3D heroes for the picture
      await page.evaluate(() => window.gameTest.hero3HoldFps());
      if (row.scene !== 'hero') { await clearSky(page); await hero3d(page); }
      await SCENES[row.scene](page, C, set, castles);
      if (row.kind === 'world') await hero3d(page);
      await tidy(page);
      const file = path.join(outDir, `${set}-${row.id}.png`);
      const what = await seen(page, row, file, gameView(S).height / S.view.height);
      await captioned(browser, S, await page.screenshot(), CAPTION[row.id], file);
      made.set(path.basename(file), { file: path.basename(file), kind: row.kind, caption: CAPTION[row.id], ...(row.min3d ? { min3d: row.min3d } : {}), ...what, sha256: sha256(file) });
      console.log('wrote', path.relative(root, file), JSON.stringify(what.heroes));
      await page.close();
    }
  }
  if (!only.length || only.includes('feature')) {
    const file = await feature(browser, base, C, castles);
    made.set(path.basename(file), { file: path.basename(file), kind: 'feature', caption: null, heroes: [], box: 0, art: sha256(path.join(root, FEATURE.art)), sha256: sha256(file) });
  }
  // the old SPEC-057 pictures go (the release tool sends every phone-, tablet- and feature- picture in the folder)
  for (const f of PICTURES_OLD) { const p = path.join(outDir, f); if (fs.existsSync(p)) { fs.unlinkSync(p); made.delete(f); console.log('removed', path.relative(root, p)); } }
  // shots.json, in upload order: the feature graphic, the phone pictures, the tablet pictures
  const order = [FEATURE.id + '.png', ...Object.keys(SETS).flatMap(set => PICTURES.filter(r => r.sets.includes(set)).map(r => `${set}-${r.id}.png`))];
  const rows = order.filter(f => made.has(f) && fs.existsSync(path.join(outDir, f))).map(f => made.get(f));
  fs.writeFileSync(shotsFile, JSON.stringify({ about: 'What scripts/store-shots.mjs saw in each store picture (SPEC-153). The release tool checks it before sending any picture. Do not edit by hand.', game: VERSION, made: new Date().toISOString(), lang: LANG || 'en', pictures: rows }, null, 1) + '\n');
  await contactSheet(browser, rows);
  // The list beside the pictures: file, caption and the words for screen readers, in the store's order
  const alt = f => f.startsWith(FEATURE.id) ? FEATURE.alt : (PICTURES.find(r => f.endsWith(`-${r.id}.png`)) || {}).alt;
  const lines = ['# Store pictures (SPEC-057, SPEC-153)', '', 'Made by `scripts/store-shots.mjs` from the list in `scripts/shots-list.mjs`. Do not edit by hand: run the script again.',
    `Game version: ${VERSION}. The release tool refuses pictures made from a game version older than the one it releases (unless --old-pictures-ok).`,
    'Upload in this order. The owner looks at `contact-sheet.png` before typing SEND PICTURES (`play-release.mjs listing --pictures`).', '',
    '| File | Caption | For screen readers |', '| :- | :- | :- |'];
  for (const r of rows) lines.push(`| ${r.file} | ${r.caption || '(none)'} | ${alt(r.file)} |`);
  fs.writeFileSync(path.join(outDir, 'README.md'), lines.join('\n') + '\n');
} finally {
  await browser.close();
  server.close();
}
